// Scheduler tests: node --test tests/*.test.mjs
// (js/ files are plain browser modules, so they're loaded as ES module text.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../js/scheduler.js', import.meta.url), 'utf8');
const { planDay, waitsForPlannedDay, plannedForToday } = await import('data:text/javascript,' + encodeURIComponent(src));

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
