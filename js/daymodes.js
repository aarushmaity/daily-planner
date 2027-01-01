// Rest and busy days (doc U): loads and saves the day settings, and answers "what kind of day is this?".
// Until migration 010 has been run, settings are kept on this device instead.
import { dayMode } from './scheduler.js';

const LOCAL = 'planner.dayModes';

export function createDayModes({ sb, showError }) {
    let modes = { days: {}, weekly: {} };
    let local = false;          // true when the tables aren't there yet
    const listeners = new Set();
    const changed = () => listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });
    const saveLocal = () => { try { localStorage.setItem(LOCAL, JSON.stringify(modes)); } catch { /* ignore */ } };
    const missingTable = (error) => error && (error.code === '42P01' || /day_modes|weekly_modes|relation .* does not exist/i.test(error.message || ''));

    async function load() {
        const [d, w] = await Promise.all([
            sb.from('day_modes').select('day, kind, minutes'),
            sb.from('weekly_modes').select('weekday, kind, minutes'),
        ]);
        if (missingTable(d.error) || missingTable(w.error)) {
            local = true;
            try { modes = JSON.parse(localStorage.getItem(LOCAL) || 'null') || { days: {}, weekly: {} }; } catch { /* ignore */ }
        } else {
            if (d.error) showError(d.error);
            if (w.error) showError(w.error);
            modes = { days: {}, weekly: {} };
            for (const r of d.data || []) modes.days[r.day] = { kind: r.kind, minutes: r.minutes };
            for (const r of w.data || []) modes.weekly[r.weekday] = { kind: r.kind, minutes: r.minutes };
            await moveLocal();
        }
        changed();
        return modes;
    }

    // days marked before migration 010 was run were kept on this device: copy them into the account once.
    // Whatever the account already has for a day wins.
    async function moveLocal() {
        let old = null;
        try { old = JSON.parse(localStorage.getItem(LOCAL) || 'null'); } catch { /* ignore */ }
        if (!old) return;
        const days = Object.entries(old.days || {}).filter(([day]) => !modes.days[day]).map(([day, m]) => ({ day, kind: m.kind, minutes: m.minutes ?? null }));
        const weekly = Object.entries(old.weekly || {}).filter(([wd]) => !modes.weekly[wd]).map(([wd, m]) => ({ weekday: +wd, kind: m.kind, minutes: m.minutes ?? null }));
        const res = await Promise.all([
            days.length ? sb.from('day_modes').upsert(days, { onConflict: 'user_id,day' }) : { error: null },
            weekly.length ? sb.from('weekly_modes').upsert(weekly, { onConflict: 'user_id,weekday' }) : { error: null },
        ]);
        const err = res.find((r) => r.error);
        if (err) return showError(err.error);
        days.forEach((r) => { modes.days[r.day] = { kind: r.kind, minutes: r.minutes }; });
        weekly.forEach((r) => { modes.weekly[r.weekday] = { kind: r.kind, minutes: r.minutes }; });
        try { localStorage.removeItem(LOCAL); } catch { /* ignore */ }
    }

    // set one day: kind 'normal' | 'rest' | 'busy'. A 'normal' row is only kept when it overrides a weekly rule.
    async function setDay(day, kind, minutes = null) {
        const wd = new Date(`${day}T12:00`).getDay();
        const keepRow = kind !== 'normal' || modes.weekly[wd];
        if (keepRow) modes.days[day] = { kind, minutes: kind === 'busy' ? minutes : null };
        else delete modes.days[day];
        changed();
        if (local) return saveLocal();
        const { error } = keepRow
            ? await sb.from('day_modes').upsert({ day, kind, minutes: kind === 'busy' ? minutes : null }, { onConflict: 'user_id,day' })
            : await sb.from('day_modes').delete().eq('day', day);
        if (error) showError(error);
    }

    // repeat every week on this weekday, or stop repeating (kind null)
    async function setWeekly(weekday, kind, minutes = null) {
        if (kind) modes.weekly[weekday] = { kind, minutes: kind === 'busy' ? minutes : null };
        else delete modes.weekly[weekday];
        changed();
        if (local) return saveLocal();
        const { error } = kind
            ? await sb.from('weekly_modes').upsert({ weekday, kind, minutes: kind === 'busy' ? minutes : null }, { onConflict: 'user_id,weekday' })
            : await sb.from('weekly_modes').delete().eq('weekday', weekday);
        if (error) showError(error);
    }

    return {
        load, setDay, setWeekly,
        get: (day) => dayMode(day, modes),
        all: () => modes,
        weekly: (weekday) => modes.weekly[weekday] || null,
        onChange: (fn) => listeners.add(fn),
    };
}

// a short label: "rest day" / "busy · 1h 30m"
export function modeLabel(m) {
    if (!m || m.kind === 'normal') return '';
    if (m.kind === 'rest') return 'rest day';
    const h = Math.floor((m.minutes || 0) / 60), mm = (m.minutes || 0) % 60;
    return `busy · ${h ? `${h}h` : ''}${h && mm ? ' ' : ''}${mm || !h ? `${mm}m` : ''}`;
}
