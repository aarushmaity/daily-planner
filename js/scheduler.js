// Scheduler for the morning view: a fixed set of rules (no AI), front-loaded so light days end early.
// Pure functions only, so they can be tested without the page or the database.

export const DEFAULTS = {
    weekdayStart: '10:00',   // first block; school hours come from your Google Calendar, so weekdays start like weekends
    weekendStart: '10:00',
    cutoff: '23:00',         // last block ends by this
    maxBlock: 50,            // minutes of continuous work before a break
    breakMin: 10,
    bufferMin: 30,           // left unplanned before the cutoff
    minChunk: 15,            // no block shorter than this
    horizonDays: 3,          // auto-propose tasks due within this many days (plus must-dos and overdue)
};

// per-type estimate when a task has none (report H / E defaults)
export const TYPE_DEFAULT_MIN = {
    hw: 30, lab: 60, reading: 20, test: 60, project: 90, research: 60, application: 45, personal: 30, admin: 15,
};

const MIN = 60000;
const atTime = (day, hhmm) => {
    const [h, m] = String(hhmm).split(':').map(Number);
    const d = new Date(day); d.setHours(h, m || 0, 0, 0);
    return d;
};
const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const dayDiff = (a, b) => Math.round((startOfDay(a) - startOfDay(b)) / 86400000);

// Personal actual ÷ guess, from finished timed sessions; pulled toward a mild 20% overrun until data builds (report H).
export function personalRatio(sessions) {
    const r = sessions
        .filter((s) => s.outcome === 'done' && s.gut_estimate_min > 0 && Number(s.actual_min) > 0)
        .map((s) => Math.log(Number(s.actual_min) / s.gut_estimate_min));
    const ratio = Math.exp((r.reduce((a, b) => a + b, 0) + 3 * Math.log(1.2)) / (r.length + 3));
    return { ratio, n: r.length };
}

// Minutes a task still needs, before today's accepted blocks are subtracted.
export function needMinutes(task, ratio) {
    const base = task.remaining_min ?? task.estimate_min;
    if (base) return Math.max(5, Math.round(base * (task.estimate_source === 'history' ? 1 : ratio)));
    return TYPE_DEFAULT_MIN[task.type] ?? 30;
}

// Higher = sooner. Must-dos are handled separately (always first, in the order you picked them).
export function score(task, now) {
    let s = 0;
    if (task.due_at) {
        const d = dayDiff(new Date(task.due_at), now);
        s += d <= 0 ? 100 : d === 1 ? 80 : d <= 3 ? 50 : d <= 7 ? 25 : 5;
        if (d < 0) s += 20;                                            // carried over from an earlier day
    }
    s += { must: 30, should: 15, could: 0 }[task.importance] ?? 15;
    return s;
}

// The day you plan to do a task is stored in snoozed_until ("Not today" sets it to tomorrow; the editor and
// the week page set any day). A task planned for a later day waits until then, unless its deadline comes first:
// due today or tomorrow and planned after the due date means it's suggested as normal (doc O, "the deadline wins").
const ymd = (d) => startOfDay(d).toLocaleDateString('en-CA');
export function waitsForPlannedDay(task, now) {
    const today = ymd(now);
    if (!task.snoozed_until || task.snoozed_until <= today) return false;
    if (task.due_at) {
        const due = new Date(task.due_at);
        if (dayDiff(due, now) <= 1 && task.snoozed_until > ymd(due)) return false;
    }
    return true;
}
export const plannedForToday = (task, now) => task.snoozed_until === ymd(now);

// Free intervals inside [from, to] after removing busy intervals ({start, end} as Date or ISO).
export function freeIntervals(from, to, busy) {
    const spans = busy
        .map((b) => [Math.max(+new Date(b.start), +from), Math.min(+new Date(b.end), +to)])
        .filter(([a, b]) => b > a)
        .sort((x, y) => x[0] - y[0]);
    const out = [];
    let cur = +from;
    for (const [a, b] of spans) {
        if (a > cur) out.push([cur, a]);
        cur = Math.max(cur, b);
    }
    if (cur < +to) out.push([cur, +to]);
    return out;
}

// Rest and busy days (doc U). modes = { days: { 'YYYY-MM-DD': { kind, minutes } }, weekly: { 0..6: { kind, minutes } } };
// a day's own setting wins over the weekly one, and 'normal' un-rests a repeating day.
export function dayMode(day, modes) {
    const key = typeof day === 'string' ? day : ymd(day);
    const own = modes?.days?.[key];
    if (own) return own.kind === 'normal' ? { kind: 'normal', minutes: null } : own;
    const wd = (typeof day === 'string' ? new Date(`${day}T12:00`) : new Date(day)).getDay();
    return modes?.weekly?.[wd] || { kind: 'normal', minutes: null };
}

