// Event reminders (doc P): 5 minutes before each Google Calendar event that has a start time, and again when it
// starts; the same for the nightly 11 PM cutoff. A card-style banner at the top of any screen, with Pause timer
// (only while a timer is running) and OK, plus a browser notification when the planner tab isn't on screen.
// The timer is never paused automatically. Reminders only fire while a planner tab is open.

const LEAD_MIN = 5;
const dayKey = (d = new Date()) => d.toLocaleDateString('en-CA');
const hm = (d) => new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const FIRED_KEY = () => `planner.reminders.${dayKey()}`;
const SOUND_KEY = 'planner.sound';
export const soundOn = () => { try { return localStorage.getItem(SOUND_KEY) !== 'off'; } catch { return true; } };
const setSound = (on) => { try { localStorage.setItem(SOUND_KEY, on ? 'on' : 'off'); } catch { /* private mode */ } };

// a soft two-note chime
function chime() {
    if (!soundOn()) return;
    try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        [659.25, 880].forEach((f, i) => {
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(ctx.destination);
            const t = ctx.currentTime + i * 0.18;
            g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12, t + 0.03); g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
            o.start(t); o.stop(t + 0.75);
        });
    } catch { /* no audio */ }
}

export function createReminders({ calendar, esc, getCutoff, focus }) {
    const box = document.getElementById('remind');
    let events = [];
    let queue = [];          // reminders waiting to be shown (one banner at a time)

    const fired = () => { try { return new Set(JSON.parse(localStorage.getItem(FIRED_KEY()) || '[]')); } catch { return new Set(); } };
    const markFired = (k) => { const f = fired(); f.add(k); try { localStorage.setItem(FIRED_KEY(), JSON.stringify([...f])); } catch { /* ignore */ } };

    async function loadEvents() {
        try {
            const ev = await calendar.fetchToday();
            events = Array.isArray(ev) ? ev.filter((e) => !e.allDay) : [];
        } catch { /* keep the last list */ }
    }

    // everything that can remind today: timed events plus the cutoff
    function items() {
        const cut = new Date(); const [h, m] = String(getCutoff() || '23:00').split(':').map(Number); cut.setHours(h, m || 0, 0, 0);
        return [
            ...events.map((e) => ({ id: `${e.title}|${e.start}`, title: e.title, start: new Date(e.start), cal: true })),
            { id: 'cutoff', title: 'Cutoff for tonight', start: cut, cal: false },
        ];
    }

    function check() {
        const now = Date.now(), done = fired();
        for (const it of items()) {
            const s = +it.start;
            for (const [kind, at] of [['soon', s - LEAD_MIN * 60000], ['now', s]]) {
                const key = `${it.id}|${kind}`;
                // fire within 2 minutes of the moment (a sleeping laptop shouldn't replay old reminders)
                if (now >= at && now - at < 2 * 60000 && !done.has(key)) {
                    markFired(key);
                    queue.push({ ...it, kind });
                }
            }
        }
        if (queue.length && box.hidden) showNext();
    }

    function showNext() {
        const it = queue.shift();
        if (!it) { box.hidden = true; return; }
        const what = it.kind === 'soon'
            ? `<b>${esc(it.title)}</b> at ${hm(it.start)}`
            : it.cal ? `<b>${esc(it.title)}</b> is starting now` : `<b>It's ${hm(it.start)}</b>, time to wrap up for tonight`;
        const sub = it.cal ? 'from your calendar' : it.kind === 'soon' ? `in ${LEAD_MIN} minutes` : 'your cutoff';
        const running = focus.isRunning();
        const askNotify = 'Notification' in window && Notification.permission === 'default';
        box.innerHTML = `<div class="rm-card" role="alert">
            <span class="rm-ic" aria-hidden="true">${it.cal ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>' : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>'}</span>
            <div class="rm-tx"><div>${what}</div><div class="rm-sub">${sub}</div></div>
            ${running ? '<button type="button" class="btn sm" data-r="pause">Pause timer</button>' : ''}
            <button type="button" class="btn sm primary" data-r="ok">OK</button>
            <div class="rm-foot">${askNotify ? '<button type="button" class="linkbtn" data-r="notify">Also show these when the tab is hidden</button>' : ''}
              <button type="button" class="linkbtn" data-r="sound">${soundOn() ? 'Mute chime' : 'Unmute chime'}</button></div>
          </div>`;
        box.hidden = false;
        chime();
        if ('Notification' in window && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
            try {
                const n = new Notification(it.kind === 'soon' ? `${it.title} at ${hm(it.start)}` : it.cal ? `${it.title} is starting now` : `It's ${hm(it.start)}`, { body: sub, tag: `${it.id}|${it.kind}` });
                n.onclick = () => { window.focus(); n.close(); };
            } catch { /* some browsers only allow notifications from a service worker */ }
        }
    }

    box.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-r]')?.dataset.r;
        if (!a) return;
        if (a === 'pause') { focus.pauseTimer(); showNext(); }
        if (a === 'ok') showNext();
        if (a === 'notify') { try { await Notification.requestPermission(); } catch { /* ignore */ } e.target.remove(); }
        if (a === 'sound') { setSound(!soundOn()); e.target.textContent = soundOn() ? 'Mute chime' : 'Unmute chime'; }
    });

    let started = false;
    async function start() {
        if (started) return;
        started = true;
        await loadEvents();
        check();
        setInterval(check, 30000);
        setInterval(loadEvents, 15 * 60000);
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    }

    return { start, reload: loadEvents };
}
