// The stamp book (doc Q, doc O), ported from the approved "Stamp book prototype" (2026-12-14).
// One week on every two pages: a stamp spread (a day stamp per day: ALL DONE, "3 of 5", rest day, today) and a
// lined notes spread (each day's reflection in handwriting, and the Sunday check-in card). It falls onto the
// table, opens, and riffles to this week. Page corners, ← → and the month tabs turn pages.
// Books: each calendar year has one (a week belongs to the book of its Monday). 2026 is the planner's creation
// story: build notes fill the days that have no reflection. 2027: dusty blue with a paper plane (2027-01-01).
// Every style lives in css/stampbook.css, scoped to #stampbook.

import { subjectOf } from './subjects.js';
import { plannerDay, plannerDate } from './day.js';
import { CREATION } from './creation.js';

const SPROUT = '<svg viewBox="0 0 24 24" fill="none" stroke="#6E8A6B" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21v-9"/><path d="M12 14c-.4-3.6-3.1-5.7-6.5-5.6.1 3.4 2.7 5.7 6.5 5.6z"/><path d="M12 12c.3-3.4 2.9-5.6 6.2-5.5-.1 3.3-2.6 5.6-6.2 5.5z"/><path d="M7.5 21h9"/></svg>';
const PLANE = '<svg viewBox="0 0 24 24" fill="none" stroke="#5F7899" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M21 3.5L3 10.6l6.6 2.6"/><path d="M21 3.5l-4.6 16.8-6.8-7.1"/><path d="M21 3.5L9.6 13.2v6.1l3.1-3.2"/></svg>';
export const BOOKS = [
    { year: 2026, start: '2026-11-30', emblem: SPROUT, emb: '#6E8A6B', cloth: ['#8FA88B', '#6E8A6B', '#5A7458'], ink: '#3F5640',
        started: 'Started Nov 30, 2026', legendNote: 'This first book is mostly the story of building the planner: notes on days without a reflection say what got made.' },
    { year: 2027, start: '2027-01-04', emblem: PLANE, emb: '#5F7899', cloth: ['#A3B6CF', '#8197B4', '#6A7F9C'], ink: '#3D4F68',
        started: 'Senior year → first year of college', empty: 'Your first 2027 week starts Monday, Jan 4.' },
];
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (key, n) => { const x = new Date(`${key}T12:00`); x.setDate(x.getDate() + n); return ymd(x); };
const mondayOf = (key) => { const x = new Date(`${key}T12:00`); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return ymd(x); };
export const bookFor = (day = plannerDay()) => [...BOOKS].reverse().find((b) => mondayOf(day) >= b.start) || BOOKS[0];

// ---------- the bookshelf (approved "Stamp book shelf" mockup) ----------
// the inside of each shelf space, drawn as flat planes with ink edges (looking slightly down into it)
export const IW = 460, IH = 232, d = 22, t = 22, f = 22;   // equal on all sides: every corner line at the same angle
const P = pts => pts.map(p => p.join(',')).join(' ');
const INSIDE = `<svg class="inside" viewBox="0 0 ${IW} ${IH}" preserveAspectRatio="none" aria-hidden="true">
  <defs><linearGradient id="dim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3C220C" stop-opacity=".30"/><stop offset=".35" stop-color="#3C220C" stop-opacity="0"/></linearGradient></defs>
  <g stroke="#5A3E28" stroke-width="1.5" stroke-linejoin="round" vector-effect="non-scaling-stroke">
    <rect x="${d}" y="${t}" width="${IW - 2 * d}" height="${IH - t - f}" fill="#A47143"/>
    <polygon points="${P([[0, 0], [d, t], [d, IH - f], [0, IH]])}" fill="#BE8752"/>
    <polygon points="${P([[IW, 0], [IW - d, t], [IW - d, IH - f], [IW, IH]])}" fill="#93633A"/>
    <polygon points="${P([[0, 0], [IW, 0], [IW - d, t], [d, t]])}" fill="#7E5230"/>
    <polygon points="${P([[0, IH], [d, IH - f], [IW - d, IH - f], [IW, IH]])}" fill="#D6A56C"/>
  </g>
  <rect x="${d}" y="${t}" width="${IW - 2 * d}" height="${IH - t - f}" fill="url(#dim)"/>
  <g stroke="#5A3E28" stroke-opacity=".28" stroke-width="1.5" vector-effect="non-scaling-stroke">
    ${[128, 236, 344].map(x => `<line x1="${x}" y1="${t}" x2="${x}" y2="${IH - f}"/>`).join('')}
  </g>
  <g stroke="#B9864F" stroke-width="1.3" stroke-linecap="round" fill="none" vector-effect="non-scaling-stroke">
    <path d="M60 ${IH - 12} q60 -2 130 1 t120 -1"/><path d="M330 ${IH - 8} q40 2 90 -1"/>
  </g>
</svg>`;

