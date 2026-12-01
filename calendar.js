// Google Calendar: connect once, then show today's busy time and how much free time is left.
// Read-only (free/busy scope). Writing time blocks back to Calendar comes later.

const SCOPE = 'https://www.googleapis.com/auth/calendar.freebusy';

let gisLoaded;
function loadGis() {
    gisLoaded ??= new Promise((resolve, reject) => {
        const s = Object.assign(document.createElement('script'), { src: 'https://accounts.google.com/gsi/client', async: true });
        s.onload = resolve; s.onerror = () => reject(new Error('Could not load Google sign-in'));
        document.head.appendChild(s);
    });
    return gisLoaded;
}

// Free minutes between `from` and `to`, given busy intervals [{start, end}] (ISO strings).
export function freeMinutes(busy, from, to) {
    const spans = busy
        .map((b) => [Math.max(Date.parse(b.start), from.getTime()), Math.min(Date.parse(b.end), to.getTime())])
        .filter(([a, b]) => b > a)
        .sort((x, y) => x[0] - y[0]);
    let busyMs = 0, curA = null, curB = null;
    for (const [a, b] of spans) {
        if (curB === null || a > curB) { if (curB !== null) busyMs += curB - curA; curA = a; curB = b; }
        else curB = Math.max(curB, b);
    }
    if (curB !== null) busyMs += curB - curA;
    return Math.max(0, Math.round((to - from - busyMs) / 60000));
}

export function createCalendar({ sb, clientId, showError, toast }) {
    const root = document.getElementById('calendar');
    const t = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

    async function call(body) {
        const { data, error } = await sb.functions.invoke('calendar', { body });
        if (error) {
            // the function answers 4xx with a JSON {error}; surface its message when we can
            let msg = error.message;
            try { msg = (await error.context.json()).error || msg; } catch (e) {}
            throw new Error(msg);
        }
        return data;
    }

    async function connect() {
        try {
            await loadGis();
            const client = window.google.accounts.oauth2.initCodeClient({
                client_id: clientId,
                scope: SCOPE,
                ux_mode: 'popup',
                callback: async (resp) => {
                    if (resp.error) return toast('Google sign-in was cancelled.');
                    try { await call({ action: 'connect', code: resp.code }); toast('Calendar connected'); await refresh(); }
                    catch (e) { showError(e); }
                },
            });
            client.requestCode();
        } catch (e) { showError(e); }
    }

    async function disconnect() {
        try { await call({ action: 'disconnect' }); toast('Calendar disconnected'); await refresh(); }
        catch (e) { showError(e); }
    }

    async function refresh() {
        const now = new Date();
        const bed = new Date(now); bed.setHours(23, 0, 0, 0);        // TODO: use settings.sleep_start once the audit sets it
        if (bed <= now) bed.setDate(bed.getDate() + 1);
        try {
            const res = await call({ action: 'busy', timeMin: now.toISOString(), timeMax: bed.toISOString() });
            if (!res.connected) {
                root.innerHTML = `<div class="cal-strip"><span class="hint">Google Calendar not connected.</span>
          <button type="button" id="c-connect">Connect Calendar</button></div>`;
                root.querySelector('#c-connect').onclick = connect;
                return;
            }
            const free = freeMinutes(res.busy, now, bed);
            const busyList = res.busy.length
                ? res.busy.map((b) => `${t(b.start)}–${t(b.end)}`).join(', ')
                : 'nothing scheduled';
            root.innerHTML = `<div class="cal-strip">
          <span><strong>${Math.floor(free / 60)}h ${free % 60}m free</strong> before ${t(bed.toISOString())}</span>
          <span class="hint">Busy: ${busyList}</span>
          <button type="button" id="c-disconnect" class="linkish">disconnect</button></div>`;
            root.querySelector('#c-disconnect').onclick = disconnect;
        } catch (e) {
            root.innerHTML = `<div class="cal-strip"><span class="hint">Calendar unavailable: ${String(e.message).replace(/[<>&]/g, '')}</span></div>`;
        }
    }

    return { refresh };
}