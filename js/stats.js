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

// ---------- Stats (doc Q, approved mockup 2026-12-14) ----------
// Four tiles (focused, days with a plan, must-dos stamped, day stamps + Visit web), time per subject
// (focused over planned), how long things take (actual ÷ guess per subject), and the Goals card.
import { subjectOf, colorsOf, dot, iconSvg, SUBJECT_ORDER, SUBJECTS } from './subjects.js';
import { plannerDay, plannerDate } from './day.js';

const hm = (m) => `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, '0')}m`;
const geo = (list) => (list.length ? Math.exp(list.reduce((a, b) => a + b, 0) / list.length) : null);

export function createStats({ sb, esc, showError, toast, goals }) {
    const root = document.getElementById('stats');
    let open = false;
    let sessions = [], blocks = [], plans = [], doneIds = new Set(), taskSubj = {};

    async function load() {
        const week = startOfWeek(plannerDate()), month = new Date(plannerDate()); month.setDate(1);
        const since = new Date(Math.min(week, month));
        const [a, b, c] = await Promise.all([
            sb.from('focus_sessions')
                .select('started_at, ended_at, actual_min, gut_estimate_min, units_planned, units_done, understanding_before, outcome, worth_it, mode, notes, task_type, courses(name, aliases), tasks(title)')
                .not('ended_at', 'is', null).order('started_at'),
            sb.from('time_blocks').select('starts_at, ends_at, task_id').gte('starts_at', week.toISOString()),
            sb.from('daily_plans').select('*').gte('day', plannerDay(since)),
        ]);
        const err = [a, b, c].find((r) => r.error)?.error;
        if (err) return showError(err);
        sessions = a.data; blocks = b.data; plans = c.data;
        const ids = [...new Set([...blocks.map((x) => x.task_id), ...plans.flatMap((p) => p.must_do_ids || [])])];
        doneIds = new Set(); taskSubj = {};
        if (ids.length) {
            const { data, error } = await sb.from('tasks').select('id, status, courses(name, aliases)').in('id', ids);
            if (error) return showError(error);
            for (const t of data) { if (t.status === 'done') doneIds.add(t.id); taskSubj[t.id] = subjectOf(t.courses); }
        }
    }

    function render() {
        const weekStart = startOfWeek(plannerDate()), today = plannerDay();
        const wkFrom = new Date(weekStart); wkFrom.setHours(4, 0, 0, 0);   // the week's first planner day starts Monday 4 AM
        const wk = sessions.filter((r) => Date.parse(r.started_at) >= wkFrom.getTime());
        const mins = wk.reduce((n, r) => n + (Number(r.actual_min) || 0), 0);
        // days so far this week (Mon … today) and which had a plan: must-dos picked or blocks laid out
        // day keys Mon … today, built as dates (plannerDay() of a midnight would be the day before: the planner day starts at 4 AM)
        const days = []; for (let d = new Date(weekStart); d.toLocaleDateString('en-CA') <= today && days.length < 7; d.setDate(d.getDate() + 1)) days.push(d.toLocaleDateString('en-CA'));
        const blockDays = new Set(blocks.map((x) => plannerDay(new Date(x.starts_at))));
        const planned = days.filter((d) => blockDays.has(d) || plans.some((p) => p.day === d && (p.must_do_ids || []).length)).length;
        const weekPlans = plans.filter((p) => days.includes(p.day));
        const musts = weekPlans.flatMap((p) => p.must_do_ids || []);
        const mustsDone = musts.filter((id) => doneIds.has(id)).length;
        const stamped = plans.filter((p) => p.completed_at);
        const stWeek = stamped.filter((p) => days.includes(p.day));
        const thisMonth = today.slice(0, 7), stMonth = stamped.filter((p) => p.day.startsWith(thisMonth));
        // per subject: focused minutes, planned minutes (this week's blocks), and actual ÷ guess over all sessions
        const per = {};
        const row = (k) => (per[k] ||= { focused: 0, planned: 0, logs: [] });
        for (const r of wk) { const k = subjectOf(r.courses); if (k) row(k).focused += Number(r.actual_min) || 0; }
        for (const x of blocks) { const k = taskSubj[x.task_id]; if (k) row(k).planned += (Date.parse(x.ends_at) - Date.parse(x.starts_at)) / 60000; }
        for (const r of sessions) { const k = subjectOf(r.courses); if (k && r.gut_estimate_min > 0 && r.actual_min > 0) row(k).logs.push(Math.log(r.actual_min / r.gut_estimate_min)); }
        const subs = SUBJECT_ORDER.filter((k) => per[k] && (per[k].focused || per[k].planned));
        const maxT = Math.max(1, ...subs.map((k) => Math.max(per[k].focused, per[k].planned)));
        const ratioSubs = SUBJECT_ORDER.filter((k) => per[k]?.logs.length);
        const stampDot = (p) => { const k = mainSubject(p.day); const c = colorsOf(k); return `<span class="mstamp" style="border-color:${c.ink};color:${c.ink}">${k ? iconSvg(k, c.ink).replace(/width="\d+"/, 'width="12"').replace(/height="\d+"/, 'height="12"') : ''}</span>`; };
        const goalsHtml = !goals || goals.missing
            ? '<p class="hint">Goals need one database update (migration 011). Once it is run, add goals here.</p>'
            : `<div class="goals">${goals.active().map((g) => goals.goalCardHtml(g)).join('')}<button type="button" class="addgoal" id="s-addgoal">+ New goal <span>pick a subject, then milestones or linked tasks</span></button></div>
               <div class="note">New tasks in a subject link to its goal automatically. If a subject has two active goals, adding a task asks which one.</div>`;
        root.innerHTML = `
      <div class="st-top"><div><h1 class="pg-h">Stats</h1><div class="pg-sub">Week of ${weekStart.toLocaleDateString([], { month: 'short', day: 'numeric' })}</div></div>
        <button type="button" class="linkbtn" id="s-csv">Download all sessions (CSV)</button></div>
      <div class="st-tiles">
        <div class="card tile"><div class="n">${hm(mins)}</div><div class="l">focused this week</div><div class="s">across ${wk.length} session${wk.length === 1 ? '' : 's'}</div></div>
        <div class="card tile"><div class="n">${planned} of ${days.length}</div><div class="l">days with a plan</div><div class="s">counts days, not a streak</div></div>
        <div class="card tile"><div class="n">${musts.length ? `${mustsDone} of ${musts.length}` : '–'}</div><div class="l">must-dos stamped</div><div class="s">only must-dos are counted</div></div>
        <div class="card tile webtile"><div><div class="n">${stWeek.length} <span class="muted">this week · ${stMonth.length} this month</span></div><div class="l">day stamps</div></div>
          <div class="stamprow">${stWeek.slice(-7).map(stampDot).join('')}</div>
          <button class="visit" type="button" id="s-web"><svg width="22" height="18" viewBox="0 0 22 18" aria-hidden="true"><g stroke="#3A3530" stroke-width="1.4" stroke-linecap="round"><path d="M4 12 L9 5 L15 9 L19 4 M9 5 L11 14 L15 9" fill="none"/></g><g stroke="#3A3530" stroke-width="1.4"><circle cx="4" cy="12" r="2.4" fill="#F2A99A"/><circle cx="9" cy="5" r="2.4" fill="#9DCDA3"/><circle cx="15" cy="9" r="2.6" fill="#C8AFEC"/><circle cx="19" cy="4" r="2" fill="#F1CC72"/><circle cx="11" cy="14" r="2.2" fill="#A6C6EC"/></g></svg>Visit web</button></div>
      </div>
      <div class="st-grid2">
        <div class="card"><h2>Time per subject <span class="muted">focused / planned</span></h2>
          ${subs.length ? subs.map((k) => { const p = per[k], c = colorsOf(k); return `<div class="srow">${dot(k, 26)}<span class="tname">${SUBJECTS[k].name}</span>
            <div class="ttrack"><div class="tplan" style="width:${(p.planned / maxT) * 100}%"></div><div class="tfill" style="width:${(p.focused / maxT) * 100}%;background:${c.dot}"></div></div>
            <span class="tnum">${hm(p.focused)} <span class="muted">/ ${hm(p.planned)}</span></span></div>`; }).join('')
            : '<p class="hint">Nothing focused or planned yet this week.</p>'}
          <div class="tlegend"><span><i style="background:#F2A99A"></i>focused</span><span><i style="background:repeating-linear-gradient(135deg,#F3ECDF 0 4px,rgba(58,53,48,.12) 4px 6px)"></i>planned</span></div></div>
        <div class="card"><h2>How long things take <span class="muted">actual ÷ your guess</span></h2>
          ${ratioSubs.length ? ratioSubs.map((k) => { const r = geo(per[k].logs), n = per[k].logs.length, left = Math.max(0, Math.min(100, ((Math.log2(r) + 1) / 2) * 100));
            return `<div class="sarow">${dot(k, 22)}<span class="tname">${SUBJECTS[k].name}</span><div class="scale"><span class="mid"></span><span class="mark" style="left:${left.toFixed(1)}%;background:${colorsOf(k).dot}"></span></div>
              <span class="anum">${r.toFixed(1)}×${n < 5 ? ' <span class="muted">(few)</span>' : ''}</span></div>`; }).join('')
            + `<div class="axis"><span></span><span><em>½× faster</em><em>on target</em><em>2× longer</em></span><span></span></div>`
            : '<p class="hint">Finish a focus session with a guess to see how your guesses compare.</p>'}
          <div class="note">"(few)" means fewer than 5 sessions, a rough read. New tasks start from your usual ratio.</div></div>
      </div>
      <div class="card st-goals"><h2>Goals ${goals && !goals.missing ? '<button class="mini" type="button" id="s-newgoal">+ New goal</button>' : ''}</h2>${goalsHtml}</div>`;
        root.querySelector('#s-csv').onclick = () => {
            const blob = new Blob([toCSV(sessions)], { type: 'text/csv' });
            const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `focus-sessions-${new Date().toLocaleDateString('en-CA')}.csv` });
            a.click(); URL.revokeObjectURL(a.href);
        };
        root.querySelector('#s-web').onclick = () => toast?.('The web explorer comes in a later build.');
        root.querySelectorAll('#s-newgoal, #s-addgoal').forEach((b) => (b.onclick = () => goals.openEditor()));
        root.querySelectorAll('[data-gedit]').forEach((b) => (b.onclick = () => goals.openEditor(goals.byId(b.dataset.gedit))));
    }

    // a stamped day's main subject: the one with the most focused minutes that day
    function mainSubject(day) {
        const m = {};
        for (const r of sessions) if (plannerDay(new Date(r.started_at)) === day) { const k = subjectOf(r.courses); if (k) m[k] = (m[k] || 0) + (Number(r.actual_min) || 0); }
        return Object.entries(m).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    }

    async function toggle() {
        open = !open;
        if (!open) { root.innerHTML = ''; return false; }
        await load(); render();
        return true;
    }

    async function refresh() { if (open) { await load(); render(); } }
    goals?.onChange(() => { if (open) render(); });

    return { toggle, refresh };
}
