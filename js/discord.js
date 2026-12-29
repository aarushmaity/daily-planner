// Discord status: tells the small helper on this laptop what the focus timer is doing, and the helper shows it on Discord.
// It only READS what focus.js and dayend.js already keep in localStorage, so neither file needs to change:
//   planner.focus.v1 = the running session   planner.dayDone = the planner day that was completed
// Sent: a scene, a subject key, an outfit and the timer's start/end. Never a task title, note or calendar event.
import { plannerDay } from './dayend.js';

const HELPER = 'http://127.0.0.1:47823/status';
const ON_KEY = 'planner.discord.on', OUTFIT_KEY = 'planner.discord.outfit', DONE_AT_KEY = 'planner.discord.doneAt';
const HEARTBEAT = 30000;              // resend this often so the helper knows the page is still open
const DONE_UNTIL_HOUR = 9;            // "done for today" stays up overnight, until this hour the next morning
const PAUSE_LIMIT = 15 * 60000;       // a pause longer than this counts as gone
const GRACE = 60000;                  // between two tasks, keep the last status this long instead of blinking off
const POMODORO = new Set(['25/5', '50/10']);
const BREAK_FLEX_MS = 10 * 60000;

export const OUTFITS = {
    sage: 'Sage hoodie', peri: 'Periwinkle hoodie', pink: 'Pink hoodie', plaid: 'Plaid hoodie', blackred: 'Black and red hoodie',
    jersey: 'Soccer jersey', rose: 'White rose zip-up', gray: 'Gray hoodie', cream: 'Cream crewneck', white: 'White crewneck',
    navy: 'Navy quarter-zip', ice: 'Light blue quarter-zip', olive: 'Olive sweater',
};

const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };
const raw = (k) => { try { return localStorage.getItem(k); } catch { return null; } };

/* ── outfit of the day: a shuffled bag, so all 13 come up before any repeats (like the relax messages) ── */
function shuffled(last) {
    const a = Object.keys(OUTFITS);
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    if (a[0] === last) a.push(a.shift());              // never the same one twice in a row across a reshuffle
    return a;
}
function advance(st) {
    const last = st?.today;
    const bag = (st?.bag || []).filter((o) => o in OUTFITS);
    const next = bag.length ? bag : shuffled(last);
    const out = { day: plannerDay(), today: next[0], bag: next.slice(1) };
    write(OUTFIT_KEY, out);
    return out;
}
export function outfitToday() {
    const st = read(OUTFIT_KEY);
    return (st && st.day === plannerDay() && st.today in OUTFITS ? st : advance(st)).today;
}
export const rerollOutfit = () => advance(read(OUTFIT_KEY)).today;

// 9 AM on the calendar day after the planner day the day was finished on
function nextMorning(day) { const t = new Date(`${day}T00:00:00`); t.setDate(t.getDate() + 1); t.setHours(DONE_UNTIL_HOUR, 0, 0, 0); return t.getTime(); }
// once you're back in the planner on a new day, you're up: drop last night's "done for today"
function wokeUp() {
    const d = read(DONE_AT_KEY);
    if (d?.until && d.day !== plannerDay()) write(DONE_AT_KEY, { ...d, until: 0 });
}

/* ── what the timer is doing right now; null = show nothing ── */
export function readStatus(now = Date.now()) {
    const s = read('planner.focus.v1'), sec = (ms) => Math.floor(ms / 1000), subject = s?.subj || null;
    if (s && (s.running || s.starting)) {
        if (s.phase === 'break') return { scene: 'break', start: null, end: sec(s.phaseEnd) };
        if (POMODORO.has(s.mode) && s.phaseEnd) return { scene: 'focus', subject, start: null, end: sec(s.phaseEnd) };
        // Flex counts up; time before the last pause is folded in so the number matches the planner's
        return { scene: 'focus', subject, start: sec((s.workRunStart || now) - (s.workSeconds || 0) * 1000), end: null };
    }
    if (raw('planner.dayDone') === plannerDay()) {
        const d = read(DONE_AT_KEY);
        if (!d || d.day !== plannerDay()) write(DONE_AT_KEY, { day: plannerDay(), at: now, until: nextMorning(plannerDay()) });
    }
    const d = read(DONE_AT_KEY);
    // hold = when the helper may stop showing it on its own, even if this page is closed or asleep
    if (d?.until && now < d.until) return { scene: 'done', start: null, end: null, hold: sec(d.until) };
    if (!s) return null;
    if (s.breakUntil > now) return { scene: 'break', start: null, end: sec(s.breakUntil) };
    // when a 10-minute break runs out, the pause clock starts from the end of the break
    const since = s.breakUntil || (s.prompt?.kind === 'breakover' ? (s.pausedAt || now) + BREAK_FLEX_MS : s.pausedAt);
    if (since && now - since < PAUSE_LIMIT) return { scene: 'paused', start: null, end: null };
    return null;
}

