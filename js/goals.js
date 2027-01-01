// Goals and weekly objectives (doc Q).
// Goals: one subject each, at most 2 active per subject, measured by milestones ("3 of 5") or linked tasks done
// ("7 of 10 tasks"). Ending a goal archives it. Weekly objectives: 1–3 a week, set in the Sunday check-in,
// each optionally linked to a goal; they show in Today's "This week" row and in Reflect.
// No-shame rules (reports D, E): bars only, neutral words, "not started" instead of 0%, no red, no streaks.
// Until migration 011 has been run, the tables aren't there: everything here quietly shows nothing.

import { subjectOf, dot, colorsOf } from './subjects.js';
import { plannerDate } from './day.js';

const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// Monday of the week holding d (the planner day by default), as YYYY-MM-DD
export function mondayOf(d = plannerDate()) { const x = new Date(d); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return ymd(x); }
export function addDays(key, n) { const x = new Date(`${key}T12:00`); x.setDate(x.getDate() + n); return ymd(x); }
const MAX_PER_SUBJECT = 2;

export function createGoals({ sb, esc, toast, showError, getCourses, onChange }) {
    let goals = [], milestones = [], objectives = [], taskCounts = {}, missing = false, loaded = false;
    const listeners = new Set();
    const changed = () => { listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } }); onChange?.(); };
    const noTable = (e) => e && (e.code === '42P01' || e.code === '42703' || /goals|goal_milestones|weekly_objectives|goal_id|does not exist/i.test(e.message || ''));

    async function load() {
        const thisWeek = mondayOf(), lastWeek = addDays(thisWeek, -7);
        const [g, m, o, t] = await Promise.all([
            sb.from('goals').select('*').order('created_at'),
            sb.from('goal_milestones').select('*').order('position'),
            sb.from('weekly_objectives').select('*').in('week_start', [lastWeek, thisWeek, addDays(thisWeek, 7)]).order('position'),
            sb.from('tasks').select('id, goal_id, status').not('goal_id', 'is', null),
        ]);
        const err = [g, m, o, t].find((r) => r.error)?.error;
        if (err) {
            if (noTable(err)) { missing = true; goals = milestones = objectives = []; taskCounts = {}; loaded = true; changed(); return; }
            return showError(err);
        }
        missing = false;
        goals = g.data || []; milestones = m.data || []; objectives = o.data || [];
        taskCounts = {};
        for (const r of t.data || []) {
            if (r.status === 'dropped') continue;
            const c = (taskCounts[r.goal_id] ||= { done: 0, total: 0 });
            c.total++; if (r.status === 'done') c.done++;
        }
        loaded = true;
        changed();
    }

    const active = () => goals.filter((g) => !g.archived_at);
    const courseOf = (g) => getCourses().find((c) => c.id === g.course_id);
    const subjOf = (g) => subjectOf(courseOf(g));
    const stepsOf = (g) => milestones.filter((m) => m.goal_id === g.id).sort((a, b) => a.position - b.position);
    const forCourse = (courseId) => (courseId ? active().filter((g) => g.course_id === courseId) : []);
    const byId = (id) => goals.find((g) => g.id === id);

    function progress(g) {
        if (g.measure === 'tasks') {
            const c = taskCounts[g.id] || { done: 0, total: 0 };
            return { n: c.done, of: c.total, pct: c.total ? c.done / c.total : 0,
                label: !c.total ? 'no linked tasks yet' : !c.done ? `not started · ${c.total} task${c.total === 1 ? '' : 's'}` : `${c.done} of ${c.total} tasks` };
        }
        const s = stepsOf(g), d = s.filter((x) => x.done_at).length;
        return { n: d, of: s.length, pct: s.length ? d / s.length : 0, ticks: s.length,
            label: !s.length ? 'no milestones yet' : !d ? `not started · ${s.length} milestones` : `${d} of ${s.length} milestones` };
    }

    // a goal's bar: subject-coloured fill, ink outline, tick marks between milestones
    function barHtml(g) {
        const p = progress(g), c = colorsOf(subjOf(g));
        const ticks = p.ticks > 1 ? `<div class="gticks">${Array.from({ length: p.ticks - 1 }, (_, i) => `<span style="left:${((i + 1) / p.ticks) * 100}%"></span>`).join('')}</div>` : '';
        return `<div class="gtrack">${ticks}<div class="gfill" style="width:${(p.pct * 100).toFixed(1)}%;background:${c.dot}"></div></div><div class="glab">${esc(p.label)}</div>`;
    }
    function goalCardHtml(g, { edit = true } = {}) {
        return `<div class="goal" data-goal="${g.id}">${dot(subjOf(g), 24)}<div class="gmain"><div class="gtitle">${esc(g.title)}</div>${barHtml(g)}</div>
          ${edit ? `<button type="button" class="mini" data-gedit="${g.id}">Edit</button>` : ''}</div>`;
    }
    // a small chip naming a goal (or "no goal"), for objectives
    function goalChip(id) {
        const g = byId(id);
        return g ? `<span class="gchip">${dot(subjOf(g), 18)}${esc(g.title)}</span>` : '<span class="gchip none">no goal</span>';
    }

    // ---------- weekly objectives ----------
    const weekObjectives = (week = mondayOf()) => objectives.filter((o) => o.week_start === week).sort((a, b) => a.position - b.position);
    async function tickObjective(id, done) {
        const o = objectives.find((x) => x.id === id); if (!o) return;
        const before = o.done; o.done = done; changed();
        const { error } = await sb.from('weekly_objectives').update({ done }).eq('id', id);
        if (error) { o.done = before; changed(); showError(error); }
    }
    // replace a week's objectives with up to 3 {title, goal_id}
    async function setObjectives(week, list) {
        const keep = list.filter((x) => x.title?.trim()).slice(0, 3);
        const old = weekObjectives(week);
        const del = old.length ? await sb.from('weekly_objectives').delete().in('id', old.map((o) => o.id)) : { error: null };
        if (del.error) return showError(del.error);
        if (keep.length) {
            const rows = keep.map((x, i) => ({ week_start: week, title: x.title.trim(), goal_id: x.goal_id || null, position: i,
                done: old.find((o) => o.title === x.title.trim())?.done ?? null }));
            const { error } = await sb.from('weekly_objectives').insert(rows);
            if (error) return showError(error);
        }
        await load();
    }
    // the slim row under Must-dos on Today: checkbox, title, subject symbol (dashed circle with no goal). No goal bars.
    function weekRowHtml() {
        const list = weekObjectives();
        if (missing || !list.length) return '';
        return `<span class="lbl">This week</span>${list.map((o) => {
            const g = byId(o.goal_id);
            const mark = g ? dot(subjOf(g), 20) : '<span class="nogoal" aria-hidden="true"></span>';
            return `<label class="wobj${o.done ? ' done' : ''}"><input type="checkbox" data-wobj="${o.id}"${o.done ? ' checked' : ''}><span class="bx" aria-hidden="true"></span><span class="t">${esc(o.title)}</span>${mark}</label>`;
        }).join('')}`;
    }
    function wireWeekRow(el) {
        el.querySelectorAll('[data-wobj]').forEach((cb) => (cb.onchange = () => tickObjective(cb.dataset.wobj, cb.checked)));
    }

    // ---------- the goal editor (a small card over the page) ----------
    let modal = null, opener = null;
    function closeEditor() {
        if (!modal) return;
        modal.remove(); modal = null; document.removeEventListener('keydown', onKey, true);
        if (opener?.isConnected) opener.focus({ preventScroll: true });
        opener = null;
    }
    function onKey(e) {
        if (!modal) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeEditor(); return; }
        if (e.key === 'Tab') {   // keep Tab inside the card
            const f = [...modal.querySelectorAll('input, select, button, textarea')].filter((el) => !el.disabled && el.offsetParent !== null);
            if (!f.length) return;
            const i = f.indexOf(document.activeElement);
            if (e.shiftKey && (i <= 0)) { e.preventDefault(); f.at(-1).focus(); }
            else if (!e.shiftKey && (i === -1 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
        }
    }
    function openEditor(goal = null, { courseId = null } = {}) {
        const from = document.activeElement;
        closeEditor();
        opener = from;
        const g = goal || { title: '', course_id: courseId, measure: 'milestones', ends_on: null };
        let steps = goal ? stepsOf(goal).map((s) => ({ ...s })) : [];
        const courses = getCourses();
        modal = document.createElement('div');
        modal.id = 'goalmodal';
        modal.innerHTML = `<form class="gm-card card" autocomplete="off" role="dialog" aria-modal="true" aria-labelledby="gm-h">
            <h2 id="gm-h">${goal ? 'Edit goal' : 'New goal'}</h2>
            <label class="gm-f">Goal <input id="gm-title" required maxlength="120" placeholder="e.g. Calc 3: B+ or better" value="${esc(g.title)}"></label>
            <div class="gm-row">
              <label class="gm-f">Subject <select id="gm-course"><option value="">Pick one</option>${courses.map((c) => `<option value="${c.id}"${c.id === g.course_id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
              <label class="gm-f"><span>Ends on <span class="muted">(optional)</span></span><input id="gm-end" type="date" value="${g.ends_on ?? ''}"></label>
            </div>
            <div class="gm-f"><span>Measured by</span><div class="seg gm-seg" role="radiogroup" aria-label="Measured by">
              <label class="seg-opt"><input type="radio" name="gm-m" value="milestones"${g.measure !== 'tasks' ? ' checked' : ''}><span>Milestones</span></label>
              <label class="seg-opt"><input type="radio" name="gm-m" value="tasks"${g.measure === 'tasks' ? ' checked' : ''}><span>Linked tasks done</span></label></div></div>
            <div id="gm-steps"></div>
            <p class="gm-note" id="gm-note"></p>
            <div class="gm-btns">${goal ? '<button type="button" class="btn" id="gm-end-goal">End goal</button>' : ''}<span class="spacer"></span>
              <button type="button" class="btn" id="gm-cancel">Cancel</button><button class="btn primary">Save</button></div>
          </form>`;
        document.body.appendChild(modal);
        const $ = (s) => modal.querySelector(s);
        const measure = () => modal.querySelector('input[name="gm-m"]:checked').value;
        function drawSteps() {
            if (measure() === 'tasks') {
                $('#gm-steps').innerHTML = '<p class="gm-hint">New tasks in this subject link to this goal automatically. The bar counts linked tasks that get stamped.</p>';
                return;
            }
            $('#gm-steps').innerHTML = `<div class="gm-lbl">Milestones</div>${steps.map((s, i) => `<div class="gm-step">
                <input type="checkbox" data-sdone="${i}"${s.done_at ? ' checked' : ''} aria-label="Done">
                <input class="gm-stitle" data-stitle="${i}" value="${esc(s.title)}" placeholder="Step ${i + 1}" aria-label="Milestone ${i + 1}">
                <button type="button" class="gm-x" data-sdel="${i}" aria-label="Remove milestone">×</button></div>`).join('')}
              <button type="button" class="linkbtn" id="gm-add">+ Add a milestone</button>`;
            modal.querySelectorAll('[data-stitle]').forEach((el) => (el.oninput = () => { steps[+el.dataset.stitle].title = el.value; }));
            modal.querySelectorAll('[data-sdone]').forEach((el) => (el.onchange = () => { steps[+el.dataset.sdone].done_at = el.checked ? new Date().toISOString() : null; }));
            modal.querySelectorAll('[data-sdel]').forEach((el) => (el.onclick = () => { steps.splice(+el.dataset.sdel, 1); drawSteps(); }));
            $('#gm-add').onclick = () => { steps.push({ title: '', done_at: null }); drawSteps(); modal.querySelector(`[data-stitle="${steps.length - 1}"]`)?.focus(); };
        }
        if (!goal && !steps.length) steps = [{ title: '', done_at: null }, { title: '', done_at: null }, { title: '', done_at: null }];
        drawSteps();
        modal.querySelectorAll('input[name="gm-m"]').forEach((r) => (r.onchange = drawSteps));
        $('#gm-cancel').onclick = closeEditor;
        modal.addEventListener('pointerdown', (e) => { if (e.target === modal) closeEditor(); });
        document.addEventListener('keydown', onKey, true);
        $('#gm-end-goal')?.addEventListener('click', async () => {
            const { error } = await sb.from('goals').update({ archived_at: new Date().toISOString() }).eq('id', goal.id);
            if (error) return showError(error);
            closeEditor(); await load();
            toast(`Ended "${goal.title}". It stays in your history.`, async () => { await sb.from('goals').update({ archived_at: null }).eq('id', goal.id); await load(); });
        });
        $('#gm-title').focus();
        modal.querySelector('form').onsubmit = async (e) => {
            e.preventDefault();
            const title = $('#gm-title').value.trim(), course_id = $('#gm-course').value || null;
            const note = (t) => { $('#gm-note').textContent = t; };
            if (!course_id) return note('Pick a subject: each goal belongs to one.');
            if (forCourse(course_id).filter((x) => x.id !== goal?.id).length >= MAX_PER_SUBJECT) return note('That subject already has 2 active goals. End one first, or pick another subject.');
            const row = { title, course_id, measure: measure(), ends_on: $('#gm-end').value || null };
            let id = goal?.id;
            if (goal) { const { error } = await sb.from('goals').update(row).eq('id', id); if (error) return showError(error); }
            else { const { data, error } = await sb.from('goals').insert(row).select('id').single(); if (error) return showError(error); id = data.id; }
            if (row.measure === 'milestones') {
                const keep = steps.filter((s) => s.title.trim());
                const old = stepsOf({ id });
                const gone = old.filter((o) => !keep.some((k) => k.id === o.id));
                if (gone.length) { const { error } = await sb.from('goal_milestones').delete().in('id', gone.map((o) => o.id)); if (error) return showError(error); }
                for (const [i, s] of keep.entries()) {
                    const r = { goal_id: id, title: s.title.trim(), position: i, done_at: s.done_at || null };
                    const { error } = s.id ? await sb.from('goal_milestones').update(r).eq('id', s.id) : await sb.from('goal_milestones').insert(r);
                    if (error) return showError(error);
                }
            }
            closeEditor(); await load();
            toast(goal ? `Saved "${title}"` : `New goal: "${title}"`);
        };
    }

    return {
        load, onChange: (fn) => listeners.add(fn),
        get missing() { return missing; }, get loaded() { return loaded; },
        active, all: () => goals, byId, forCourse, stepsOf, progress, subjOf,
        barHtml, goalCardHtml, goalChip, openEditor, closeEditor,
        weekObjectives, tickObjective, setObjectives, weekRowHtml, wireWeekRow,
    };
}
