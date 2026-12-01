// End-of-day reflection: three short prompts, anchored by what today's data already shows.
// Kept to ~2 minutes on purpose (report A: brief reflection, not a long journal).
// Saved one row per day; reopening the same day edits it. Doubles as the time-audit notes.

const todayKey = (d = new Date()) => d.toLocaleDateString('en-CA');   // YYYY-MM-DD in local time

const PROMPTS = [
    ['went_well', 'What got done or went well?'],
    ['got_in_way', 'What got in the way? Where did time leak?'],
    ['tomorrow_first', 'First thing tomorrow (when, where, what)'],
];

export function createReflect({ sb, esc, toast, showError }) {
    const root = document.getElementById('reflect');
    let open = false;

    async function todaySummary() {
        const start = new Date(); start.setHours(0, 0, 0, 0);
        const [{ data: sess, error: e1 }, { data: done, error: e2 }] = await Promise.all([
            sb.from('focus_sessions').select('actual_min').not('ended_at', 'is', null).gte('started_at', start.toISOString()),
            sb.from('tasks').select('id').eq('status', 'done').gte('completed_at', start.toISOString()),
        ]);
        if (e1 || e2) throw e1 || e2;
        const mins = Math.round(sess.reduce((n, r) => n + (Number(r.actual_min) || 0), 0));
        return { sessions: sess.length, mins, done: done.length };
    }

    async function render() {
        const day = todayKey();
        try {
            const [sum, { data: row, error }] = await Promise.all([
                todaySummary(),
                sb.from('daily_reflections').select('*').eq('day', day).maybeSingle(),
            ]);
            if (error) throw error;
            const r = row ?? {};
            root.innerHTML = `
        <div class="stats-card">
          <div class="stats-head"><strong>Reflect on ${new Date().toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })}</strong>
            <button type="button" id="r-csv">Download reflections (CSV)</button></div>
          <p class="hint">Today: ${Math.floor(sum.mins / 60)}h ${sum.mins % 60}m focused in ${sum.sessions} session${sum.sessions === 1 ? '' : 's'} · ${sum.done} task${sum.done === 1 ? '' : 's'} done</p>
          <form id="rform" class="focus-form reflect-form">
            ${PROMPTS.map(([k, label]) => `<label class="wide">${label}
              <textarea id="r-${k}" rows="2">${esc(r[k] ?? '')}</textarea></label>`).join('')}
            <div class="focus-btns"><button type="button" id="r-close">Close</button><button class="primary">${row ? 'Update' : 'Save'}</button></div>
          </form>
        </div>`;
            root.querySelector('#r-close').onclick = () => close();
            root.querySelector('#r-csv').onclick = downloadCSV;
            root.querySelector('#rform').onsubmit = async (e) => {
                e.preventDefault();
                const values = Object.fromEntries(PROMPTS.map(([k]) => [k, root.querySelector(`#r-${k}`).value.trim() || null]));
                const { error: err } = await sb.from('daily_reflections')
                    .upsert({ day, ...values, focused_min: sum.mins, tasks_done: sum.done }, { onConflict: 'user_id,day' });
                if (err) return showError(err);
                toast('Reflection saved');
                close();
            };
        } catch (e) { showError(e); }
    }

    async function downloadCSV() {
        const { data, error } = await sb.from('daily_reflections').select('*').order('day');
        if (error) return showError(error);
        const cols = ['day', 'focused_min', 'tasks_done', ...PROMPTS.map(([k]) => k)];
        const q = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
        const csv = [cols.join(','), ...data.map((r) => cols.map((c) => q(r[c])).join(','))].join('\n');
        const a = Object.assign(document.createElement('a'), {
            href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: `reflections-${todayKey()}.csv`,
        });
        a.click(); URL.revokeObjectURL(a.href);
    }

    function close() { open = false; root.innerHTML = ''; document.getElementById('reflectbtn').textContent = 'Reflect'; }

    async function toggle() {
        if (open) { close(); return; }
        open = true;
        document.getElementById('reflectbtn').textContent = 'Close reflection';
        await render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    return { toggle };
}