// The deadline the scheduler plans for. Work due on a rest day, or due before you'd start working on a day
// that follows one, is treated as due at the cutoff of the last working day before it. The real due date
// isn't changed; only the scheduler sees this one.
export function effectiveDue(task, modes, settings) {
    if (!task.due_at) return null;
    const due = new Date(task.due_at);
    if (!modes) return due;
    const cfg = { ...DEFAULTS, ...(settings || {}) };
    let day = startOfDay(due), moved = false;
    const startOn = (d) => atTime(d, [0, 6].includes(d.getDay()) ? cfg.weekendStart : cfg.weekdayStart);
    const prev = (d) => { const x = new Date(d); x.setDate(x.getDate() - 1); return x; };
    // due before the day's work would start (a morning deadline) after a rest day: the work happens before the rest
    if (due <= startOn(day) && dayMode(prev(day), modes).kind === 'rest') { day = prev(day); moved = true; }
    for (let i = 0; i < 14 && dayMode(day, modes).kind === 'rest'; i++) { day = prev(day); moved = true; }
    return moved ? atTime(day, cfg.cutoff) : due;
}

/**
 * Plan today.
 * @param o.tasks        open tasks: {id, title, due_at, importance, estimate_min, remaining_min, estimate_source, type, snoozed_until (planned day), courseName, area}
 * @param o.events       today's calendar events: {start, end, allDay, free}
 * @param o.accepted     today's accepted blocks: {task_id, starts_at, ends_at}
 * @param o.skippedTaskIds  task ids skipped for today
 * @param o.mustDoIds    up to 3 task ids, in the order picked
 * @param o.now          Date
 * @param o.settings     overrides for DEFAULTS
 * @param o.ratio        personal actual ÷ guess
 * @param o.modes        rest and busy days (doc U): { days, weekly }, see dayMode
 * @returns {blocks, unscheduled, window, freeMin, plannedMin, acceptedMin}
 */
