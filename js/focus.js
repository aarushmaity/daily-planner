// Focus timer — adapted from the college planner's Pomodoro (timestamp-based tick, chime, progress ring).
// New: logs every session to focus_sessions so actual minutes feed the estimator.
// Actual minutes = time spent in WORK phases only; pauses and breaks are excluded.
// Guards: auto-pause when the page was asleep/closed too long, a check-in after a long pause,
// "keep going or take 10?" every 50 min in Flex, and an editable minutes field at Finish.

const MODES = { '25/5': [25, 5], '50/10': [50, 10], flex: null };
const CIRC = 2 * Math.PI * 80;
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

export function createFocus({ sb, esc, toast, showError, onChange, getPauseCheckMin = () => 15 }) {
    const root = document.getElementById('focus');
    let s = null;        // the running session
    let interval = null;
    let pauseTimer = null;
    const fmtT = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

    const save = () => { try { s ? localStorage.setItem(LS_KEY, JSON.stringify(s)) : localStorage.removeItem(LS_KEY); } catch (e) {} };
    const loadLocal = () => { try { return JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) { return null; } };

    // work seconds so far, including the current running stretch
    const workSecs = () => s.workSeconds + (s.running && s.phase === 'work' ? (Date.now() - s.workRunStart) / 1000 : 0);

    /* ── step 1: before starting ── */
    function openSetup(task) {
        if (s) { toast('Finish or discard the current session first.'); return; }
        // carry over your own estimate from quick-add (~45m); it was a blind guess, so it doesn't anchor you
        const gut = task.estimate_source === 'manual' && task.estimate_min ? task.estimate_min : '';
        let lastMode = '25/5';
        try { lastMode = localStorage.getItem(MODE_KEY) || lastMode; } catch (e) {}
        const opt = (v, label) => `<option value="${v}"${v === lastMode ? ' selected' : ''}>${label}</option>`;
        root.innerHTML = `
      <div class="focus-card">
        <div class="focus-title">${esc(task.title)}</div>
        <form id="fsetup" class="focus-form">
          <label>Your guess (min) <input id="f-gut" type="number" min="1" max="600" placeholder="e.g. 40" value="${gut}" required></label>
          <label>Understanding <select id="f-und"><option value="">–</option>${[1, 2, 3, 4, 5].map((n) => `<option>${n}</option>`).join('')}</select></label>
          <label>Problems <input id="f-units" type="number" min="0" value="${task.units ?? ''}"></label>
          <label>Mode <select id="f-mode">${opt('25/5', '25/5')}${opt('50/10', '50/10')}${opt('flex', 'Flex')}</select></label>
          <div class="focus-btns"><button type="button" id="f-cancel">Cancel</button><button class="primary">Start</button></div>
        </form>
        <p class="hint">Guess before you start. The app will learn how far off your guesses run.</p>
      </div>`;
        root.querySelector(gut ? '#f-und' : '#f-gut').focus();
        root.querySelector('#f-cancel').onclick = () => (root.innerHTML = '');
        root.querySelector('#fsetup').onsubmit = (e) => { e.preventDefault(); start(task); };
    }

    async function start(task) {
        const mode = root.querySelector('#f-mode').value;
        try { localStorage.setItem(MODE_KEY, mode); } catch (e) {}
        const row = {
            task_id: task.id,
            course_id: task.course_id ?? null,
            task_type: task.type ?? null,
            gut_estimate_min: parseInt(root.querySelector('#f-gut').value, 10) || null,
            understanding_before: parseInt(root.querySelector('#f-und').value, 10) || null,
            units_planned: root.querySelector('#f-units').value === '' ? null : parseInt(root.querySelector('#f-units').value, 10),
            mode,
        };
        const { data, error } = await sb.from('focus_sessions').insert(row).select('id, started_at').single();
        if (error) return showError(error);
        const now = Date.now();
        s = {
            id: data.id, startedAt: data.started_at, taskId: task.id, title: task.title, mode,
            unitsPlanned: row.units_planned, phase: 'work', running: true,
            workSeconds: 0, workRunStart: now,
            phaseEnd: MODES[mode] ? now + MODES[mode][0] * 60000 : null,
            pausedLeft: null, lastSeen: now, nextCheck: FLEX_CHECK_MIN * 60, prompt: null,
        };
        save();
        renderRunning();
        run();
    }

    /* ── step 2: running ── */
    function renderRunning() {
        root.innerHTML = `
      <div class="focus-card">
        <div class="focus-title">${esc(s.title)}</div>
        <div class="timer-ring">
          <svg viewBox="0 0 180 180" width="180" height="180">
            <circle class="timer-ring-track" cx="90" cy="90" r="80"/>
            <circle class="timer-ring-fill" id="t-ring" cx="90" cy="90" r="80"
              stroke-dasharray="${CIRC}" stroke-dashoffset="0" transform="rotate(-90 90 90)"/>
          </svg>
          <div class="timer-center"><div class="timer-display" id="t-display">00:00</div><div class="timer-mode-label" id="t-label">FOCUS</div></div>
        </div>
        <div class="focus-meta" id="t-worked"></div>
        <div class="focus-prompt" id="t-prompt" hidden></div>
        <div class="focus-btns">
          <button type="button" id="t-discard">Discard</button>
          <button type="button" id="t-toggle" class="primary">Pause</button>
          <button type="button" id="t-finish">Finish</button>
        </div>
      </div>`;
        root.querySelector('#t-toggle').onclick = () => (s.running ? pause() : resume());
        root.querySelector('#t-finish').onclick = finish;
        root.querySelector('#t-discard').onclick = discard;
        paint();
        renderPrompt();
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
        if (!s || !root.querySelector('#t-display')) return;
        const len = MODES[s.mode];
        const isBreak = s.phase === 'break';
        let shown, pct;
        if (!len) { shown = workSecs(); pct = 1; }                       // flex: count up, full ring
        else {
            const left = s.running ? (s.phaseEnd - Date.now()) / 1000 : s.pausedLeft;
            const total = (isBreak ? len[1] : len[0]) * 60;
            shown = Math.ceil(left); pct = Math.max(0, left / total);
        }
        const disp = root.querySelector('#t-display');
        disp.textContent = fmtClock(shown);
        disp.className = 'timer-display' + (isBreak ? ' break-mode' : '');
        const label = root.querySelector('#t-label');
        label.textContent = !s.running ? 'PAUSED' : isBreak ? 'BREAK' : 'FOCUS';
        label.className = 'timer-mode-label' + (isBreak ? ' break-mode' : '');
        const ring = root.querySelector('#t-ring');
        ring.style.strokeDashoffset = CIRC * (1 - pct);
        ring.setAttribute('class', 'timer-ring-fill' + (isBreak ? ' break-mode' : ''));
        root.querySelector('#t-worked').textContent = `Worked ${Math.floor(workSecs() / 60)} min`;
        root.querySelector('#t-toggle').textContent = s.running ? 'Pause' : 'Resume';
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
        if (s.phaseEnd) s.phaseEnd = now + s.pausedLeft * 1000;
        if (s.phase === 'work') s.workRunStart = now;
        s.pausedLeft = null;
        s.running = true;
        s.pausedAt = null; s.breakUntil = null; s.lastSeen = now;
        clearTimeout(pauseTimer);
        save(); run();
    }

    /* ── step 3: finish ── */
    function finish() {
        if (s.running) pause();
        clearTimeout(pauseTimer);
        s.prompt = null;
        s.finishedAt = s.finishedAt || new Date().toISOString();
        save();
        root.innerHTML = `
      <div class="focus-card">
        <div class="focus-title">${esc(s.title)}</div>
        <form id="ffinish" class="focus-form">
          <label>Minutes worked <input id="f-mins" type="number" min="0" step="1" value="${Math.round(s.workSeconds / 60)}" required></label>
          <label>Outcome <select id="f-outcome"><option value="done">Done</option><option value="partial">Not done yet</option></select></label>
          <label>Problems done <input id="f-done" type="number" min="0" value="${s.unitsPlanned ?? ''}"></label>
          <label>Worth it? <select id="f-worth"><option value="needed">Needed</option><option value="partly">Partly</option><option value="not_needed">Didn't need</option></select></label>
          <label class="inline"><input id="f-taskdone" type="checkbox" checked> Mark task done</label>
          <label class="wide">Notes <textarea id="f-notes" rows="3" placeholder="What slowed you down, what to remember next time…"></textarea></label>
          <div class="focus-btns"><button type="button" id="f-back">Back</button><button class="primary">Save</button></div>
        </form>
      </div>`;
        const outcome = root.querySelector('#f-outcome');
        outcome.onchange = () => (root.querySelector('#f-taskdone').checked = outcome.value === 'done');
        root.querySelector('#f-back').onclick = () => { delete s.finishedAt; save(); renderRunning(); };
        root.querySelector('#ffinish').onsubmit = async (e) => {
            e.preventDefault();
            // clamp so a slightly-behind device clock can't end a session before the server says it started
            const ended = Math.max(Date.parse(s.finishedAt), Date.parse(s.startedAt));
            const elapsed = (ended - Date.parse(s.startedAt)) / 1000;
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
            if (root.querySelector('#f-taskdone').checked) {
                const { error: e2 } = await sb.from('tasks').update({ status: 'done', completed_at: s.finishedAt }).eq('id', s.taskId);
                if (e2) return showError(e2);
            }
            toast(`Logged ${Math.round(worked / 60)} min on "${s.title}"`);
            s = null; save(); root.innerHTML = '';
            onChange();
        };
    }

    async function discard() {
        clearInterval(interval);
        clearTimeout(pauseTimer);
        const { error } = await sb.from('focus_sessions').delete().eq('id', s.id);
        if (error) return showError(error);
        s = null; save(); root.innerHTML = '';
        toast('Session discarded');
    }

    /* ── restore after a refresh ── */
    async function restore() {
        const { data, error } = await sb.from('focus_sessions')
            .select('id, started_at, task_id, mode, units_planned, tasks(title)')
            .is('ended_at', null).order('started_at', { ascending: false }).limit(1);
        if (error) return showError(error);
        const open = data[0];
        if (!open) { s = null; save(); return; }
        const local = loadLocal();
        s = local && local.id === open.id ? local : {
            id: open.id, startedAt: open.started_at, taskId: open.task_id, title: open.tasks?.title ?? 'Session',
            mode: open.mode, unitsPlanned: open.units_planned, phase: 'work', running: false,
            workSeconds: 0, workRunStart: null, phaseEnd: null, pausedLeft: MODES[open.mode] ? MODES[open.mode][0] * 60 : null,
        };
        if (s.finishedAt) return finish();
        renderRunning();
        if (s.running) run(); else if (!s.prompt) armPauseCheck();
    }

    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') tick(); });

    // for event reminders (doc P): the timer is only ever paused when you press Pause timer
    const isRunning = () => !!(s && s.running);
    function pauseForReminder() { if (s && s.running) { pause(); paint(); } }

    return { openSetup, restore, isRunning, pauseTimer: pauseForReminder };
}