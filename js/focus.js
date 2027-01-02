// Focus mode (doc T, build step 8). The timer engine is adapted from the college planner's Pomodoro
// (timestamp-based tick, chime, progress ring) and logs every session to focus_sessions so actual minutes feed
// the estimator. Actual minutes = time spent in WORK phases only; pauses and breaks are excluded.
// Guards: auto-pause when the page was asleep/closed too long, a check-in after a long pause,
// "keep going or take 10?" every 50 min in Flex, and an editable minutes field at Finish.
// The full-screen page around the timer (check-in, build animation, Today list, music, quick-add, orbs, closing)
// is focusscreen.js; this file draws the main card into it and owns the session.
import { createFocusScreen, ringSvg, RING_CIRC } from './focusscreen.js';
import { dot, subjectOf } from './subjects.js';
// a session's start as ms, rounded UP: the server keeps microseconds, so a finish clamped to the start
// must land at or after it (the table checks ended_at >= started_at)
const startMs = (x) => Math.ceil(Date.parse(x.startedAt)) + 1;
import { plannerDay, plannerDate, noteTakenOff } from './day.js';

const MODES = { '25/5': [25, 5], '50/10': [50, 10], flex: null };
const CIRC = RING_CIRC;
const LS_KEY = 'planner.focus.v1';
const MODE_KEY = 'planner.focus.mode';

/* ── chime (from the college planner) ── */
function playChime(isBreakEnd = false) {
    try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const notes = isBreakEnd ? [523.25, 659.25, 783.99] : [783.99, 659.25, 523.25];
        notes.forEach((freq, i) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain); gain.connect(ctx.destination);
            osc.type = 'sine'; osc.frequency.value = freq;
            const t = ctx.currentTime + i * 0.22;
            gain.gain.setValueAtTime(0, t);
            gain.gain.linearRampToValueAtTime(0.18, t + 0.04);
            gain.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
            osc.start(t); osc.stop(t + 0.6);
        });
    } catch (e) { /* audio not available */ }
}

const fmtClock = (secs) => {
    secs = Math.max(0, Math.round(secs));
    const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60), s = secs % 60;
    return (h ? `${h}:${String(m).padStart(2, '0')}` : String(m).padStart(2, '0')) + ':' + String(s).padStart(2, '0');
};

const FLEX_CHECK_MIN = 50;
const BREAK_MIN = 10;

