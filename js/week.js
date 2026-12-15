// The week page (doc O, prototyped 2026-12-14): one column per day, Mon–Sun, today a little wider.
// Drag a task to the day you plan to do it; its due date stays the same (the planned day is tasks.snoozed_until).
// Drag it back to its due day to clear the plan. "Needs a new date" holds past-due tasks (drag one onto a day to
// give it a new due date). Dropping onto "No date" takes a task off the week; a real due date is removed too,
// with Undo, so a deadline is never lost by accident.

import { subjectOf, dot, stamp, colorsOf, SUBJECTS, SUBJECT_ORDER } from './subjects.js';

const ymd = (d) => d.toLocaleDateString('en-CA');
const fromYmd = (s) => new Date(s + 'T12:00');
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const mondayOf = (d) => { const x = new Date(d); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const fm = (m) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ' ' + String(m % 60).padStart(2, '0') + 'm' : ''}` : `${m}m`);
const hm = (d) => new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export function createWeek({ sb, esc, toast, showError, calendar, editor, getCourses, addTask, onChange }) {
    const root = document.getElementById('week');
    let monday = mondayOf(new Date());
    let tasks = [], done = [], events = [], focusMins = {};
    let filter = new Set(SUBJECT_ORDER.concat(['none']));
    let editing = null, adding = null;
    let loaded = false;

    const todayYmd = () => ymd(new Date());
    const dueYmd = (t) => (t.due_at ? ymd(new Date(t.due_at)) : null);
    // where a task shows: its planned day if that's today or later, otherwise its due day
    const dayOf = (t) => (t.snoozed_until && t.snoozed_until >= todayYmd() ? t.snoozed_until : dueYmd(t));
    const isLate = (t) => !!t.due_at && dueYmd(t) < todayYmd() && !(t.snoozed_until && t.snoozed_until >= todayYmd());
    const keyOf = (t) => subjectOf(t.courses) || 'none';

    async function load() {
        const start = new Date(monday); start.setHours(0, 0, 0, 0);
        const end = addDays(start, 7);
        const [openR, doneR, sessR, ev] = await Promise.all([
            sb.from('tasks').select('id, title, status, importance, due_at, estimate_min, remaining_min, estimate_source, units, type, snoozed_until, course_id, completed_at, courses(name, aliases)').not('status', 'in', '(done,dropped)'),
            sb.from('tasks').select('id, title, status, importance, due_at, estimate_min, snoozed_until, course_id, completed_at, courses(name, aliases)').eq('status', 'done')
                .gte('completed_at', start.toISOString()).lt('completed_at', end.toISOString()),
            sb.from('focus_sessions').select('started_at, ended_at, paused_seconds').not('ended_at', 'is', null)
                .gte('started_at', start.toISOString()).lt('started_at', end.toISOString()),
            calendar.fetchRange(start, end).catch(() => null),
        ]);
        for (const r of [openR, doneR, sessR]) if (r.error) throw r.error;
        tasks = openR.data;
        done = doneR.data;
        events = Array.isArray(ev) ? ev : [];
        focusMins = {};
        for (const s of sessR.data) {
            const k = ymd(new Date(s.started_at));
            focusMins[k] = (focusMins[k] || 0) + Math.max(0, (Date.parse(s.ended_at) - Date.parse(s.started_at)) / 60000 - (s.paused_seconds || 0) / 60);
        }
        loaded = true;
    }

    // ---------- markup ----------
    function card(t, isDone = false) {
        const k = subjectOf(t.courses);
        if (editing === t.id) return `<div class="wk-ed" data-editing="${t.id}">${editor.html(t)}</div>`;
        let tag = '';
        const due = dueYmd(t), plan = t.snoozed_until;
        if (!isDone && plan && due && plan !== due && plan >= todayYmd()) {
            const dn = DAYS[(fromYmd(due).getDay() + 6) % 7];
            tag = plan > due ? `<span class="due late">due ${dn} · after it's due</span>` : `<span class="due">due ${dn}</span>`;
        }
        const meta = isDone ? 'stamped' : isLate(t) ? `was due ${fromYmd(due).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}` : t.estimate_min ? `~${fm(t.estimate_min)}` : '';
        return `<div class="wt${isDone ? ' done' : ''}" data-id="${t.id}" style="--tint:${colorsOf(k).tint}"${isDone ? '' : ' tabindex="0"'}>
          ${isDone ? stamp(k, { size: 28, label: '' }) : dot(k, 24)}
          <div class="tx"><span class="ti" title="${esc(t.title)}">${esc(t.title)}</span>
          <span class="me">${t.importance === 'must' && !isDone ? '<span class="must">must</span> ' : ''}${esc(meta)}</span>${tag}</div></div>`;
    }

    function render() {
        if (!loaded) return;
        const show = (t) => filter.has(keyOf(t));
        const week = DAYS.map((_, i) => ymd(addDays(monday, i)));
        const inWeek = (d) => d && d >= week[0] && d <= week[6];
        const vis = tasks.filter(show), visDone = done.filter(show);
        const dated = tasks.filter((t) => inWeek(dayOf(t)) && !isLate(t));
        const doneHere = done.filter((t) => inWeek(ymd(new Date(t.completed_at))));
        root.querySelector('#wk-title').textContent = `Week of ${monday.toLocaleDateString([], { month: 'short', day: 'numeric' })}`;
        root.querySelector('#wk-count').textContent = `${doneHere.length} of ${doneHere.length + dated.length} stamped this week`;
        root.querySelector('#wk-show').innerHTML = '<b>Show</b>' + SUBJECT_ORDER.filter((k) => getCourses().some((c) => subjectOf(c) === k)).map((k) =>
            `<button type="button" class="schip${filter.has(k) ? '' : ' off'}" data-chip="${k}" aria-pressed="${filter.has(k)}">${dot(k, 22)}${SUBJECTS[k].name}</button>`).join('') +
            (getCourses().some((c) => !subjectOf(c)) ? `<button type="button" class="schip${filter.has('none') ? '' : ' off'}" data-chip="none" aria-pressed="${filter.has('none')}">${dot(null, 22)}Other</button>` : '');
        root.querySelector('#wk-late').innerHTML = vis.filter(isLate).map((t) => card(t)).join('') || '<span class="hint">All caught up</span>';
        root.querySelector('#wk-none').innerHTML = vis.filter((t) => !t.due_at && !(t.snoozed_until && t.snoozed_until >= todayYmd())).map((t) => card(t)).join('') || '<span class="hint">Nothing undated</span>';
        const editDay = editing && tasks.find((t) => t.id === editing) ? dayOf(tasks.find((t) => t.id === editing)) : null;
        const grid = root.querySelector('#wk-days');
        grid.style.gridTemplateColumns = week.map((d) => (d === editDay ? 'minmax(0,1.9fr)' : d === todayYmd() ? 'minmax(0,1.35fr)' : 'minmax(0,1fr)')).join(' ');
        grid.innerHTML = week.map((d, i) => {
            const ts = vis.filter((t) => dayOf(t) === d && !isLate(t)).sort((a, b) => (b.importance === 'must') - (a.importance === 'must'));
            const ds = visDone.filter((t) => ymd(new Date(t.completed_at)) === d);
            const evs = events.filter((e) => (e.allDay ? String(e.start).slice(0, 10) === d : ymd(new Date(e.start)) === d));
            const left = ts.reduce((a, t) => a + (t.estimate_min || 0), 0);
            const isToday = d === todayYmd(), past = d < todayYmd();
            const allDone = (ds.length && !ts.length && past) || (isToday && ds.length && !ts.length);
            const foot = allDone ? `<span class="alldone">ALL DONE · ${fromYmd(d).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span>${focusMins[d] ? `<span class="ld">${fm(Math.round(focusMins[d]))} focused</span>` : ''}`
                : past ? (focusMins[d] ? `<span class="ld">${fm(Math.round(focusMins[d]))} focused</span>` : '')
                    : `<span class="ld">${left ? `~${fm(left)} ${isToday ? 'left' : 'planned'}` : 'nothing planned'}</span>`;
            return `<section class="wcol${isToday ? ' today' : ''}${past ? ' past' : ''}" data-day="${d}" aria-label="${DAYS[i]}">
              <div class="dh"><b>${DAYS[i]}</b><span>${fromYmd(d).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span></div>${isToday ? '<span class="pill">today</span>' : ''}
              ${evs.map((e) => `<span class="wev" title="${esc(e.title)}">${esc(e.title)}${e.allDay ? '' : ' · ' + hm(e.start)}</span>`).join('')}
              <div class="tasks">${ds.map((t) => card(t, true)).join('')}${ts.map((t) => card(t)).join('')}</div>
              <div class="foot">${foot}${past ? '' : adding === d
                    ? `<form class="wadd" data-add="${d}"><input placeholder="hw 12.7 #calc ~30m" aria-label="New task for ${DAYS[i]}"><button class="btn sm primary">Add</button></form>`
                    : `<button type="button" class="addbtn" data-addday="${d}">+ Add task</button>`}</div></section>`;
        }).join('');
        if (editing) {
            const holder = root.querySelector(`[data-editing="${editing}"]`), t = tasks.find((x) => x.id === editing);
            if (holder && t) editor.wire(holder, t, () => { editing = null; render(); });
            else editing = null;
        }
        if (adding) root.querySelector(`[data-add="${adding}"] input`)?.focus();
    }

    // ---------- drag to plan ----------
    let drag = null;
    function snapshot() { const m = new Map(); root.querySelectorAll('.wt').forEach((e) => m.set(e.dataset.id, e.getBoundingClientRect())); return m; }
    function flip(before) {   // every card glides from where it was to where it is now
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const z = parseFloat(document.getElementById('page').style.zoom) || 1;
        root.querySelectorAll('.wt').forEach((e) => {
            const b = before.get(e.dataset.id), a = e.getBoundingClientRect();
            if (!b) return;
            const dx = (b.left - a.left) / z, dy = (b.top - a.top) / z;
            if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
            e.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'translate(0,0)' }], { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)' });
        });
    }
    root.addEventListener('pointerdown', (e) => {
        const el = e.target.closest('.wt');
        if (!el || el.classList.contains('done') || e.button !== 0) return;
        const t = tasks.find((x) => x.id === el.dataset.id), r = el.getBoundingClientRect();
        drag = { t, el, x0: e.clientX, y0: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, w: r.width, moved: false };
        e.preventDefault();
    });
    addEventListener('pointermove', (e) => {
        if (!drag) return;
        if (!drag.moved) {
            if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 5) return;
            drag.moved = true;
            drag.z = parseFloat(document.getElementById('page').style.zoom) || 1;
            drag.ghost = drag.el.cloneNode(true); drag.ghost.classList.add('ghost'); drag.ghost.style.width = drag.w / drag.z + 'px'; drag.ghost.style.zoom = drag.z;
            document.body.appendChild(drag.ghost); drag.el.classList.add('lift');
        }
        drag.ghost.style.left = (e.clientX - drag.dx) / drag.z + 'px'; drag.ghost.style.top = (e.clientY - drag.dy) / drag.z + 'px';
        root.querySelectorAll('.wcol, .wk-nodate').forEach((c) => c.classList.remove('over', 'dueday'));
        const hit = document.elementsFromPoint(e.clientX, e.clientY);
        const col = hit.find((n) => n.classList?.contains('wcol') && !n.classList.contains('past')), nd = hit.find((n) => n.classList?.contains('wk-nodate'));
        if (col) { col.classList.add('over'); if (col.dataset.day === dueYmd(drag.t)) col.classList.add('dueday'); }
        if (nd) nd.classList.add('over');
        drag.col = col; drag.nd = nd;
    });
    const endDrag = async () => {
        if (!drag) return;
        const d = drag; drag = null;
        root.querySelectorAll('.wcol, .wk-nodate').forEach((c) => c.classList.remove('over', 'dueday'));
        if (!d.moved) { editing = d.t.id; adding = null; editor.reset(); render(); return; }
        d.ghost.remove(); d.el.classList.remove('lift');
        const t = d.t, before = snapshot(), old = { due_at: t.due_at, snoozed_until: t.snoozed_until };
        if (d.col && d.col.dataset.day === dayOf(t) && !isLate(t)) return;   // dropped where it already was
        const dn = (ymdS) => DAYS[(fromYmd(ymdS).getDay() + 6) % 7];
        let upd = null, msg = '';
        if (d.nd) {
            if (!t.due_at && !(t.snoozed_until && t.snoozed_until >= todayYmd())) return;
            upd = { due_at: null, snoozed_until: null };
            msg = t.due_at ? `Due date removed (was ${new Date(t.due_at).toLocaleDateString([], { weekday: 'short' })}) · now undated` : 'Back to No date · plan cleared';
        } else if (d.col) {
            const day = d.col.dataset.day, due = dueYmd(t);
            if (isLate(t)) {   // a new due date, same time of day
                const nd = new Date(t.due_at), [y, m, dd] = day.split('-').map(Number);
                nd.setFullYear(y, m - 1, dd);
                upd = { due_at: nd.toISOString(), snoozed_until: null }; msg = `New due date: ${dn(day)}`;
            } else if (!due) { upd = { snoozed_until: day }; msg = `Planned for ${dn(day)} · no due date`; }
            else if (day === due) { upd = { snoozed_until: null }; msg = `Back on its due day (${dn(day)}) · plan cleared`; }
            else { upd = { snoozed_until: day }; msg = day > due ? `Planned for ${dn(day)} · that's after it's due ${dn(due)}` : `Planned for ${dn(day)} · still due ${dn(due)}`; }
        }
        if (!upd) return;
        Object.assign(t, upd);
        render(); flip(before);
        const { error } = await sb.from('tasks').update(upd).eq('id', t.id);
        if (error) { Object.assign(t, old); render(); return showError(error); }
        const undo = async () => {
            const b2 = snapshot(); Object.assign(t, old); render(); flip(b2);
            const { error: e2 } = await sb.from('tasks').update(old).eq('id', t.id);
            if (e2) showError(e2); else onChange?.();
        };
        toast(msg, undo);
        onChange?.();
    };
    addEventListener('pointerup', endDrag); addEventListener('pointercancel', endDrag);

    // keyboard: Enter on a task edits it
    root.addEventListener('keydown', (e) => {
        const el = e.target.closest('.wt');
        if (el && e.target === el && e.key === 'Enter' && !el.classList.contains('done')) { e.preventDefault(); editing = el.dataset.id; editor.reset(); render(); }
        if (e.key === 'Escape' && adding) { adding = null; render(); }
    });
    root.addEventListener('click', (e) => {
        const chip = e.target.closest('[data-chip]');
        if (chip) {
            const k = chip.dataset.chip;
            filter.has(k) ? filter.delete(k) : filter.add(k);
            if (![...filter].length) SUBJECT_ORDER.concat(['none']).forEach((x) => filter.add(x));
            render(); return;
        }
        const nav = e.target.closest('[data-wk]');
        if (nav) {
            monday = nav.dataset.wk === 'this' ? mondayOf(new Date()) : addDays(monday, nav.dataset.wk === 'next' ? 7 : -7);
            editing = adding = null; loaded = false;
            load().then(render).catch(showError);
            return;
        }
        const add = e.target.closest('[data-addday]');
        if (add) { adding = add.dataset.addday; editing = null; render(); }
    });
    root.addEventListener('submit', async (e) => {
        const f = e.target.closest('[data-add]');
        if (!f) return;
        e.preventDefault();
        const raw = f.querySelector('input').value.trim();
        if (!raw) { adding = null; render(); return; }
        const ok = await addTask(raw, f.dataset.add);
        if (ok) { adding = null; await load(); render(); }
    });

    function shell() {
        root.innerHTML = `<div class="wk-top"><div class="wk-head"><h2 id="wk-title">Week</h2>
            <span class="arrows"><button type="button" data-wk="prev" aria-label="Previous week">‹</button><button type="button" data-wk="this" class="thisbtn">This week</button><button type="button" data-wk="next" aria-label="Next week">›</button></span>
            <span class="count" id="wk-count"></span></div>
            <div class="wk-show" id="wk-show"></div></div>
          <div class="wk-strips">
            <section class="box"><h3>Needs a new date <span>Drag onto a day to give it a new due date.</span></h3><div class="strip" id="wk-late"></div></section>
            <section class="box wk-nodate"><h3>No date <span>Drag onto the day you'll do it, or drag a task here to take it off the week.</span></h3><div class="strip" id="wk-none"></div></section>
          </div>
          <div class="wk-days" id="wk-days"></div>
          <p class="hint wk-hint">Drag a task to the day you plan to do it; its due date stays the same. Drag it back to its due day to clear the plan. Click a task to edit it.</p>`;
    }
    shell();

    // open a task in the editor (from Today's "Coming up")
    async function openTask(id) {
        if (!loaded) await load().catch(showError);
        const t = tasks.find((x) => x.id === id);
        if (!t) return;
        const d = dayOf(t);
        if (d && !isLate(t)) monday = mondayOf(fromYmd(d));
        if (!loaded) await load().catch(showError); else if (d) { loaded = false; await load().catch(showError); }
        editing = id; adding = null; editor.reset(); render();
        root.querySelector(`[data-editing="${id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }

    return { refresh: async () => { try { await load(); } catch (e) { return showError(e); } render(); }, openTask, render, stopEditing: () => { editing = null; } };
}
