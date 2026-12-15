// Morning view (spec L, approved 2026-12-07): yesterday's "first thing" line, 3 must-dos,
// today's calendar, proposed blocks you accept/move/skip, capacity, what doesn't fit, and a class-time list.
// Accepted blocks are saved to time_blocks and mirrored one-way to the app's own "Planner" Google calendar.

import { planDay, personalRatio, classTimeList, score, DEFAULTS, waitsForPlannedDay } from './scheduler.js';

const dayKey = (d = new Date()) => d.toLocaleDateString('en-CA');
const hm = (d) => new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const toHHMM = (d) => { const x = new Date(d); return `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`; };
const fromHHMM = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); const d = new Date(); d.setHours(h, m, 0, 0); return d; };
const mins = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`);

// settings row → scheduler options (time columns come back as "HH:MM:SS")
export function schedulerSettings(row) {
    const t = (v) => (v ? String(v).slice(0, 5) : undefined);
    const o = {
        weekdayStart: t(row?.work_start), weekendStart: t(row?.weekend_start), cutoff: t(row?.work_end),
        maxBlock: row?.max_continuous_min, breakMin: row?.break_min, bufferMin: row?.daily_buffer_min,
    };
    Object.keys(o).forEach((k) => o[k] == null && delete o[k]);
    return { ...DEFAULTS, ...o };
}

export function createMorning({ sb, esc, toast, showError, calendar, fmtDue, getSettings, onChange }) {
    const root = document.getElementById('morning');
    let open = false;
    let st = null;            // loaded data for the current render

    async function load() {
        const today = dayKey();
        const y = new Date(); y.setDate(y.getDate() - 1);
        const [tasksR, blocksR, planR, reflR, sessR, events] = await Promise.all([
            sb.from('tasks').select('id, title, due_at, importance, estimate_min, remaining_min, estimate_source, type, status, snoozed_until, courses(name, area)')
                .not('status', 'in', '(done,dropped)'),
            sb.from('time_blocks').select('id, task_id, starts_at, ends_at, state, google_event_id, tasks(title, status, courses(name))').eq('day', today).order('starts_at'),
            sb.from('daily_plans').select('must_do_ids').eq('day', today).maybeSingle(),
            sb.from('daily_reflections').select('tomorrow_first').eq('day', dayKey(y)).maybeSingle(),
            sb.from('focus_sessions').select('outcome, gut_estimate_min, actual_min').not('ended_at', 'is', null),
            calendar.fetchToday().catch(() => undefined),            // undefined = error, null = not connected
        ]);
        for (const r of [tasksR, blocksR, planR, reflR, sessR]) if (r.error) throw r.error;
        const tasks = tasksR.data.map((t) => ({ ...t, courseName: t.courses?.name, area: t.courses?.area }));
        st = {
            tasks,
            blocks: blocksR.data.filter((b) => b.state !== 'skipped'),   // stamped (done) blocks still hold their time
            plan: planR.data,                       // null = must-dos not picked yet today
            firstThing: reflR.data?.tomorrow_first,
            ratio: personalRatio(sessR.data),
            events,
            settings: schedulerSettings(getSettings()),
        };
    }

    function compute() {
        return planDay({
            tasks: st.tasks,
            events: st.events || [],
            accepted: st.blocks,
            mustDoIds: st.plan?.must_do_ids || [],
            now: new Date(),
            settings: st.settings,
            ratio: st.ratio.ratio,
        });
    }

    const taskLine = (t) => [t.courseName, t.due_at && `due ${fmtDue(t.due_at)}`, t.importance !== 'should' && t.importance]
        .filter(Boolean).map(esc).join(' · ');

    function render() {
        const now = new Date();
        const plan = compute();
        const mustDo = st.plan?.must_do_ids || [];
        const byId = Object.fromEntries(st.tasks.map((t) => [t.id, t]));

        // 1. yesterday's line
        const first = st.firstThing ? `<p class="m-first">First thing (from last night): <strong>${esc(st.firstThing)}</strong></p>` : '';

        // 2. must-dos: pick up to 3, or show the picks
        let mustHtml;
        if (!st.plan) {
            const candidates = st.tasks.filter((t) => !waitsForPlannedDay(t, now))
                .sort((a, b) => score(b, now) - score(a, now)).slice(0, 8);
            mustHtml = candidates.length ? `
        <div class="m-section"><h4>Pick up to 3 must-dos</h4>
          <form id="m-must">${candidates.map((t) => `
            <label class="m-pick"><input type="checkbox" value="${t.id}"> ${esc(t.title)} <span class="meta">${taskLine(t)}</span></label>`).join('')}
            <div class="focus-btns"><button type="button" id="m-must-skip">No must-dos today</button><button class="primary">Set must-dos</button></div>
          </form></div>` : '';
        } else {
            const picks = mustDo.map((id) => byId[id]).filter(Boolean);
            mustHtml = `<div class="m-section"><h4>Must-dos <button type="button" class="linkish" id="m-must-change">change</button></h4>
        ${picks.length ? picks.map((t, i) => `<div class="m-must">${i + 1}. ${esc(t.title)} <span class="meta">${taskLine(t)}</span></div>`).join('')
                : '<p class="hint">None picked, so tasks are planned by due date and importance.</p>'}</div>`;
        }

        // 3. calendar
        let calHtml;
        if (st.events === null) calHtml = '<p class="hint">Google Calendar isn\'t connected, so blocks only avoid each other, not your events.</p>';
        else if (st.events === undefined) calHtml = '<p class="hint">Couldn\'t load your calendar just now; blocks below ignore it.</p>';
        else {
            const allDay = st.events.filter((e) => e.allDay), timed = st.events.filter((e) => !e.allDay);
            calHtml = (allDay.length || timed.length) ? `<ul class="cal-list">
          ${allDay.map((e) => `<li><span class="cal-time">All day</span> ${esc(e.title)}</li>`).join('')}
          ${timed.map((e) => `<li${e.free ? ' class="cal-free"' : ''}><span class="cal-time">${hm(e.start)}–${hm(e.end)}</span> ${esc(e.title)}</li>`).join('')}
        </ul>` : '<p class="hint">Nothing on your calendar today.</p>';
        }

        // 4. capacity
        const pct = plan.freeMin ? Math.min(100, Math.round((plan.plannedMin / plan.freeMin) * 100)) : 0;
        const capHtml = plan.freeMin
            ? `<div class="m-cap"><div class="m-cap-bar"><div style="width:${pct}%"></div></div>
          <span>${mins(plan.plannedMin)} planned of ${mins(plan.freeMin)} free · ${hm(plan.window.from)}–${hm(plan.window.cutoff)}</span></div>`
            : `<p class="hint">No free time left before ${hm(plan.window.cutoff)}.</p>`;

        // 5. blocks: accepted + proposed, in time order
        const rows = [
            ...st.blocks.map((b) => ({ kind: 'accepted', id: b.id, start: new Date(b.starts_at), end: new Date(b.ends_at),
                title: b.tasks?.title ?? '(deleted task)', meta: b.tasks?.courses?.name ?? '', done: b.tasks?.status === 'done' })),
            ...plan.blocks.map((b, i) => ({ kind: 'proposed', i, start: b.start, end: b.end, title: b.task.title,
                meta: taskLine(b.task), must: mustDo.includes(b.task.id) })),
        ].sort((a, b) => a.start - b.start);
        const blockHtml = rows.length ? `<ul class="m-blocks">${rows.map((r) => `
        <li class="m-${r.kind}${r.done ? ' m-done' : ''}">
          <span class="m-time">${hm(r.start)}–${hm(r.end)}</span>
          <div><div>${r.kind === 'accepted' ? '✓ ' : ''}${esc(r.title)}${r.must ? ' <span class="chip">must-do</span>' : ''}</div>
               <div class="meta">${r.meta} · ${mins(Math.round((r.end - r.start) / 60000))}</div></div>
          <span class="m-acts">${r.kind === 'proposed'
                ? `<button data-a="accept" data-i="${r.i}">Accept</button><button data-a="move" data-i="${r.i}">Move</button><button data-a="skip" data-i="${r.i}">Not today</button>`
                : `<button data-a="amove" data-id="${r.id}">Move</button><button data-a="remove" data-id="${r.id}">Remove</button>`}</span>
        </li>`).join('')}</ul>
        ${plan.blocks.length ? '<div class="focus-btns"><button class="primary" id="m-accept-all">Accept all</button></div>' : ''}`
            : '<p class="hint">Nothing to plan right now.</p>';

        // 6. doesn't fit
        const misses = plan.unscheduled.length ? `<div class="m-section"><h4>Doesn't fit today</h4>
        ${plan.unscheduled.map((u) => `<div class="m-miss">${esc(u.task.title)} <span class="meta">${mins(u.minutes)} short · ${taskLine(u.task)}</span>
          <button data-a="snooze" data-task="${u.task.id}">Not today</button></div>`).join('')}</div>` : '';

        // 7. class time
        const planned = new Set([...plan.blocks.map((b) => b.task.id), ...st.blocks.map((b) => b.task_id)]);
        const cls = classTimeList(st.tasks, now, st.ratio.ratio, planned);
        const clsHtml = cls.length ? `<div class="m-section"><h4>If you get class time</h4>
        ${cls.map((x) => `<div class="m-cls">${esc(x.task.title)} <span class="meta">~${mins(x.minutes)}${x.build ? ' · Fin Mgmt only' : ''}${x.task.courseName ? ' · ' + esc(x.task.courseName) : ''}</span></div>`).join('')}</div>` : '';

        root.innerHTML = `<div class="stats-card morning">
        <div class="stats-head"><strong>Today · ${now.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })}</strong>
          <span><button type="button" id="m-replan">Re-plan</button> <button type="button" id="m-close">Close</button></span></div>
        ${first}${mustHtml}
        <div class="m-section"><h4>Calendar</h4>${calHtml}</div>
        <div class="m-section"><h4>Plan</h4>${capHtml}${blockHtml}</div>
        ${misses}${clsHtml}
        <p class="hint">Times use your estimates × ${st.ratio.ratio.toFixed(2)} (your actual ÷ guess so far, from ${st.ratio.n} finished session${st.ratio.n === 1 ? '' : 's'}).</p>
      </div>`;
        wire(plan);
    }

    function wire(plan) {
        root.querySelector('#m-close').onclick = () => toggle();
        root.querySelector('#m-replan').onclick = () => reload();
        const must = root.querySelector('#m-must');
        if (must) {
            must.addEventListener('change', (e) => {
                const boxes = [...must.querySelectorAll('input:checked')];
                if (boxes.length > 3) { e.target.checked = false; toast('Up to 3 must-dos.'); }
            });
            must.onsubmit = (e) => { e.preventDefault(); saveMustDos([...must.querySelectorAll('input:checked')].map((b) => b.value)); };
            root.querySelector('#m-must-skip').onclick = () => saveMustDos([]);
        }
        root.querySelector('#m-must-change')?.addEventListener('click', async () => {
            const { error } = await sb.from('daily_plans').delete().eq('day', dayKey());
            if (error) return showError(error);
            st.plan = null; render();
        });
        root.querySelector('#m-accept-all')?.addEventListener('click', () => accept(plan.blocks));
        root.querySelectorAll('[data-a]').forEach((btn) => (btn.onclick = () => act(btn, plan)));
    }

    async function act(btn, plan) {
        const a = btn.dataset.a;
        const b = btn.dataset.i != null ? plan.blocks[+btn.dataset.i] : null;
        if (a === 'accept') return accept([b]);
        if (a === 'skip' || a === 'snooze') return snooze(b ? b.task.id : btn.dataset.task);
        if (a === 'remove') return removeBlock(btn.dataset.id);
        if (a === 'move' || a === 'amove') {
            // swap the time label for a time picker; the block keeps its length
            const li = btn.closest('li');
            const start = a === 'move' ? b.start : new Date(st.blocks.find((x) => x.id === btn.dataset.id).starts_at);
            const input = Object.assign(document.createElement('input'), { type: 'time', value: toHHMM(start), className: 'm-timepick' });
            li.querySelector('.m-time').replaceWith(input);
            input.focus();
            input.onchange = () => {
                const newStart = fromHHMM(input.value);
                if (a === 'move') {
                    const len = b.end - b.start;
                    accept([{ ...b, start: newStart, end: new Date(+newStart + len) }]);        // moving a suggestion accepts it
                } else moveBlock(btn.dataset.id, newStart);
            };
        }
    }

    async function saveMustDos(ids) {
        const { error } = await sb.from('daily_plans').upsert({ day: dayKey(), must_do_ids: ids }, { onConflict: 'user_id,day' });
        if (error) return showError(error);
        st.plan = { must_do_ids: ids }; render();
    }

    // "Not today" plans the task for tomorrow (the planned day lives in snoozed_until)
    async function snooze(taskId) {
        const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
        const t = st.tasks.find((x) => x.id === taskId);
        const prev = t?.snoozed_until ?? null;
        const { error } = await sb.from('tasks').update({ snoozed_until: dayKey(tomorrow) }).eq('id', taskId);
        if (error) return showError(error);
        if (t) t.snoozed_until = dayKey(tomorrow);
        toast(`"${t?.title ?? 'Task'}" planned for tomorrow`, async () => {
            await sb.from('tasks').update({ snoozed_until: prev }).eq('id', taskId);
            if (t) t.snoozed_until = prev;
            render();
        });
        render();
    }

    const calTitle = (title, course) => (course ? `${title} · ${course}` : title);

    async function accept(blocks) {
        if (!blocks.length) return;
        const rows = blocks.map((b) => ({ task_id: b.task.id, day: dayKey(), starts_at: b.start.toISOString(), ends_at: b.end.toISOString(), state: 'accepted' }));
        const { data, error } = await sb.from('time_blocks').insert(rows).select('id, task_id, starts_at, ends_at, state, google_event_id');
        if (error) return showError(error);
        const titles = Object.fromEntries(blocks.map((b) => [b.task.id, b.task]));
        await sync(data.map((r) => ({ key: r.id, title: calTitle(titles[r.task_id].title, titles[r.task_id].courseName), start: r.starts_at, end: r.ends_at })));
        await reload();
    }

    async function moveBlock(id, newStart) {
        const b = st.blocks.find((x) => x.id === id);
        const len = Date.parse(b.ends_at) - Date.parse(b.starts_at);
        const upd = { starts_at: newStart.toISOString(), ends_at: new Date(+newStart + len).toISOString() };
        const { error } = await sb.from('time_blocks').update(upd).eq('id', id);
        if (error) return showError(error);
        await sync([{ key: id, title: calTitle(b.tasks?.title ?? 'Planner block', b.tasks?.courses?.name), start: upd.starts_at, end: upd.ends_at, eventId: b.google_event_id }]);
        await reload();
    }

    async function removeBlock(id) {
        const b = st.blocks.find((x) => x.id === id);
        if (b?.google_event_id) await sync([{ key: id, remove: true, eventId: b.google_event_id }]);
        const { error } = await sb.from('time_blocks').delete().eq('id', id);
        if (error) return showError(error);
        await reload();
    }

    // mirror to the Planner calendar; the app still works if Calendar isn't connected
    async function sync(blocks) {
        if (st.events === null) return;
        try {
            const results = await calendar.syncBlocks(blocks);
            if (!results) return;
            const failed = results.filter((r) => r.error);
            await Promise.all(results.filter((r) => r.eventId).map((r) =>
                sb.from('time_blocks').update({ google_event_id: r.eventId }).eq('id', r.key)));
            if (failed.length) toast(`Saved, but ${failed.length} block${failed.length === 1 ? '' : 's'} didn't reach Google Calendar.`);
        } catch (e) { toast('Saved, but Google Calendar sync failed: ' + e.message); }
    }

    async function reload() {
        try { await load(); render(); onChange?.(); } catch (e) { showError(e); }
    }

    async function toggle() {
        open = !open;
        const btn = document.getElementById('todaybtn');
        if (btn) btn.textContent = open ? 'Hide plan' : 'Plan my day';
        if (!open) { root.innerHTML = ''; return; }
        root.innerHTML = '<p class="hint">Planning your day…</p>';
        await reload();
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    // open automatically before noon until the must-dos are set for today
    async function autoOpen() {
        if (open || new Date().getHours() >= 12) return;
        const { data } = await sb.from('daily_plans').select('day').eq('day', dayKey()).maybeSingle();
        if (!data) await toggle();
    }

    return { toggle, autoOpen, refresh: () => (open ? reload() : null) };
}