// Scheduler tests: node --test tests/*.test.mjs
// (js/ files are plain browser modules, so they're loaded as ES module text.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../js/scheduler.js', import.meta.url), 'utf8');
const { planDay, waitsForPlannedDay, plannedForToday, dayMode, effectiveDue } = await import('data:text/javascript,' + encodeURIComponent(src));

const now = new Date('2026-12-15T07:30:00');             // a Tuesday morning
const ymd = (d) => d.toLocaleDateString('en-CA');
const day = (n) => { const d = new Date(now); d.setDate(d.getDate() + n); return d; };
const due = (n) => { const d = day(n); d.setHours(23, 59, 0, 0); return d.toISOString(); };
const T = (id, extra = {}) => ({ id, title: id, importance: 'should', type: 'hw', estimate_min: 30, estimate_source: 'manual', ...extra });
const order = (r) => [...new Set(r.blocks.map((b) => b.task.id))];

test('a task planned for a later day is skipped until then', () => {
    const t = T('later', { due_at: due(6), snoozed_until: ymd(day(2)) });
    assert.equal(waitsForPlannedDay(t, now), true);
    const r = planDay({ tasks: [t], now, ratio: 1 });
    assert.deepEqual(order(r), []);
});

test('on its planned day a task comes right after the must-dos, even with no near due date', () => {
    const must = T('must', { due_at: due(5) });
    const urgent = T('urgent', { due_at: due(1), importance: 'must' });
    const planned = T('planned', { due_at: due(10), snoozed_until: ymd(now) });
    assert.equal(plannedForToday(planned, now), true);
    const r = planDay({ tasks: [urgent, planned, must], mustDoIds: ['must'], now, ratio: 1 });
    assert.deepEqual(order(r), ['must', 'planned', 'urgent']);
});

test('a task with no due date planned for today is still suggested', () => {
    const r = planDay({ tasks: [T('nodate', { snoozed_until: ymd(now) })], now, ratio: 1 });
    assert.deepEqual(order(r), ['nodate']);
});

test('the deadline wins: due tomorrow but planned after that is suggested as normal', () => {
    const t = T('late', { due_at: due(1), snoozed_until: ymd(day(3)) });
    assert.equal(waitsForPlannedDay(t, now), false);
    assert.deepEqual(order(planDay({ tasks: [t], now, ratio: 1 })), ['late']);
});

test('due later than its planned day: waits for the planned day', () => {
    const t = T('ok', { due_at: due(5), snoozed_until: ymd(day(3)) });
    assert.equal(waitsForPlannedDay(t, now), true);
});

test('"Not today" (planned for tomorrow) on a task due in 3 days skips it today', () => {
    const t = T('snoozed', { due_at: due(3), snoozed_until: ymd(day(1)) });
    assert.deepEqual(order(planDay({ tasks: [t], now, ratio: 1 })), []);
});

test('a planned day in the past no longer holds a task back', () => {
    const t = T('past', { due_at: due(2), snoozed_until: ymd(day(-1)) });
    assert.equal(waitsForPlannedDay(t, now), false);
    assert.equal(plannedForToday(t, now), false);
});

test('no block shorter than 15 min, unless the whole task is that small', () => {
    const events = [{ start: new Date('2026-12-15T15:20:00'), end: new Date('2026-12-15T15:30:00'), allDay: false, free: false }];
    const r = planDay({ tasks: [T('a', { estimate_min: 40 }), T('tiny', { estimate_min: 10, due_at: due(0) })], events, mustDoIds: ['a'], now, ratio: 1 });
    for (const b of r.blocks) {
        const len = (b.end - b.start) / 60000;
        assert.ok(len >= 15 || b.task.id === 'tiny', `${b.task.id} got a ${len}-min block`);
    }
});

test('a few minutes left after today\'s accepted blocks is close enough', () => {
    const accepted = [{ task_id: 'a', starts_at: '2026-12-15T15:00:00', ends_at: '2026-12-15T15:30:00' }];
    const r = planDay({ tasks: [T('a', { estimate_min: 38, due_at: due(1) })], accepted, now, ratio: 1 });
    assert.deepEqual(order(r), []);
});

test('a block that ends just short of the stretch limit gets a break, not the rest of the gap skipped', () => {
    const sat = new Date('2026-12-19T09:00:00');                 // a Saturday: free from 10:00
    const satAt = (h, m = 0) => { const d = new Date(sat); d.setHours(h, m, 0, 0); return d; };
    const r = planDay({ tasks: [T('a', { estimate_min: 47, due_at: due(4), importance: 'must' }), T('b', { estimate_min: 40, due_at: due(4) })],
        mustDoIds: ['a'], now: sat, ratio: 1 });
    assert.equal(+r.blocks[0].start, +satAt(10, 0));
    assert.equal(+r.blocks[0].end, +satAt(10, 47));
    assert.equal(+r.blocks[1].start, +satAt(10, 57));             // a 10-min break, then the next task
});
// ── rest and busy days (doc U)
const afternoon = new Date('2026-12-15T15:00:00');      // Tuesday, 3 PM
const aDay = (n) => { const d = new Date(afternoon); d.setDate(d.getDate() + n); return d; };
const aDue = (n, h = 23, m = 59) => { const d = aDay(n); d.setHours(h, m, 0, 0); return d.toISOString(); };

test('nothing is planned on a rest day', () => {
    const modes = { days: { [ymd(afternoon)]: { kind: 'rest' } }, weekly: {} };
    const r = planDay({ tasks: [T('a', { due_at: aDue(1) }), T('b', { due_at: aDue(0) })], now: afternoon, ratio: 1, modes });
    assert.equal(r.blocks.length, 0);
    assert.equal(r.mode.kind, 'rest');
});

test('a busy day only fills the minutes you set', () => {
    const modes = { days: { [ymd(afternoon)]: { kind: 'busy', minutes: 60 } }, weekly: {} };
    const tasks = ['a', 'b', 'c'].map((id) => T(id, { due_at: aDue(1), estimate_min: 40 }));
    const r = planDay({ tasks, now: afternoon, ratio: 1, modes });
    const planned = r.blocks.reduce((n, b) => n + (b.end - b.start) / 60000, 0);
    assert.ok(planned <= 60, `planned ${planned} min`);
    assert.ok(planned >= 40);
});

test('work due on a rest day is planned the day before', () => {
    // due Thursday, Thursday is a rest day: on Wednesday it counts as due today
    const modes = { days: { [ymd(aDay(2))]: { kind: 'rest' } }, weekly: {} };
    const t = T('chem', { due_at: aDue(2) });
    const eff = effectiveDue(t, modes);
    assert.equal(ymd(eff), ymd(aDay(1)));
    // horizon 0 makes it plain: only things due today get suggested
    const wed = aDay(1);
    const r = planDay({ tasks: [t], now: wed, ratio: 1, modes, settings: { horizonDays: 0 } });
    assert.deepEqual(order(r), ['chem']);
    assert.equal(r.blocks[0].task.due_at, t.due_at);    // the real due date is untouched
});

test("a day's own setting beats the weekly rest rule", () => {
    const sunday = '2026-12-20';
    const modes = { days: { [sunday]: { kind: 'normal' } }, weekly: { 0: { kind: 'rest' } } };
    assert.equal(dayMode(sunday, modes).kind, 'normal');
    assert.equal(dayMode('2026-12-27', modes).kind, 'rest');
});
