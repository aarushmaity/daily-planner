// Log time you forgot to track: saves a finished focus session after the fact.
// Logged sessions have no gut estimate, so they count toward your totals and weekly stats
// but never toward your personal estimate ratio (a remembered time isn't accurate enough for that).
// Their notes start with "[logged]" so they're easy to spot in the CSV export.

const pad = (n) => String(n).padStart(2, '0');
const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function createLogTime({ sb, esc, toast, showError, getTasks, getCourses, onChange }) {
    const root = document.getElementById('logtime');
    const btn = document.getElementById('logbtn');
    let open = false;

    function render() {
        const tasks = getTasks(), courses = getCourses();
        const opt = (v, label) => `<option value="${esc(v)}">${esc(label)}</option>`;
        root.innerHTML = `
      <div class="stats-card">
        <div class="stats-head"><strong>Log time you forgot to track</strong></div>
        <form id="lform" class="focus-form">
          <label class="wide">Task <select id="l-task">
            ${opt('', 'No task (course only)')}
            ${tasks.map((t) => opt(t.id, t.courses?.name ? `${t.title} · ${t.courses.name}` : t.title)).join('')}
          </select></label>
          <label>Course <select id="l-course">${opt('', 'None')}${courses.map((c) => opt(c.id, c.name)).join('')}</select></label>
          <label>Date <input id="l-date" type="date" value="${dateKey(new Date())}" max="${dateKey(new Date())}" required></label>
          <label>Start time (optional) <input id="l-start" type="time"></label>
          <label>Minutes <input id="l-mins" type="number" min="1" max="720" required></label>
          <label>Outcome <select id="l-out">${opt('', '—')}${opt('done', 'Done')}${opt('partial', 'Partial')}</select></label>
          <label class="inline"><input id="l-done" type="checkbox"> Mark the task done</label>
          <label class="wide">Notes <textarea id="l-notes" rows="2"></textarea></label>
          <p class="hint" id="l-hint" style="width:100%;margin:0">No start time? If the date is today, it's saved as ending now.</p>
          <div class="focus-btns"><button type="button" id="l-close">Close</button><button class="primary">Save</button></div>
        </form>
      </div>`;
        const $ = (s) => root.querySelector(s);
        $('#l-task').onchange = () => {
            const t = tasks.find((x) => x.id === $('#l-task').value);
            if (t?.course_id) $('#l-course').value = t.course_id;
            $('#l-done').disabled = !t;
            if (!t) $('#l-done').checked = false;
        };
        $('#l-done').disabled = true;
        $('#l-close').onclick = close;
        $('#lform').onsubmit = async (e) => {
            e.preventDefault();
            const mins = parseInt($('#l-mins').value, 10);
            const date = $('#l-date').value, start = $('#l-start').value;
            if (!(mins > 0)) { $('#l-hint').textContent = 'Enter how many minutes you worked.'; return; }
            const now = new Date();
            let startAt;
            if (start) startAt = new Date(`${date}T${start}`);
            else if (date === dateKey(now)) startAt = new Date(now.getTime() - mins * 60000);
            else startAt = new Date(`${date}T12:00`);
            const endAt = new Date(startAt.getTime() + mins * 60000);
            if (endAt > now) { $('#l-hint').textContent = "That session would end in the future. Check the start time or minutes."; return; }
            const taskId = $('#l-task').value || null;
            const t = tasks.find((x) => x.id === taskId);
            const notes = $('#l-notes').value.trim();
            const row = {
                task_id: taskId,
                course_id: $('#l-course').value || null,
                task_type: t?.type ?? null,
                mode: 'flex',
                started_at: startAt.toISOString(),
                ended_at: endAt.toISOString(),
                paused_seconds: 0,
                outcome: $('#l-out').value || null,
                notes: notes ? `[logged] ${notes}` : '[logged]',
            };
            const { error } = await sb.from('focus_sessions').insert(row);
            if (error) return showError(error);
            if (t && $('#l-done').checked) {
                const { error: e2 } = await sb.from('tasks').update({ status: 'done', completed_at: endAt.toISOString() }).eq('id', t.id);
                if (e2) return showError(e2);
            }
            toast(`Logged ${mins} min${t ? ` on "${t.title}"` : ''}`);
            close();
            onChange();
        };
    }

    function close() { open = false; root.innerHTML = ''; btn.textContent = 'Log time'; }

    function toggle() {
        if (open) { close(); return; }
        open = true;
        btn.textContent = 'Close log';
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    return { toggle };
}