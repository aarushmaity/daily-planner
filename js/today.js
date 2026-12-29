// Today (doc O, the approved morning-flow landing): Today's plan on the left (must-dos, then today's accepted
// blocks and calendar events in time order, with a "now" marker), and on the right quick-add, subject chips,
// Coming up and the stamp book card.
// Click a block to select it: Done presses the stamp on (it stays where it is), Edit opens the task in place,
// Start opens the timer. Click a stamped block for Unstamp.
//
// A block is stamped by setting time_blocks.state = 'done' (migration 008). Until that migration has run, stamps
// are remembered on this device only, so nothing breaks.

import { needMinutes, personalRatio } from './scheduler.js';
import { subjectOf, dot, stamp, tintVars, colorsOf, SUBJECTS, SUBJECT_ORDER } from './subjects.js';

import { plannerDay as dayKey, plannerDate, takenOffToday, noteTakenOff } from './day.js';
const hm = (d) => new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/i, '');
const mins = (m) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}m` : ''}` : `${m}m`);
const LOCAL_KEY = () => `planner.doneBlocks.${dayKey()}`;
const localDone = () => { try { return new Set(JSON.parse(localStorage.getItem(LOCAL_KEY()) || '[]')); } catch { return new Set(); } };
const saveLocalDone = (set) => { try { localStorage.setItem(LOCAL_KEY(), JSON.stringify([...set])); } catch { /* private mode */ } };

export function greeting(now = new Date()) {
    const h = now.getHours();
    return h >= 5 && h < 15 ? 'good morning' : h >= 15 && h < 20 ? 'good afternoon' : 'good evening';
}

