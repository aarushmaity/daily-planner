// "This week" stats + CSV export, built from focus_sessions.
// Replaces the study-log sheet's Patterns tab.
// Typical ratio = geometric mean of actual ÷ guess (report H: errors are skewed, so average on a log scale).

const startOfWeek = (d = new Date()) => {
    const x = new Date(d); x.setHours(0, 0, 0, 0);
    x.setDate(x.getDate() - ((x.getDay() + 6) % 7));            // back to Monday
    return x;
};

export function summarize(sessions, since) {
    const rows = sessions.filter((r) => r.ended_at && Date.parse(r.started_at) >= since.getTime());
    const group = (list) => {
        const ratios = list.filter((r) => r.gut_estimate_min > 0 && r.actual_min > 0)
            .map((r) => Math.log(r.actual_min / r.gut_estimate_min));
        return {
            sessions: list.length,
            minutes: Math.round(list.reduce((n, r) => n + (Number(r.actual_min) || 0), 0)),
            ratio: ratios.length ? Math.exp(ratios.reduce((a, b) => a + b, 0) / ratios.length) : null,
            ratioN: ratios.length,
            notNeeded: list.filter((r) => r.worth_it === 'not_needed').length,
        };
    };
    const byCourse = {};
    rows.forEach((r) => (byCourse[r.courses?.name ?? 'No course'] ??= []).push(r));
    return {
        total: group(rows),
        courses: Object.entries(byCourse).map(([name, list]) => ({ name, ...group(list) }))
            .sort((a, b) => b.minutes - a.minutes),
    };
}

export function toCSV(sessions) {
    const cols = ['date', 'start_time', 'course', 'task_type', 'task', 'problems_planned', 'understanding_before',
        'guess_min', 'actual_min', 'actual_over_guess', 'problems_done', 'outcome', 'worth_it', 'mode', 'notes'];
    const q = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const lines = sessions.filter((r) => r.ended_at).map((r) => {
        const d = new Date(r.started_at);
        const ratio = r.gut_estimate_min > 0 && r.actual_min > 0 ? (r.actual_min / r.gut_estimate_min).toFixed(2) : '';
        return [d.toLocaleDateString('en-CA'), d.toTimeString().slice(0, 5), r.courses?.name, r.task_type, r.tasks?.title,
            r.units_planned, r.understanding_before, r.gut_estimate_min, r.actual_min, ratio, r.units_done,
            r.outcome, r.worth_it, r.mode, r.notes].map(q).join(',');
    });
    return [cols.join(','), ...lines].join('\n');
}

export function createStats({ sb, esc, showError }) {
    const root = document.getElementById('stats');
    let open = false;
    let sessions = [];

    const fmtRatio = (r) => (r == null ? '–' : `${r.toFixed(2)}×`);

    async function load() {
        const { data, error } = await sb.from('focus_sessions')
            .select('started_at, ended_at, actual_min, gut_estimate_min, units_planned, units_done, understanding_before, outcome, worth_it, mode, notes, task_type, courses(name), tasks(title)')
            .not('ended_at', 'is', null).order('started_at');
        if (error) return showError(error);
        sessions = data;
    }

    function render() {
        const s = summarize(sessions, startOfWeek());
        root.innerHTML = `
      <div class="stats-card">
        <div class="stats-head"><strong>This week</strong>
          <button type="button" id="s-csv">Download all sessions (CSV)</button></div>
        <div class="stats-row">
          <div class="stat-card"><div class="n">${Math.floor(s.total.minutes / 60)}h ${s.total.minutes % 60}m</div><div class="l">focused</div></div>
          <div class="stat-card"><div class="n">${s.total.sessions}</div><div class="l">sessions</div></div>
          <div class="stat-card"><div class="n">${fmtRatio(s.total.ratio)}</div><div class="l">actual ÷ guess</div></div>
          <div class="stat-card"><div class="n">${s.total.notNeeded}</div><div class="l">didn't need</div></div>
        </div>
        ${s.courses.length ? `
        <table class="stats-table">
          <thead><tr><th>Course</th><th>Sessions</th><th>Minutes</th><th>Actual ÷ guess</th><th>Didn't need</th></tr></thead>
          <tbody>${s.courses.map((c) => `<tr><td>${esc(c.name)}</td><td>${c.sessions}</td><td>${c.minutes}</td>
            <td>${fmtRatio(c.ratio)}${c.ratioN && c.ratioN < 5 ? ' <span class="hint">(few)</span>' : ''}</td><td>${c.notNeeded}</td></tr>`).join('')}</tbody>
        </table>` : '<p class="hint">No finished sessions yet this week. Press ▶ on a task to start one.</p>'}
        <p class="hint">Actual ÷ guess above 1 means things take longer than you guess. Under 5 sessions, treat it as a rough read.</p>
      </div>`;
        root.querySelector('#s-csv').onclick = () => {
            const blob = new Blob([toCSV(sessions)], { type: 'text/csv' });
            const a = Object.assign(document.createElement('a'), {
                href: URL.createObjectURL(blob), download: `focus-sessions-${new Date().toLocaleDateString('en-CA')}.csv`,
            });
            a.click(); URL.revokeObjectURL(a.href);
        };
    }

    async function toggle() {
        open = !open;
        if (!open) { root.innerHTML = ''; return false; }
        await load(); render();
        return true;
    }

    async function refresh() { if (open) { await load(); render(); } }

    return { toggle, refresh };
}