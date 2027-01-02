// The focus screen (doc T, build step 8): the off-white page that wipes in over Today, the "Ready to focus?"
// check-in, the build animation (the Begin button folds into a dot that is tossed up, falls, rolls round to
// draw the timer ring, closes with a shockwave, and settles into the main card while the rest of the room comes
// in), the Today list, What's next, music, quick-add, today's orbs, and the reverse wipe when you leave.
// Ported from the approved prototype "Focus mode: opening test", Test 6 (focusproto/src.html).
// focus.js owns the timer and draws the main card's contents into #fm-main; this module owns everything else.
import { SUBJECTS, colorsOf, dot, stamp, subjectOf } from './subjects.js';
import { score } from './scheduler.js';
import { plannerDay, plannerDate } from './day.js';
import { soundOn, setSound } from './sound.js';

const CHECKIN_KEY = 'planner.focus.checkin';
const RECENT_MS = 2 * 60 * 60 * 1000;          // a check-in counts for 2 hours
const PLAYLISTS = {
    Focus: '63ENozVKRlKMyqJIAG3pYi',
    'Chill Study': '6kmBFIQu8CnjdBOxaaTSQs',
};
const RING_VB = 354, RING_R = 158;             // the ring's SVG (viewBox -12 -12 354 354, r 158)
export const RING_CIRC = 2 * Math.PI * RING_R;

const CHECK = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-7"/></svg>';
const CAL_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>';
const MOON_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>';

// the timer ring: ink outlines inside and out, a track, and the fill (drawn from the top)
export function ringSvg(id = '') {
    return `<svg viewBox="-12 -12 ${RING_VB} ${RING_VB}"><circle class="ol" cx="165" cy="165" r="172"/><circle class="trk" cx="165" cy="165" r="${RING_R}"/>`
        + `<circle class="fil"${id ? ` id="${id}"` : ''} cx="165" cy="165" r="${RING_R}" stroke-dasharray="${RING_CIRC}" stroke-dashoffset="0" transform="rotate(-90 165 165)"/><circle class="ol" cx="165" cy="165" r="144"/></svg>`;
}

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, u) => a + (b - a) * u;
const eIO = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
const eOut = (u) => 1 - Math.pow(1 - u, 3);
const eQ = (u) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function tween(ms, fn, ease = (u) => u) {
    return new Promise((res) => {
        const t0 = performance.now();
        const f = (t) => { const u = clamp((t - t0) / ms); fn(ease(u), u); if (u < 1) requestAnimationFrame(f); else res(); };
        requestAnimationFrame(f);
    });
}
const hm = (d) => new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/i, '');
const inText = (ms) => { const m = Math.max(1, Math.round(ms / 60000)); return m >= 60 ? `in ${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `in ${m}m`; };

export function openPlaylist(name) {
    const id = PLAYLISTS[name];
    if (!id) return;
    // try the Spotify desktop app; if the page never loses focus, it isn't installed, so open the web player
    let left = false;
    const onBlur = () => { left = true; };
    window.addEventListener('blur', onBlur, { once: true });
    location.href = `spotify:playlist:${id}`;
    setTimeout(() => { window.removeEventListener('blur', onBlur); if (!left) window.open(`https://open.spotify.com/playlist/${id}`, '_blank', 'noopener'); }, 1200);
}