export function createToday({ sb, esc, toast, showError, calendar, fmtDue, editor, getCourses, onStart, onChange, onEditTask, dayModes }) {
    const planBox = () => document.getElementById('t-rows');
    let st = null;
    let askFinish = null, selected = null;        // block id
    let editingTask = null;     // task id open in the editor (from a block)
    let filter = null;          // subject key from the chips
    let migrated = true;        // false once we learn time_blocks can't store 'done' yet

    async function load() {
        const today = dayKey();
        const since = new Date(); since.setDate(since.getDate() - 70);
        const [blocksR, planR, openR, sessR, doneR, events] = await Promise.all([
            sb.from('time_blocks').select('id, task_id, starts_at, ends_at, state, tasks(id, title, status, importance, due_at, estimate_min, remaining_min, estimate_source, type, units, course_id, snoozed_until, courses(name, aliases))')
                .eq('day', today).neq('state', 'skipped').order('starts_at'),
            sb.from('daily_plans').select('must_do_ids').eq('day', today).maybeSingle(),
            sb.from('tasks').select('id, title, status, importance, due_at, estimate_min, snoozed_until, course_id, courses(name, aliases)').not('status', 'in', '(done,dropped)'),
            sb.from('focus_sessions').select('outcome, gut_estimate_min, actual_min').not('ended_at', 'is', null),
            sb.from('tasks').select('completed_at').eq('status', 'done').gte('completed_at', since.toISOString()),
            calendar.fetchToday().catch(() => undefined),
        ]);
        for (const r of [blocksR, planR, openR, sessR, doneR]) if (r.error) throw r.error;
        const local = localDone();
        st = {
            blocks: blocksR.data.map((b) => ({ ...b, done: b.state === 'done' || local.has(b.id) })),
            mustIds: planR.data?.must_do_ids || [],
            open: openR.data,
            ratio: personalRatio(sessR.data).ratio,
            stampedDays: new Set(doneR.data.map((r) => dayKey(new Date(r.completed_at)))).size,
            events: Array.isArray(events) ? events : [],
        };
    }

    async function refresh() {
        try { await load(); render(); } catch (e) { showError(e); }
    }

    // parts: "part 1 of 2" when a task has several blocks today
    function partsOf(b) {
        const same = st.blocks.filter((x) => x.task_id === b.task_id);
        return same.length > 1 ? ` (${same.indexOf(b) + 1} of ${same.length})` : '';
    }

    function render() {
        if (!st) return;
        const now = new Date();
        const len = (b) => Math.round((Date.parse(b.ends_at) - Date.parse(b.starts_at)) / 60000);
        const planned = st.blocks.reduce((n, b) => n + len(b), 0);
        const stamped = st.blocks.filter((b) => b.done).reduce((n, b) => n + len(b), 0);

        // header line under the greeting
        const sub = document.getElementById('t-sub');
        const mode = dayModes?.get(dayKey()) || { kind: 'normal' };
        if (sub) sub.textContent = `${plannerDate().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })} · ${mode.kind === 'rest' && !planned ? 'rest day'
            : planned ? `${mins(planned)} planned${mode.kind === 'busy' ? ` of ${mins(mode.minutes || 0)}` : ''}` : mode.kind === 'busy' ? `busy day · ${mins(mode.minutes || 0)}` : 'nothing planned yet'}`;

        // progress
        document.getElementById('t-prog').innerHTML = planned
            ? `<div class="bar"><div style="width:${Math.round((stamped / planned) * 100)}%"></div></div><span>${mins(stamped)} of ${mins(planned)}</span>` : '';

        // must-dos
        const byId = Object.fromEntries(st.open.map((t) => [t.id, t]));
        st.blocks.forEach((b) => { if (b.tasks) byId[b.task_id] = byId[b.task_id] || b.tasks; });
        const musts = st.mustIds.map((id) => byId[id]).filter(Boolean);
        document.getElementById('t-musts').innerHTML = musts.length
            ? `<span class="lbl">Must-dos</span>${musts.map((t) => { const k = subjectOf(t.courses); return `<span class="mchip${t.status === 'done' ? ' done' : ''}" style="background:${colorsOf(k).tint}">${dot(k, 22)}${esc(t.title)}</span>`; }).join('')}` : '';

        // rows: blocks + timed calendar events, in time order
        const rows = [
            ...st.blocks.map((b) => ({ kind: 'b', b, s: Date.parse(b.starts_at), e: Date.parse(b.ends_at) })),
            ...st.events.filter((e) => !e.allDay).map((e) => ({ kind: 'e', ev: e, s: Date.parse(e.start), e: Date.parse(e.end) })),
        ].sort((p, q) => p.s - q.s);
        const allDay = st.events.filter((e) => e.allDay);
        const box = planBox();
        if (mode.kind === 'rest' && !st.blocks.length) {
            // a rest day (doc U): nothing to plan, just what's on the calendar
            const evs = rows.filter((r) => r.kind === 'e');
            box.innerHTML = `<div class="restday"><span class="moon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg></span>
                <p class="empty-h">Rest day</p><p class="hint">Nothing's planned today. Anything due soon was planned for the days before.</p>
                ${evs.length ? `<div class="rd-evs">${evs.map((r) => `<div class="tev"><span class="tm">${hm(r.ev.start)}</span>${esc(r.ev.title)}</div>`).join('')}</div>` : ''}
                <button type="button" class="linkbtn" data-unrest>Plan something anyway</button></div>`;
            box.querySelector('[data-unrest]').onclick = async () => { await dayModes.setDay(dayKey(), 'normal'); toast('Today is a normal day again'); render(); };
        } else if (!rows.length) {
            box.innerHTML = `<div class="empty"><p class="empty-h">Nothing planned yet</p>
                <p class="hint">Lay out your afternoon and the blocks land here.</p>
                <button type="button" class="btn primary" data-plan>Plan my day</button></div>`;
        } else {
            box.innerHTML = (allDay.length ? `<div class="allday">${allDay.map((e) => `<span>${esc(e.title)}</span>`).join('')}</div>` : '') +
                rows.map((r) => {
                    const isNow = now >= r.s && now < r.e;
                    const time = `<span class="trtime">${isNow ? '<i class="nowdot"></i>' : ''}${hm(r.s)}</span>`;
                    if (r.kind === 'e') {
                        return `<div class="tline">${time}<div class="tev${r.ev.free ? ' free' : ''}">${esc(r.ev.title)} · ${r.ev.free ? 'marked free' : 'from your calendar'}</div></div>`;
                    }
                    const b = r.b, t = b.tasks || { title: '(deleted task)' }, k = subjectOf(t.courses);
                    if (editingTask && t.id === editingTask) return `<div class="tline">${time}<div class="t-edit" data-editing="${t.id}">${editor.html(t)}</div></div>`;
                    const sel = selected === b.id;
                    const meta = [st.mustIds.includes(b.task_id) && 'must', `${len(b)}m`, t.due_at && `due ${fmtDue(t.due_at)}`].filter(Boolean).join(' · ');
                    const left = isNow ? Math.max(0, Math.round((r.e - now) / 60000)) : 0;
                    const acts = askFinish === b.id
                        ? `<span class="row-acts ask"><span class="askq">Finished?</span><button type="button" class="btn sm primary" data-fin="yes">Yes</button><button type="button" class="btn sm" data-fin="more">More left</button></span>`
                        : !sel ? '' : b.done
                        ? `<span class="row-acts"><button type="button" class="btn sm" data-unstamp="${b.id}">Unstamp</button><button type="button" class="btn sm" data-edit="${b.id}">Edit</button></span>`
                        : `<span class="row-acts"><button type="button" class="btn sm" data-start="${b.id}">▶ Start</button><button type="button" class="btn sm" data-edit="${b.id}">Edit</button><button type="button" class="btn sm primary" data-done="${b.id}">Done</button></span>`;
                    return `<div class="tline${isNow ? ' now' : ''}">${time}
                        <div class="trow${sel ? ' sel' : ''}${b.done ? ' done' : ''}" data-block="${b.id}" tabindex="0" style="${tintVars(k)}">
                          ${dot(k, 30)}<div class="tx"><div class="tt">${esc(t.title)}${partsOf(b)}</div><div class="ss">${esc(meta)}</div></div>
                          ${isNow && !b.done ? `<span class="nowpill">now · ${left}m left</span>` : ''}
                          ${b.done ? stamp(k, { size: 52 }) : ''}${acts}
                        </div></div>`;
                }).join('');
        }
        if (editingTask) {
            const holder = box.querySelector(`[data-editing="${editingTask}"]`);
            const t = st.blocks.find((b) => b.task_id === editingTask)?.tasks;
            if (holder && t) editor.wire(holder, t, () => { editingTask = null; render(); });
        }
        // keep the open editor (with its Save button) in view; otherwise the "now" row
        (box.querySelector('.t-edit') || box.querySelector('.tline.now'))?.scrollIntoView({ block: 'nearest' });

        renderRight();
    }

    function renderRight() {
        const today = dayKey();
        const inPlan = new Set(st.blocks.map((b) => b.task_id));
        const when = (t) => {
            if (t.snoozed_until && t.snoozed_until > today) return new Date(t.snoozed_until + 'T12:00').toLocaleDateString([], { weekday: 'short' });
            if (!t.due_at) return 'No date';
            const d = new Date(t.due_at), diff = Math.round((new Date(d.toDateString()) - plannerDate()) / 86400000);
            return diff < 0 ? 'Needs a date' : diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : diff < 7 ? d.toLocaleDateString([], { weekday: 'short' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
        };
        const sortKey = (t) => (t.snoozed_until && t.snoozed_until > today ? Date.parse(t.snoozed_until + 'T12:00') : t.due_at ? Date.parse(t.due_at) : Infinity);
        const up = st.open.filter((t) => !inPlan.has(t.id) && (!filter || subjectOf(t.courses) === filter))
            .sort((a, b) => sortKey(a) - sortKey(b)).slice(0, 6);
        document.getElementById('t-coming').innerHTML = up.length
            ? up.map((t) => `<div class="cu-row"><button type="button" class="cu" data-task="${t.id}">${dot(subjectOf(t.courses), 24)}<span class="cu-t">${esc(t.title)}</span><span class="d">${when(t)}</span></button>`
                + `<button type="button" class="cu-go" data-go="${t.id}" title="Start focus on this" aria-label="Start focus on ${esc(t.title)}"><span aria-hidden="true">▶</span></button></div>`).join('')
            : `<p class="hint">${filter ? 'Nothing coming up for this subject.' : 'All clear ahead.'}</p>`;

        // subject chips: click to filter; click while typing in quick-add to add its #tag
        const courses = getCourses();
        const have = new Set(courses.map((c) => subjectOf(c)).filter(Boolean));
        document.getElementById('t-chips').innerHTML = SUBJECT_ORDER.filter((k) => have.has(k)).map((k) =>
            `<button type="button" class="schip${filter === k ? ' on' : ''}" data-subj="${k}" aria-pressed="${filter === k}" title="Filter to ${SUBJECTS[k].name} · while typing, adds #${SUBJECTS[k].tag}">${dot(k, 22)}${SUBJECTS[k].name}</button>`).join('');

        document.getElementById('t-book').innerHTML = `<div class="bookstack">${['calc', 'chem', 'fin'].map((k) => `<span style="background:${colorsOf(k).dot}"></span>`).join('')}</div>
            <div><div class="bk-h">${st.stampedDays} day${st.stampedDays === 1 ? '' : 's'} stamped</div><div class="hint">Your stamp book is coming soon</div></div>`;
    }

    // ---------- stamping ----------
    async function setBlockDone(id, on) {
        const b = st.blocks.find((x) => x.id === id);
        if (!b) return;
        // the block itself
        let stored = false;
        if (migrated) {
            const { error } = await sb.from('time_blocks').update({ state: on ? 'done' : 'accepted' }).eq('id', id);
            if (!error) stored = true;
            else if (error.code === '23514' || /check/i.test(error.message)) migrated = false;   // migration 008 not run yet
            else return showError(error);
        }
        const local = localDone();
        if (on && !stored) local.add(id); else local.delete(id);
        saveLocalDone(local);
        b.done = on;

        // the task: done once no more work is left for it (its other blocks today are stamped too and
        // today's blocks cover what it needs); a multi-day task stays open (doc N, option A)
        const t = b.tasks;
        if (t) {
            const mine = st.blocks.filter((x) => x.task_id === b.task_id);
            const coveredToday = mine.reduce((n, x) => n + (Date.parse(x.ends_at) - Date.parse(x.starts_at)) / 60000, 0);
            const allStamped = mine.every((x) => x.done);
            // minutes focus already took off remaining_min are part of these blocks: don't count them twice
            const finished = allStamped && coveredToday - takenOffToday(t.id) + 5 >= needMinutes(t, st.ratio);
            // the last block is stamped but it looks like more is left: ask instead of guessing
            if (on && allStamped && !finished && t.status !== 'done') askFinish = b.id;
            if (on && finished && t.status !== 'done') {
                const { error } = await sb.from('tasks').update({ status: 'done', completed_at: new Date().toISOString() }).eq('id', t.id);
                if (error) return showError(error);
                t.status = 'done';
            } else if (!on && t.status === 'done') {
                const { error } = await sb.from('tasks').update({ status: 'ready', completed_at: null }).eq('id', t.id);
                if (error) return showError(error);
                t.status = 'ready';
            }
        }
        if (!on) selected = null;
        render();
        onChange?.();
    }

    // "Finished? / More left" after stamping a task's last block of the day
    async function answerFinish(done) {
        const b = st.blocks.find((x) => x.id === askFinish);
        askFinish = null;
        const t = b?.tasks;
        if (!t) return render();
        if (done) {
            const { error } = await sb.from('tasks').update({ status: 'done', completed_at: new Date().toISOString() }).eq('id', t.id);
            if (error) return showError(error);
            t.status = 'done';
        } else {
            // take today's stamped time off what's left, so the rest is suggested again
            const worked = st.blocks.filter((x) => x.task_id === t.id && x.done).reduce((n, x) => n + (Date.parse(x.ends_at) - Date.parse(x.starts_at)) / 60000, 0);
            const left = t.remaining_min ?? t.estimate_min;
            if (left) {
                const fresh = Math.max(0, worked - takenOffToday(t.id));
                const rest = Math.max(10, Math.round(left - fresh));
                const { error } = await sb.from('tasks').update({ remaining_min: rest }).eq('id', t.id);
                if (error) return showError(error);
                t.remaining_min = rest;
                noteTakenOff(t.id, fresh);
            }
            toast(`"${t.title}" stays open for another day`);
        }
        render();
        onChange?.();
    }

    // ---------- events ----------
    function wire() {
        const left = document.getElementById('t-plan');
        left.addEventListener('click', async (e) => {
            const btn = e.target.closest('button');
            if (btn?.dataset.fin) return answerFinish(btn.dataset.fin === 'yes');
            if (btn?.hasAttribute('data-plan')) return document.getElementById('todaybtn')?.click();
            if (btn?.dataset.done) return setBlockDone(btn.dataset.done, true);
            if (btn?.dataset.unstamp) return setBlockDone(btn.dataset.unstamp, false);
            if (btn?.dataset.edit) { editingTask = st.blocks.find((b) => b.id === btn.dataset.edit)?.task_id; selected = null; editor.reset(); return render(); }
            if (btn?.dataset.start) { const b = st.blocks.find((x) => x.id === btn.dataset.start); if (b?.tasks) { selected = null; render(); onStart(b.tasks); } return; }
            if (e.target.closest('.t-edit')) return;
            const row = e.target.closest('[data-block]');
            if (!row) return;
            askFinish = null;
            selected = selected === row.dataset.block ? null : row.dataset.block;
            render();
            planBox().querySelector(`[data-block="${row.dataset.block}"]`)?.focus();
        });
        left.addEventListener('keydown', (e) => {
            const row = e.target.closest('[data-block]');
            if (!row || e.target !== row) return;
            if (e.key === 'Enter') {
                e.preventDefault();
                if (selected === row.dataset.block) { editingTask = st.blocks.find((b) => b.id === selected)?.task_id; selected = null; editor.reset(); render(); }
                else { selected = row.dataset.block; render(); planBox().querySelector(`[data-block="${row.dataset.block}"]`)?.focus(); }
            }
            if (e.key === 'Escape' && selected) { selected = null; render(); }
        });
        document.getElementById('t-chips').addEventListener('click', (e) => {
            const c = e.target.closest('[data-subj]');
            if (!c) return;
            const qa = document.getElementById('qa');
            if (document.activeElement === qa || qa.value.trim()) {     // while typing: add the tag
                const tag = '#' + SUBJECTS[c.dataset.subj].tag;
                qa.value = qa.value.replace(/\s*#\S+/g, '').trimEnd() + ' ' + tag;
                qa.dispatchEvent(new Event('input'));
                qa.focus();
                return;
            }
            filter = filter === c.dataset.subj ? null : c.dataset.subj;
            renderRight();
            onFilter?.(filter);
        });
        // keep the quick-add focused when a chip is pressed while typing
        document.getElementById('t-chips').addEventListener('mousedown', (e) => { if (document.activeElement?.id === 'qa' && e.target.closest('[data-subj]')) e.preventDefault(); });
        document.getElementById('t-coming').addEventListener('click', (e) => {
            const go = e.target.closest('[data-go]');
            if (go) { const t = st.open.find((x) => x.id === go.dataset.go); if (t) onStart(t); return; }
            const c = e.target.closest('[data-task]');
            if (c) onEditTask?.(c.dataset.task);
        });
    }
    let onFilter = null;
    wire();

    // the "now" marker moves on its own
    setInterval(() => { if (st && document.visibilityState === 'visible' && !editingTask && !document.getElementById('app').hidden) render(); }, 60000);

    return { refresh, render, getState: () => st, setFilterListener: (fn) => { onFilter = fn; }, getFilter: () => filter, stopEditing: () => { editingTask = null; } };
}
