// Sound effects (doc N, "Sound and music"): short synthesized sounds through Web Audio, with one Sound on/off
// setting for all of them. Browsers only allow audio after you've clicked on the page; every sound here follows
// a click (Save, Finish, a reminder arriving after you've used the page), and fails quietly otherwise.
const KEY = 'planner.sound';
export const soundOn = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } };
export const setSound = (on) => { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode */ } };

let AC = null;
const ac = () => (AC = AC || new (window.AudioContext || window.webkitAudioContext)());

// a soft two-note chime (event reminders)
export function chime() {
    if (!soundOn()) return;
    try {
        const ctx = ac();
        [659.25, 880].forEach((f, i) => {
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(ctx.destination);
            const t = ctx.currentTime + i * 0.18;
            g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12, t + 0.03); g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
            o.start(t); o.stop(t + 0.75);
        });
    } catch { /* no audio */ }
}

// the impact chime: the orb lands in the web (a bright bell with a long, soft tail)
export function impact() {
    if (!soundOn()) return;
    try {
        const ctx = ac(), t0 = ctx.currentTime;
        [[523.25, 0.14, 2.4], [783.99, 0.09, 2.0], [1046.5, 0.06, 1.6], [1567.98, 0.025, 1.1]].forEach(([f, v, d]) => {
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(ctx.destination);
            g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(v, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
            o.start(t0); o.stop(t0 + d + 0.05);
        });
    } catch { /* no audio */ }
}

// the whoosh on the Finish slide-down: filtered noise sweeping up, then settling (from the Finish prototype)
export function whoosh() {
    if (!soundOn()) return;
    try {
        const ctx = ac(), d = 2.2, n = ctx.sampleRate * d, b = ctx.createBuffer(1, n, ctx.sampleRate), c = b.getChannelData(0);
        for (let i = 0; i < n; i++) c[i] = Math.random() * 2 - 1;
        const src = ctx.createBufferSource(); src.buffer = b;
        const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.9;
        const g = ctx.createGain(), t0 = ctx.currentTime;
        f.frequency.setValueAtTime(260, t0); f.frequency.exponentialRampToValueAtTime(1100, t0 + 0.9); f.frequency.exponentialRampToValueAtTime(320, t0 + d);
        g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.18, t0 + 0.8); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
        src.connect(f).connect(g).connect(ctx.destination); src.start(t0); src.stop(t0 + d);
    } catch { /* no audio */ }
}
