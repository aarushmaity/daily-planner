// The inline task editor (doc O): opens in place, never as a popup. Used by the task list now,
// and by Today and the week page later.
// "Planned for" is the day you plan to do it. It's stored in tasks.snoozed_until, the same column
// "Not today" already sets (snoozing and planning are one idea), so no database change is needed.

import { subjectOf, dot } from './subjects.js';

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function createEditor({ sb, esc, toast, showError, getCourses, calendar, goals, onSaved, onDeleted }) {
    let confirming = false;

    function html(t) {
        const d = t.due_at ? new Date(t.due_at) : null;
        const date = d ? ymd(d) : '';
        const time = d && !(d.getHours() === 23 && d.getMinutes() === 59) ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : '';
        const courses = getCourses();
        const cur = courses.find((c) => c.id === t.course_id);
        const opt = (v, label, sel) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(label)}</option>`;
        const imp = (v, label) => `<label class="seg-opt"><input type="radio" name="e-imp" value="${v}"${t.importance === v ? ' checked' : ''}><span>${label}</span></label>`;
        return `<form class="editor" data-editor="${t.id}" autocomplete="off">
      <div class="ed-top">
        <input class="ed-title" id="e-title" value="${esc(t.title)}" required aria-label="Title">
        <button type="button" class="ed-del" id="e-del" title="Delete this task" aria-label="Delete this task">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>
        </button>
      </div>
      ${confirming ? `<div class="ed-confirm"><span>Delete "${esc(t.title)}"? Its calendar blocks go too.</span>
        <button type="button" class="btn" id="e-del-no">Keep it</button><button type="button" class="btn danger" id="e-del-yes">Delete</button></div>` : ''}
      <div class="ed-grid">
        <label>Subject <span class="ed-subj"><span id="e-dot">${dot(subjectOf(cur), 22)}</span>
          <select id="e-course">${opt('', 'None', !t.course_id)}${courses.map((c) => opt(c.id, c.name, c.id === t.course_id)).join('')}</select></span></label>
        <div class="ed-field"><span class="ed-lbl">Importance</span><div class="seg" role="radiogroup" aria-label="Importance">${imp('must', 'Must')}${imp('should', 'Should')}${imp('could', 'Could')}</div></div>
        <label>Due <span class="ed-pair"><input id="e-date" type="date" value="${date}" aria-label="Due date"><input id="e-time" type="time" value="${time}" aria-label="Due time"></span></label>
        <label>Planned for <span class="ed-pair"><input id="e-plan" type="date" value="${t.snoozed_until ?? ''}" aria-label="Planned for">
          <button type="button" class="linkbtn" id="e-plan-clear"${t.snoozed_until ? '' : ' hidden'}>Clear</button></span></label>
        <label>Estimate <span class="ed-unit"><input id="e-est" type="number" min="1" value="${t.estimate_min ?? ''}"><span>min</span></span></label>
        <label>Problems <input id="e-units" type="number" min="1" value="${t.units ?? ''}"></label>
        ${goals && !goals.missing && goals.active().length ? `<label>Goal <select id="e-goal" aria-label="Goal"></select></label>` : ''}
      </div>
      <p class="ed-note hint" id="e-note" hidden></p>
      <div class="ed-btns"><button type="button" class="btn" id="e-cancel">Cancel</button><button class="btn primary">Save</button></div>
    </form>`;
    }

    // container holds the form; close() re-renders without the editor
    function wire(container, t, close) {
        const $ = (s) => container.querySelector(s);
        const done = () => { confirming = false; close(); };
        $('#e-title').focus();
        $('#e-title').select();
        $('#e-cancel').onclick = done;
        $('#e-del').onclick = () => { confirming = true; container.innerHTML = html(t); wire(container, t, close); };
        $('#e-del-no')?.addEventListener('click', () => { confirming = false; container.innerHTML = html(t); wire(container, t, close); });
        $('#e-del-yes')?.addEventListener('click', () => remove(t));
        // the goal picker lists the subject's active goals; the task's current goal is read here, so the
        // task lists don't need to select goal_id (it isn't there until migration 011 is run)
        let goalId = null, goalRead = false;
        const drawGoals = () => {
            const sel = $('#e-goal'); if (!sel) return;
            const gs = goals.forCourse($('#e-course').value || null);
            const cur = goalId && !gs.some((g) => g.id === goalId) ? goals.byId(goalId) : null;   // an ended goal stays linked unless changed
            if (cur) gs.push({ ...cur, title: `${cur.title} (ended)` });
            sel.innerHTML = `<option value="">None</option>${gs.map((g) => `<option value="${g.id}"${g.id === goalId ? ' selected' : ''}>${esc(g.title)}</option>`).join('')}`;
            sel.disabled = !gs.length;
        };
        if ($('#e-goal')) {
            drawGoals();
            sb.from('tasks').select('goal_id').eq('id', t.id).maybeSingle().then(({ data, error }) => { if (!error) { goalId = data?.goal_id ?? null; goalRead = true; drawGoals(); } });
        }
        $('#e-course').onchange = () => {
            $('#e-dot').innerHTML = dot(subjectOf(getCourses().find((c) => c.id === $('#e-course').value)), 22);
            if ($("#e-goal")) { const gs = goals.forCourse($("#e-course").value || null); goalId = gs.length === 1 ? gs[0].id : null; goalRead = true; drawGoals(); }
        };
        $('#e-plan').oninput = () => { $('#e-plan-clear').hidden = !$('#e-plan').value; note(); };
        $('#e-date').oninput = note;
        $('#e-plan-clear').onclick = () => { $('#e-plan').value = ''; $('#e-plan-clear').hidden = true; note(); };
        container.querySelector('form').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); done(); } });
        // a plan after the due date is allowed, just said gently (doc O)
        function note() {
            const p = $('#e-plan').value, d = $('#e-date').value;
            const n = $('#e-note');
            n.hidden = !(p && d && p > d);
            n.textContent = "Planned for after it's due. That's fine if you meant it.";
        }
        note();
        container.querySelector('form').onsubmit = async (e) => {
            e.preventDefault();
            const date = $('#e-date').value, time = $('#e-time').value;
            const est = parseInt($('#e-est').value, 10) || null;
            const upd = {
                title: $('#e-title').value.trim() || t.title,
                course_id: $('#e-course').value || null,
                due_at: date ? new Date(`${date}T${time || '23:59'}`).toISOString() : null,
                units: parseInt($('#e-units').value, 10) || null,
                importance: container.querySelector('input[name="e-imp"]:checked')?.value || t.importance,
                snoozed_until: $('#e-plan').value || null,
            };
            if (est !== t.estimate_min) Object.assign(upd, { estimate_min: est, remaining_min: est, estimate_source: est ? 'manual' : 'default' });
            if ($('#e-goal') && goalRead) upd.goal_id = $('#e-goal').value || null;
            const { error } = await sb.from('tasks').update(upd).eq('id', t.id);
            if (error) return showError(error);
            confirming = false;
            await onSaved?.(t, upd);
            toast(`Saved "${upd.title}"`);
        };
    }

    async function remove(t) {
        // take its accepted blocks off the Planner calendar first; the database removes the block rows with the task
        const { data: blocks } = await sb.from('time_blocks').select('id, google_event_id').eq('task_id', t.id).not('google_event_id', 'is', null);
        if (blocks?.length) {
            try { await calendar.syncBlocks(blocks.map((b) => ({ key: b.id, remove: true, eventId: b.google_event_id }))); }
            catch (e) { toast('Deleted, but some calendar blocks may need removing by hand.'); }
        }
        const { error } = await sb.from('tasks').delete().eq('id', t.id);
        if (error) return showError(error);
        confirming = false;
        await onDeleted?.(t);
        toast(`Deleted "${t.title}"`);
    }

    return { html, wire, reset: () => { confirming = false; } };
}
