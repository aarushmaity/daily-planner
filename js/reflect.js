// Reflect (doc Q, approved mockups 2026-12-14).
// Daily, about 2 minutes: the same three prompts as before, with today's numbers as chips, lined answer boxes,
// "Save to stamp book", and three side cards: the live stamp book preview, whether this morning's plan
// happened, and this week's objectives. Saving the same day again edits that day's entry.
// Sundays (or "Weekly check-in" any day): the weekly check-in, about 15 minutes, six steps:
// today's prompts, look back, goals, last week's objectives, sweep, next week.
// No-shame rules (reports D, E): neutral words, no red, no streaks, "not this week" instead of "failed".

import { plannerDay as todayKey, plannerDate } from './day.js';
import { subjectOf, colorsOf, dot, SUBJECT_ORDER, SUBJECTS } from './subjects.js';
import { mondayOf, addDays } from './goals.js';

const PROMPTS = [
    ['went_well', 'What got done or went well?', '', 'GOOD'],
    ['got_in_way', 'What got in the way?', 'where time leaked', 'IN THE WAY'],
    ['tomorrow_first', 'First thing tomorrow', 'when, where, what', 'FIRST'],
];
const STEPS = [
    ['prompts', "Today's 3 prompts", 'the usual daily reflection'],
    ['look', 'Look back', 'time, accuracy, days, stamps'],
    ['goals', 'Goals', 'bars, edit or end'],
    ['last', "Last week's objectives", 'done or not, no penalty'],
    ['sweep', 'Sweep', 'do · schedule · drop'],
    ['next', 'Next week', '1–3 objectives + one if-then'],
];
const hm = (m) => `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, '0')}m`;
const dayLabel = (key) => new Date(`${key}T12:00`).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
const timeOf = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export function createReflect({ sb, esc, toast, showError, onClose, goals, calendar, onChange }) {
    const root = document.getElementById('reflect');
    let open = false, weekly = false, step = 0;
    let st = null;            // everything loaded for one render
    let draft = {};           // answers being typed, kept across check-in steps
    let next = [{}, {}, {}], ifThen = '', lastDone = {};
    const swept = new Set();   // slipped tasks already handled in this check-in
    const hasAnswers = (r) => !!(r && (r.went_well || r.got_in_way || r.tomorrow_first));

    // ---------- data ----------
    async function loadDay() {
        const day = todayKey(), start = plannerDate(); start.setHours(4, 0, 0, 0);
        const yday = addDays(day, -1);
        const [sess, done, row, yrow, plan, blocks] = await Promise.all([
            sb.from('focus_sessions').select('started_at, actual_min, task_id').not('ended_at', 'is', null).gte('started_at', start.toISOString()),
            sb.from('tasks').select('id').eq('status', 'done').gte('completed_at', start.toISOString()),
            sb.from('daily_reflections').select('*').eq('day', day).maybeSingle(),
            sb.from('daily_reflections').select('tomorrow_first').eq('day', yday).maybeSingle(),
            sb.from('daily_plans').select('must_do_ids').eq('day', day).maybeSingle(),
            sb.from('time_blocks').select('task_id, starts_at').gte('starts_at', start.toISOString()).lt('starts_at', new Date(start.getTime() + 86400000).toISOString()),
        ]);
        const err = [sess, done, row, yrow, plan, blocks].find((r) => r.error)?.error;
        if (err) throw err;
        const doneIds = new Set(done.data.map((t) => t.id));
        const planned = new Set([...(blocks.data || []).map((b) => b.task_id), ...(plan.data?.must_do_ids || [])]);
        const musts = plan.data?.must_do_ids || [];
        // the first focus session of the morning, for "This morning's plan"
        const noon = plannerDate(); noon.setHours(12, 0, 0, 0);
        const morning = sess.data.filter((s) => Date.parse(s.started_at) < noon.getTime()).sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at))[0];
        return {
            day, row: row.data, plan: yrow.data?.tomorrow_first || null, morning,
            mins: Math.round(sess.data.reduce((n, r) => n + (Number(r.actual_min) || 0), 0)), sessions: sess.data.length,
            stamped: doneIds.size, planned: planned.size, plannedDone: [...planned].filter((id) => doneIds.has(id)).length,
            musts: musts.length, mustsDone: musts.filter((id) => doneIds.has(id)).length,
        };
    }
    async function loadWeek() {
        const week = mondayOf(), start = new Date(`${week}T04:00`);
        const [sess, all, plans, late, wblocks] = await Promise.all([
            sb.from('focus_sessions').select('started_at, actual_min, gut_estimate_min, courses(name, aliases)').not('ended_at', 'is', null).gte('started_at', start.toISOString()),
            sb.from('focus_sessions').select('actual_min, gut_estimate_min, courses(name, aliases)').not('ended_at', 'is', null),
            sb.from('daily_plans').select('*').gte('day', week),
            sb.from('tasks').select('id, title, status, due_at, snoozed_until, courses(name, aliases)').not('status', 'in', '(done,dropped)').lt('due_at', plannerDate().toISOString()).order('due_at'),
            sb.from('time_blocks').select('starts_at').gte('starts_at', start.toISOString()),
        ]);
        const err = [sess, all, plans, late, wblocks].find((r) => r.error)?.error;
        if (err) throw err;
        const days = []; for (let k = week; k <= todayKey() && days.length < 7; k = addDays(k, 1)) days.push(k);
        const musts = plans.data.flatMap((p) => p.must_do_ids || []);
        let mustsDone = 0;
        if (musts.length) { const { data } = await sb.from('tasks').select('id').in('id', musts).eq('status', 'done'); mustsDone = data?.length || 0; }
        const per = {};
        for (const r of sess.data) { const k = subjectOf(r.courses); if (k) (per[k] ||= { mins: 0, logs: [] }).mins += Number(r.actual_min) || 0; }
        for (const r of all.data) { const k = subjectOf(r.courses); if (k && r.gut_estimate_min > 0 && r.actual_min > 0) (per[k] ||= { mins: 0, logs: [] }).logs.push(Math.log(r.actual_min / r.gut_estimate_min)); }
        const ratios = SUBJECT_ORDER.filter((k) => per[k]?.logs.length).map((k) => ({ k, r: Math.exp(per[k].logs.reduce((a, b) => a + b, 0) / per[k].logs.length), n: per[k].logs.length }));
        const far = ratios.sort((a, b) => Math.abs(Math.log(b.r)) - Math.abs(Math.log(a.r)))[0];
        let events = null;
        try { events = await calendar?.fetchRange(new Date(`${addDays(week, 7)}T00:00`), new Date(`${addDays(week, 14)}T00:00`)); } catch { events = null; }
        return {
            week, mins: Math.round(sess.data.reduce((n, r) => n + (Number(r.actual_min) || 0), 0)),
            // a day with a plan: must-dos picked or blocks laid out (the same rule as Stats)
            days: days.length, planned: days.filter((d) => wblocks.data.some((b) => todayKey(new Date(b.starts_at)) === d) || plans.data.some((p) => p.day === d && (p.must_do_ids || []).length)).length,
            musts: musts.length, mustsDone, stamps: plans.data.filter((p) => p.completed_at && days.includes(p.day)).length,
            per, far, late: (late.data || []).filter((t) => !swept.has(t.id)),
            events: (events || []).filter((e) => !e.free),
        };
    }

    // ---------- daily pieces ----------
    const chips = (s) => `<div class="rf-chips">
        <span class="pill"><b>${hm(s.mins)}</b> focused in ${s.sessions} session${s.sessions === 1 ? '' : 's'}</span>
        <span class="pill">${s.planned ? `<b>${s.plannedDone} of ${s.planned}</b> planned tasks stamped` : `<b>${s.stamped}</b> task${s.stamped === 1 ? '' : 's'} stamped`}</span>
        ${s.musts ? `<span class="pill"><b>${s.mustsDone} of ${s.musts}</b> must-dos</span>` : ''}</div>`;
    const val = (k) => draft[k] ?? st.day.row?.[k] ?? '';
    const promptsHtml = () => PROMPTS.map(([k, label, hint], i) => `<div class="rf-prompt"><label for="r-${k}">${label}${hint ? ` <span class="rf-hint">${hint}</span>` : ''}</label>
        <textarea id="r-${k}" class="lined" rows="2" data-k="${k}" data-i="${i}">${esc(val(k))}</textarea></div>`).join('');
    function previewHtml() {
        const d = new Date(`${st.day.day}T12:00`);
        const lbl = `${d.toLocaleDateString([], { weekday: 'short' }).toUpperCase()} ${d.getDate()}`;
        return `<div class="rf-preview"><h3>In your stamp book <span>notes · week of ${dayLabel(mondayOf()).replace(/^\w+, /, '')}</span></h3>
          <div class="pvday"><i></i>${lbl}</div>
          ${PROMPTS.map(([k, , , tag]) => `<div class="pv"><b>${tag}</b><span data-pv="${k}">${esc(String(val(k)).split('\n')[0]) || '<em>…</em>'}</span></div>`).join('')}</div>
          <div class="note">One line per answer in the book; longer ones fold into a slip you can open there.</div>`;
    }
    function planCardHtml() {
        const s = st.day, kept = draft.plan_kept !== undefined ? draft.plan_kept : s.row?.plan_kept;
        if (!s.plan) return `<div class="mini-card"><h3>This morning's plan <span>from last night</span></h3><p class="hint">Last night's "First thing tomorrow" was empty, so there's nothing to check.</p></div>`;
        const happened = kept ?? !!s.morning;
        const status = happened ? `<span class="status done">✓ done${kept == null && s.morning ? ` · focus session at ${timeOf(s.morning.started_at)}` : ''}</span>` : '<span class="status">didn\'t happen</span>';
        const canTick = goals && !goals.missing;
        return `<div class="mini-card"><h3>This morning's plan <span>from last night</span></h3>
          <div class="plan-quote">${esc(s.plan)}</div>${status}
          ${canTick ? `<div class="rf-tick"><span>${kept == null ? 'Guessed from your focus sessions.' : 'Set by you.'}</span>
            <button type="button" class="linkbtn" data-kept="${happened ? 'no' : 'yes'}">${happened ? "It didn't happen" : 'It happened'}</button></div>` : ''}</div>`;
    }
    function objectivesCardHtml() {
        const list = goals && !goals.missing ? goals.weekObjectives() : [];
        return `<div class="mini-card"><h3>This week's objectives <span>${list.length ? `set for the week of ${dayLabel(mondayOf()).replace(/^\w+, /, '')}` : ''}</span></h3>
          ${list.length ? list.map((o) => { const g = goals.byId(o.goal_id); return `<label class="ob${o.done ? ' done' : ''}"><input type="checkbox" data-wobj="${o.id}"${o.done ? ' checked' : ''}><span class="bx" aria-hidden="true"></span><span class="t">${esc(o.title)}</span>${g ? dot(goals.subjOf(g), 20) : '<span class="nogoal"></span>'}</label>`; }).join('')
            : `<p class="hint">${goals?.missing ? 'Objectives need one database update (migration 011).' : 'None yet. You set 1–3 in the Sunday check-in.'}</p>`}</div>`;
    }

    // ---------- render ----------
    async function render() {
        try {
            st = { day: await loadDay(), week: weekly ? await loadWeek() : null };
            if (weekly && st.week && !Object.keys(lastDone).length) for (const o of goals?.weekObjectives() || []) lastDone[o.id] = o.done;
            if (weekly && next.every((x) => !x.title)) {
                const ex = goals?.weekObjectives(addDays(mondayOf(), 7)) || [];
                if (ex.length) next = [0, 1, 2].map((i) => ({ title: ex[i]?.title || '', goal_id: ex[i]?.goal_id || null }));
            }
        } catch (e) { showError(e); return; }
        if (!open) return;   // closed while loading (e.g. a goal change landed just after Finish)
        const d = plannerDate();
        const sub = weekly ? `${d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })} · weekly check-in · about 15 minutes`
            : `${d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })} · daily, about 2 minutes`;
        const head = `<div class="st-top"><div><h1 class="pg-h">Reflect</h1><div class="pg-sub">${sub}</div></div>
            <div class="rf-links">${weekly ? '<button type="button" class="linkbtn" id="r-daily">Just today\'s reflection</button>' : '<button type="button" class="linkbtn" id="r-weekly">Weekly check-in</button>'}
            <button type="button" class="linkbtn" id="r-csv">Download reflections (CSV)</button></div></div>`;
        root.innerHTML = head + (weekly ? weeklyHtml() : dailyHtml());
        wire();
    }
    function dailyHtml() {
        return `<div class="rf-cols">
          <form class="card rf-form" id="rform">${chips(st.day)}${promptsHtml()}
            <div class="rf-btns"><button type="button" class="btn" id="r-close">Close</button><button class="btn primary">${hasAnswers(st.day.row) ? 'Update stamp book' : 'Save to stamp book'}</button></div></form>
          <div class="rf-side">${previewHtml()}${planCardHtml()}${objectivesCardHtml()}</div></div>`;
    }

    function weeklyHtml() {
        const list = STEPS.map(([k, t, m], i) => `<button type="button" class="ck-step${i === step ? ' now' : i < step ? ' done' : ''}" data-step="${i}">
            <span class="num">${i < step ? '✓' : i + 1}</span><span class="t">${t}<span class="m">${m}</span></span></button>`).join('');
        return `<div class="ck"><div class="ck-steps" role="list">${list}</div><div class="card ck-body">${stepHtml()}
            <div class="rf-btns">${step ? `<button type="button" class="btn" id="ck-back">← ${STEPS[step - 1][1]}</button>` : '<span></span>'}
              ${step < STEPS.length - 1 ? `<button type="button" class="btn primary" id="ck-next">${STEPS[step + 1][1]} →</button>` : '<button type="button" class="btn primary" id="ck-finish">Finish check-in</button>'}</div></div></div>`;
    }
    function stepHtml() {
        const w = st.week, k = STEPS[step][0];
        if (k === 'prompts') return `<div class="label">Today's 3 prompts</div>${chips(st.day)}${promptsHtml()}`;
        if (k === 'look') {
            const subs = SUBJECT_ORDER.filter((s) => w.per[s]?.mins);
            return `<div class="label">Look back · week of ${dayLabel(w.week).replace(/^\w+, /, '')}</div>
              <div class="lookback"><div class="lb"><div class="n">${hm(w.mins)}</div><div class="l">focused</div></div>
                <div class="lb"><div class="n">${w.planned} of ${w.days}</div><div class="l">days planned</div></div>
                <div class="lb"><div class="n">${w.musts ? `${w.mustsDone} of ${w.musts}` : '–'}</div><div class="l">must-dos</div></div>
                <div class="lb"><div class="n">${w.stamps}</div><div class="l">day stamps</div></div></div>
              ${subs.length ? `<div class="ck-subs">${subs.map((s) => `<div class="ck-sub">${dot(s, 22)}<span>${SUBJECTS[s].name}</span><b>${hm(w.per[s].mins)}</b></div>`).join('')}</div>` : '<p class="hint">No focus sessions this week.</p>'}
              ${w.far ? `<p class="note">${SUBJECTS[w.far.k].name} takes about ${w.far.r.toFixed(1)}× your guess${w.far.n < 5 ? ' (few sessions, a rough read)' : ''}, so new ${SUBJECTS[w.far.k].name} tasks start from that.</p>` : ''}`;
        }
        if (k === 'goals') {
            if (!goals || goals.missing) return '<div class="label">Goals</div><p class="hint">Goals need one database update (migration 011).</p>';
            return `<div class="label">Goals</div><div class="goals">${goals.active().map((g) => goals.goalCardHtml(g)).join('')}
              <button type="button" class="addgoal" id="ck-newgoal">+ New goal <span>pick a subject, then milestones or linked tasks</span></button></div>
              <p class="note">Edit a goal to tick milestones, change it, or end it. Ended goals are kept, not deleted.</p>`;
        }
        if (k === 'last') {
            const list = goals && !goals.missing ? goals.weekObjectives() : [];
            return `<div class="label">This week's objectives</div>${list.length ? `<div class="lastwk">${list.map((o) => { const g = goals.byId(o.goal_id); return `<div class="lw">${g ? dot(goals.subjOf(g), 24) : '<span class="nogoal"></span>'}<span class="t">${esc(o.title)}</span>
                <span class="seg2" role="radiogroup" aria-label="${esc(o.title)}"><button type="button" role="radio" aria-checked="${o.done === true}" data-lw="${o.id}" data-v="1">done</button><button type="button" role="radio" aria-checked="${o.done === false}" data-lw="${o.id}" data-v="0">not this week</button></span></div>`; }).join('')}</div>
                <p class="note">No penalty either way. It only shapes what you pick next.</p>` : '<p class="hint">No objectives were set for this week. Set some in the last step.</p>'}`;
        }
        if (k === 'sweep') {
            const late = w.late;
            return `<div class="label">Sweep · slipped tasks</div>${late.length ? late.map((t) => `<div class="sw" data-sw="${t.id}">${dot(subjectOf(t.courses), 22)}<span class="t">${esc(t.title)}<span class="m">was due ${dayLabel(todayKey(new Date(t.due_at)))}</span></span>
                <input type="date" aria-label="Day for ${esc(t.title)}" value="${addDays(todayKey(), 1)}">
                <button type="button" class="mini" data-swa="do">Do that day</button><button type="button" class="mini" data-swa="due">New due date</button><button type="button" class="mini" data-swa="drop">Drop</button></div>`).join('')
                : '<p class="hint">Nothing slipped. Nice and clear.</p>'}
              <p class="note">Do: plans it for that day. New due date: moves the deadline. Drop: takes it off your list (undo in the toast).</p>`;
        }
        // next week
        const nw = addDays(w.week, 7), end = addDays(nw, 6);
        const evs = w.events.filter((e) => !e.allDay).slice(0, 6).map((e) => `${esc(e.title)} ${new Date(e.start).toLocaleDateString([], { weekday: 'short' })}`).join(', ');
        const gopts = (sel) => `<option value="">no goal</option>${(goals?.active() || []).map((g) => `<option value="${g.id}"${g.id === sel ? ' selected' : ''}>${esc(g.title)}</option>`).join('')}`;
        return `<div class="label">Next week · ${dayLabel(nw).replace(/^\w+, /, '')} – ${dayLabel(end).replace(/^\w+, /, '')}${evs ? ` <span class="evs">(${evs})</span>` : ''}</div>
          ${goals?.missing ? '<p class="hint">Objectives need one database update (migration 011).</p>' : next.map((o, i) => `<div class="obj cki"><span class="n">${i + 1}</span>
            <input type="text" data-obj="${i}" value="${esc(o.title || '')}" placeholder="${['e.g. Calc final: 3 review sessions', 'optional', 'optional'][i]}" aria-label="Objective ${i + 1}">
            <select data-objg="${i}" aria-label="Goal for objective ${i + 1}">${gopts(o.goal_id)}</select></div>`).join('')}
          <div class="ifthen cki"><label for="ck-if"><b>If-then for the biggest risk</b> <span class="rf-hint">optional</span></label>
            <textarea id="ck-if" rows="2" placeholder="If I haven't started … by …, then I'll …">${esc(ifThen)}</textarea></div>
          <p class="note">Objectives show at the top of Today's plan all week. Next Sunday you tick each as done or not.</p>`;
    }

    // ---------- wiring ----------
    function keepDraft() { root.querySelectorAll('textarea[data-k]').forEach((t) => { draft[t.dataset.k] = t.value; }); }
    function keepNext() {
        root.querySelectorAll('[data-obj]').forEach((el) => { next[+el.dataset.obj].title = el.value; });
        root.querySelectorAll('[data-objg]').forEach((el) => { next[+el.dataset.objg].goal_id = el.value || null; });
        const f = root.querySelector('#ck-if'); if (f) ifThen = f.value;
    }
    async function saveDay() {
        keepDraft();
        const values = Object.fromEntries(PROMPTS.map(([k]) => [k, (draft[k] ?? st.day.row?.[k] ?? '').trim() || null]));
        const extra = draft.plan_kept !== undefined ? { plan_kept: draft.plan_kept } : {};
        if (!Object.values(values).some(Boolean) && !hasAnswers(st.day.row) && !('plan_kept' in extra)) return 'empty';   // nothing typed: nothing to save
        const { error } = await sb.from('daily_reflections').upsert({ day: st.day.day, ...values, ...extra, focused_min: st.day.mins, tasks_done: st.day.stamped }, { onConflict: 'user_id,day' });
        if (error) { showError(error); return false; }
        return true;
    }
    function wire() {
        root.querySelector('#r-csv').onclick = downloadCSV;
        root.querySelector('#r-weekly')?.addEventListener('click', () => { keepDraft(); weekly = true; step = 0; render(); });
        root.querySelector('#r-daily')?.addEventListener('click', () => { keepDraft(); weekly = false; render(); });
        root.querySelector('#r-close')?.addEventListener('click', () => close());
        root.querySelectorAll('textarea[data-k]').forEach((t) => t.addEventListener('input', () => {
            draft[t.dataset.k] = t.value;
            const pv = root.querySelector(`[data-pv="${t.dataset.k}"]`); if (pv) pv.textContent = t.value.split('\n')[0] || '…';
        }));
        root.querySelectorAll('[data-wobj]').forEach((cb) => (cb.onchange = async () => { await goals.tickObjective(cb.dataset.wobj, cb.checked); cb.closest('.ob')?.classList.toggle('done', cb.checked); }));
        // the manual "it happened / it didn't" is saved with the entry, not on its own
        root.querySelector('[data-kept]')?.addEventListener('click', () => {
            keepDraft(); draft.plan_kept = root.querySelector('[data-kept]').dataset.kept === 'yes';
            render();
        });
        root.querySelector('#rform')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const ok = await saveDay();
            if (ok === 'empty') { toast('Nothing to save yet. Write a line or two first.'); return; }
            if (ok) { toast(hasAnswers(st.day.row) ? 'Stamp book entry updated' : 'Saved to your stamp book'); draft = {}; onChange?.(); close(); }
        });
        // check-in
        const go = async (i) => { keepDraft(); keepNext(); if (step === 0 && i > 0 && (await saveDay()) === false) return; step = i; await render(); root.querySelector('.ck-body')?.scrollIntoView?.({ block: 'nearest' }); };
        root.querySelectorAll('[data-step]').forEach((b) => (b.onclick = () => go(+b.dataset.step)));
        root.querySelector('#ck-next')?.addEventListener('click', () => go(step + 1));
        root.querySelector('#ck-back')?.addEventListener('click', () => go(step - 1));
        root.querySelectorAll('#ck-newgoal').forEach((b) => (b.onclick = () => goals.openEditor()));
        root.querySelectorAll('.ck-body [data-gedit]').forEach((b) => (b.onclick = () => goals.openEditor(goals.byId(b.dataset.gedit))));
        root.querySelectorAll('[data-lw]').forEach((b) => (b.onclick = async () => { await goals.tickObjective(b.dataset.lw, b.dataset.v === '1'); render(); }));
        root.querySelectorAll('[data-sw] [data-swa]').forEach((b) => (b.onclick = () => sweep(b.closest('[data-sw]'), b.dataset.swa)));
        root.querySelector('#ck-finish')?.addEventListener('click', finish);
    }
    async function sweep(row, action) {
        const id = row.dataset.sw, day = row.querySelector('input[type=date]').value;
        const t = st.week.late.find((x) => x.id === id);
        if ((action === 'do' || action === 'due') && !day) return toast('Pick a day first');
        const upd = action === 'do' ? { snoozed_until: day } : action === 'due' ? { due_at: new Date(`${day}T23:59`).toISOString() } : { status: 'dropped' };
        const { error } = await sb.from('tasks').update(upd).eq('id', id);
        if (error) return showError(error);
        const was = t.status || 'ready';
        toast(action === 'drop' ? `Dropped "${t.title}"` : action === 'do' ? `"${t.title}" planned for ${dayLabel(day)}` : `"${t.title}" now due ${dayLabel(day)}`,
            action === 'drop' ? async () => { await sb.from('tasks').update({ status: was }).eq('id', id); swept.delete(id); onChange?.(); render(); } : null);
        swept.add(id);
        // "do that day" keeps it past due; it leaves the sweep list either way
        st.week.late = st.week.late.filter((x) => x.id !== id);
        row.remove();
        onChange?.();
    }
    async function finish() {
        keepNext();
        if ((await saveDay()) === false) return;
        const nw = addDays(mondayOf(), 7);
        if (goals && !goals.missing) {
            await goals.setObjectives(nw, next);
            const { error } = await sb.from('weekly_reviews').upsert({ week_start: nw, if_then: ifThen.trim() || null, finished_at: new Date().toISOString() }, { onConflict: 'user_id,week_start' });
            if (error) return showError(error);
        }
        toast('Check-in done. See you next Sunday.');
        draft = {}; next = [{}, {}, {}]; ifThen = ''; lastDone = {}; swept.clear(); step = 0; weekly = false;
        onChange?.();
        close();
    }

    async function downloadCSV() {
        const { data, error } = await sb.from('daily_reflections').select('*').order('day');
        if (error) return showError(error);
        const cols = ['day', 'focused_min', 'tasks_done', ...PROMPTS.map(([k]) => k)];
        const q = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
        const csv = [cols.join(','), ...data.map((r) => cols.map((c) => q(r[c])).join(','))].join('\n');
        const a = Object.assign(document.createElement('a'), {
            href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: `reflections-${todayKey()}.csv`,
        });
        a.click(); URL.revokeObjectURL(a.href);
    }

    function close() { open = false; root.innerHTML = ''; onClose?.(); }

    async function toggle() {
        if (open) { close(); return; }
        open = true;
        weekly = plannerDate().getDay() === 0 || /[?&]checkin\b/.test(location.search);   // Sundays open in check-in mode
        step = 0;
        await render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    goals?.onChange(() => { if (open) { keepDraft(); keepNext(); render(); } });

    return { toggle };
}
