// Morning flow, part A (doc R): the decisions, inside Today's plan card.
//  1. "Before we begin": leftovers from yesterday (Today / Not today / Drop) and up to 3 must-dos.
//  2. "Plan your afternoon": a timeline you can edit. Suggestions come from the scheduler; drag to move,
//     drag the bottom edge to resize, click to select then Edit, drag from "Doesn't fit yet" to add.
//     Accept writes the blocks to time_blocks and the Planner Google calendar.
// The sunrise animation (part B) comes later; this is the same flow without it.

import { planDay, personalRatio, needMinutes, score, DEFAULTS, waitsForPlannedDay } from './scheduler.js';
import { subjectOf, iconSvg, colorsOf } from './subjects.js';

import { plannerDay as dayKey, plannerDate } from './day.js';
const MIN = 60000;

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

const hhmmToMin = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + (m || 0); };
const minOfDay = (d) => { const x = new Date(d); return x.getHours() * 60 + x.getMinutes(); };
const atMin = (m) => { const d = new Date(); d.setHours(Math.floor(m / 60), m % 60, 0, 0); return d; };
const fmt = (m) => { const h = Math.floor(m / 60), mm = m % 60, h12 = ((h + 11) % 12) + 1; return `${h12}:${String(mm).padStart(2, '0')}`; };
const ap = (m) => (m < 720 ? ' AM' : ' PM');
const dur = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`);
const TRASH = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 12.5h9l1-12.5"/></svg>';

export function createMorning({ sb, esc, toast, showError, calendar, fmtDue, getSettings, onChange, dayModes }) {
    const root = document.getElementById('morning');
    let open = false;
    let st = null;          // loaded data
    let stage = 'prep';     // 'prep' | 'timeline'
    let choices = {};       // leftover task id → 'today' | 'later' | 'drop'
    let picks = [];         // must-do ids
    let summary = '';       // the folded strip after prep
    // timeline state
    let blocks = [], uid = 0, selected = null, editing = null, dirty = false;
    let cfg, START, END, LAST, SNAP = 5, MINB, MAXB, RANGE, busy = [];
    let FROM, fromMin = null, fromDay = null;      // where suggestions start; fromMin is a "Start from" time you picked
    const HOURPX = 60;             // an hour on the timeline, the size it had with a 3 PM start; the timeline scrolls

    // ---------- data ----------
    async function load() {
        const today = dayKey();
        const y = plannerDate(); y.setDate(y.getDate() - 1); y.setHours(12);
        const [tasksR, blocksR, yBlocksR, planR, reflR, sessR, events] = await Promise.all([
            sb.from('tasks').select('id, title, due_at, importance, estimate_min, remaining_min, estimate_source, type, status, snoozed_until, course_id, courses(name, aliases, area)')
                .not('status', 'in', '(done,dropped)'),
            sb.from('time_blocks').select('id, task_id, starts_at, ends_at, state, google_event_id, tasks(id, title, due_at, importance, estimate_min, remaining_min, estimate_source, type, status, snoozed_until, course_id, courses(name, aliases, area))').eq('day', today).neq('state', 'skipped').order('starts_at'),
            sb.from('time_blocks').select('task_id, state').eq('day', dayKey(y)).eq('state', 'accepted'),
            sb.from('daily_plans').select('must_do_ids').eq('day', today).maybeSingle(),
            sb.from('daily_reflections').select('tomorrow_first').eq('day', dayKey(y)).maybeSingle(),
            sb.from('focus_sessions').select('outcome, gut_estimate_min, actual_min').not('ended_at', 'is', null),
            calendar.fetchToday().catch(() => undefined),            // undefined = error, null = not connected
        ]);
        for (const r of [tasksR, blocksR, yBlocksR, planR, reflR, sessR]) if (r.error) throw r.error;
        const shape = (t) => ({ ...t, courseName: t.courses?.name, area: t.courses?.area, subj: subjectOf(t.courses) });
        const tasks = tasksR.data.map(shape);
        const byId = Object.fromEntries(tasks.map((t) => [t.id, t]));
        blocksR.data.forEach((b) => { if (b.tasks && !byId[b.task_id]) byId[b.task_id] = shape(b.tasks); });   // stamped blocks of finished tasks
        const ratio = personalRatio(sessR.data);
        // leftovers: blocks you planned yesterday and didn't stamp, for tasks still open (once each)
        const leftIds = [...new Set(yBlocksR.data.map((b) => b.task_id))].filter((id) => byId[id] && !(byId[id].snoozed_until && byId[id].snoozed_until >= today));
        st = {
            tasks, byId, ratio,
            saved: blocksR.data,
            plan: planR.data,
            firstThing: reflR.data?.tomorrow_first,
            events,
            leftovers: leftIds.map((id) => byId[id]),
            settings: schedulerSettings(getSettings()),
        };
    }

    async function reload() {
        try { await load(); } catch (e) { return showError(e); }
        if (st.plan) { picks = st.plan.must_do_ids.filter((id) => st.byId[id]); stage = 'timeline'; summary = stripText(); startTimeline(); }
        else { initPrep(); stage = 'prep'; }
        render();
    }

    // ---------- 1. before we begin ----------
    function initPrep() {
        choices = Object.fromEntries(st.leftovers.map((t) => [t.id, 'today']));
        if (!picks.length) {
            const now = new Date();
            picks = st.tasks.filter((t) => t.importance === 'must' && !waitsForPlannedDay(t, now)).sort((a, b) => score(b, now) - score(a, now)).slice(0, 3).map((t) => t.id);
        }
    }

    function mustCandidates() {
        const now = new Date();
        const dropped = new Set(Object.entries(choices).filter(([, v]) => v !== 'today').map(([k]) => k));
        const list = st.tasks.filter((t) => !dropped.has(t.id) && !waitsForPlannedDay(t, now)).sort((a, b) => score(b, now) - score(a, now));
        const top = list.slice(0, 8);
        picks.forEach((id) => { if (!top.some((t) => t.id === id) && st.byId[id] && !dropped.has(id)) top.push(st.byId[id]); });
        return top;
    }

    const dotI = (t, sz = 26) => { const c = colorsOf(t.subj); return `<span class="dt" style="background:${c.dot};color:${c.ink};width:${sz}px;height:${sz}px">${iconSvg(t.subj, c.ink)}</span>`; };
    const dueText = (t) => (t.due_at ? `due ${fmtDue(t.due_at)}` : 'no date');

    function prepHtml() {
        const left = st.leftovers;
        const seg = (t, v, label) => `<button type="button" class="${choices[t.id] === v ? 'on' : ''}${v === 'drop' ? ' drop' : ''}" data-left="${t.id}" data-v="${v}" aria-pressed="${choices[t.id] === v}">${label}</button>`;
        const cands = mustCandidates();
        picks = picks.filter((id) => cands.some((t) => t.id === id));
        return `<div class="prep">
          <div class="pintro"><div class="pt">Before we begin</div><div class="ps">Two quick decisions, then we'll lay out your ${new Date().getHours() < 12 ? 'day' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}.</div>
            ${st.firstThing ? `<div class="first">First thing, from last night: <span>${esc(st.firstThing)}</span></div>` : ''}</div>
          ${left.length ? `<div class="psec"><div class="ph">Didn't get to these <span>from before today · no rush, just decide</span></div>
            ${left.map((t) => `<div class="lrow">${dotI(t)}<div><div class="tt">${esc(t.title)}</div><div class="ss">${esc(dueText(t))}</div></div>
              <span class="pseg" role="group" aria-label="${esc(t.title)}">${seg(t, 'today', 'Today')}${seg(t, 'later', 'Not today')}${seg(t, 'drop', 'Drop')}</span></div>`).join('')}</div>` : ''}
          <div class="psec"><div class="ph">Pick up to 3 must-dos <span>${picks.length} of 3</span></div>
            <div class="mchips">${cands.length ? cands.map((t) => { const on = picks.includes(t.id); return `<button type="button" class="mc${on ? ' on' : ''}" data-pick="${t.id}" aria-pressed="${on}" style="--tint:${colorsOf(t.subj).tint}"${!on && picks.length >= 3 ? ' disabled' : ''}>${dotI(t, 24)}${esc(t.title)} <span class="du">${esc(dueText(t))}</span></button>`; }).join('') : '<p class="hint">Nothing open right now.</p>'}</div>
            <div class="pnote">Suggested ones are already picked. Must-dos go first on the timeline and show at the top of Today.</div></div>
          <div><button class="btn primary big" id="m-toplan" type="button">Plan my ${new Date().getHours() < 12 ? 'day' : new Date().getHours() < 17 ? 'afternoon' : 'evening'} →</button></div>
        </div>`;
    }

    function stripText() {
        const names = picks.map((id) => st.byId[id]?.title).filter(Boolean);
        const later = Object.values(choices).filter((v) => v === 'later').length, drop = Object.values(choices).filter((v) => v === 'drop').length;
        return `<b>Must-dos:</b> ${names.length ? names.map(esc).join(', ') : 'none'}${later ? ` · ${later} planned for tomorrow` : ''}${drop ? ` · ${drop} dropped` : ''}`;
    }

    async function applyPrep() {
        const today = dayKey(), tomorrow = plannerDate(); tomorrow.setDate(tomorrow.getDate() + 1); tomorrow.setHours(12);
        const ups = [];
        for (const [id, v] of Object.entries(choices)) {
            const t = st.byId[id];
            if (v === 'today') { ups.push(sb.from('tasks').update({ snoozed_until: today }).eq('id', id)); t.snoozed_until = today; }   // a kept leftover is planned for today
            if (v === 'later') { ups.push(sb.from('tasks').update({ snoozed_until: dayKey(tomorrow) }).eq('id', id)); t.snoozed_until = dayKey(tomorrow); }
            if (v === 'drop') ups.push(sb.from('tasks').update({ status: 'dropped' }).eq('id', id));
        }
        ups.push(sb.from('daily_plans').upsert({ day: today, must_do_ids: picks }, { onConflict: 'user_id,day' }));
        const res = await Promise.all(ups);
        const err = res.find((r) => r.error);
        if (err) return showError(err.error);
        const dropped = Object.entries(choices).filter(([, v]) => v === 'drop').map(([k]) => k);
        if (dropped.length) {
            st.tasks = st.tasks.filter((t) => !dropped.includes(t.id));
            toast(`Dropped ${dropped.length === 1 ? `"${st.byId[dropped[0]].title}"` : `${dropped.length} tasks`}`, async () => {
                await sb.from('tasks').update({ status: 'ready' }).in('id', dropped);
                dropped.forEach((id) => { delete choices[id]; });   // so the strip stops saying "dropped"
                await reload(); onChange?.();
            });
        }
        st.plan = { must_do_ids: picks };
        summary = stripText();
        stage = 'timeline';
        startTimeline();
        render();
        onChange?.();
    }

    // ---------- 2. the timeline ----------
    function startTimeline() {
        cfg = st.settings;
        const weekend = [0, 6].includes(plannerDate().getDay());
        const dayStart = hhmmToMin(weekend ? cfg.weekendStart : cfg.weekdayStart), nowM = minOfDay(new Date());
        if (fromDay !== dayKey()) fromMin = null;   // a picked start time is for the day it was picked
        FROM = fromMin ?? Math.max(dayStart, nowM);
        END = hhmmToMin(cfg.cutoff);
        // the timeline starts at the earlier of the day's start and now (so blocks can go before 10 on an early morning)
        START = Math.floor(Math.min(dayStart, FROM, Math.max(nowM, 5 * 60)) / 60) * 60;
        st.saved.forEach((b) => { START = Math.min(START, Math.floor(minOfDay(b.starts_at) / 60) * 60); });
        LAST = END - cfg.bufferMin; MINB = cfg.minChunk; MAXB = cfg.maxBlock; RANGE = END - START;
        busy = (st.events || []).filter((e) => !e.allDay && !e.free).map((e) => ({ s: minOfDay(e.start), e: minOfDay(e.end) }));
        suggest();
    }

    // saved (already accepted) blocks + the scheduler's suggestions around them
    function suggest() {
        blocks = st.saved.filter((b) => st.byId[b.task_id]).map((b) => ({
            id: ++uid, dbId: b.id, eventId: b.google_event_id, task: b.task_id, s: minOfDay(b.starts_at), len: Math.round((Date.parse(b.ends_at) - Date.parse(b.starts_at)) / MIN),
            done: b.state === 'done', orig: { s: minOfDay(b.starts_at), task: b.task_id },
        }));
        blocks.forEach((b) => { b.orig.len = b.len; });
        const hhmm = `${String(Math.floor(FROM / 60)).padStart(2, '0')}:${String(FROM % 60).padStart(2, '0')}`;
        const plan = fromMin == null ? cfg : { ...cfg, weekdayStart: hhmm, weekendStart: hhmm };
        const r = planDay({ tasks: st.tasks, events: st.events || [], accepted: st.saved, mustDoIds: picks, now: new Date(), settings: plan, ratio: st.ratio.ratio, modes: dayModes?.all() });
        r.blocks.forEach((b) => blocks.push({ id: ++uid, task: b.task.id, s: minOfDay(b.start), len: Math.round((b.end - b.start) / MIN) }));
        st.pool = [...new Set([...picks, ...r.blocks.map((b) => b.task.id), ...r.unscheduled.map((u) => u.task.id), ...blocks.map((b) => b.task)])].filter((id) => st.byId[id]);
        st.removed = [];
        selected = editing = null;
        dirty = false;
    }

    const est = (t) => needMinutes(t, st.ratio.ratio);
    const scheduled = (tid) => blocks.filter((b) => b.task === tid).reduce((a, b) => a + b.len, 0);
    const remaining = (t) => { const sc = scheduled(t.id), r = Math.max(0, est(t) - sc); return sc > 0 && r < MINB ? 0 : r; };
    const pct = (m) => ((m - START) / RANGE) * 100 + '%';
    const snap = (m) => Math.round(m / SNAP) * SNAP;
    function clash(s, len, ignoreId) {
        const e = s + len;
        if (s < START || e > END) return true;
        if (busy.some((v) => s < v.e && e > v.s)) return true;
        return blocks.some((b) => b.id !== ignoreId && s < b.s + b.len && e > b.s);
    }
    function partsOf(b) {
        const mine = blocks.filter((x) => x.task === b.task).sort((p, q) => p.s - q.s);
        return mine.length > 1 ? ` (${mine.indexOf(b) + 1} of ${mine.length})` : '';
    }
    const paint = (t) => { const c = colorsOf(t?.subj); return `--tint:${c.tint};--dot:${c.dot};--ink2:${c.ink}`; };
    function blockHTML(b) {
        const t = st.byId[b.task] || { title: '(task)', subj: null };
        return `<span class="ic">${iconSvg(t.subj, colorsOf(t.subj).ink)}</span><span class="tx"><div class="tt">${esc(t.title)}${partsOf(b)}${picks.includes(b.task) ? '<span class="must">must</span>' : ''}${b.done ? '<span class="must">done</span>' : ''}</div>
          <div class="tm">${fmt(b.s)}–${fmt(b.s + b.len)}${ap(b.s + b.len)} · ${b.len}m${t.due_at ? ' · ' + esc(dueText(t)) : ''}</div></span><span class="grip" data-grip></span>`;
    }

    function timelineHtml() {
        const legend = `<span class="legend"><span><b style="background:#FCE4DE"></b>block</span><span><b style="border-style:dashed;background:#F1E9DB"></b>calendar</span><span><b style="border-style:dashed;background:rgba(241,233,219,.35)"></b>marked free</span></span>`;
        const calNote = st.events === null ? '<div class="calnote">Google Calendar isn\'t connected, so blocks only avoid each other.</div>'
            : st.events === undefined ? '<div class="calnote">Couldn\'t load your calendar just now; blocks below ignore it.</div>' : '';
        const nowM = minOfDay(new Date()), up = Math.ceil(nowM / 5) * 5, val = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
        return `<div class="pchead"><span class="pct">Plan your ${FROM < 720 ? 'day' : FROM < 1020 ? 'afternoon' : 'evening'}</span>${legend}
            <span class="sfrom"><button type="button" class="btn sm" id="m-fromgo">Start from</button><input type="time" id="m-from" step="300" value="${val(fromMin ?? up)}" aria-label="Start suggestions from"></span></div>
          <div class="strip">${summary}<button type="button" id="m-change">Change</button></div>
          ${calNote}
          <div class="pcgrid">
            <div class="tlbody" id="m-tlb"><div class="tlin" style="height:${Math.round((RANGE / 60) * HOURPX)}px"><div class="hours" id="m-hours"></div><div class="track" id="m-track"></div></div></div>
            <div class="side">
              <div class="pcard cap"><h2>Planned <span class="muted" id="m-capfree"></span></h2><div class="n" id="m-capn"></div><div class="pbar"><i id="m-capbar"></i></div>
                <div class="muted small">Free time leaves out calendar events and the last ${cfg.bufferMin} min before ${fmt(END)} PM.</div></div>
              <div class="pcard nfc"><h2>Doesn't fit yet <span class="muted">drag onto the timeline</span></h2><div class="nf" id="m-nf"></div></div>
              <div class="tips"><b>Drag</b> to move · <b>drag the bottom edge</b> to resize · <b>click</b>, then <b>Edit</b>. Selected: ↑ ↓ move · Shift + ↑ ↓ resize · Enter edit · Delete remove · Esc back.</div>
              <div class="acc"><button class="btn primary big" id="m-accept" type="button">Accept all · start my day</button>
                <div style="text-align:center"><button class="reset" id="m-reset" type="button">Reset to suggestions</button></div></div>
            </div>
          </div>`;
    }

    let track;
    function drawStatic() {
        track = root.querySelector('#m-track');
        const hours = root.querySelector('#m-hours');
        for (let m = START; m <= END; m += 30) {
            track.insertAdjacentHTML('beforeend', `<div class="hl${m % 60 ? ' half' : ''}" style="top:${pct(m)}"></div>`);
            if (!(m % 60)) hours.insertAdjacentHTML('beforeend', `<div style="top:${pct(m)}">${fmt(m).replace(':00', '')} ${m < 720 ? 'AM' : 'PM'}</div>`);
        }
        track.insertAdjacentHTML('beforeend', `<div class="lane"></div><div class="buffer" style="top:${pct(LAST)};height:${((END - LAST) / RANGE) * 100}%">buffer</div>`);
        const nowM = minOfDay(new Date());
        if (nowM > START && nowM < END) track.insertAdjacentHTML('beforeend', `<div class="past" style="height:${pct(nowM)}"></div><div class="nowline" style="top:${pct(nowM)}"><span>now</span></div>`);
        for (const e of (st.events || []).filter((x) => !x.allDay)) {
            const s = Math.max(START, minOfDay(e.start)), en = Math.min(END, minOfDay(e.end));
            if (en <= s) continue;
            track.insertAdjacentHTML('beforeend', `<div class="ev${e.free ? ' free' : ''}" style="top:${pct(s)};height:${((en - s) / RANGE) * 100}%" title="${esc(e.title)} ${fmt(s)}–${fmt(en)}${e.free ? ' (marked free)' : ''}">
              <b>${esc(e.title)}</b><span>${fmt(s)}–${fmt(en)}</span>${e.free ? '<span class="tag">free</span>' : '<span class="tag">calendar</span>'}</div>`);
        }
    }
    // a block too short for two lines of text (read live: the track's height depends on the window and the day's range) uses the one-line layout
    function placeEl(el, b) {
        el.style.top = pct(b.s); el.style.height = (b.len / RANGE) * 100 + '%'; el.style.setProperty('--h', el.style.height);
        const px = (b.len / RANGE) * (track?.clientHeight || 0);
        el.classList.toggle('short', b.len <= 30 || (px > 0 && px < 40));
    }

    function renderBlocks() {
        track.querySelectorAll('.blk').forEach((n) => n.remove());
        for (const b of blocks) {
            const t = st.byId[b.task];
            const el = document.createElement('div');
            el.className = 'blk' + (b.dbId ? ' ok' : '') + (b.done ? ' isdone' : '');
            el.tabIndex = 0; el.dataset.id = b.id; el.setAttribute('style', paint(t));
            el.innerHTML = blockHTML(b); placeEl(el, b); track.appendChild(el);
            if (b.id === selected && !editing) {
                el.classList.add('sel');
                el.insertAdjacentHTML('beforeend', `<span class="tools"><button type="button" class="btn sm" data-k="edit">Edit</button><button type="button" class="del" data-k="rm" title="Remove block" aria-label="Remove block">${TRASH}</button></span>`);
            }
        }
        renderSide();
        if (editing) openEditor(editing);
        else if (selected) track.querySelector(`.blk[data-id="${selected}"]`)?.focus({ preventScroll: true });
    }

    function renderSide() {
        // free time counts from where planning starts (not the top of the timeline, which can be earlier)
        const from = Math.max(FROM, minOfDay(new Date()));
        let free = Math.max(0, LAST - from) - busy.reduce((a, e) => a + Math.max(0, Math.min(e.e, LAST) - Math.max(e.s, from)), 0);
        const planned = blocks.reduce((a, b) => a + b.len, 0);
        // a busy day (doc U): the hours you set are all there is
        const mode = dayModes?.get(dayKey());
        if (mode?.kind === 'busy') free = Math.min(free, mode.minutes || 0);
        root.querySelector('#m-capn').textContent = `${dur(planned)} of ${dur(free)}`;
        root.querySelector('#m-capfree').textContent = mode?.kind === 'busy' ? `busy day · ${dur(Math.max(0, free - planned))} left` : `${dur(Math.max(0, free - planned))} still free`;
        root.querySelector('#m-capbar').style.width = Math.min(100, (planned / Math.max(1, free)) * 100) + '%';
        const left = st.pool.map((id) => st.byId[id]).filter((t) => t && remaining(t) > 0);
        root.querySelector('#m-nf').innerHTML = left.length ? left.map((t) => {
            const r = remaining(t), e = est(t);
            return `<div class="nfi" data-task="${t.id}" style="${paint(t)}"><span class="ic">${iconSvg(t.subj, colorsOf(t.subj).ink)}</span><span><div class="tt">${esc(t.title)}</div>
              <div class="tm">${r < e ? `${r}m left of ${e}m` : `~${r}m`} · ${esc(dueText(t))}</div></span><span class="hd">⋮⋮</span></div>`;
        }).join('') : '<div class="pempty">Everything fits today.</div>';
        root.querySelector('#m-accept').textContent = dirty || blocks.some((b) => !b.dbId) || st.removed.length ? (st.saved.length ? 'Save changes · start my day' : 'Accept all · start my day') : '✓ On your Planner calendar';
        fitSide();
    }
    // the side column never scrolls as a whole: "Doesn't fit yet" scrolls inside itself, and the tips go when space is tight
    function fitSide() {
        const side = root.querySelector('.side');
        if (!side) return;
        side.classList.remove('tight');
        const nf = side.querySelector('.nf');
        if (nf && nf.clientHeight < 110) side.classList.add('tight');
        side.classList.remove('tighter');
        if (side.scrollHeight > side.clientHeight + 1) side.classList.add('tighter');   // still too tall: smaller Planned card and buttons
    }

    // ---------- the block editor (inline) ----------
    function estHTML(b) {
        const t = st.byId[b.task], e = est(t), r = st.ratio;
        const sc = scheduled(t.id), here = b.len, other = sc - here, left = Math.max(0, e - sc);
        const guess = t.remaining_min ?? t.estimate_min;
        const why = !guess ? `no estimate yet, so the usual ${e} min for this kind of task`
            : t.estimate_source === 'history' ? `${guess} min, from your past sessions`
                : `your guess ${guess} min × ${r.ratio.toFixed(1)} — your sessions usually run ${r.ratio > 1.02 ? 'longer' : r.ratio < 0.98 ? 'shorter' : 'about as guessed'}${r.n < 5 ? ' (few sessions, rough)' : ''}`;
        const plan = sc >= e ? (sc > e ? `Planned ${sc} min, ${sc - e} min more than the estimate` : 'Fully planned today')
            : sc > 0 && left < MINB ? `Planned ${sc} min, ${left} min short (close enough, under ${MINB} min)`
                : `${left} min not planned yet` + (other > 0 ? ` · this block ${here} + others ${other}` : '');
        const w = (m) => Math.min(100, (m / Math.max(e, sc)) * 100) + '%';
        return `<div class="est"><div class="big"><span>Estimate ~${e} min</span><span class="muted">this block ${here} min</span></div>
          <div class="why">${esc(why)}</div>
          <div class="pb"><i class="this" style="width:${w(here)}"></i><i style="width:${w(Math.max(0, other))}"></i></div>
          <div class="pl">${esc(plan)}</div></div>`;
    }
    function openEditor(id) {
        const b = blocks.find((x) => x.id === id);
        if (!b) { editing = null; return; }
        editing = id;
        const el = track.querySelector(`.blk[data-id="${id}"]`);
        el.classList.add('editing'); el.classList.remove('short');
        const opts = st.pool.map((tid) => st.byId[tid]).filter((t) => t && (t.id === b.task || remaining(t) > 0))
            .map((t) => `<option value="${t.id}"${t.id === b.task ? ' selected' : ''}>${esc(t.title)}${t.id === b.task ? '' : ' · ~' + remaining(t) + 'm'}</option>`).join('');
        el.querySelector('.tx').insertAdjacentHTML('beforeend', `<div class="ed">
            <div><label>Task</label><select data-k="task">${opts}</select></div>
            ${estHTML(b)}
            <div class="row"><div><label>Length</label><span class="step"><button type="button" data-k="minus" aria-label="Shorter">−</button><span>${b.len} min</span><button type="button" data-k="plus" aria-label="Longer">+</button></span></div>
              <button type="button" class="del" data-k="del" title="Remove block" aria-label="Remove block">${TRASH}</button></div>
            <div class="warn" data-k="warn"></div>
            <div class="row"><button type="button" class="btn sm" data-k="done">Done</button></div></div>`);
        // near the bottom, grow upward so the whole editor stays on screen
        // near the bottom, slide it up just enough to stay on screen (never above the top of the timeline)
        const tr = track.getBoundingClientRect(), r = el.getBoundingClientRect();
        const over = r.bottom - (Math.min(tr.bottom, innerHeight) - 4);
        if (over > 0) {
            const z = tr.height / track.offsetHeight || 1;    // the page may be zoomed
            const up = Math.min(over, r.top - tr.top) / z;
            el.style.top = `calc(${pct(b.s)} - ${up}px)`;
        }
    }
    function clearSel() {   // drop the selection/editor without rebuilding the "Doesn't fit yet" list
        editing = null; selected = null;
        track?.querySelectorAll('.blk.sel, .blk.editing').forEach((n) => { n.classList.remove('sel', 'editing'); n.querySelector('.tools')?.remove(); n.querySelector('.ed')?.remove(); });
    }
    function removeBlock(b) {
        if (b.dbId) st.removed.push(b);
        blocks = blocks.filter((x) => x !== b);
        selected = editing = null; dirty = true;
        renderBlocks();
        toast('Removed. It\'s back in "Doesn\'t fit yet"');
    }

    // ---------- pointer and keyboard ----------
    let drag = null, add = null, pillT;
    const pill = document.createElement('div'); pill.className = 'timepill';
    const minsAt = (y) => { const r = track.getBoundingClientRect(); return START + ((y - r.top) / r.height) * RANGE; };
    // dragging near the timeline's top or bottom edge scrolls it
    let edgeY = null, edgeRaf = 0, dragFollow = null, lastAddEv = null;
    function edgeScroll() {
        edgeRaf = 0;
        const tlb = root.querySelector('#m-tlb');
        if (!tlb || edgeY === null || (!drag && !add)) return;
        const r = tlb.getBoundingClientRect(), zone = 36;
        const v = edgeY < r.top + zone ? -Math.ceil((r.top + zone - edgeY) / 4) : edgeY > r.bottom - zone ? Math.ceil((edgeY - (r.bottom - zone)) / 4) : 0;
        if (!v) return;
        tlb.scrollTop += v;
        if (drag?.moved) dragFollow?.(edgeY); else if (add && lastAddEv) moveAdd(lastAddEv);
        edgeRaf = requestAnimationFrame(edgeScroll);
    }
    const nearEdge = (y) => { edgeY = y; if (!edgeRaf) edgeRaf = requestAnimationFrame(edgeScroll); };
    const showPill = (text, m) => { pill.textContent = text; pill.style.top = pct(m); track.appendChild(pill); };

    function wireTimeline() {
        track.addEventListener('pointerdown', (ev) => {
            const el = ev.target.closest('.blk');
            if (!el || ev.target.closest('.ed') || ev.target.closest('.tools') || el.classList.contains('editing')) return;
            const b = blocks.find((x) => x.id === +el.dataset.id);
            if (editing) clearSel();
            drag = { el, b, mode: ev.target.dataset.grip !== undefined ? 'size' : 'move', y0: ev.clientY, m0: minsAt(ev.clientY), s0: b.s, l0: b.len, moved: false };
            el.setPointerCapture(ev.pointerId); ev.preventDefault();
        });
        track.addEventListener('pointermove', (ev) => {
            if (!drag) return;
            if (!drag.moved && Math.abs(ev.clientY - drag.y0) < 4) return;
            drag.moved = true; drag.el.classList.add('drag'); nearEdge(ev.clientY);
            dragTo(ev.clientY);
        });
        function dragTo(y) {
            const dm = minsAt(y) - drag.m0;
            if (drag.mode === 'move') { drag.nl = drag.l0; drag.ns = Math.max(START, Math.min(END - drag.nl, snap(drag.s0 + dm))); }
            else { drag.ns = drag.s0; drag.nl = Math.max(MINB, Math.min(MAXB, snap(drag.l0 + dm))); }
            const tmp = { ...drag.b, s: drag.ns, len: drag.nl };
            placeEl(drag.el, tmp);
            drag.el.querySelector('.tm').textContent = `${fmt(tmp.s)}–${fmt(tmp.s + tmp.len)}${ap(tmp.s + tmp.len)} · ${tmp.len}m`;
            drag.bad = clash(tmp.s, tmp.len, tmp.id); drag.el.classList.toggle('bad', drag.bad);
            showPill(drag.mode === 'move' ? fmt(tmp.s) : `${tmp.len} min`, drag.mode === 'move' ? tmp.s : tmp.s + tmp.len);
        }
        dragFollow = dragTo;
        const endDrag = () => {
            if (!drag) return;
            const { el, b } = drag; pill.remove(); el.classList.remove('drag');
            if (!drag.moved) { drag = null; selected = b.id; editing = null; renderBlocks(); return; }
            if (drag.bad) { selected = b.id; renderBlocks(); toast('That spot overlaps something, so it snapped back'); }
            else { b.s = drag.ns; b.len = drag.nl; selected = b.id; dirty = true; renderBlocks(); }
            drag = null;
        };
        track.addEventListener('pointerup', endDrag); track.addEventListener('pointercancel', endDrag);

        track.addEventListener('click', (ev) => {
            const k = ev.target.closest('[data-k]')?.dataset.k;
            if (!k || k === 'task') return;
            if (k === 'edit') { editing = selected; renderBlocks(); return; }
            if (k === 'rm') { removeBlock(blocks.find((x) => x.id === selected)); return; }
            const b = blocks.find((x) => x.id === editing);
            if (!b) return;
            const warn = track.querySelector('.ed [data-k="warn"]');
            if (k === 'done') { editing = null; renderBlocks(); return; }
            if (k === 'del') { removeBlock(b); return; }
            const nl = b.len + (k === 'plus' ? SNAP : -SNAP);
            if (nl < MINB || nl > MAXB) { warn.textContent = `Blocks are ${MINB}–${MAXB} min. For more, add a second block.`; return; }
            if (clash(b.s, nl, b.id)) { warn.textContent = 'Longer would run into the next item. Move it first.'; return; }
            b.len = nl; dirty = true; renderBlocks();
        });
        track.addEventListener('change', (ev) => {
            if (ev.target.dataset.k !== 'task') return;
            const b = blocks.find((x) => x.id === editing);
            b.task = ev.target.value; dirty = true; renderBlocks();
        });
        track.addEventListener('focusin', (ev) => {
            const el = ev.target.closest('.blk');
            if (el && !el.classList.contains('preview') && +el.dataset.id !== selected && !editing && !drag) { selected = +el.dataset.id; renderBlocks(); }
        });
        track.addEventListener('keydown', (ev) => {
            const el = ev.target.closest('.blk');
            if (!el || ev.target.closest('.ed') || ev.target.closest('.tools')) return;
            const b = blocks.find((x) => x.id === +el.dataset.id);
            if (ev.key === 'Enter') { selected = b.id; editing = b.id; renderBlocks(); ev.preventDefault(); return; }
            if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); removeBlock(b); return; }
            if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
            ev.preventDefault();
            const d = ev.key === 'ArrowUp' ? -SNAP : SNAP;
            const ns = ev.shiftKey ? b.s : b.s + d, nl = ev.shiftKey ? b.len + d : b.len;
            if (nl < MINB || nl > MAXB || clash(ns, nl, b.id)) { el.classList.add('bad'); setTimeout(() => el.classList.remove('bad'), 300); return; }
            b.s = ns; b.len = nl; selected = b.id; dirty = true; renderBlocks();
            showPill(ev.shiftKey ? `${b.len} min` : fmt(b.s), ev.shiftKey ? b.s + b.len : b.s);
            clearTimeout(pillT); pillT = setTimeout(() => pill.remove(), 1200);
        });

        // drag a task from "Doesn't fit yet" onto the timeline
        root.querySelector('#m-nf').addEventListener('pointerdown', (ev) => {
            const item = ev.target.closest('.nfi');
            if (!item) return;
            const t = st.byId[item.dataset.task], len = Math.max(MINB, Math.min(MAXB, remaining(t)));
            const ghost = item.cloneNode(true); ghost.classList.add('ghost'); document.body.appendChild(ghost);
            const prev = document.createElement('div'); prev.className = 'blk preview'; prev.setAttribute('style', paint(t)); prev.style.display = 'none'; track.appendChild(prev);
            add = { item, t, len, ghost, prev, ok: false };
            clearSel(); item.classList.add('lift'); moveAdd(ev); ev.preventDefault();
        });
        root.querySelector('#m-change').onclick = () => { stage = 'prep'; render(); };
        root.querySelector('#m-reset').onclick = () => { fromMin = null; startTimeline(); render(); };
        const replan = () => {
            const v = root.querySelector('#m-from').value;
            if (!v) return;
            fromMin = hhmmToMin(v); fromDay = dayKey();
            if (fromMin >= hhmmToMin(cfg.cutoff) - cfg.bufferMin) toast(`That's past ${fmt(hhmmToMin(cfg.cutoff))} PM, so there's no time left to plan.`);
            startTimeline(); render();
        };
        root.querySelector('#m-fromgo').onclick = replan;
        root.querySelector('#m-from').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { replan(); ev.preventDefault(); } });
        root.querySelector('#m-accept').onclick = acceptAll;
    }
    function moveAdd(ev) {
        if (!add) return;
        add.ghost.style.left = ev.clientX - 30 + 'px'; add.ghost.style.top = ev.clientY - 22 + 'px';
        if (ev.type === 'pointermove') { lastAddEv = { clientX: ev.clientX, clientY: ev.clientY, type: 'follow' }; nearEdge(ev.clientY); }
        const r = track.getBoundingClientRect(), vis = root.querySelector('#m-tlb')?.getBoundingClientRect() || r;
        const inside = ev.clientX > r.left && ev.clientX < r.right && ev.clientY > vis.top && ev.clientY < vis.bottom;
        const y = Math.max(r.top, Math.min(r.bottom, ev.clientY));   // the timeline's padding (scrolled to an end) still drops at the end
        add.prev.style.display = inside ? '' : 'none'; add.ghost.style.opacity = inside ? '0' : '1';
        if (!inside) { add.ok = false; return; }
        const s = Math.max(START, Math.min(END - add.len, snap(minsAt(y) - add.len / 2)));
        const b = { id: -1, task: add.t.id, s, len: add.len };
        add.s = s; add.ok = !clash(s, add.len);
        add.prev.innerHTML = blockHTML(b); placeEl(add.prev, b); add.prev.classList.toggle('bad', !add.ok);
    }
    const endAdd = () => {
        if (!add) return;
        const { ghost, prev, item, ok, t, s, len } = add;
        ghost.remove(); prev.remove(); item.classList.remove('lift'); add = null;
        if (ok) { blocks.push({ id: ++uid, task: t.id, s, len }); dirty = true; renderBlocks(); }
        else if (prev.style.display !== 'none') toast('That spot overlaps something. Try a free gap.');
    };
    addEventListener('pointermove', moveAdd);
    addEventListener('resize', () => { if (open && stage === 'timeline') fitSide(); });
    addEventListener('pointerup', endAdd); addEventListener('pointercancel', endAdd); addEventListener('blur', endAdd);
    document.addEventListener('pointerdown', (ev) => {
        if (!open || stage !== 'timeline' || ev.target.closest('.blk') || ev.target.closest('.nfi')) return;
        if (editing || selected) clearSel();
    });
    document.addEventListener('keydown', (ev) => {   // Esc steps back from anywhere: editor → selected → nothing
        if (!open || stage !== 'timeline' || ev.key !== 'Escape' || (!editing && !selected)) return;
        if (editing) editing = null; else { selected = null; document.activeElement?.blur(); }
        renderBlocks(); ev.stopPropagation();
    }, true);

    // ---------- accept: write to time_blocks and the Planner calendar ----------
    const calTitle = (t) => (t.courseName ? `${t.title} · ${t.courseName}` : t.title);
    async function acceptAll() {
        if (!blocks.length && !st.removed.length) { toast('Nothing planned yet'); return; }
        const btn = root.querySelector('#m-accept'); btn.disabled = true; btn.textContent = 'Saving…';
        try {
            const today = dayKey();
            const iso = (m) => atMin(m).toISOString();
            const fresh = blocks.filter((b) => !b.dbId);
            const changed = blocks.filter((b) => b.dbId && (b.s !== b.orig.s || b.len !== b.orig.len || b.task !== b.orig.task));
            const syncs = [];
            if (fresh.length) {
                const { data, error } = await sb.from('time_blocks').insert(fresh.map((b) => ({ task_id: b.task, day: today, starts_at: iso(b.s), ends_at: iso(b.s + b.len), state: 'accepted' }))).select('id, task_id, starts_at, ends_at');
                if (error) throw error;
                data.forEach((r) => syncs.push({ key: r.id, title: calTitle(st.byId[r.task_id]), start: r.starts_at, end: r.ends_at }));
            }
            for (const b of changed) {
                const upd = { task_id: b.task, starts_at: iso(b.s), ends_at: iso(b.s + b.len) };
                const { error } = await sb.from('time_blocks').update(upd).eq('id', b.dbId);
                if (error) throw error;
                syncs.push({ key: b.dbId, title: calTitle(st.byId[b.task]), start: upd.starts_at, end: upd.ends_at, eventId: b.eventId });
            }
            for (const b of st.removed) {
                if (b.eventId) syncs.push({ key: b.dbId, remove: true, eventId: b.eventId });
                const { error } = await sb.from('time_blocks').delete().eq('id', b.dbId);
                if (error) throw error;
            }
            await sync(syncs.filter((x) => !x.remove), syncs.filter((x) => x.remove));
            toast(`${blocks.length} block${blocks.length === 1 ? '' : 's'} on today's plan`);
            open = false; root.innerHTML = ''; setBtn();
            onChange?.();
        } catch (e) { btn.disabled = false; renderSide(); showError(e); }
    }

    // mirror to the Planner calendar; the app still works if Calendar isn't connected
    async function sync(up, rm) {
        const all = [...up, ...rm];
        if (st.events === null || !all.length) return;
        try {
            const results = await calendar.syncBlocks(all);
            if (!results) return;
            const failed = results.filter((r) => r.error);
            await Promise.all(results.filter((r) => r.eventId && up.some((u) => u.key === r.key)).map((r) =>
                sb.from('time_blocks').update({ google_event_id: r.eventId }).eq('id', r.key)));
            if (failed.length) toast(`Saved, but ${failed.length} block${failed.length === 1 ? '' : 's'} didn't reach Google Calendar.`);
        } catch (e) { toast('Saved, but Google Calendar sync failed: ' + e.message); }
    }

    // ---------- render ----------
    function render() {
        if (!open || !st) return;
        if (stage === 'prep') {
            root.innerHTML = prepHtml();
            root.querySelectorAll('[data-left]').forEach((b) => (b.onclick = () => { choices[b.dataset.left] = b.dataset.v; render(); }));
            root.querySelectorAll('[data-pick]').forEach((b) => (b.onclick = () => {
                const id = b.dataset.pick;
                picks = picks.includes(id) ? picks.filter((x) => x !== id) : picks.length < 3 ? [...picks, id] : picks;
                render();
                root.querySelector(`[data-pick="${id}"]`)?.focus();
            }));
            root.querySelector('#m-toplan').onclick = applyPrep;
            return;
        }
        root.innerHTML = timelineHtml();
        drawStatic();
        wireTimeline();
        renderBlocks();
        // open the timeline at where suggestions start
        const tlb = root.querySelector('#m-tlb');
        if (tlb) tlb.scrollTop = Math.max(0, ((FROM - START) / 60) * HOURPX - 16);
    }

    function setBtn() {
        const btn = document.getElementById('todaybtn');
        if (btn) btn.textContent = open ? 'Back to Today' : 'Plan my day';
    }

    async function toggle() {
        open = !open;
        setBtn();
        if (!open) { root.innerHTML = ''; return; }
        root.innerHTML = '<p class="hint">Planning your day…</p>';
        await reload();
    }

    // open automatically before noon until the must-dos are set for today
    async function autoOpen() {
        const h = new Date().getHours();
        if (open || h < 5 || h >= 12) return;   // not between midnight and 5 AM: that's still last night
        if (dayModes?.get(dayKey()).kind === 'rest') return;   // a rest day: nothing to plan (doc U)
        const { data } = await sb.from('daily_plans').select('day').eq('day', dayKey()).maybeSingle();
        if (!data) await toggle();
    }

    // while the timeline is open, outside changes don't reset your edits; prep refreshes its lists
    async function refresh() {
        if (!open || (stage === 'timeline' && (dirty || blocks.some((b) => !b.dbId)))) return;
        if (stage === 'prep') { try { await load(); } catch (e) { return; } render(); }
    }

    return { toggle, autoOpen, refresh };
}