export function planDay(o) {
    const cfg = { ...DEFAULTS, ...(o.settings || {}) };
    const now = o.now;
    const today = startOfDay(now);
    const weekend = [0, 6].includes(now.getDay());
    const dayStart = atTime(today, weekend ? cfg.weekendStart : cfg.weekdayStart);
    const cutoff = atTime(today, cfg.cutoff);
    const from = new Date(Math.max(+dayStart, Math.ceil(+now / (5 * MIN)) * 5 * MIN));   // next 5-minute mark
    const planEnd = new Date(+cutoff - cfg.bufferMin * MIN);

    const accepted = (o.accepted || []).map((b) => ({ start: new Date(b.starts_at), end: new Date(b.ends_at), task_id: b.task_id }));
    const busy = [
        ...(o.events || []).filter((e) => !e.allDay && !e.free).map((e) => ({ start: e.start, end: e.end })),
        ...accepted,
    ];
    const freeMin = from < cutoff
        ? Math.round(freeIntervals(from, cutoff, (o.events || []).filter((e) => !e.allDay && !e.free)).reduce((n, [a, b]) => n + (b - a), 0) / MIN)
        : 0;
    const acceptedMin = Math.round(accepted.filter((b) => b.end > from).reduce((n, b) => n + (Math.min(+b.end, +cutoff) - Math.max(+b.start, +from)), 0) / MIN);

    // rest and busy days (doc U): nothing on a rest day; a busy day only fills the minutes you set
    const mode = dayMode(today, o.modes);
    let capLeft = mode.kind === 'busy' ? Math.max(0, (mode.minutes || 0) - acceptedMin) : Infinity;
    if (mode.kind === 'rest') {
        return { blocks: [], unscheduled: [], window: { from, cutoff }, freeMin, acceptedMin, plannedMin: acceptedMin, mode };
    }

    // which tasks to plan, in order; due dates are the scheduler's own (moved earlier around rest days)
    const mustDo = o.mustDoIds || [];
    const skipped = new Set(o.skippedTaskIds || []);
    const real = new Map();
    const eligible = (o.tasks || []).filter((t) => !skipped.has(t.id)).map((t) => {
        const eff = o.modes ? effectiveDue(t, o.modes, cfg) : null;
        const c = eff && +eff !== +new Date(t.due_at) ? { ...t, due_at: eff.toISOString() } : t;
        real.set(c, t);
        return c;
    }).filter((t) => !waitsForPlannedDay(t, now));
    const inHorizon = (t) => mustDo.includes(t.id) || (t.due_at && dayDiff(new Date(t.due_at), now) <= cfg.horizonDays);
    const byScore = (a, b) => score(b, now) - score(a, now) || (Date.parse(a.due_at) || Infinity) - (Date.parse(b.due_at) || Infinity);
    // planned for today: right after the must-dos (the same boost as a kept leftover), even without a near due date
    const planned = eligible.filter((t) => !mustDo.includes(t.id) && plannedForToday(t, now)).sort(byScore);
    const ordered = [
        ...mustDo.map((id) => eligible.find((t) => t.id === id)).filter(Boolean),
        ...planned,
        ...eligible.filter((t) => !mustDo.includes(t.id) && !planned.includes(t) && inHorizon(t)).sort(byScore),
    ];

    // place blocks, earliest first
    const placed = [];
    const unscheduled = [];
    const runEndingAt = (t) => {             // minutes of continuous planned work ending exactly at t
        let run = 0, edge = t;
        for (;;) {
            const prev = [...placed, ...accepted].find((b) => +b.end === +edge);
            if (!prev) return run;
            run += (prev.end - prev.start) / MIN; edge = prev.start;
        }
    };

    for (const task of ordered) {
        const doneToday = accepted.filter((b) => b.task_id === task.id).reduce((n, b) => n + (b.end - b.start) / MIN, 0);
        let need = needMinutes(task, o.ratio || 1) - doneToday;
        if (need <= 0) continue;
        if (doneToday > 0 && need < cfg.minChunk) continue;            // a few minutes short after today's blocks is close enough
        const firstNeed = need;
        let guard = 0;
        while (need >= Math.min(cfg.minChunk, firstNeed) && guard++ < 20) {   // no stray fragments under 15 min
            const slots = freeIntervals(from, planEnd, [...busy, ...placed]);
            let put = null;
            for (const [a, b] of slots) {
                let start = a;
                const run = runEndingAt(new Date(start));
                // breather after a long stretch, or when too little of the stretch is left for a real block
                // (a 47-min block leaves 3 min: without the break, the whole rest of the gap was skipped)
                const rest = run >= cfg.maxBlock || cfg.maxBlock - run < Math.min(cfg.minChunk, need);
                if (rest) start += cfg.breakMin * MIN;
                const room = (b - start) / MIN;
                const allowed = Math.min(need, cfg.maxBlock - (rest ? 0 : run), room, capLeft);
                // no block shorter than the minimum, unless the whole task is that small
                if (allowed >= cfg.minChunk || (allowed >= need && firstNeed < cfg.minChunk)) { put = { start, len: Math.floor(allowed) }; break; }
            }
            if (!put) break;
            placed.push({ task_id: task.id, start: new Date(put.start), end: new Date(put.start + put.len * MIN), task: real.get(task) || task });
            need -= put.len; capLeft -= put.len;
        }
        // a short leftover (< 15 min) extends this task's last block if there's room, instead of becoming its own block
        if (need >= 1 && need < cfg.minChunk) {
            const mine = placed.filter((p) => p.task_id === task.id).sort((x, y) => y.end - x.end)[0];
            if (mine) {
                const newEnd = new Date(+mine.end + Math.ceil(need) * MIN);
                const clash = [...busy, ...placed].some((o) => o !== mine && +new Date(o.start) < +newEnd && +new Date(o.end) > +mine.end);
                if (!clash && newEnd <= planEnd) { mine.end = newEnd; need = 0; }
            }
        }
        if (need >= 5) unscheduled.push({ task: real.get(task) || task, minutes: Math.round(need) });
    }

    placed.sort((a, b) => a.start - b.start);
    return {
        blocks: placed,
        unscheduled,
        window: { from, cutoff },
        freeMin,
        acceptedMin,
        plannedMin: acceptedMin + Math.round(placed.reduce((n, b) => n + (b.end - b.start) / MIN, 0)),
        mode,
    };
}

// "If you get class time": up to 3 short tasks; builds only for Financial Management.
export function classTimeList(tasks, now, ratio, exclude = new Set()) {
    const isBuild = (t) => t.area === 'projects' || (t.area === 'service' && t.type === 'project');
    const small = tasks
        .filter((t) => !exclude.has(t.id) && !waitsForPlannedDay(t, now))
        .map((t) => ({ task: t, minutes: needMinutes(t, ratio), build: isBuild(t) }))
        .filter((x) => x.build || x.minutes <= 20)
        .sort((a, b) => score(b.task, now) - score(a.task, now));
    const out = small.filter((x) => !x.build).slice(0, 3);
    const build = small.find((x) => x.build);
    if (build) out.push(build);
    return out;
}