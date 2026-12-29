// The planner's day runs from 4 AM to 4 AM (doc N): working at 1 AM still counts as the day before, so Today,
// focus, planning, reflections and the end of the day all agree on which day it is.
export const DAY_START_HOUR = 4;

// 'YYYY-MM-DD' of the planner day that `d` falls in
export function plannerDay(d = new Date()) {
    const x = new Date(d);
    if (x.getHours() < DAY_START_HOUR) x.setDate(x.getDate() - 1);
    return x.toLocaleDateString('en-CA');
}
// midnight at the start of that date (a Date), for "today" comparisons and date maths
export function plannerDate(d = new Date()) {
    const x = new Date(`${plannerDay(d)}T00:00:00`);
    return x;
}
// the planner day's span: its date's midnight until 4 AM the next morning
export function plannerBounds(d = new Date()) {
    const start = plannerDate(d);
    const end = new Date(start); end.setDate(end.getDate() + 1); end.setHours(DAY_START_HOUR, 0, 0, 0);
    return { start, end };
}

// minutes already taken off a task's remaining time today (focus "Not done yet", Finished? "More left"),
// so stamping its block afterwards doesn't count the same minutes twice
const TAKEN = 'planner.takenOff';
function takenAll() { try { const v = JSON.parse(localStorage.getItem(TAKEN) || 'null'); return v && v.day === plannerDay() ? v : { day: plannerDay(), m: {} }; } catch { return { day: plannerDay(), m: {} }; } }
export const takenOffToday = (taskId) => takenAll().m[taskId] || 0;
export function noteTakenOff(taskId, min) {
    const v = takenAll(); v.m[taskId] = (v.m[taskId] || 0) + Math.max(0, Math.round(min));
    try { localStorage.setItem(TAKEN, JSON.stringify(v)); } catch { /* private mode */ }
}