export function createFocusScreen({ esc, loadToday, getCutoff, addTask, onExit, onPickTask, onFinishDay }) {
    const root = document.createElement('div');
    root.id = 'fm';
    root.hidden = true;
    root.innerHTML = `
      <div id="fm-edge"></div>
      <div id="fm-page">
        <canvas id="fm-orbs"></canvas>
        <div id="fm-check" class="card" role="dialog" aria-label="Ready to focus?"></div>
        <div id="fm-fx">
          <div class="fm-bar stg"><div class="dt"><span id="fm-date"></span><span class="fm-bonus">bonus round</span></div>
            <div class="r"><button class="btn sm fm-finishday" id="fm-finishday" type="button">Finish for the day</button><button class="btn sm" id="fm-sound" type="button"></button><button class="btn sm" id="fm-dbtn" type="button">Discord</button><button class="btn sm" id="fm-mbtn" type="button">♪ Music</button><button class="btn sm" id="fm-exit" type="button">Exit focus</button>
              <div class="card" id="fm-mcard"><div class="h">Music for focus</div>${Object.keys(PLAYLISTS).map((p) => `<button type="button" class="pchip" data-play="${p}">♪ ${p}</button>`).join(' ')}
                <div class="hint">Opens the playlist in the Spotify app</div></div>
              <div class="card" id="fm-dcard"></div></div></div>
          <div class="card" id="fm-exitask"><div class="q">Pause the timer and leave focus?</div>
            <div class="row"><button class="btn sm primary" id="fm-exityes" type="button">Pause and leave</button><button class="btn sm" id="fm-exitno" type="button">Stay</button></div></div>
          <div class="card" id="fm-main"></div>
          <div id="fm-side">
            <div class="card stg" id="fm-tlist"><h2>Today</h2><div id="fm-rows"></div>
              <form class="fm-add lr stg" id="fm-addform"><span>+</span><input id="fm-qadd" placeholder="add a task" autocomplete="off"><span class="hint">#calc fri ~40m</span></form></div>
            <div class="card stg" id="fm-next"><h2>What's next</h2><div id="fm-nextbody"></div></div>
          </div>
        </div>
        <div id="fm-fly" class="ring">${ringSvg()}<div class="ctr"><div class="dig">25:00</div><div class="lab">FOCUS</div></div></div>
        <div id="fm-dot"></div>
      </div>`;
    document.body.appendChild(root);
    const $ = (s) => root.querySelector(s), $$ = (s) => [...root.querySelectorAll(s)];
    const pageEl = $('#fm-page'), check = $('#fm-check'), fx = $('#fm-fx'), edge = $('#fm-edge');

    let open = false, task = null, st = null, items = [], todayItems = [], orbs = [], orbRaf = 0, busy = false, bonus = false;

    // ── scaling: the 1600 × 900 design fitted to the window
    function fit() {
        const z = Math.min(innerWidth / 1600, innerHeight / 900);
        pageEl.style.transform = `translate(${(innerWidth - 1600 * z) / 2}px,${(innerHeight - 900 * z) / 2}px) scale(${z})`;
        pageEl.dataset.z = z;
    }
    const Z = () => +pageEl.dataset.z || 1;
    // a screen rect → page coordinates
    function toP(r) { const z = Z(), ox = (innerWidth - 1600 * z) / 2, oy = (innerHeight - 900 * z) / 2; return { x: (r.left - ox) / z, y: (r.top - oy) / z, w: r.width / z, h: r.height / z }; }
    addEventListener('resize', () => { if (open) fit(); });

    function setColours(subj) {
        const c = bonus ? { dot: '#F2C96B', ink: '#9A6A12', tint: '#FBF0D2' } : colorsOf(subj);   // Get ahead: a soft gold ring
        root.style.setProperty('--sc', c.dot); root.style.setProperty('--si', c.ink); root.style.setProperty('--st', c.tint);
        edge.style.background = SUBJECTS[subj] ? c.ink : 'var(--ink)';
    }

    // ── Today list, What's next and the orbs, from Today's own data
    const doneTask = (t) => t && (t.status === 'done');
    const withSubj = (t) => { if (t && t.subj === undefined) t.subj = subjectOf(t.courses); return t; };
    function buildItems(currentId) {
        const out = [], seen = new Set();
        (st.blocks || []).forEach((b) => withSubj(b.tasks)); (st.open || []).forEach(withSubj);
        const now = Date.now();
        for (const b of st.blocks || []) {
            if (!b.tasks) continue;
            out.push({ kind: 'task', at: +new Date(b.starts_at), time: hm(b.starts_at), task: b.tasks, done: b.done || doneTask(b.tasks), blockId: b.id });
            seen.add(b.task_id);
        }
        for (const e of st.events || []) {
            if (e.allDay || e.free) continue;
            const at = +new Date(e.start);
            if (at < now - 60 * 60000 && +new Date(e.end) < now) continue;
            out.push({ kind: 'event', at, time: hm(e.start), title: e.title });
        }
        out.sort((a, b) => a.at - b.at);
        // must-dos, things due today and things planned for today that have no block yet
        const today = plannerDay();
        for (const t of st.open || []) {
            if (seen.has(t.id)) continue;
            const dueToday = t.due_at && new Date(t.due_at).toLocaleDateString('en-CA') === today;
            // the task you're on joins today's list, except in the bonus round: there it's an extra, not part of today
            if ((st.mustIds || []).includes(t.id) || dueToday || t.snoozed_until === today || (t.id === currentId && !bonus)) { out.push({ kind: 'task', at: Infinity, time: '', task: t, done: false }); seen.add(t.id); }
        }
        // one row per task: later blocks of a task already listed just repeat it
        const byTask = new Map();
        return out.filter((it) => {
            if (it.kind !== 'task') return true;
            const prev = byTask.get(it.task.id);
            if (!prev) { byTask.set(it.task.id, it); return true; }
            prev.done = prev.done && it.done;
            return false;
        });
    }
    function drawRows(currentId) {
        $('#fm-rows').innerHTML = items.map((it, i) => it.kind === 'event'
            ? `<div class="fm-ev lr"><span class="tm">${it.time}</span><span class="nm">${esc(it.title)}</span></div>`
            : `<button type="button" class="fm-row lr${it.task.id === currentId ? ' now' : ''}${it.done ? ' done' : ''}" data-i="${i}" style="--tint:${colorsOf(it.task.subj).tint}"${it.done || it.task.id === currentId ? ' tabindex="-1"' : ''}>
                <span class="tm">${it.time}</span>${dot(it.task.subj, 20)}<span class="nm">${esc(it.task.title)}</span>
                ${it.task.id === currentId ? '<span class="now-t">now</span>' : ''}${it.done ? stamp(it.task.subj, { size: 30, label: 'DONE' }) : ''}</button>`).join('')
            || '<div class="hint">Nothing planned for today yet.</div>';
    }
    function drawNext(currentId) {
        const now = Date.now();
        const ev = (st.events || []).filter((e) => !e.allDay && !e.free && +new Date(e.start) > now).sort((a, b) => new Date(a.start) - new Date(b.start))[0];
        const cut = new Date(); const [h, m] = String(getCutoff() || '23:00').split(':').map(Number); cut.setHours(h, m || 0, 0, 0);
        const head = ev
            ? `<div class="nx"><span class="ic">${CAL_ICON}</span><span class="t">${esc(ev.title)}</span><span class="pill">${inText(+new Date(ev.start) - now)}</span></div>`
            : `<div class="nx"><span class="ic night">${MOON_ICON}</span><span class="t">Cutoff for tonight · ${hm(cut)}</span><span class="pill">${inText(+cut - now)}</span></div>`;
        const nb = (st.blocks || []).filter((b) => b.tasks && !b.done && !doneTask(b.tasks) && +new Date(b.starts_at) > now && b.task_id !== currentId).sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at))[0];
        $('#fm-nextbody').innerHTML = head + (nb ? `<div class="nxb">Next block: <b>${esc(nb.tasks.title)}</b> · ${hm(nb.starts_at)}</div>` : '');
    }
    // Get ahead's list: upcoming open tasks that aren't part of today, by the scheduler's score
    function upcomingItems() {
        const now = new Date(), inToday = new Set(todayItems.filter((it) => it.kind === 'task').map((it) => it.task.id));
        return (st.open || []).filter((t) => !inToday.has(t.id)).map(withSubj)
            .sort((a, b) => score(b, now) - score(a, now)).slice(0, 12)
            .map((t) => ({ kind: 'task', at: 0, time: t.due_at ? new Date(t.due_at).toLocaleDateString([], { weekday: 'short' }) : '', task: t, done: false }));
    }
    async function refreshSide(currentId = task?.id, { quiet = false } = {}) {
        try { st = await loadToday(); } catch (e) { return; }
        curId = currentId;
        todayItems = buildItems(currentId);
        items = bonus ? upcomingItems() : todayItems;
        $('#fm-tlist h2').textContent = bonus ? 'Getting ahead' : 'Today';
        drawRows(currentId); drawNext(currentId);
        if (quiet) $$('#fm-rows .lr').forEach((r) => r.classList.add('stg', 'in'));
        syncOrbs();
    }
    // What's next counts down ("in 9m"), so it's redrawn while the screen is open, and when you come back to the tab
    let curId = null;
    const tickNext = () => { if (open && st && document.visibilityState === 'visible') drawNext(curId); };
    setInterval(tickNext, 30000);
    document.addEventListener('visibilitychange', tickNext);
    // the next unfinished task after the current one, in plan order
    function nextTask(afterId) {
        const tasks = items.filter((it) => it.kind === 'task' && !it.done && it.task.id !== afterId);
        return tasks[0]?.task || null;
    }

    $('#fm-rows').addEventListener('click', (e) => {
        const b = e.target.closest('.fm-row');
        if (!b || b.classList.contains('done') || b.classList.contains('now')) return;
        onPickTask(items[+b.dataset.i].task);
    });

    // ── orbs: one faint node per task finished today, drifting at the right edge
    function syncOrbs() {
        const done = todayItems.filter((it) => it.kind === 'task' && it.done);
        while (orbs.length < done.length) {
            const it = done[orbs.length], i = orbs.length;
            orbs.push({ c: colorsOf(it.task.subj).dot, x: 1515 + (i % 2) * 34, y: 170 + ((i * 137) % 600), r: 13, ph: Math.random() * 6, a: 0 });
        }
    }
    function startOrbs() {
        const cv = $('#fm-orbs'), ctx = cv.getContext('2d'), k = 2;
        cv.width = 1600 * k; cv.height = 900 * k;
        cancelAnimationFrame(orbRaf);
        const f = (t) => {
            ctx.setTransform(k, 0, 0, k, 0, 0); ctx.clearRect(0, 0, 1600, 900);
            for (const o of orbs) {
                o.a = Math.min(1, o.a + 0.015);
                const x = o.x + Math.sin(t / 2600 + o.ph) * 14, y = o.y + Math.cos(t / 3100 + o.ph) * 18;
                const g = ctx.createRadialGradient(x, y, 0, x, y, o.r * 2.6); g.addColorStop(0, o.c + '55'); g.addColorStop(1, o.c + '00');
                ctx.globalAlpha = o.a; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, o.r * 2.6, 0, 6.283); ctx.fill();
                ctx.globalAlpha = 0.55 * o.a; ctx.fillStyle = o.c; ctx.beginPath(); ctx.arc(x, y, o.r * 0.55, 0, 6.283); ctx.fill(); ctx.globalAlpha = 1;
            }
            if (open) orbRaf = requestAnimationFrame(f);
        };
        orbRaf = requestAnimationFrame(f);
    }

    // ── quick-add: no date → planned for today, so it lands in the list
    $('#fm-addform').addEventListener('submit', async (e) => {
        e.preventDefault();
        const inp = $('#fm-qadd'), raw = inp.value.trim();
        if (!raw) return;
        const p = await addTask(raw, null, { planToday: true });
        if (!p) return;
        inp.value = '';
        if (p.due_at) note(`Added for ${new Date(p.due_at).toLocaleDateString([], { weekday: 'short' })}`);
        await refreshSide(task?.id, { quiet: true });
        const row = [...$$('#fm-rows .fm-row')].find((r) => r.querySelector('.nm')?.textContent === p.title);
        row?.animate([{ opacity: 0, transform: 'translateY(8px) scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 350, easing: 'cubic-bezier(.2,.9,.3,1.2)' });
    });
    function note(msg) {
        const t = document.createElement('div'); t.className = 'card fm-note'; t.textContent = msg;
        pageEl.appendChild(t); setTimeout(() => t.remove(), 1800);
    }

    // ── music
    $('#fm-mbtn').onclick = (e) => { e.stopPropagation(); $('#fm-dcard').classList.remove('on'); $('#fm-mcard').classList.toggle('on'); };
    root.addEventListener('click', (e) => {
        const p = e.target.closest('[data-play]');
        if (p) { openPlaylist(p.dataset.play); $('#fm-mcard').classList.remove('on'); return; }
        if (!e.target.closest('#fm-mcard,#fm-mbtn')) $('#fm-mcard').classList.remove('on');
    });

    // ── sound on/off (one setting for every sound effect)
    const paintSound = () => { $('#fm-sound').textContent = soundOn() ? 'Sound on' : 'Sound off'; };
    $('#fm-sound').onclick = () => { setSound(!soundOn()); paintSound(); };
    paintSound();
    $('#fm-finishday').onclick = () => onFinishDay?.();

    // ── exit
    $('#fm-exit').onclick = () => onExit();
    $('#fm-exitno').onclick = () => $('#fm-exitask').classList.remove('on');
    let exitYes = null;
    $('#fm-exityes').onclick = () => { $('#fm-exitask').classList.remove('on'); exitYes?.(); };
    function askExit(onYes) { exitYes = onYes; $('#fm-exitask').classList.add('on'); }

    // ── the check-in
    function checkinHtml(t, recentMin) {
        const est = t.estimate_source === 'manual' && t.estimate_min ? t.estimate_min : '';
        return `<h1>Ready to focus?</h1>
          <div class="for">${dot(t.subj, 24)}<b>${esc(t.title)}</b>${recentMin == null ? '<span>· a few things first</span>' : ''}</div>
          ${recentMin != null ? `<div class="quick">You checked in <b>${recentMin} min ago</b>, so it's just your guess this time.</div>` : `
          <div class="ci">
            <div class="crow" data-k="desk" role="checkbox" aria-checked="false" tabindex="0"><span class="bx">${CHECK}</span><span class="lb">Clear your desk</span></div>
            <div class="crow" data-k="phone" role="checkbox" aria-checked="false" tabindex="0"><span class="bx">${CHECK}</span><span class="lb">Phone on Focus mode</span></div>
            <div class="crow" data-k="water" role="checkbox" aria-checked="false" tabindex="0"><span class="bx">${CHECK}</span><span class="lb">Fill your water bottle</span></div>
            <div class="crow music" data-k="music" role="checkbox" aria-checked="false" tabindex="0"><div class="rowtop"><span class="bx">${CHECK}</span><span class="lb">Put some music on</span><span class="side">pick one ▾</span></div>
              <div class="mchips">${Object.keys(PLAYLISTS).map((p) => `<button type="button" class="pchip" data-p="${p}">♪ ${p}</button>`).join('')}<button type="button" class="pchip none" data-p="">No music today</button></div></div>
          </div>`}
          <div class="guess">
            <label>Your guess <input id="fm-gut" type="number" min="1" max="600" value="${est}" placeholder="e.g. 40"> min</label>
            <div class="opts"><span class="opt">Understanding <select id="fm-und"><option value="">–</option>${[1, 2, 3, 4, 5].map((n) => `<option>${n}</option>`).join('')}</select></span>
              <span class="opt">Problems <input id="fm-units" type="number" min="0" placeholder="–" value="${t.units ?? ''}"></span><span class="opt small">optional</span></div>
          </div>
          <button class="btn" id="fm-begin" type="button">Begin focus →</button>
          <button class="fm-notnow" id="fm-notnow" type="button">Not now</button>`;
    }
    function runCheckin(t) {
        return new Promise((resolve) => {
            let recentMin = null;
            try { const at = +localStorage.getItem(CHECKIN_KEY); if (at && Date.now() - at < RECENT_MS) recentMin = Math.max(1, Math.round((Date.now() - at) / 60000)); } catch { /* ignore */ }
            check.innerHTML = checkinHtml(t, recentMin);
            const done = { desk: false, phone: false, water: false, music: false };
            const ready = () => {
                const ok = (recentMin != null || Object.values(done).every(Boolean)) && +check.querySelector('#fm-gut').value > 0;
                check.querySelector('#fm-begin').classList.toggle('ready', ok); return ok;
            };
            const toggle = (r) => {
                const k = r.dataset.k;
                if (k === 'music') { r.classList.toggle('openm'); return; }
                done[k] = !done[k]; r.classList.toggle('on', done[k]); r.setAttribute('aria-checked', done[k]); ready();
            };
            check.querySelectorAll('.crow').forEach((r) => {
                r.addEventListener('click', (e) => { if (!e.target.closest('.pchip')) toggle(r); });
                r.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && e.target === r) { e.preventDefault(); toggle(r); } });
            });
            check.querySelectorAll('.music .pchip').forEach((p) => p.addEventListener('click', () => {
                check.querySelectorAll('.music .pchip').forEach((q) => q.classList.remove('sel')); p.classList.add('sel');
                const r = check.querySelector('.music'); done.music = true; r.classList.add('on'); r.classList.remove('openm'); r.setAttribute('aria-checked', 'true');
                r.querySelector('.side').textContent = p.dataset.p ? `${p.dataset.p} · opened in Spotify` : 'no music';
                if (p.dataset.p) openPlaylist(p.dataset.p);
                ready();
            }));
            check.querySelector('#fm-gut').addEventListener('input', ready);
            const go = () => {
                if (!ready()) return;
                try { localStorage.setItem(CHECKIN_KEY, String(Date.now())); } catch { /* ignore */ }
                cleanup();
                resolve({
                    gut: parseInt(check.querySelector('#fm-gut').value, 10) || null,
                    und: parseInt(check.querySelector('#fm-und').value, 10) || null,
                    units: check.querySelector('#fm-units').value === '' ? null : parseInt(check.querySelector('#fm-units').value, 10),
                });
            };
            const cancel = () => { cleanup(); resolve(null); };
            const onKey = (e) => {
                if (e.key === 'Escape') { e.preventDefault(); cancel(); }
                else if (e.key === 'Enter' && !e.target.closest('.crow,button')) { e.preventDefault(); go(); }
            };
            function cleanup() { removeEventListener('keydown', onKey, true); }
            check.querySelector('#fm-begin').onclick = go;
            check.querySelector('#fm-notnow').onclick = cancel;
            addEventListener('keydown', onKey, true);
            ready();
        });
    }

    // ── opening: Today steps back, the off-white wipes in empty, then the check-in (or the timer) comes in
    async function wipeIn() {
        const page = document.getElementById('page');
        root.hidden = false; fit(); open = true; document.documentElement.classList.add('ov-focus');
        root.style.clipPath = 'inset(0 100% 0 0)';
        page?.classList.add('fm-away');
        if (page) page.inert = true;   // Tab stays in focus mode (it was reaching Today's hidden buttons underneath)
        if (reduced()) { root.style.clipPath = 'none'; return; }
        edge.style.display = 'block'; edge.style.opacity = 1;
        await tween(650, (u) => { root.style.clipPath = `inset(0 ${100 - u * 100}% 0 0)`; edge.style.left = `calc(${u * 100}% - 4px)`; edge.style.opacity = 1 - clamp((u - 0.8) / 0.2); }, eQ);
        edge.style.display = 'none'; root.style.clipPath = 'none';
    }
    function staggerIn(els, gap, delay0 = 0) {
        els.forEach((e) => { e.style.transition = 'none'; e.style.opacity = 0; e.style.transform = 'translateY(10px)'; });
        requestAnimationFrame(() => els.forEach((e, i) => {
            e.style.transition = `opacity .35s ease ${delay0 + i * gap}s, transform .45s cubic-bezier(.2,.8,.2,1) ${delay0 + i * gap}s`;
            e.style.opacity = ''; e.style.transform = '';
        }));
    }
    function resetDom() {
        check.style.cssText = ''; check.innerHTML = ''; check.hidden = true;
        fx.hidden = true; $$('#fm-fx .stg').forEach((e) => e.classList.remove('in'));
        $('#fm-main').style.cssText = '';
        $('#fm-fly').style.display = 'none'; $('#fm-dot').style.display = 'none';
        $('#fm-orbs').style.opacity = ''; $('#fm-exitask').classList.remove('on'); $('#fm-mcard').classList.remove('on');
    }

    // open with the check-in; resolves with the check-in's answers, or null if you backed out
    async function openCheckin(t) {
        if (busy) return null;
        busy = true; task = t; setColours(t.subj); resetDom();
        $('#fm-date').textContent = `${plannerDate().toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} · focus`;
        check.hidden = false; check.style.opacity = 0;
        const answers = runCheckin(t);
        refreshSide(t.id);
        await wipeIn();
        check.style.opacity = '';
        if (!reduced()) {
            check.style.transition = 'none'; check.style.transform = 'translate(-50%,-47%)'; check.style.opacity = 0;
            requestAnimationFrame(() => { check.style.transition = 'opacity .35s ease, transform .45s cubic-bezier(.2,.8,.2,1)'; check.style.transform = 'translate(-50%,-50%)'; check.style.opacity = 1; });
            staggerIn([...check.querySelectorAll('h1,.for,.quick,.crow,.guess,#fm-begin,.fm-notnow')], 0.05, 0.12);
        }
        setTimeout(() => check.querySelector('#fm-gut')?.focus({ preventScroll: true }), 450);
        busy = false;
        const a = await answers;
        if (!a) { await close(); return null; }
        return a;
    }

    // open straight onto a running or paused timer (focus.js has already drawn the main card)
    async function openResume(t) {
        if (busy) return;
        busy = true; task = t; setColours(t.subj); resetDom();
        $('#fm-date').textContent = `${plannerDate().toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} · focus`;
        fx.hidden = false;
        await refreshSide(t.id);
        await wipeIn();
        const order = [$('.fm-bar'), $('#fm-main'), ...$$('#fm-main .stg'), $('#fm-tlist'), ...$$('#fm-rows .lr'), $('#fm-addform'), $('#fm-next')];
        $('#fm-main').classList.add('stg');
        order.forEach((e) => e.classList.remove('in'));
        void root.offsetWidth;
        order.forEach((e, i) => setTimeout(() => e.classList.add('in'), reduced() ? 0 : i * 60));
        startOrbs();
        busy = false;
    }

    // ── the build: Begin becomes a dot, tossed up; its fall rolls round and draws the ring; a shockwave;
    //    the ring settles into the card and the room fills in. Resolves when everything is in (start the timer then).
    async function build() {
        busy = true;
        const main = $('#fm-main'), fly = $('#fm-fly'), fdot = $('#fm-dot'), fil = fly.querySelector('.fil');
        fx.hidden = false;
        const stg = $$('#fm-fx .stg'); stg.forEach((e) => e.classList.remove('in'));
        $$('#fm-rows .lr').forEach((e) => { e.classList.add('stg'); e.classList.remove('in'); });
        const slotRing = $('#fm-ringslot .ring');
        main.style.opacity = 0;
        if (reduced()) {
            check.hidden = true; main.style.opacity = 1;
            $$('#fm-fx .stg').forEach((e) => e.classList.add('in')); startOrbs(); busy = false; return;
        }
        if (slotRing) slotRing.style.visibility = 'hidden';
        // a. the rows leave, last first, and the card folds into the Begin button
        const parts = [...check.querySelectorAll('h1,.for,.quick,.crow,.guess,.fm-notnow')].reverse();
        parts.forEach((e, i) => { e.style.transition = `opacity .2s ease ${i * 0.035}s, transform .25s ease ${i * 0.035}s`; e.style.opacity = 0; e.style.transform = 'translateY(-8px)'; });
        await wait(230);
        const begin = check.querySelector('#fm-begin');
        const br = toP(begin.getBoundingClientRect()), cr = toP(check.getBoundingClientRect());
        const bx = br.x + br.w / 2, by = br.y + br.h / 2;
        check.style.transition = 'none'; check.style.transform = 'translate(-50%,-50%)';
        const sc = getComputedStyle(root).getPropertyValue('--sc');
        await tween(320, (u) => {
            check.style.left = lerp(cr.x + cr.w / 2, bx, u) + 'px'; check.style.top = lerp(cr.y + cr.h / 2, by, u) + 'px';
            check.style.width = lerp(cr.w, 40, u) + 'px'; check.style.height = lerp(cr.h, 40, u) + 'px';
            check.style.padding = '0'; check.style.overflow = 'hidden'; check.style.borderRadius = lerp(18, 20, u) + 'px';
            check.style.background = u > 0.55 ? sc : '';
            begin.style.opacity = 1 - clamp(u / 0.6);
        }, eIO);
        check.hidden = true;

        // b. the toss: up with gravity, then down onto 3 o'clock of the ring, moving straight down
        const R = 330, cx = 800, cy = 450, RR = RING_R * R / RING_VB, SW = 14 * R / RING_VB;
        const x0 = bx, y0 = by, x1 = cx + RR, y1 = cy, yA = 70, tDown = 0.42;
        const g = 2 * (y1 - yA) / (tDown * tDown), vUp = Math.sqrt(2 * g * Math.max(1, y0 - yA)), T1 = vUp / g, vLand = g * tDown, TT = T1 + tDown;
        Object.assign(fly.style, { display: 'block', width: R + 'px', height: R + 'px', left: cx - R / 2 + 'px', top: cy - R / 2 + 'px', transform: 'none' });
        const trk = fly.querySelector('.trk'), ols = fly.querySelectorAll('.ol'), dig = fly.querySelector('.ctr');
        dig.querySelector('.dig').textContent = (document.getElementById('t-display')?.textContent) || '25:00';
        fil.setAttribute('transform', ''); fil.style.strokeDashoffset = RING_CIRC;
        trk.style.opacity = 0; ols.forEach((o) => { o.style.opacity = 0; }); dig.style.opacity = 0;
        fdot.style.display = 'block'; fdot.style.opacity = 1;
        const putDot = (x, y, d, ang, stretch) => {
            fdot.style.width = fdot.style.height = d + 'px'; fdot.style.left = x - d / 2 + 'px'; fdot.style.top = y - d / 2 + 'px';
            fdot.style.transform = `rotate(${ang}rad) scale(${stretch},${1 / Math.sqrt(stretch)})`;
        };
        await tween(TT * 1000, (u) => {
            const t = u * TT, x = lerp(x0, x1, t / TT);
            const y = t < T1 ? y0 - vUp * t + 0.5 * g * t * t : yA + 0.5 * g * (t - T1) * (t - T1);
            const vy = t < T1 ? -vUp + g * t : g * (t - T1), vx = (x1 - x0) / TT;
            putDot(x, y, lerp(40, SW + 2, clamp(t / T1)), Math.atan2(vy, vx), 1 + Math.min(0.9, Math.hypot(vx, vy) / 2600));
        });
        // c. the roll: full speed for most of the circle, then it brakes evenly and closes the ring
        const w0 = vLand / RR, CRUISE = 1.45 * Math.PI, tC = CRUISE / w0, tB = 2 * (2 * Math.PI - CRUISE) / w0, dur = tC + tB;
        await tween(dur * 1000, (u) => {
            const t = u * dur, tb = Math.max(0, t - tC);
            const th = t <= tC ? w0 * t : CRUISE + w0 * tb - 0.5 * (w0 / tB) * tb * tb;
            const w = t <= tC ? w0 : w0 * (1 - tb / tB);
            fil.style.strokeDashoffset = RING_CIRC * (1 - th / (2 * Math.PI));
            putDot(cx + RR * Math.cos(th), cy + RR * Math.sin(th), SW + 2, th + Math.PI / 2, 1 + Math.min(0.9, w * RR / 2600));
            fdot.style.opacity = 1 - clamp((u - 0.8) / 0.2);
            trk.style.opacity = clamp(u * 1.6); ols.forEach((o) => { o.style.opacity = clamp((u - 0.45) / 0.4); });
            dig.style.opacity = clamp((u - 0.6) / 0.4); dig.style.transform = `scale(${lerp(0.9, 1, clamp((u - 0.6) / 0.4))})`;
        });
        fdot.style.display = 'none'; fdot.style.transform = '';
        fil.style.strokeDashoffset = 0; fil.setAttribute('transform', 'rotate(-90 165 165)');
        // d. a shockwave in the timer colour, then the ring settles into the card as the card grows round it
        shockwave(cx, cy, RR);
        await wait(380);
        const sr = toP($('#fm-ringslot').getBoundingClientRect()), mr = toP(main.getBoundingClientRect());
        main.style.transformOrigin = `${sr.x - mr.x + sr.w / 2}px ${sr.y - mr.y + sr.h / 2}px`;
        const k1 = sr.w / R;
        await tween(900, (u) => {
            fly.style.left = lerp(cx - R / 2, sr.x + (sr.w - R) / 2, u) + 'px'; fly.style.top = lerp(cy - R / 2, sr.y + (sr.h - R) / 2, u) + 'px';
            fly.style.transform = `scale(${lerp(1, k1, u)})`;
            const v = clamp((u - 0.25) / 0.75); main.style.opacity = v; main.style.transform = `scale(${lerp(0.55, 1, eOut(v))})`;
        }, eIO);
        if (slotRing) slotRing.style.visibility = '';
        fly.style.display = 'none'; main.style.transform = ''; main.style.opacity = '';
        // e. the rest, one after another
        const order = [$('.fm-bar'), ...$$('#fm-main .stg'), $('#fm-tlist'), ...$$('#fm-rows .lr'), $('#fm-addform'), $('#fm-next')];
        order.forEach((e, i) => setTimeout(() => e.classList.add('in'), i * 130));
        setTimeout(startOrbs, order.length * 130);
        await wait(order.length * 130 + 700);
        busy = false;
    }

    function shockwave(x, y, r) {
        for (const [delay, w, reach] of [[0, 5, 1.75], [130, 3, 1.45]]) {
            const e = document.createElement('div');
            e.className = 'fm-wave';
            e.style.cssText = `left:${x}px;top:${y}px;width:${2 * r}px;height:${2 * r}px;margin:${-r}px 0 0 ${-r}px;border-width:${w}px;opacity:0`;
            pageEl.appendChild(e);
            setTimeout(() => tween(700, (u) => {
                const k = 1 + (reach - 1) * (1 - Math.pow(1 - u, 3));
                e.style.transform = `scale(${k})`; e.style.borderWidth = w * (1 - u * 0.7) / k + 'px'; e.style.opacity = 0.85 * (1 - u);
            }).then(() => e.remove()), delay);
        }
        const gl = document.createElement('div');
        gl.className = 'fm-glow';
        gl.style.cssText = `left:${x - r * 1.6}px;top:${y - r * 1.6}px;width:${r * 3.2}px;height:${r * 3.2}px;opacity:0`;
        pageEl.appendChild(gl);
        tween(650, (u) => { gl.style.opacity = Math.sin(Math.PI * Math.min(1, u * 1.4)) * (1 - u * 0.4); }).then(() => gl.remove());
    }

    // a quick ring draw for the next task (no check-in, no toss)
    async function redraw(subj) {
        setColours(subj);
        const fil = $('#fm-ringslot .fil');
        if (!fil || reduced()) return;
        await tween(600, (u) => { fil.style.strokeDashoffset = RING_CIRC * (1 - u); }, eIO);
        const sr = toP($('#fm-ringslot').getBoundingClientRect());
        shockwave(sr.x + sr.w / 2, sr.y + sr.h / 2, sr.w / 2 * RING_R / 177);
    }

    // ── closing: contents fade, the ring shrinks to a dot, the off-white wipes out to the right
    async function close() {
        if (!open) return;
        busy = true;
        const page = document.getElementById('page');
        if (!reduced()) {
            // no fading out: the whole screen, as it is, is wiped away to reveal Today (the opening wipe in reverse)
            page?.classList.remove('fm-away');
            if (page) page.inert = false;
            edge.style.display = 'block'; edge.style.opacity = 1;
            await tween(550, (u) => { root.style.clipPath = `inset(0 0 0 ${u * 100}%)`; edge.style.left = `calc(${u * 100}% - 2px)`; edge.style.opacity = 1 - clamp((u - 0.8) / 0.2); }, eQ);
            edge.style.display = 'none';
        } else { page?.classList.remove('fm-away'); if (page) page.inert = false; }
        root.hidden = true; root.style.clipPath = ''; document.documentElement.classList.remove('ov-focus');
        $$('#fm-fx .stg').forEach((e) => { e.style.transition = ''; e.style.opacity = ''; });
        open = false; cancelAnimationFrame(orbRaf);
        resetDom();
        busy = false;
    }

    // the day-complete animation slid the screen away; put it back (Get ahead)
    function resetSlide(dur = 0) {
        const fxEl = $('#fm-fx'), orbs = $('#fm-orbs');
        if (dur) {   // slide back in from where the day-complete animation left it (off to the left), in step with the sky
            const from = fxEl.style.transform || 'translateX(-115%)';
            fxEl.style.opacity = ''; orbs.style.opacity = '';
            fxEl.style.transform = ''; orbs.style.transform = '';
            fxEl.animate([{ transform: from }, { transform: 'none' }], { duration: dur, easing: 'cubic-bezier(.65,0,.35,1)' });
            orbs.animate([{ transform: 'translateX(120px)' }, { transform: 'none' }], { duration: dur, easing: 'cubic-bezier(.65,0,.35,1)' });
            return;
        }
        for (const e of [fxEl, orbs]) { e.style.transform = ''; e.style.opacity = ''; }
    }
    function setBonus(on) { bonus = on; root.classList.toggle('bonus', on); if (task) setColours(task.subj); }
    // after Get ahead: the screen comes back in gold with the upcoming list
    async function showBonus(dur = 0) {
        setBonus(true);
        fx.hidden = false;
        // the screen comes back whole and in gold, sliding in with the sky leaving (no fade-in)
        resetSlide(dur);
        await refreshSide(null);
        [$('.fm-bar'), $('#fm-main'), ...$$('#fm-main .stg'), $('#fm-tlist'), ...$$('#fm-rows .lr'), $('#fm-addform'), $('#fm-next')].forEach((e) => e?.classList.add('in'));
    }
    // leave at once, under the Finish scene (no wipe: the scene already covers everything)
    function hideNow() {
        const page = document.getElementById('page');
        page?.classList.remove('fm-away');
        if (page && !document.getElementById('de')) page.inert = false;   // under the Finish scene, it lets go of Today itself
        root.hidden = true; open = false; cancelAnimationFrame(orbRaf); document.documentElement.classList.remove('ov-focus');
        resetDom(); resetSlide(); setBonus(false);
    }
    // what today held, for the day-complete animation and the Finish scene
    function dayStats() {
        const tasks = todayItems.filter((it) => it.kind === 'task');
        return { done: tasks.filter((it) => it.done).map((it) => ({ subj: it.task.subj })), total: tasks.length };
    }
    const hasUpcoming = () => upcomingItems().length > 0;

    return {
        openCheckin, openResume, build, redraw, close, askExit, refreshSide, nextTask, setColours,
        resetSlide, setBonus, showBonus, hideNow, dayStats, hasUpcoming, isBonus: () => bonus,
        isOpen: () => open,
        main: $('#fm-main'),
    };
}