/* ── the loop ── */
export function createDiscordStatus() {
    let last = '', sentAt = 0, shown = null, goneAt = 0, ok = null;
    const listeners = new Set();
    const isOn = () => raw(ON_KEY) === 'true';
    async function send(body) {
        try {
            const r = await fetch(HELPER, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
            ok = r.ok;
        } catch { ok = false; }                        // helper not running: stay quiet and try again at the next heartbeat
        listeners.forEach((f) => f());
    }
    function tick() {
        if (!isOn()) return;
        const now = Date.now();
        let st = readStatus(now);
        if (st) { shown = st; goneAt = 0; }
        else if (shown && shown.scene === 'focus') {
            goneAt = goneAt || now;
            if (now - goneAt < GRACE) st = shown; else shown = null;
        } else shown = null;
        const body = st ? { ...st, outfit: outfitToday() } : { scene: 'off' };
        const key = JSON.stringify(body);
        if (key === last && now - sentAt < HEARTBEAT) return;
        last = key; sentAt = now;
        send(body);
    }
    function setOn(v) {
        write(ON_KEY, !!v); last = ''; ok = null;
        if (v) tick(); else send({ scene: 'off' });
    }
    wokeUp();
    for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { wokeUp(); tick(); }, { passive: true });
    setInterval(tick, 1000);
    addEventListener('storage', tick);
    document.addEventListener('visibilitychange', tick);
    tick();

    // optional controls: an on/off button, today's outfit and a reroll. Uses the planner's own .btn.sm.
    function mount(el) {
        el.innerHTML = `<button class="btn sm" type="button" data-d="on"></button>
            <span data-d="fit"><img alt="" width="48" height="48" style="border-radius:10px;vertical-align:middle"> <span data-d="name"></span>
            <button class="btn sm" type="button" data-d="roll">Change outfit</button></span> <span class="hint" data-d="note" aria-live="polite"></span>`;
        const q = (n) => el.querySelector(`[data-d="${n}"]`);
        const paint = () => {
            const on = isOn();
            q('on').textContent = on ? 'Discord status on' : 'Discord status off';
            q('on').setAttribute('aria-pressed', on);
            q('fit').hidden = !on;
            q('note').textContent = on && ok === false ? "Can't reach the Discord helper on this laptop" : '';
            if (!on) return;
            const o = outfitToday(), img = el.querySelector('img'), src = `img/discord/focus-${o}.gif`;
            if (img.getAttribute('src') !== src) img.src = src;
            q('name').textContent = OUTFITS[o];
        };
        q('on').onclick = () => { setOn(!isOn()); paint(); };
        q('roll').onclick = () => { rerollOutfit(); tick(); paint(); };
        listeners.add(paint); paint();
    }
    // the focus bar's Discord card: a button that opens a small card, like Music
    function mountCard(btn, card) {
        card.innerHTML = `<div class="h">Discord status</div>
            <label class="dc-tog"><input type="checkbox" data-d="on"> <span>Show my focus on Discord</span></label>
            <div class="dc-fit" data-d="fit"><img alt="" width="64" height="64"><div><div class="dc-name" data-d="name"></div>
              <button class="btn sm" type="button" data-d="roll">Change outfit</button></div></div>
            <div class="hint" data-d="note" aria-live="polite"></div>`;
        const q = (n) => card.querySelector(`[data-d="${n}"]`);
        const paint = () => {
            const on = isOn();
            q('on').checked = on;
            btn.classList.toggle('dc-live', on);
            q('fit').hidden = !on;
            q('note').textContent = !on ? 'Only shows what the timer is doing: never task names or notes.'
                : ok === false ? "Can't reach the Discord helper on this laptop. Is it running?" : 'Today\'s outfit, picked fresh each day.';
            if (!on) return;
            const o = outfitToday(), img = q('fit').querySelector('img'), src = `img/discord/focus-${o}.gif`;
            if (img.getAttribute('src') !== src) img.src = src;
            q('name').textContent = OUTFITS[o];
        };
        btn.onclick = (e) => { e.stopPropagation(); document.getElementById('fm-mcard')?.classList.remove('on'); card.classList.toggle('on'); paint(); };
        document.addEventListener('click', (e) => { if (!e.target.closest('#' + card.id + ',#' + btn.id)) card.classList.remove('on'); });
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape') card.classList.remove('on'); });
        q('on').onchange = () => { setOn(q('on').checked); paint(); };
        q('roll').onclick = () => { rerollOutfit(); last = ''; tick(); paint(); };
        listeners.add(paint); paint();
    }
    return { mount, mountCard, setOn, isOn, reroll: () => { const o = rerollOutfit(); tick(); return o; } };
}