const BOOKEND = `<svg class="sbkend" viewBox="0 0 30 108" aria-hidden="true">
  <polygon points="2,106 2,4 22,4 22,106" fill="#C99556"/><polygon points="22,4 28,4 28,97.8 22,106" fill="#AE7A46"/>
  <path d="M7.5 16 L7.5 96" stroke="#5A3E28" stroke-opacity=".32" stroke-width="1.5" stroke-linecap="round"/>
  <path d="M2 106 L2 4 L28 4 L28 97.8 L22 106 Z M22 4 L22 106" fill="none" stroke="#5A3E28" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
const icon = (svg, c) => svg.replace(/stroke="#[0-9A-Fa-f]{6}"/, `stroke="${c}"`).replace('stroke-width="1.6"', 'stroke-width="2"');
function shelfHtml(current) {
    const today = plannerDay();
    return `<div class="sb-shelf"><div class="sh-stage"><h1>Your stamp books</h1>
      <div class="case"><div class="cap"></div>
        <svg class="grain" viewBox="0 0 500 520" preserveAspectRatio="none" aria-hidden="true"><g fill="none" stroke="#B9864F" stroke-width="1.6" stroke-linecap="round">
          <path d="M5 60 q2 40 0 80 t1 90"/><path d="M8 300 q-2 50 1 110"/><path d="M492 90 q2 60 -1 120"/><path d="M495 320 q-2 40 0 90 t-1 60"/>
          <path d="M60 262 q60 -3 120 1 t110 -1"/><path d="M300 264 q50 2 120 -1"/></g></svg>
        <div class="srow2 top"><div class="clip">${INSIDE}</div><div class="sbks">${BOOKS.map((b) => {
            const now = b.year === current.year, done = b.year < current.year;
            const weeks = Math.max(1, Math.round((Date.parse(`${(now ? mondayOf(today) : b.year + '-12-28')}T12:00`) - Date.parse(`${b.start}T12:00`)) / 604800000) + 1);
            const width = Math.max(26, Math.min(58, 22 + weeks * 0.7));
            const info = b.year === 2026 ? `2026 · Nov 30 – Jan 3 · how the planner got built${now ? ' · open now' : ''}`
                : b.year === 2027 ? `2027 · ${now ? 'this year' : 'starts Mon, Jan 4'} · senior year → first year of college` : `${b.year}${now ? ' · this year' : ''}`;
            return `<div class="sbk" tabindex="0" role="button" aria-label="Open the ${b.year} stamp book" data-year="${b.year}" style="width:${width}px;--D:150px;--c1:${b.cloth[0]};--c2:${b.cloth[1]};--c3:${b.cloth[2]};--k:${b.emb}">
              ${now ? '<div class="ribbon"></div>' : ''}<div class="spinelabel"><div class="ring">${icon(b.emblem, b.emb)}</div><span class="vt">Stamp Book</span></div>
              <div class="year">${b.year}</div>${done ? '<div class="wear"></div>' : ''}
              <div class="face3 scover">${realCover(b, done ? 1 : Math.min(1, weeks / 52))}</div>
              <div class="face3 top"></div><div class="tip">${info}</div></div>`; }).join('')}${BOOKEND}</div></div>
        <div class="srow2"><div class="clip">${INSIDE}</div><div class="empty">room for future years</div></div>
        <div class="feet"><span></span><span></span></div></div>
      <div class="sh-hint">Hover a book to see its year; click to take it off the shelf.</div></div></div>`;
}
// the shelf book's cover is a scaled copy of the real book's cover, so when the one you picked comes close and the
// real book takes over, nothing about it changes
function realCover(b, wear) {
    const [cl, c, cd] = b.cloth;
    return `<div class="sb-realcover" style="--cloth:${c};--cloth-dark:${cd};--cloth-light:${cl}"><div class="cover-face front" style="color:${b.ink}"><div class="clabel"><div class="ctitle">Stamp Book</div>
      <div class="cemblem" style="border-color:${b.emb};box-shadow:inset 0 0 0 4px transparent, inset 0 0 0 5.5px ${b.emb}">${b.emblem}</div><div class="cname">AARUSH · ${b.year}</div></div>
      <div class="wear" style="opacity:${wear.toFixed(2)}"></div></div></div>`;
}
const T3 = (x, y, z, ry, rx) => `translate(${x}px, ${y}px) translateZ(${z}px) rotateY(${ry}deg) rotateX(${rx}deg)`;

export function createStampBook({ sb, esc, showError, dayModes, goals }) {
    let root = null, ctl = null, book = null, closing = false;

    async function loadWeeks(bk) {
        const today = plannerDay();
        const lastMon = mondayOf(today < `${bk.year}-12-31` ? today : `${bk.year}-12-31`);
        const weeksKeys = [];
        for (let m = bk.start; m <= lastMon; m = addDays(m, 7)) weeksKeys.push(m);
        if (!weeksKeys.length) return [];
        const from = new Date(`${weeksKeys[0]}T04:00`), to = new Date(`${addDays(weeksKeys.at(-1), 7)}T04:00`);
        const f = from.toISOString(), t = to.toISOString(), d0 = weeksKeys[0], d1 = addDays(weeksKeys.at(-1), 6);
        const q = await Promise.all([
            sb.from('tasks').select('id, completed_at, courses(name, aliases)').eq('status', 'done').gte('completed_at', f).lt('completed_at', t),
            sb.from('time_blocks').select('task_id, starts_at').gte('starts_at', f).lt('starts_at', t),
            sb.from('daily_plans').select('day, must_do_ids, completed_at').gte('day', d0).lte('day', d1),
            sb.from('daily_reflections').select('day, went_well, got_in_way, tomorrow_first').gte('day', d0).lte('day', d1),
            sb.from('focus_sessions').select('started_at, actual_min').not('ended_at', 'is', null).gte('started_at', f).lt('started_at', t),
        ]);
        const err = q.find((r) => r.error)?.error;
        if (err) throw err;
        const [done, blocks, plans, refl, sess] = q.map((r) => r.data || []);
        let objs = [], reviews = [];
        if (goals && !goals.missing) {
            const [o, r] = await Promise.all([
                sb.from('weekly_objectives').select('week_start, title, done, position').gte('week_start', d0).lte('week_start', d1),
                sb.from('weekly_reviews').select('week_start, if_then').gte('week_start', d0).lte('week_start', d1),
            ]);
            if (!o.error) objs = o.data; if (!r.error) reviews = r.data;
        }
        const byDay = (list, key) => { const m = {}; for (const x of list) (m[plannerDay(new Date(x[key]))] ||= []).push(x); return m; };
        const doneBy = byDay(done, 'completed_at'), blocksBy = byDay(blocks, 'starts_at'), sessBy = byDay(sess, 'started_at');
        const subjOfTask = Object.fromEntries(done.map((x) => [x.id, subjectOf(x.courses)]));
        let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        return weeksKeys.map((wk) => {
            const days = [];
            for (let i = 0; i < 7; i++) {
                const key = addDays(wk, i), d = new Date(`${key}T12:00`);
                const dn = doneBy[key] || [], plan = plans.find((p) => p.day === key);
                const planned = new Set([...(blocksBy[key] || []).map((b) => b.task_id), ...(plan?.must_do_ids || [])]);
                dn.forEach((x) => planned.add(x.id));
                const tally = {}; dn.forEach((x) => { const k = subjOfTask[x.id]; if (k) tally[k] = (tally[k] || 0) + 1; });
                const subj = Object.entries(tally).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
                const mode = dayModes?.get(key)?.kind;
                let state = key > today ? 'future' : plan?.completed_at ? 'full' : key === today ? 'today' : mode === 'rest' && !dn.length ? 'rest' : dn.length ? 'part' : 'none';
                if (state === 'full' && !dn.length) state = 'none';   // a day marked complete with nothing finished that day: no stamp
                else if (state === 'full' && !subj) state = 'part';
                const r = refl.find((x) => x.day === key);
                const note = r && (r.went_well || r.got_in_way || r.tomorrow_first) ? [r.went_well, r.got_in_way, r.tomorrow_first]
                    : bk.year === 2026 && CREATION[key] ? CREATION[key] : null;
                days.push({ d, key, subj: subj || 'plan', total: planned.size, done: dn.length, state, rot: (rnd() * 22 - 13).toFixed(1),
                    min: Math.round((sessBy[key] || []).reduce((a, s) => a + (Number(s.actual_min) || 0), 0)),
                    note, labels: note && !(r && (r.went_well || r.got_in_way || r.tomorrow_first)) ? ['BUILT', 'BUILT', 'BUILT'] : null });
            }
            const wo = objs.filter((o) => o.week_start === wk).sort((a, b) => a.position - b.position);
            const rv = reviews.find((x) => x.week_start === wk);
            return { start: new Date(`${wk}T12:00`), days, checkin: wo.length || rv?.if_then ? { objs: wo.map((o) => ({ t: o.title, done: !!o.done })), ifthen: rv?.if_then || '' } : null };
        });
    }

    function markup(bk) {
        const [cl, c, cd] = bk.cloth;
return `<div class="sb-stage" id="sb-stage" style="--cloth:${c};--cloth-dark:${cd};--cloth-light:${cl}">
            <div class="shadow" id="sb-shadow"></div>
            <div class="lift" id="sb-lift"><div class="book" id="sb-book">
              <div class="board leftb hidden" id="sb-leftBoard"></div><div class="board" id="sb-rightBoard"></div>
              <div class="page left hidden" id="sb-leftPage"></div><div class="page right" id="sb-rightPage"></div>
              <div class="ribbon fade" id="sb-ribbon"></div>
              <div class="cover" id="sb-cover"><div class="cover-face front" style="color:${bk.ink}"><div class="clabel"><div class="ctitle">Stamp Book</div>
                <div class="cemblem" id="sb-emblem" style="border-color:${bk.emb};box-shadow:inset 0 0 0 4px transparent, inset 0 0 0 5.5px ${bk.emb}"></div><div class="cname">AARUSH · ${bk.year}</div></div><div class="wear" id="sb-wear"></div></div>
                <div class="cover-face back"><div class="coverpage" id="sb-coverPage"></div></div></div>
              <div class="sb-tabs fade" id="sb-tabs" role="group" aria-label="Jump to a month"></div>
            </div></div>
            <div class="dust" id="sb-dust"></div></div>
          <div class="sb-ui fade" id="sb-ui"><span class="sb-hint">← → or click a page corner to turn · tabs jump to a month · Esc closes</span></div>
          <div class="sr" aria-live="polite" id="sb-live"></div>`;
    }

    // everything behind the book is inert while it's open, so Tab stays inside
    const setInert = (on) => { for (const el of document.body.children) if (el !== root && el.tagName !== 'SCRIPT') el.inert = on; };
    // ---------- the shelf, and the moves between Today, the shelf and the book (no fades anywhere) ----------
    // Today → shelf: the scene grows out of Today's stamp book card. Shelf → book: the book tips out of its slot and
    // turns its cover to you (the approved shelf motion), keeps coming toward you until the cover fills the view,
    // and that same cover is the book that then falls onto the table and opens. Back to shelf is all of it in reverse.
    // Back to Today: the scene shrinks back into the card.
    const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
    let heldEl = null, heldPose = null, busy = false;
    function cardRect() { const c = document.getElementById('t-book'); return c && c.offsetParent ? c.getBoundingClientRect() : null; }
    const insetOf = (r) => `inset(${r.top}px ${innerWidth - r.right}px ${innerHeight - r.bottom}px ${r.left}px round 18px)`;
    function grow(reverse) {
        const r = cardRect();
        if (!r || reduced()) return Promise.resolve();
        const full = 'inset(0px 0px 0px 0px round 0px)';
        const k = Math.max(0.2, r.width / innerWidth), dx = r.left + r.width / 2 - innerWidth / 2, dy = r.top + r.height / 2 - innerHeight / 2;
        const shrunk = `translate(${dx}px, ${dy}px) scale(${k})`;
        const opt = { duration: reverse ? 560 : 640, easing: reverse ? 'cubic-bezier(.5,0,.75,.2)' : 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' };
        const frames = reverse ? [[full, 'none'], [insetOf(r), shrunk]] : [[insetOf(r), shrunk], [full, 'none']];
        const inner = root.querySelector('.sb-scene');
        const a = root.animate(frames.map(([c]) => ({ clipPath: c })), opt);
        inner?.animate(frames.map(([, t]) => ({ transform: t })), opt);
        return a.finished.catch(() => {});
    }
    function frame() {
        if (root) return;
        root = document.createElement('div');
        root.id = 'stampbook';
        root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Stamp books');
        root.innerHTML = `<div class="sb-top"><button type="button" class="ctrl" id="sb-shelf" hidden>← Back to shelf</button><span class="sp"></span><button type="button" class="ctrl" id="sb-close">Back to Today</button></div>
            <div class="sb-scene"><div class="sb-shelfwrap"></div><div class="sb-bookwrap" hidden></div></div>`;
        document.body.appendChild(root);
        document.documentElement.classList.add('ov-book');
        setInert(true);
        root.querySelector('#sb-close').onclick = () => close();
        root.querySelector('#sb-shelf').onclick = (e) => { e.stopPropagation(); backToShelf(); };
        root.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape' || root.querySelector('.slip')) return;
            e.preventDefault(); e.stopPropagation(); close();
        }, true);
    }
    const coverOf = (el) => el.querySelector('.face3.scover');
    // the pose where the shelf's book is as big as the real book at the start of its fall, centred, square to you
    function closePose(el) {
        // the real book's cover at the start of its fall: z 1350 in a 2200 perspective, times the stage's fit
        const fit = Math.min(1, (innerWidth - 140) / (2 * 420 + 80), (innerHeight - 110) / (540 + 40));
        // (measured against the real cover in the first frame of the fall: about 3.5% bigger than the plain maths, 11 px right)
        const want = 540 * (2200 / (2200 - 1350)) * fit * 1.035, C = { x: innerWidth / 2 + 11 * fit, y: innerHeight / 2 };
        const keep = el.style.transform, keepT = el.style.transition;
        el.style.transition = 'none';   // the hover lift's transition would hide each trial pose from the measurement
        const at = (x, y, z) => { el.style.transform = T3(x, y, z, -90, 0); const r = coverOf(el).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height }; };
        // find the depth that gives that height, then the shift that centres it (measured, since 3D doesn't add up simply)
        let lo = 0, hi = 1590, z = 1300;
        for (let i = 0; i < 18; i++) { z = (lo + hi) / 2; if (at(0, 0, z).h < want) lo = z; else hi = z; }
        let dx = 0, dy = 0;
        for (let i = 0; i < 3; i++) {
            const p0 = at(dx, dy, z), p1 = at(dx + 20, dy + 20, z);
            const kx = (p1.x - p0.x) / 20 || 1, ky = (p1.y - p0.y) / 20 || 1;
            dx += (C.x - p0.x) / kx; dy += (C.y - p0.y) / ky;
        }
        el.style.transform = keep; void el.offsetWidth; el.style.transition = keepT;
        return T3(dx, dy, z, -90, 0);
    }
    // the held book moves to its own layer over the shelf (same place, same perspective), so the shelf can move away
    // under it while it comes toward you
    function lift(el) {
        const row = el.parentElement, r = row.getBoundingClientRect(), x = el.offsetLeft, y = el.offsetTop;
        const lay = document.createElement('div');
        lay.className = 'sbks sb-held';
        Object.assign(lay.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, bottom: 'auto', zIndex: 3 });
        root.querySelector('.sb-shelf').appendChild(lay);
        const slot = document.createElement('div');
        slot.className = 'sb-slot'; slot.style.width = `${el.offsetWidth}px`; slot.style.flex = 'none';
        row.insertBefore(slot, el);
        Object.assign(el.style, { position: 'absolute', left: `${x}px`, top: `${y}px` });
        lay.appendChild(el);
        return { lay, slot };
    }
    function reseat(el) {
        const slot = root.querySelector('.sb-slot');
        if (slot) { slot.replaceWith(el); }
        el.style.position = el.style.left = el.style.top = '';
        root.querySelector('.sb-held')?.remove();
    }
    function pullFrames(el) {   // the approved "take it off the shelf" path
        const r = el.getBoundingClientRect(), c = root.querySelector('.case').getBoundingClientRect();
        const dx = c.left + c.width / 2 - (r.left + r.width / 2) - 50, dy = c.top + c.height * 0.5 - (r.top + r.height / 2);
        return [{ transform: T3(0, -10, 0, 0, 0) }, { transform: T3(0, -16, 10, 0, -22), offset: 0.3 },
            { transform: T3(dx * 0.5, dy * 0.35, 200, -30, -10), offset: 0.62 }, { transform: T3(dx, dy, 380, -62, 4) }];
    }
    function drawShelf() {
        const wrap = root.querySelector('.sb-shelfwrap');
        wrap.innerHTML = shelfHtml(bookFor());
        wrap.querySelectorAll('.sbk').forEach((el) => {
            el.onclick = () => pick(el);
            el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(el); } };
        });
    }
    function showShelf() {
        root.querySelector('.sb-shelfwrap').hidden = false;
        root.querySelector('.sb-bookwrap').hidden = true;
        root.querySelector('#sb-shelf').hidden = true;
        root.setAttribute('aria-label', 'Stamp books');
    }
    async function shelf() {
        frame(); stopBook();
        drawShelf(); showShelf();
        (root.querySelector(`.sbk[data-year="${bookFor().year}"]`) || root.querySelector('#sb-close')).focus({ preventScroll: true });
        await grow(false);
    }
    async function pick(el) {
        if (busy) return; busy = true;
        const year = +el.dataset.year;
        const load = loadWeeks(BOOKS.find((b) => b.year === year)).catch((e) => e);
        heldEl = el; heldPose = null;
        if (!reduced()) {
            const frames = pullFrames(el);
            el.classList.add('out');
            await el.animate(frames, { duration: 900, easing: 'cubic-bezier(.45,0,.35,1)', fill: 'forwards' }).finished.catch(() => {});
            el.getAnimations().forEach((a) => { a.commitStyles?.(); a.cancel(); });
            lift(el);
            const close = closePose(el);
            heldPose = { frames, close };
            // it keeps coming toward you while the shelf drops away below: the camera follows the book up
            const opt = { duration: 720, easing: 'cubic-bezier(.5,0,.75,.45)', fill: 'forwards' };
            root.querySelector('.sh-stage').animate([{ transform: 'translateY(0)' }, { transform: `translateY(${innerHeight * 1.15}px)` }], opt);
            await el.animate([{ transform: frames.at(-1).transform }, { transform: close }], opt).finished.catch(() => {});
        }
        const weeks = await load;
        busy = false;
        if (!root) return;
        if (weeks instanceof Error) { showError(weeks); putBack(); return; }
        openBook(year, weeks);
    }
    async function open(year) {
        if (!year) return shelf();
        let weeks;
        try { weeks = await loadWeeks(BOOKS.find((b) => b.year === year) || bookFor()); } catch (e) { showError(e); return; }
        frame(); drawShelf(); openBook(year, weeks);
        await grow(false);
    }
    function stopBook() { ctl?.run?.stop(); ctl?.abort(); ctl = null; }
    function openBook(year, weeks) {
        const bk = BOOKS.find((b) => b.year === year) || bookFor();
        stopBook();
        book = bk;
        root.setAttribute('aria-label', `Stamp book ${bk.year}`);
        const wrap = root.querySelector('.sb-bookwrap');
        wrap.innerHTML = markup(bk);
        // the swap happens while the shelf's book fills the view, so the book you see landing is the one you picked
        wrap.hidden = false;
        root.querySelector('.sb-shelfwrap').hidden = true;
        root.querySelector('#sb-shelf').hidden = false;
        ctl = new AbortController();
        const wear = bk.year < plannerDate().getFullYear() || mondayOf(plannerDay()) > `${bk.year}-12-24` ? 1 : Math.min(1, weeks.length / 52);
        ctl.run = runBook(wrap, weeks, { ...bk, wear, solid: true, onClose: () => close() }, ctl.signal, esc);
        root.querySelector('#sb-shelf').focus({ preventScroll: true });
    }
    async function putBack() {
        const el = heldEl;
        showShelf();
        if (!el || !el.isConnected) { heldEl = null; return; }
        if (heldPose && !reduced()) {
            const { frames, close } = heldPose;
            el.getAnimations().forEach((a) => a.cancel());
            el.classList.add('out');
            const opt = { duration: 720, easing: 'cubic-bezier(.25,.55,.5,1)', fill: 'forwards' };
            const stg = root.querySelector('.sh-stage');
            stg.getAnimations().forEach((a) => a.cancel());
            stg.animate([{ transform: `translateY(${innerHeight * 1.15}px)` }, { transform: 'translateY(0)' }], opt);
            await el.animate([{ transform: close }, { transform: frames.at(-1).transform }], opt).finished.catch(() => {});
            el.getAnimations().forEach((a) => { a.commitStyles?.(); a.cancel(); });
            stg.getAnimations().forEach((a) => a.cancel());
            reseat(el);
            const back = el.animate([...frames].reverse().map((f) => ({ transform: f.transform })), { duration: 900, easing: 'cubic-bezier(.45,0,.35,1)', fill: 'forwards' });
            await back.finished.catch(() => {});
            back.commitStyles?.(); back.cancel();
        }
        reseat(el);
        el.classList.remove('out');
        el.getAnimations().forEach((a) => a.cancel());
        requestAnimationFrame(() => { el.style.transition = 'transform .22s ease-out'; el.style.transform = ''; setTimeout(() => { el.style.transition = ''; }, 260); });
        heldEl = null;
        el.focus({ preventScroll: true });
    }
    async function backToShelf() {
        if (busy) return; busy = true;
        if (!heldEl) { drawShelf(); heldEl = null; heldPose = null; }
        await ctl?.run?.closeUp?.();
        stopBook();
        root.querySelector('.sb-bookwrap').innerHTML = '';
        await putBack();
        busy = false;
    }
    async function close(quiet) {
        if (!root || closing) return;
        closing = true;
        if (!quiet) await grow(true);
        stopBook();
        setInert(false);
        root.remove(); root = null; closing = false; heldEl = null; busy = false;
        document.documentElement.classList.remove('ov-book');
        if (!quiet) document.getElementById('t-book')?.focus?.({ preventScroll: true });
    }
    return { open, close, isOpen: () => !!root };
}

// the prototype's book, running on real weeks
function runBook(root, weeks, opts, signal, esc) {
    const TODAY = new Date(`${plannerDay()}T12:00`);

    const ICONS = {"apps": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.1\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4.5 19.5l1-4.2L15.8 5a2.1 2.1 0 0 1 3 3L8.6 18.4z\"/><path d=\"M13.8 7l3.2 3.2\"/><path d=\"M12 19.5h7.5\"/></svg>", "chem": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.1\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M9 3.5h6\"/><path d=\"M10.2 3.5v5.8L5.4 17.6a2 2 0 0 0 1.7 3h9.8a2 2 0 0 0 1.7-3l-4.8-8.3V3.5\"/><path d=\"M7.6 14.5h8.8\"/></svg>", "sewa": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.1\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 19.5s-7-4.3-7-9.6A3.9 3.9 0 0 1 12 7.6a3.9 3.9 0 0 1 7 2.3c0 5.3-7 9.6-7 9.6z\"/></svg>", "fin": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.1\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"8.2\"/><path d=\"M14.4 9.6c-.5-.9-1.4-1.3-2.4-1.3-1.3 0-2.4.7-2.4 1.8s1 1.5 2.4 1.9 2.4.8 2.4 1.9-1.1 1.8-2.4 1.8c-1 0-1.9-.4-2.4-1.3\"/><path d=\"M12 6.6v1.7M12 15.7v1.7\"/></svg>", "plan": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.1\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M14.7 6.3a4 4 0 0 0-5.3 5.2L4.6 16.3a1.9 1.9 0 0 0 2.7 2.7l4.8-4.8a4 4 0 0 0 5.2-5.3l-2.4 2.4-2.3-.4-.4-2.3z\"/></svg>", "calc": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.1\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M15.5 4.2c-1.7-.9-3.6-.1-3.9 2L10.4 17.8c-.3 2.1-2.2 2.9-3.9 2\"/></svg>"};
    const SUBJ = {
      calc: { c: '#F2A99A', ink: '#A8432F', name: 'Calc' }, chem: { c: '#9DCDA3', ink: '#3B6E38', name: 'Chem' },
      sewa: { c: '#F1CC72', ink: '#8A5F0E', name: 'SEWA' }, apps: { c: '#A6C6EC', ink: '#355F95', name: 'Apps' },
      plan: { c: '#C8AFEC', ink: '#654596', name: 'Planner' }, fin: { c: '#AEB8EE', ink: '#454FA0', name: 'Fin' }
    };
    const W = 420, H = 540, N = 15;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const keys = Object.keys(SUBJ);
    const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const DN = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
    const fmt = d => MON[d.getMonth()] + ' ' + d.getDate();

    function stamp(x) {
      const s = SUBJ[x.subj];
      if (x.state === 'future' || x.state === 'none') return `<div class="stamp blank" style="--r:0deg"><span class="top">${fmt(x.d)}</span></div>`;
      if (x.state === 'today') return `<div class="stamp today" style="--r:0deg"><span class="top">TODAY</span><span class="dt">${fmt(x.d)}</span></div>`;
      if (x.state === 'rest') return `<div class="stamp blank" style="--r:${x.rot}deg"><span class="top">REST DAY</span><span class="dt" style="color:#B3A792">${fmt(x.d)}</span></div>`;
      const part = x.state === 'part';
      return `<div class="stamp${part ? ' part' : ''}" style="--k:${s.ink};--r:${x.rot}deg">` +
        `<span class="top">${part ? x.done + ' of ' + x.total : 'ALL DONE'}</span>${ICONS[x.subj]}<span class="dt">${fmt(x.d)}</span></div>`;
    }
    function slot(x) { return `<div class="slot">${stamp(x)}<span class="day">${DN[(x.d.getDay() + 6) % 7]}</span></div>`; }
    function pageHTML(i, side, j) {
      const wk = weeks[i];
      if (side === 'l') {
        const end = wk.days[6].d;
        return `<div class="wk">Week of ${fmt(wk.start)}</div><div class="range">${fmt(wk.start)} – ${fmt(end)}</div>` +
          `<div class="grid">${wk.days.slice(0, 4).map(slot).join('')}</div><span class="pno">${2 * j + 1}</span>`;
      }
      const stamped = wk.days.filter(x => x.state === 'full' || x.state === 'part').length;   // some done still counts (the legend)
      const past = wk.days.filter(x => x.state !== 'future' && x.state !== 'today' && x.state !== 'none');
      const mins = wk.days.reduce((a, x) => a + (x.min || 0), 0);
      const tally = {}; past.forEach(x => { if ((x.state === 'full' || x.state === 'part') && x.done) tally[x.subj] = (tally[x.subj] || 0) + 1; });
      const dots = Object.entries(tally).map(([k, n]) => `<span><i style="--c:${SUBJ[k].c}"></i>${SUBJ[k].name} ${n}</span>`).join('');
      return `<div class="grid" style="margin-top:62px">${wk.days.slice(4).map(slot).join('')}` +
        `<div class="summary"><h3>This week</h3><span class="big">${stamped} of 7 stamped</span><span class="small">${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m focused</span><div class="dots">${dots}</div></div></div>` +
        `<span class="pno">${2 * j + 2}</span>`;
    }
    const pg = (i, side, j) => `<div class="pg ${side}">${pageHTML(i, side, j)}</div>`;
    // ---- notes spread: each day's reflection in handwriting, and the Sunday check-in ----
    function entry(x) {
      const dn = DN[(x.d.getDay() + 6) % 7].toUpperCase() + ' ' + x.d.getDate();
      const k = (x.state === 'full' || x.state === 'part') && x.subj ? SUBJ[x.subj].c : '#D9CCB2';
      const head = `<div class="dl"><i style="background:${k}"></i>${dn}</div>`;
      if (x.note) {
        const labs = x.labels || ['GOOD', 'IN THE WAY', 'FIRST'];
        const ln = (lab, t) => t ? `<div class="ln" data-lab="${lab} · ${dn}"><b>${lab}</b><span class="tx">${esc(t)}</span></div>` : '<div class="ln"></div>';
        return `<div class="entry">${head}${ln(labs[0], x.note[0])}${ln(labs[1], x.note[1])}${ln(labs[2], x.note[2])}</div>`;
      }
      if (x.state === 'rest') return `<div class="entry">${head}<div class="ln"><b></b>Rest day.</div><div class="ln"></div><div class="ln"></div></div>`;
      if (x.state === 'today') return `<div class="entry">${head}<div class="ln faint"><b></b>tonight's reflection goes here</div><div class="ln"></div><div class="ln"></div></div>`;
      return `<div class="entry">${head}<div class="ln"></div><div class="ln"></div><div class="ln"></div></div>`;
    }
    function notesHTML(i, side, j) {
      const wk = weeks[i];
      if (side === 'l') return `<div class="pg l notes"><div class="nhead"><div class="wk">Notes</div><div class="range">Week of ${fmt(wk.start)}</div></div>` +
        `<div class="entries">${wk.days.slice(0, 4).map(entry).join('')}</div><span class="pno">${2 * j + 1}</span></div>`;
      const sun = wk.days[6].d, c = wk.checkin;
      const box = c
        ? `<div class="checkin"><h4>Sunday check-in <span>${fmt(sun)}</span></h4>${c.objs.map(o => `<div class="o"><span class="box ${o.done ? 'y' : ''}">${o.done ? '✓' : ''}</span>${esc(o.t)}</div>`).join('')}${c.ifthen ? `<div class="if">${esc(c.ifthen)}</div>` : ''}</div>`
        : `<div class="checkin pending"><h4>Sunday check-in <span>${fmt(sun)}</span></h4><div class="if">${wk.days[6].d > TODAY ? "Fills in after Sunday's check-in." : 'No check-in this week.'}</div></div>`;
      return `<div class="pg r notes"><div class="entries">${wk.days.slice(4).map(entry).join('')}</div>${box}<span class="pno">${2 * j + 2}</span></div>`;
    }
    const STAR_OLD = '<svg viewBox="0 0 24 24" fill="none" stroke="#6E8A6B" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21v-9"/><path d="M12 14c-.4-3.6-3.1-5.7-6.5-5.6.1 3.4 2.7 5.7 6.5 5.6z"/><path d="M12 12c.3-3.4 2.9-5.6 6.2-5.5-.1 3.3-2.6 5.6-6.2 5.5z"/><path d="M7.5 21h9"/></svg>';
    function titlePage(side) {
      if (side === 'l') return `<div class="pg l"><div class="plate"><div class="ring" style="border-color:${opts.emb};box-shadow:inset 0 0 0 4px var(--paper), inset 0 0 0 5.5px ${opts.emb}">${opts.emblem}</div><span class="small">THIS STAMP BOOK BELONGS TO</span>` +
        `<span class="name" style="color:${opts.ink}">Aarush</span><span class="rule"></span><span class="small">${esc(opts.started)}</span></div></div>`;
      if (!weeks.length) return `<div class="pg r"><div class="wk" style="font-size:30px">Fresh pages</div><div class="range">${esc(opts.empty || '')}</div><span class="pno">2</span></div>`;
      const ex = (cls, k, top, icon) => `<div class="stamp ${cls}" style="--k:${k};--r:-8deg"><span class="top">${top}</span>${icon || ''}</div>`;
      return `<div class="pg r"><div class="wk" style="font-size:30px">How to read it</div><div class="range">One week on every two pages</div><div class="legend">` +
        `<div class="row">${ex('', SUBJ.chem.ink, 'ALL DONE', ICONS.chem)}Every task that day, stamped</div>` +
        `<div class="row">${ex('part', SUBJ.apps.ink, '3 of 5', ICONS.apps)}Some done: still counts</div>` +
        `<div class="row">${ex('blank', '', 'REST DAY')}Nothing planned</div></div>${opts.legendNote ? `<p class="lgnote">${esc(opts.legendNote)}</p>` : ''}<span class="pno">2</span></div>`;
    }
    function blankPage(side, seed) {
      // just paper with a few faint stamp rings: during a fast riffle the content shouldn't matter
      let r = seed * 9301 % 233280, rings = '';
      const R = () => (r = (r * 9301 + 49297) % 233280) / 233280;
      for (let i = 0; i < 4; i++) {
        const x = side === 'l' ? 70 + (i % 2) * 150 : 90 + (i % 2) * 150, y = 120 + Math.floor(i / 2) * 190;
        if (R() < 0.8) rings += `<div style="position:absolute;left:${x}px;top:${y}px;width:110px;height:110px;border-radius:50%;border:3px solid ${Object.values(SUBJ)[Math.floor(R() * 6)].ink};opacity:.35"></div>`;
      }
      return `<div class="pg ${side}">${rings}</div>`;
    }
    // state 0 is the bookplate spread; state j >= 1 is week j - 1
    const weekOf = j => Math.floor((j - 1) / 2), isNotes = j => j > 0 && (j - 1) % 2 === 1;
    const LAST = weeks.length * 2, THIS_WEEK = weeks.length ? 2 * (weeks.length - 1) + 1 : 0;   // the book lands on this week's stamps
    const pgS = (j, side) => j === 0 ? titlePage(side) : isNotes(j) ? notesHTML(weekOf(j), side, j) : pg(weekOf(j), side, j);

    // ---- book state ----
    const $ = id => root.querySelector('#sb-' + id);
    const leftPage = $('leftPage'), rightPage = $('rightPage'), book = $('book');
    let cur = THIS_WEEK, busy = false;          // cur is the spread: 0 = bookplate, then stamps / notes for each week
    const SHEETS = 56;                               // about a year of weeks plus the bookplate
    let nLeft = 0, nRight = SHEETS;                  // page edges stacked under each side
    function markLong(el) {      // a line that doesn't fit gets the fold mark and opens a slip with the whole answer
      el.querySelectorAll('.ln .tx').forEach(tx => {
        if (tx.scrollWidth > tx.clientWidth + 1) { tx.parentNode.classList.add('long'); tx.insertAdjacentHTML('afterend', '<span class="fold" aria-hidden="true">…</span>'); }
      });
    }
    function setLeft(j) { leftPage.innerHTML = pgS(j, 'l') + (j > 0 ? '<div class="corner prev"></div>' : ''); markLong(leftPage); }
    function setRight(j) { rightPage.innerHTML = pgS(j, 'r') + (j < LAST ? '<div class="corner next"></div>' : ''); markLong(rightPage); }
    function announce() { $('live').textContent = cur === 0 ? 'Bookplate' : (isNotes(cur) ? 'Notes, week of ' : 'Week of ') + fmt(weeks[weekOf(cur)].start); updateTabs(); }
    function stackShadow(n, dir) {
      // a few px of page edge, straight down with a hair outward, so both halves line up with the cover
      const layers = n ? 1 + Math.round(4 * n / SHEETS) : 0, L = [];
      for (let i = 1; i <= layers; i++) L.push(`${(dir * i * 0.25).toFixed(2)}px ${(i * 0.9).toFixed(2)}px 0 ${i % 2 ? '#EFE6D3' : '#F8F2E4'}`);
      if (layers) L.push(`${(dir * (layers * 0.25 + 0.3)).toFixed(2)}px ${(layers * 0.9 + 0.8).toFixed(2)}px 0 #D3C4A6`);
      return L.length ? L.join(',') : 'none';
    }
    function updateStacks() {
      leftPage.style.boxShadow = stackShadow(nLeft, -1);
      rightPage.style.boxShadow = stackShadow(nRight, 1);
    }

    // ---- curling page turn: N nested strips, each bending a little relative to the last ----
    function makeSheet(frontHTML, backHTML, n = N, riders = []) {
      const SW = W / n;
      const root = document.createElement('div'); root.className = 'sheet'; root.style.width = (SW + 1) + 'px';
      const strips = [], shades = [];
      let parent = null;
      for (let k = 0; k < n; k++) {
        const s = k === 0 ? root : document.createElement('div');
        if (k > 0) { s.className = 'strip'; s.style.left = SW + 'px'; s.style.width = (SW + 1) + 'px'; }
        const f = document.createElement('div'); f.className = 'face front';
        f.innerHTML = `<div style="position:absolute;top:0;left:${-k * SW}px">${frontHTML}</div><div class="shade"></div>`;
        const b = document.createElement('div'); b.className = 'face back';
        b.innerHTML = `<div style="position:absolute;top:0;left:${-(W - (k + 1) * SW)}px">${backHTML}</div><div class="shade"></div>`;
        s.append(f, b);
        if (parent) parent.appendChild(s);
        parent = s; strips.push(s); shades.push([f.lastChild, b.lastChild]);
      }
      // tabs ride just past the outer edge of the last strip, so they flip over with the page
      riders.forEach(t => {
        const el = document.createElement('div'); el.className = 'tabfly';
        el.style.cssText = `left:${SW + 9}px;top:${t.top}px;--tc:${t.color}`;
        el.innerHTML = `<div class="tf">${t.label}</div><div class="tb">${t.label}</div>`;
        strips[n - 1].appendChild(el);
      });
      book.appendChild(root);
      return { root, strips, shades, n };
    }
    const easeIO = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    function poseSheet(sh, p) {
      const theta = -180 * easeIO(p);
      const lead = -Math.sin(2 * Math.PI * p) * 62 * (1 - 0.35 * p);   // edge leads while lifting, trails while landing
      const b = lead / (sh.n - 1);
      sh.root.style.transform = `translateZ(${sh.z || 0.6}px) rotateY(${theta}deg)`;
      for (let k = 1; k < sh.n; k++) sh.strips[k].style.transform = `rotateY(${b}deg)`;
      const o = [];
      for (let k = 0; k <= sh.n; k++) { const a = (theta + Math.min(k, sh.n - 1) * b) * Math.PI / 180; o.push(Math.abs(Math.sin(a)) * (0.45 + 0.55 * k / sh.n)); }
      for (let k = 0; k < sh.n; k++) {
        sh.shades[k][0].style.background = `linear-gradient(90deg, rgba(58,42,24,${(0.30 * o[k]).toFixed(3)}), rgba(58,42,24,${(0.30 * o[k + 1]).toFixed(3)}))`;
        sh.shades[k][1].style.background = `linear-gradient(270deg, rgba(58,42,24,${(0.20 * o[k]).toFixed(3)}), rgba(58,42,24,${(0.20 * o[k + 1]).toFixed(3)}))`;
      }
    }
    function animate(dur, fn, stop) {
      return new Promise(res => {
        if (reduce || dur <= 0) { fn(1); return res(); }
        const t0 = performance.now();
        const step = now => { if (stop && stop()) return res(); const t = Math.min(1, (now - t0) / dur); fn(t); t < 1 ? requestAnimationFrame(step) : res(); };
        requestAnimationFrame(step);
      });
    }
    const live = new Set();
    async function turn(dir, dur = 700, z = 0.6, stop) {
      const to = cur + dir;
      if (to < 0 || to > LAST) return;
      let sh;
      if (dir > 0) {
        const rd = ridersBetween(cur, to); rd.forEach(t => t.el.classList.add('flying'));
        sh = makeSheet(pgS(cur, 'r'), pgS(to, 'l'), N, rd); sh.z = z; live.add(sh);
        setRight(to); nRight--; updateStacks(); poseSheet(sh, 0);
        cur = to;
        await animate(dur, t => poseSheet(sh, t), stop);
        if (!(stop && stop())) { setLeft(to); nLeft++; updateStacks(); }
      } else {
        const rd = ridersBetween(to, cur); rd.forEach(t => t.el.classList.add('flying'));
        sh = makeSheet(pgS(to, 'r'), pgS(cur, 'l'), N, rd); sh.z = z; live.add(sh);
        setLeft(to); nLeft--; updateStacks(); poseSheet(sh, 1);
        cur = to;
        await animate(dur, t => poseSheet(sh, 1 - t), stop);
        if (!(stop && stop())) { setRight(to); nRight++; updateStacks(); }
      }
      sh.root.remove(); live.delete(sh);
      announce();
    }
    async function go(dir) {
      if (busy || !opened) return; busy = true;
      const me = run; await turn(dir, 700, 0.6, () => me !== run);
      if (me === run) busy = false;
    }
    async function jumpTo(target) {
      if (busy || !opened || target === cur) return; busy = true;
      const me = run, stop = () => me !== run;
      if (Math.abs(target - cur) === 1) await turn(Math.sign(target - cur), 700, 0.6, stop);
      else await riffle(target, stop);
      if (me === run) busy = false;
    }
    // quick riffle in either direction: a fan of up to 5 pages flies over together, showing real pages from the weeks
    // in between; only the last carries the page you land on
    async function riffle(target, stop) {
      const from = cur, d = target - from, dir = Math.sign(d), count = Math.min(5, Math.abs(d));
      if (!d) return;
      const q = k => from + Math.round(k * d / count);        // spreads passed on the way
      if (dir > 0) setRight(target); else setLeft(target);
      const sheets = [];
      for (let s = 0; s < count; s++) {
        const last = s === count - 1, a = q(s), b = q(s + 1);
        const front = dir > 0 ? pgS(a, 'r') : pgS(b, 'r'), back = dir > 0 ? pgS(b, 'l') : pgS(a, 'l');
        const rd = ridersBetween(Math.min(a, b), Math.max(a, b)); rd.forEach(t => t.el.classList.add('flying'));
        const sh = makeSheet(front, back, last ? 10 : 2, rd); sh.z = 0.6 + 0.15 * s; live.add(sh); sheets.push(sh);
        if (!last) sh.root.classList.add('lite');
        poseSheet(sh, dir > 0 ? 0 : 1); if (s > 0) sh.root.style.visibility = 'hidden';
      }
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const runs = [];
      for (let s = 0; s < count && !stop(); s++) {
        const sh = sheets[s], last = s === count - 1;
        sh.root.style.visibility = '';
        const dur = last ? 560 : 360 + s * 20;
        runs.push(animate(dur, t => poseSheet(sh, dir > 0 ? t : 1 - t), stop));
        if (!last) await animate(65, () => {}, stop);
      }
      await Promise.all(runs);
      sheets.forEach(sh => { sh.root.remove(); live.delete(sh); });
      if (stop()) return;                                     // replayed or skipped: whoever stopped us sets the page
      cur = target; nLeft = target; nRight = SHEETS - target;
      setLeft(target); setRight(target); updateStacks(); announce();
    }
    function landOn(j) {   // jump straight to a spread (used when skipping)
      live.forEach(sh => sh.root.remove()); live.clear();
      root.querySelectorAll('.tab.flying').forEach(b => b.classList.remove('flying'));
      cur = j; nLeft = j; nRight = SHEETS - j; setLeft(j); setRight(j); updateStacks(); announce();
    }

    // ---- tabs ----
    const tabDefs = [];
    weeks.forEach((w, i) => { const m = w.start.getMonth(); if (!tabDefs.some(t => t.m === m)) tabDefs.push({ m, i: 2 * i + 1 }); });
    // one muted color per month; every month has a fixed slot down the edge
    // seasonal pastels in the app's own style (dark ink labels, like the subject chips)
    const MONTH_COLORS = { 0: '#C6D9EA', 1: '#CDC5EA', 2: '#BFE3D3', 3: '#C9E4AE', 4: '#EDC6D5', 5: '#F6DB8A', 6: '#F29C9C', 7: '#A9DCD6', 8: '#D6D99E', 9: '#F0AA7E', 10: '#CFAFCB', 11: '#AFC2E4' };
    const slotOf = m => m;   // calendar-year book: Jan at the top, Dec at the bottom
    $('tabs').innerHTML = tabDefs.map(t => `<button type="button" class="tab" data-jump="${t.i}" style="--tc:${MONTH_COLORS[t.m]};top:${36 + slotOf(t.m) * 38}px">${MON[t.m]}</button>`).join('');
    // tabs whose month starts on a spread in (lo, hi]: those ride on the page that turns between lo and hi
    function ridersBetween(lo, hi) {
      return [...root.querySelectorAll('.tab')].filter(b => +b.dataset.jump > lo && +b.dataset.jump <= hi)
        .map(b => ({ el: b, label: b.textContent, color: b.style.getPropertyValue('--tc'), top: parseFloat(b.style.top) }));
    }
    function updateTabs() {
      const m = cur > 0 ? weeks[weekOf(cur)].start.getMonth() : -1, on = tabDefs.find(t => t.m === m);
      root.querySelectorAll('.tab').forEach(b => {
        b.classList.remove('flying');
        b.classList.toggle('on', !!on && +b.dataset.jump === on.i);
        b.classList.toggle('l', +b.dataset.jump <= cur);   // its first page is already turned: it sits on the left
      });
    }

    // ---- landing and opening ----
    // each book has its own year symbol; 2026, the year the planner started, is a sprout
    $('emblem').innerHTML = opts.emblem;
    // worn corners: the further through the book's weeks you are, the more the corners and spine edge have rubbed
    $('wear').style.opacity = opts.wear.toFixed(2);
    let opened = false, skip = false, run = 0;
    const lift = $('lift'), cover = $('cover'), shadow = $('shadow'), stage = $('stage');
    const easeOut = t => 1 - Math.pow(1 - t, 3);
    let fit_s = 1;
    // fall: 0..1 (gravity), bump: 0..1 (impact), open: 0..1
    function poseIntro(fall, bump, open) {
      const g = Math.pow(fall, 2.6);                           // speeds up hard as it falls
      const bz = bump > 0 && bump < 1 ? Math.max(0, Math.sin(Math.PI * Math.min(1, bump * 1.6))) * 55 * (1 - bump) : 0;
      const z = 1350 * (1 - g) + bz;
      const squash = bump > 0 && bump < 0.22 ? 1 - 0.035 * Math.sin(Math.PI * bump / 0.22) : 1;
      // from the shelf the book starts square to you and centred (where the shelf's copy left it), tilts as it
      // falls and lands flat; straight from Today it starts tilted, high up
      const tilt = opts.solid ? Math.sin(Math.PI * g) * 0.8 : 1 - g;
      const y = opts.solid ? 0 : -90 * (1 - g), rx = 24 * tilt, rz = -19 * tilt, ry = -14 * tilt;
      const shift = -W / 2 * (1 - easeIO(open));
      lift.style.opacity = opts.solid ? '1' : Math.min(1, fall * 5).toFixed(2);   // from the shelf the book is already in view
      lift.style.transform = `translateX(${shift}px) translateY(${y}px) translateZ(${z}px) rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg) scale(${(2 - squash).toFixed(4)}, ${squash.toFixed(4)})`;
      const k = bump > 0 && bump < 1 ? Math.pow(1 - bump, 2) : 0;
      const shY = 11 * k * Math.sin(bump * 55), shX = 5 * k * Math.sin(bump * 37 + 1);
      stage.style.transform = `scale(${fit_s}) translate(${shX.toFixed(2)}px, ${shY.toFixed(2)}px)`;
      // the shadow stays on the table: big and faint while the book is high, tight and dark on contact
      const hgt = 1 - g;
      shadow.style.opacity = (0.08 + 0.92 * g).toFixed(2);
      shadow.style.filter = `blur(${(22 + 40 * hgt).toFixed(0)}px)`;
      const eo = easeIO(open);
      shadow.style.transform = `translate(calc(-50% + ${(-W / 2 * (1 - eo) + W / 2 * (1 - eo)).toFixed(1)}px), -46%) scale(${((1 + eo) * (1 + 0.5 * hgt)).toFixed(3)}, ${(1 + 0.5 * hgt).toFixed(3)})`;
      const a = -180 * eo;
      cover.style.transform = `rotateY(${a}deg) translateZ(2px)`;
    }
    function dust() {
      if (reduce) return;
      const box = $('dust'); box.innerHTML = '';
      const hw = W / 2, hh = H / 2;
      const R = () => Math.random();
      // clumps of cloud at random spots on the edges, most along the bottom and the corners;
      // each clump is several lumpy blobs of different sizes that billow out, drift up and fade at different speeds
      // seen from above, a flat landing pushes air out on every side: spread clumps around the whole edge.
      // each clump gets its own slice of the edge (so every side gets some) at a random spot inside that slice
      const P = 4 * hw + 4 * hh;
      const edgeAt = d => {
        d = ((d % P) + P) % P;
        if (d < 2 * hw) return [-hw + d, -hh - 4, 0, -1];                       // top
        d -= 2 * hw; if (d < 2 * hh) return [hw + 4, -hh + d, 1, 0];            // right
        d -= 2 * hh; if (d < 2 * hw) return [hw - d, hh + 4, 0, 1];             // bottom
        d -= 2 * hw; return [-hw - 4, hh - d, -1, 0];                           // left
      };
      const clumps = 8 + Math.floor(R() * 3), offset = R() * P;
      for (let c = 0; c < clumps; c++) {
        const [cx, cy, nx, ny] = edgeAt(offset + (c + R() * 0.85) * P / clumps);
        const blobs = 2 + Math.floor(R() * 4), weight = 0.65 + R() * 0.45;
        for (let i = 0; i < blobs; i++) {
          const p = document.createElement('div'); p.className = 'puff'; box.appendChild(p);
          const lump = () => 35 + Math.floor(R() * 30);
          p.style.borderRadius = `${lump()}% ${lump()}% ${lump()}% ${lump()}% / ${lump()}% ${lump()}% ${lump()}% ${lump()}%`;
          const x = cx + (R() - 0.5) * 50, y = cy + (R() - 0.5) * 24;
          const sz = weight * (0.5 + R() * 1.1), sx = 0.8 + R() * 0.6, rot = R() * 360;
          const spread = 40 + R() * 110, lift = 20 + R() * 50;
          const dx = (nx + (R() - 0.5) * 1.2) * spread, dy = ny * spread * 0.5 - lift;
          p.animate([
            { transform: `translate(${x}px, ${y}px) rotate(${rot}deg) scale(${0.2 * sz * sx}, ${0.2 * sz})`, opacity: 0 },
            { transform: `translate(${x + dx * 0.3}px, ${y + dy * 0.25}px) rotate(${rot + 20}deg) scale(${1.1 * sz * sx}, ${1.0 * sz})`, opacity: 0.85 * weight, offset: 0.12 + R() * 0.1 },
            { transform: `translate(${x + dx}px, ${y + dy}px) rotate(${rot + 40 + R() * 40}deg) scale(${2.3 * sz * sx}, ${2.0 * sz})`, opacity: 0 }
          ], { duration: 800 + R() * 900, delay: R() * 120, easing: 'cubic-bezier(.12,.7,.3,1)', fill: 'both' });
        }
      }
      // little bits kicked up
      for (let i = 0; i < 10 + Math.floor(R() * 6); i++) {
        const sp = document.createElement('div'); sp.className = 'speck'; box.appendChild(sp);
        const [ex, ey, nx, ny] = edgeAt(R() * P), x = ex, y = ey;
        const vx = nx * (40 + R() * 90) + (R() - 0.5) * 60, up = 40 + R() * 80 - ny * 30;
        sp.animate([
          { transform: `translate(${x}px, ${y}px)`, opacity: 0.9 },
          { transform: `translate(${x + vx * 0.5}px, ${y - up}px)`, opacity: 0.9, offset: 0.45 },
          { transform: `translate(${x + vx}px, ${y + 10}px)`, opacity: 0 }
        ], { duration: 650 + R() * 300, easing: 'cubic-bezier(.3,.6,.5,1)', fill: 'both' });
      }
    }
    function setOpenState(isOpen) {
      // once open, show the real left page and a flat left board; the cover (which carried a copy of the page) is hidden
      leftPage.classList.toggle('hidden', !isOpen);
      $('leftBoard').classList.toggle('hidden', !isOpen);
      cover.classList.toggle('hidden', isOpen);
    }
    async function intro() {
      const me = ++run; opened = false; skip = false; busy = false;
      landOn(0); nLeft = 0; nRight = SHEETS; updateStacks();
      $('coverPage').innerHTML = pgS(0, 'l');
      setOpenState(false);
      ['tabs', 'ribbon', 'ui'].forEach(id => $(id).classList.add('fade'));
      const stop = () => skip || me !== run;
      if (!reduce) {
        poseIntro(0, 0, 0);
        await animate(460, t => poseIntro(t, 0, 0), stop);
        if (me !== run) return;
        if (!skip) { dust(); await animate(420, t => poseIntro(1, t, 0), stop); }
        if (!skip) await animate(260, () => {}, stop);
        if (!skip) await animate(1100, t => poseIntro(1, 1, t), stop);
        if (me !== run) return;
        if (!skip) { poseIntro(1, 1, 1); setOpenState(true); $('tabs').classList.remove('fade'); await animate(150, () => {}, stop); }
        if (!skip) await riffle(THIS_WEEK, stop);
        if (me !== run) return;
      }
      poseIntro(1, 1, 1); setOpenState(true);
      if (cur !== THIS_WEEK || live.size) landOn(THIS_WEEK);
      opened = true;
      ['tabs', 'ribbon', 'ui'].forEach(id => $(id).classList.remove('fade'));
    }

    // ---- input ----
    function foldAway(slip) {      // the reverse of the unfold: squash back up toward the line it came from, then go
      if (slip.dataset.closing) return; slip.dataset.closing = '1';
      slip.style.animation = 'none';
      const a = slip.animate([{ transform: 'rotate(-1deg) scaleY(1)', opacity: 1 }, { transform: 'rotate(-1deg) scaleY(.2)', opacity: 0 }],
                             { duration: 200, easing: 'cubic-bezier(.5,0,.75,.4)', fill: 'forwards' });
      a.onfinish = () => slip.remove();
    }
    // corners are found by position: in a 3D scene the browser can hand clicks to the wrong layer
    function cornerAt(x, y) {
      const r = book.getBoundingClientRect(), z = 90 * r.height / H;
      if (y < r.bottom - z || y > r.bottom + 6) return 0;
      if (x > r.right - z && x < r.right + 6 && cur < LAST) return 1;
      if (x < r.left + z && x > r.left - 6 && cur > 0) return -1;
      return 0;
    }
    root.addEventListener('mousemove', e => {
      const c = opened && !busy ? cornerAt(e.clientX, e.clientY) : 0;
      root.style.cursor = c ? 'pointer' : '';
      root.querySelectorAll('.corner').forEach(el => el.classList.toggle('hot', (c === 1 && el.classList.contains('next')) || (c === -1 && el.classList.contains('prev'))));
    });
    root.addEventListener('click', e => {
      if (e.target.closest('.sb-top')) return;
      if (!opened) { skip = true; return; }
      const open = root.querySelector('.slip');
      if (open) {
        const r = open.getBoundingClientRect(), inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        const onClose = e.target.closest('.slip button') || (inside && e.clientY < r.top + 22 && e.clientX > r.right - 28);
        if (inside && !onClose) return;      // reading the slip
        foldAway(open); return;              // any click outside (or the ×) folds it back in
      }
      // found by position, like the page corners: in 3D the browser can give the click to the wrong layer
      const ln = e.target.closest('.ln.long') || [...root.querySelectorAll('.page .ln.long')].find(el => {
        const r = el.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; });
      if (ln) {
        const pageEl = ln.closest('.page'), top = ln.offsetTop + ln.offsetParent.offsetTop, below = top < H * 0.55;
        const slip = document.createElement('div'); slip.className = 'slip';
        slip.innerHTML = `<div class="sh"><span>${ln.dataset.lab}</span><button type="button" aria-label="Close">×</button></div><div class="st"></div>`;
        slip.querySelector('.st').textContent = ln.querySelector('.tx').textContent;
        pageEl.appendChild(slip);
        slip.style.top = (below ? top + 28 : top - slip.offsetHeight - 4) + 'px';
        slip.style.transformOrigin = below ? '20% 0' : '20% 100%';
        return;
      }
      const c = cornerAt(e.clientX, e.clientY); if (c) return go(c);
      const t = e.target.closest('[data-jump]'); if (t) return jumpTo(+t.dataset.jump);
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' || e.key === 'ArrowRight' || e.key === 'ArrowLeft') e.stopPropagation();
      if (e.key === 'Escape' && opened) { const s = root.querySelector('.slip'); if (s) { foldAway(s); e.preventDefault(); return; } opts.onClose(); e.preventDefault(); return; }
      if (!opened) { if (e.key === 'Escape' || e.key === ' ') { skip = true; e.preventDefault(); } return; }
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    }, { signal, capture: true });

    function fit() {
      const s = Math.min(1, (innerWidth - 140) / (2 * W + 80), (innerHeight - 110) / (H + 40));
      fit_s = s; $('stage').style.transform = `scale(${s})`;
    }
    addEventListener('resize', fit, { signal }); fit();
    intro();
    // the way back to the shelf: riffle to the bookplate, close the cover, and lift the book up toward you until it
    // fills the view (the reverse of the landing), where the shelf's copy of the book takes over
    async function closeUp() {
      const me = ++run; opened = false; skip = false; busy = true;
      root.querySelector('.slip')?.remove();
      ['tabs', 'ribbon', 'ui'].forEach(id => $(id).classList.add('fade'));
      const stop = () => me !== run;
      if (!reduce && cur !== 0) await riffle(0, stop);
      if (stop()) return;
      landOn(0); setOpenState(false);
      if (!reduce) {
        await animate(820, t => poseIntro(1, 1, 1 - t), stop);
        if (stop()) return;
        await animate(560, t => poseIntro(1 - t, 0, 0), stop);
      }
      poseIntro(0, 0, 0);
    }
    return { stop: () => { run++; }, closeUp };

}