export function createFocus({ sb, esc, toast, showError, onChange, getPauseCheckMin = () => 15, loadToday, getCutoff, addTask, dayEnd }) {
    let s = null;        // the running session
    let interval = null;
    let pauseTimer = null;
    let switchTo = null; // a task picked from the Today list while a session was running
    const fmtT = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const screen = createFocusScreen({
        esc, loadToday, getCutoff, addTask,
        onExit: () => exit(),
        onPickTask: (t) => pick(t),
        onFinishDay: () => finishDay(),
    });
    const root = screen.main;
    const bar = document.getElementById('focusbar');

    const save = () => { try { s ? localStorage.setItem(LS_KEY, JSON.stringify(s)) : localStorage.removeItem(LS_KEY); } catch (e) {} };
    const loadLocal = () => { try { return JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) { return null; } };
    const lastMode = () => { try { const m = localStorage.getItem(MODE_KEY); return m in MODES ? m : '25/5'; } catch (e) { return '25/5'; } };
    const subOf = (t) => (t.subj !== undefined ? t.subj : subjectOf(t.courses));
    // "due today" / "overdue" relative to the planner day, not the calendar date
    const dueText = (d) => {
        const diff = Math.round((new Date(new Date(d).toDateString()) - plannerDate()) / 86400000);
        return diff < 0 ? 'overdue' : diff === 0 ? 'due today' : diff === 1 ? 'due tomorrow' : `due ${new Date(d).toLocaleDateString([], { weekday: 'short' })}`;
    };
    const metaOf = (t) => [t.importance === 'must' ? 'must' : '', t.estimate_min ? `${t.estimate_min} min` : '',
        t.due_at ? dueText(t.due_at) : ''].filter(Boolean).join(' · ');

    // work seconds so far, including the current running stretch
    const workSecs = () => s.workSeconds + (s.running && s.phase === 'work' ? (Date.now() - s.workRunStart) / 1000 : 0);

    /* ── opening: Start on a task ── */
    async function open(task) {
        task = { ...task, subj: subOf(task) };
        if (s) {                      // a session is already going: straight back to its timer
            renderRunning();
            await screen.openResume({ id: s.taskId, title: s.title, subj: s.subj });
            return;
        }
        const a = await screen.openCheckin(task);
        if (!a) return;
        await start(task, a, { build: true });
    }

    // create the session; the timer only starts once the screen has finished building
    async function start(task, a, { build }) {
        const mode = lastMode();
        const row = {
            task_id: task.id, course_id: task.course_id ?? null, task_type: task.type ?? null,
            gut_estimate_min: a.gut, understanding_before: a.und ?? null, units_planned: a.units ?? null, mode,
        };
        const { data, error } = await sb.from('focus_sessions').insert(row).select('id, started_at').single();
        if (error) { showError(error); await screen.close(); return; }
        s = {
            id: data.id, startedAt: data.started_at, taskId: task.id, title: task.title, subj: task.subj, meta: metaOf(task), mode,
            unitsPlanned: row.units_planned, phase: 'work', running: false, starting: true,
            workSeconds: 0, workRunStart: null, phaseEnd: null,
            pausedLeft: MODES[mode] ? MODES[mode][0] * 60 : null, lastSeen: Date.now(), nextCheck: FLEX_CHECK_MIN * 60, prompt: null, notes: '',
        };
        save();
        renderRunning();
        if (build) await screen.build(); else await screen.redraw(task.subj);
        if (!s) return;
        s.starting = false;
        resume();
        screen.refreshSide(s.taskId, { quiet: true });
    }

    /* ── the main card while a session runs ── */
    function renderRunning() {
        const modes = [['25/5', '25 / 5'], ['50/10', '50 / 10'], ['flex', 'Flex']];
        root.innerHTML = `
      <div class="fm-task stg">${dot(s.subj, 40)}<div><div class="tt">${esc(s.title)}</div><div class="ss">${esc(s.meta || '')}</div></div></div>
      <div id="fm-ringslot"><div class="ring">${ringSvg('t-ring')}<div class="ctr"><div class="dig" id="t-display">25:00</div><div class="lab" id="t-label">FOCUS</div></div></div></div>
      <div class="focus-prompt fm-prompt" id="t-prompt" hidden></div>
      <div class="stg"><div class="seg" id="t-mode" role="group" aria-label="Timer mode">${modes.map(([v, l]) => `<button type="button" data-m="${v}"${s.mode === v ? ' class="on"' : ''}>${l}</button>`).join('')}</div></div>
      <div class="fbtns stg"><button class="btn" type="button" id="t-toggle">Pause</button><button class="btn fin" type="button" id="t-finish">Finish task</button><button class="btn" type="button" id="t-break">Take a break</button></div>
      <div class="fm-worked stg" id="t-worked"></div>
      <div class="notes stg"><div class="h">Session notes <button type="button" class="linkbtn" id="t-discard">discard this session</button></div>
        <textarea id="t-notes" placeholder="what slowed you down, what to remember…">${esc(s.notes || '')}</textarea></div>`;
        root.querySelector('#t-toggle').onclick = () => (s.running ? pause() : resume());
        root.querySelector('#t-finish').onclick = () => finish();
        root.querySelector('#t-break').onclick = takeBreak;
        root.querySelector('#t-discard').onclick = discard;
        root.querySelector('#t-mode').onclick = (e) => { const b = e.target.closest('[data-m]'); if (b) setMode(b.dataset.m); };
        let nt = 0;
        root.querySelector('#t-notes').oninput = (e) => { s.notes = e.target.value; clearTimeout(nt); nt = setTimeout(save, 400); };
        // the build animation brings these in one by one; any other redraw shows them straight away
        if (!s.starting) root.querySelectorAll('.stg').forEach((e) => e.classList.add('in'));
        paint();
        renderPrompt();
    }

    // Pomodoro / Flex on the focus screen. Switching starts a fresh work stretch in the new mode.
    async function setMode(m) {
        if (!s || s.mode === m || s.phase === 'break' || s.starting) return;
        const now = Date.now();
        if (s.running && s.phase === 'work') { s.workSeconds += (now - s.workRunStart) / 1000; s.workRunStart = now; }
        s.mode = m;
        if (MODES[m]) { s.phaseEnd = s.running ? now + MODES[m][0] * 60000 : null; s.pausedLeft = s.running ? null : MODES[m][0] * 60; }
        else { s.phaseEnd = null; s.pausedLeft = null; s.nextCheck = Math.ceil(workSecs() / 60 / FLEX_CHECK_MIN + 0.0001) * FLEX_CHECK_MIN * 60; }
        try { localStorage.setItem(MODE_KEY, m); } catch (e) {}
        save();
        root.querySelectorAll('#t-mode [data-m]').forEach((b) => b.classList.toggle('on', b.dataset.m === m));
        paint();
        const { error } = await sb.from('focus_sessions').update({ mode: m }).eq('id', s.id);
        if (error) showError(error);
    }

    // Take a break: in Pomodoro, jump to this round's break; in Flex, the same 10-min break the 50-min check offers
    function takeBreak() {
        if (!s || s.starting) return;
        const len = MODES[s.mode];
        if (len && s.phase === 'work') {
            if (!s.running) resume();
            const now = Date.now();
            s.workSeconds += (now - s.workRunStart) / 1000; s.workRunStart = null;
            s.phase = 'break'; s.phaseEnd = now + len[1] * 60000;
            save(); paint();
        } else if (!len) {
            if (s.running) pause();
            s.breakUntil = Date.now() + BREAK_MIN * 60000; save();
            armPauseCheck(); paint();
        }
    }

    /* ── check-ins: away, long pause, 50-min in Flex ── */
    function renderPrompt() {
        const box = root.querySelector('#t-prompt');
        if (!box) return;
        const p = s && s.prompt;
        if (!p) { box.hidden = true; box.innerHTML = ''; return; }
        const texts = {
            away: () => `Looks like you were away ${fmtT(p.from)}–${fmtT(p.to)}, so the timer paused at ${fmtT(p.from)}.`,
            paused: () => `Paused for ${getPauseCheckMin()} min. Still working on this?`,
            flex: () => `${Math.round(workSecs() / 60)} min in. Keep going or take ${BREAK_MIN}?`,
            breakover: () => `Break's over.`,
        };
        const buttons = {
            away: [['count', 'I was working, count it'], ['stay', 'Keep paused']],
            paused: [['resume', 'Resume'], ['finish', 'Finish']],
            flex: [['keep', 'Keep going'], ['break', `Take ${BREAK_MIN}`]],
            breakover: [['resume', 'Resume'], ['finish', 'Finish']],
        };
        box.hidden = false;
        box.innerHTML = `<span>${texts[p.kind]()}</span>` +
            buttons[p.kind].map(([k, label]) => `<button type="button" data-p="${k}">${label}</button>`).join('');
        box.querySelectorAll('[data-p]').forEach((btn) => (btn.onclick = () => answer(btn.dataset.p)));
    }

    function setPrompt(kind, extra = {}) { s.prompt = { kind, ...extra }; save(); renderPrompt(); }
    function clearPrompt() { if (s) { s.prompt = null; save(); } renderPrompt(); }

    function answer(k) {
        const p = s.prompt;
        if (k === 'count' && p?.kind === 'away') {
            if (p.phase === 'work') s.workSeconds += (p.to - p.from) / 1000;
            clearPrompt(); resume(); return;
        }
        if (k === 'stay') { s.pausedAt = Date.now(); clearPrompt(); armPauseCheck(); return; }   // restart the 15-min clock from now
        if (k === 'resume') { clearPrompt(); resume(); return; }
        if (k === 'finish') { clearPrompt(); finish(); return; }
        if (k === 'keep') { s.nextCheck += FLEX_CHECK_MIN * 60; clearPrompt(); return; }
        if (k === 'break') {
            s.nextCheck += FLEX_CHECK_MIN * 60; clearPrompt(); pause();
            s.breakUntil = Date.now() + BREAK_MIN * 60000; save();
            armPauseCheck();
        }
    }

    // one timer for "you've been paused a while" (or "break's over" after Take 10)
    function armPauseCheck() {
        clearTimeout(pauseTimer);
        if (!s || s.running) return;
        const breakLeft = s.breakUntil ? s.breakUntil - Date.now() : 0;
        const since = Date.now() - (s.pausedAt || Date.now());
        const wait = breakLeft > 0 ? breakLeft : Math.max(0, getPauseCheckMin() * 60000 - since);
        pauseTimer = setTimeout(() => {
            if (!s || s.running || s.prompt) return;
            playChime(true);
            if (s.breakUntil) { s.breakUntil = null; setPrompt('breakover'); } else setPrompt('paused');
        }, wait);
    }

    function paint() {
        paintBar();
        if (!s || !root.querySelector('#t-display')) return;
        const len = MODES[s.mode];
        const isBreak = s.phase === 'break' || (!len && !s.running && s.breakUntil > Date.now());
        let shown, pct;
        if (!len) {                                                          // flex: count up, full ring
            shown = s.breakUntil > Date.now() && !s.running ? (s.breakUntil - Date.now()) / 1000 : workSecs(); pct = 1;
        } else {
            const left = s.running ? (s.phaseEnd - Date.now()) / 1000 : s.pausedLeft;
            const total = (s.phase === 'break' ? len[1] : len[0]) * 60;
            shown = Math.ceil(left); pct = Math.max(0, left / total);
        }
        root.querySelector('#t-display').textContent = fmtClock(shown);
        const label = root.querySelector('#t-label');
        const flexBreak = !len && !s.running && s.breakUntil > Date.now();
        label.textContent = s.starting ? 'FOCUS' : flexBreak ? 'BREAK' : !s.running ? 'PAUSED' : s.phase === 'break' ? 'BREAK' : 'FOCUS';
        root.querySelector('.ring').classList.toggle('break-mode', isBreak);
        root.querySelector('#t-ring').style.strokeDashoffset = CIRC * (1 - pct);
        root.querySelector('#t-worked').textContent = s.starting ? '' : `Worked ${Math.floor(workSecs() / 60)} min`;
        root.querySelector('#t-toggle').textContent = s.running || s.starting ? 'Pause' : 'Resume';
        const brk = root.querySelector('#t-break'); if (brk) brk.disabled = isBreak;
    }

    // the small bar on Today while a session exists and focus is closed
    function paintBar() {
        if (!bar) return;
        if (!s || screen.isOpen()) { if (!bar.hidden) { bar.hidden = true; bar.innerHTML = ''; } return; }
        const len = MODES[s.mode];
        const t = !len ? fmtClock(workSecs()) : fmtClock(s.running ? (s.phaseEnd - Date.now()) / 1000 : s.pausedLeft);
        const state = !s.running ? 'paused' : s.phase === 'break' ? 'on a break' : len ? 'left' : 'so far';
        if (bar.hidden || !bar.querySelector('.fb-t')) {
            bar.hidden = false;
            bar.innerHTML = `${dot(s.subj, 22)}<span class="fb-n">${esc(s.title)}</span><span class="fb-t"></span><button class="btn sm primary" type="button">Back to focus</button>`;
            bar.querySelector('button').onclick = () => open({ id: s.taskId, title: s.title, subj: s.subj });
        }
        bar.querySelector('.fb-t').textContent = `${t} ${state}`;
    }

    // timestamp-based tick (from the college planner): accurate even when the tab sleeps
    function tick() {
        if (!s || !s.running) return;
        const nowMs = Date.now();
        // the page was asleep or closed: pause as of when it was last seen, then ask
        if (s.lastSeen && nowMs - s.lastSeen > getPauseCheckMin() * 60000) {
            const at = s.lastSeen, phase = s.phase;
            if (phase === 'work') { s.workSeconds += Math.max(0, (Math.min(at, s.phaseEnd ?? at) - s.workRunStart) / 1000); s.workRunStart = null; }
            s.pausedLeft = s.phaseEnd ? Math.max(0, (s.phaseEnd - at) / 1000) : null;
            s.running = false; s.pausedAt = at;
            clearInterval(interval);
            setPrompt('away', { from: at, to: nowMs, phase });
            paint();
            return;
        }
        if (nowMs - (s.savedAt || 0) > 5000) { s.lastSeen = nowMs; s.savedAt = nowMs; save(); } else s.lastSeen = nowMs;
        if (s.mode === 'flex' && !s.prompt && workSecs() >= s.nextCheck) { playChime(false); setPrompt('flex'); }
        const len = MODES[s.mode];
        if (len && Date.now() >= s.phaseEnd) {
            if (s.phase === 'work') {
                s.workSeconds += (s.phaseEnd - s.workRunStart) / 1000;
                s.workRunStart = null;
                s.phase = 'break';
                s.phaseEnd += len[1] * 60000;
                playChime(false);
            } else {
                s.phase = 'work';
                s.workRunStart = s.phaseEnd;
                s.phaseEnd += len[0] * 60000;
                playChime(true);
            }
            save();
        }
        paint();
    }

    function run() {
        clearInterval(interval);
        interval = setInterval(tick, 250);
        tick();
    }

    function pause() {
        if (s.phase === 'work') { s.workSeconds += (Date.now() - s.workRunStart) / 1000; s.workRunStart = null; }
        s.pausedLeft = s.phaseEnd ? (s.phaseEnd - Date.now()) / 1000 : null;
        s.running = false;
        s.pausedAt = Date.now();
        clearInterval(interval);
        save(); paint();
        armPauseCheck();
    }

    function resume() {
        const now = Date.now();
        if (MODES[s.mode] && s.pausedLeft != null) s.phaseEnd = now + s.pausedLeft * 1000;
        if (s.phase === 'work') s.workRunStart = now;
        s.pausedLeft = null;
        s.running = true;
        s.pausedAt = null; s.breakUntil = null; s.lastSeen = now;
        clearTimeout(pauseTimer);
        save(); run();
    }

    /* ── finishing ── */
    function finish({ outcome: preset } = {}) {
        if (!s) return;
        if (s.running) pause();
        clearTimeout(pauseTimer);
        s.prompt = null;
        s.finishedAt = s.finishedAt || new Date().toISOString();
        save();
        const partial = preset === 'partial';
        root.innerHTML = `
      <div class="fm-task in stg">${dot(s.subj, 40)}<div><div class="tt">${esc(s.title)}</div><div class="ss">${partial && switchTo ? `switching to ${esc(switchTo.title)}` : 'how did it go?'}</div></div></div>
      <form id="ffinish" class="fm-finish">
        <label>Minutes worked <input id="f-mins" type="number" min="0" step="1" value="${Math.round(s.workSeconds / 60)}" required></label>
        <label>Outcome <select id="f-outcome"><option value="done"${partial ? '' : ' selected'}>Done</option><option value="partial"${partial ? ' selected' : ''}>Not done yet</option></select></label>
        <label>Problems done <input id="f-done" type="number" min="0" value="${s.unitsPlanned ?? ''}"></label>
        <label>Worth it? <select id="f-worth"><option value="needed">Needed</option><option value="partly">Partly</option><option value="not_needed">Didn't need</option></select></label>
        <label class="inline"><input id="f-taskdone" type="checkbox"${partial ? '' : ' checked'}> Mark task done</label>
        <label class="wide">Notes <textarea id="f-notes" rows="3" placeholder="What slowed you down, what to remember next time…">${esc(s.notes || '')}</textarea></label>
        <div class="fbtns"><button class="btn" type="button" id="f-back">Back to the timer</button><button class="btn primary">Save</button></div>
      </form>`;
        const outcome = root.querySelector('#f-outcome');
        outcome.onchange = () => (root.querySelector('#f-taskdone').checked = outcome.value === 'done');
        root.querySelector('#f-back').onclick = () => { delete s.finishedAt; switchTo = null; save(); renderRunning(); root.querySelectorAll('.stg').forEach((e) => e.classList.add('in')); };
        root.querySelector('#ffinish').onsubmit = async (e) => {
            e.preventDefault();
            // clamp so a slightly-behind device clock can't end a session before the server says it started
            const ended = Math.max(Date.parse(s.finishedAt), startMs(s));
            const elapsed = (ended - startMs(s)) / 1000;
            // your correction wins; it can't exceed the time between start and finish
            const worked = Math.min(elapsed, Math.max(0, (parseFloat(root.querySelector('#f-mins').value) || 0) * 60));
            const doneVal = root.querySelector('#f-done').value;
            const { error } = await sb.from('focus_sessions').update({
                ended_at: new Date(ended).toISOString(),
                paused_seconds: Math.max(0, Math.round(elapsed - worked)),
                outcome: outcome.value,
                units_done: doneVal === '' ? null : parseInt(doneVal, 10),
                worth_it: root.querySelector('#f-worth').value,
                notes: root.querySelector('#f-notes').value.trim() || null,
            }).eq('id', s.id);
            if (error) return showError(error);
            const markDone = root.querySelector('#f-taskdone').checked;
            if (markDone) {
                const { error: e2 } = await sb.from('tasks').update({ status: 'done', completed_at: s.finishedAt }).eq('id', s.taskId);
                if (e2) return showError(e2);
                // stamp the task's blocks on Today's plan too, so Today's progress and tomorrow's recap count it
                // (if this fails, e.g. before migration 008, the task is still done; Today just shows it unstamped)
                await sb.from('time_blocks').update({ state: 'done' }).eq('task_id', s.taskId).eq('day', plannerDay()).eq('state', 'accepted');
            } else await takeOffRemaining(s.taskId, worked / 60);
            toast(`Logged ${Math.round(worked / 60)} min on "${s.title}"`);
            const was = s.taskId;
            s = null; save();
            onChange();
            await screen.refreshSide(null, { quiet: true });
            const next = switchTo || screen.nextTask(was);
            switchTo = null;
            if (next) renderNext(next);
            else if (screen.isBonus()) finishDay();                       // no bonus tasks left: the glow, then the Finish scene
            else {
                const day = screen.dayStats();
                // the last of today's tasks: the day-complete animation (once a day; a day with nothing done gets none)
                if (day.done.length && !dayEnd.isDone()) { root.innerHTML = ''; dayEnd.play({ ...day, hasAhead: screen.hasUpcoming() }); }
                else { root.innerHTML = ''; await screen.close(); }
            }
        };
    }

    // the next task: a one-line guess and Start (no full check-in)
    function renderNext(t) {
        t = { ...t, subj: subOf(t) };
        screen.setColours(t.subj);
        const est = t.estimate_source === 'manual' && t.estimate_min ? t.estimate_min : '';
        root.innerHTML = `
      <div class="fm-task stg in">${dot(t.subj, 40)}<div><div class="ss up">Up next</div><div class="tt">${esc(t.title)}</div><div class="ss">${esc(metaOf(t))}</div></div></div>
      <form class="fm-nextform stg in" id="fnext">
        <label>Your guess <input id="n-gut" type="number" min="1" max="600" value="${est}" placeholder="e.g. 40" required> min</label>
        <button class="btn primary" type="submit">Start</button>
      </form>
      <button type="button" class="linkbtn fm-close" id="n-close">Close focus for now</button>`;
        const inp = root.querySelector('#n-gut');
        setTimeout(() => inp.focus({ preventScroll: true }), 50);
        root.querySelector('#fnext').onsubmit = async (e) => {
            e.preventDefault();
            const gut = parseInt(inp.value, 10);
            if (!gut) return;
            await start(t, { gut }, { build: false });
            root.querySelectorAll('.stg').forEach((x) => x.classList.add('in'));
        };
        root.querySelector('#n-close').onclick = () => screen.close();
        screen.refreshSide(t.id, { quiet: true });
    }

    // Get ahead (from the day-complete animation): focus again, in gold, with upcoming tasks by score
    async function getAhead(dur) {
        await screen.showBonus(dur);
        const t = screen.nextTask(null);
        if (t) renderNext(t); else finishDay();
    }
    // Finish for the day during the bonus round (or when it runs out): a short glow, then the Finish scene
    async function finishDay() {
        if (s) await endNow();
        await dayEnd.finishNow(screen.dayStats());
    }
    // save the session as it stands (not done yet), without the finish form
    async function endNow() {
        if (s.running) pause();
        clearTimeout(pauseTimer);
        const startedMs = startMs(s), endMs = Math.max(Date.now(), startedMs), worked = s.workSeconds || 0;
        const { error } = await sb.from('focus_sessions').update({
            ended_at: new Date(endMs).toISOString(),
            paused_seconds: Math.max(0, Math.round((endMs - startedMs) / 1000 - worked)),
            outcome: 'partial', notes: s.notes?.trim() || null,
        }).eq('id', s.id);
        if (error) return showError(error);
        await takeOffRemaining(s.taskId, worked / 60);
        s = null; save(); paint(); onChange();
    }
    // the Finish scene covers everything: close focus underneath it
    function rest() { screen.hideNow(); root.innerHTML = ''; paint(); }

    // a task picked from the Today list
    function pick(t) {
        if (s && !s.finishedAt) { switchTo = t; finish({ outcome: 'partial' }); return; }
        if (s && s.finishedAt) { switchTo = t; return; }
        renderNext(t);
    }

    // Exit focus: if the timer is running, ask first; a paused session stays and reopens from Start
    async function exit() {
        if (s && s.running) { screen.askExit(async () => { pause(); await screen.close(); paint(); }); return; }
        await screen.close();
        paint();
    }

    async function discard() {
        clearInterval(interval);
        clearTimeout(pauseTimer);
        const { error } = await sb.from('focus_sessions').delete().eq('id', s.id);
        if (error) return showError(error);
        s = null; save();
        toast('Session discarded');
        await screen.close();
        paint();
    }

    /* ── restore after a refresh: the session waits on Today's bar until you go back to it ── */
    async function restore() {
        const { data, error } = await sb.from('focus_sessions')
            .select('id, started_at, task_id, mode, units_planned, tasks(title, importance, estimate_min, remaining_min, due_at, courses(name, aliases))')
            .is('ended_at', null).order('started_at', { ascending: false }).limit(1);
        if (error) return showError(error);
        const open = data[0];
        if (!open) { s = null; save(); paint(); return; }
        const local = loadLocal();
        s = local && local.id === open.id ? local : {
            id: open.id, startedAt: open.started_at, taskId: open.task_id, title: open.tasks?.title ?? 'Session',
            mode: open.mode, unitsPlanned: open.units_planned, phase: 'work', running: false,
            workSeconds: 0, workRunStart: null, phaseEnd: null, pausedLeft: MODES[open.mode] ? MODES[open.mode][0] * 60 : null,
        };
        if (s.subj === undefined) s.subj = subjectOf(open.tasks?.courses);
        if (s.meta === undefined && open.tasks) s.meta = metaOf(open.tasks);
        if (s.starting) { s.starting = false; save(); }
        // left open on an earlier planner day: save what was worked as "not done yet" and let the task come back
        // tomorrow as a leftover, instead of keeping yesterday's timer on the focus bar
        if (plannerDay(new Date(s.startedAt)) !== plannerDay()) return closeStale(open);
        // reloaded while the Finish form was open: the form is gone, so it's the timer again (a kept finishedAt made
        // the Today list ignore clicks and capped the next Finish at the old time)
        if (s.finishedAt) { delete s.finishedAt; save(); }
        renderRunning();
        if (s.running) run(); else if (!s.prompt) armPauseCheck();
        paint();
    }

    async function closeStale(open) {
        const startedMs = startMs(s);
        // work up to the last moment the page saw it (a timer left running stopped counting then)
        const lastMs = Math.max(startedMs, s.lastSeen || s.pausedAt || startedMs);
        let worked = s.workSeconds || 0;
        if (s.running && s.phase === 'work' && s.workRunStart) worked += Math.max(0, (lastMs - s.workRunStart) / 1000);
        const endMs = Math.max(lastMs, startedMs + worked * 1000);
        const { error } = await sb.from('focus_sessions').update({
            ended_at: new Date(endMs).toISOString(),
            paused_seconds: Math.max(0, Math.round((endMs - startedMs) / 1000 - worked)),
            outcome: 'partial',
            notes: [s.notes?.trim(), 'saved automatically the next day'].filter(Boolean).join(' · '),
        }).eq('id', s.id);
        if (error) return showError(error);
        await takeOffRemaining(s.taskId, worked / 60, open.tasks);
        const title = s.title, mins = Math.round(worked / 60);
        s = null; save(); paint();
        toast(`Yesterday's focus on "${title}" was saved · ${mins >= 60 ? `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m` : `${mins} min`} logged`);
        onChange();
    }

    // a task left unfinished: take the minutes already worked off what's left, so tomorrow's plan suggests the rest
    async function takeOffRemaining(taskId, workedMin, t) {
        if (!t) {
            const { data } = await sb.from('tasks').select('estimate_min, remaining_min').eq('id', taskId).maybeSingle();
            t = data;
        }
        const left = t?.remaining_min ?? t?.estimate_min;
        if (!left || workedMin < 1) return;
        const { error } = await sb.from('tasks').update({ remaining_min: Math.max(10, Math.round(left - workedMin)) }).eq('id', taskId);
        if (error) showError(error);
        else noteTakenOff(taskId, workedMin);
    }

    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') tick(); });

    // for event reminders (doc P): the timer is only ever paused when you press Pause timer
    const isRunning = () => !!(s && s.running);
    function pauseForReminder() { if (s && s.running) { pause(); paint(); } }

    return { open, restore, isRunning, pauseTimer: pauseForReminder, getAhead, rest };
}
