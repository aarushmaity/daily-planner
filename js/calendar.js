// Google Calendar: connect once, then show today's events and how much free time is left.
// Scopes: read events on your calendars (titles included), and manage only calendars this app creates
// (used later to write planner time blocks to a separate "Planner" calendar; your own events stay read-only).

const SCOPE = [
    'https://www.googleapis.com/auth/calendar.events.readonly',
    'https://www.googleapis.com/auth/calendar.app.created',
].join(' ');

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

export function createCalendar({ sb, clientId, esc, showError, toast }) {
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

    // today's events from midnight to midnight, for the morning view (null when not connected)
    async function fetchToday() {
        const start = new Date(); start.setHours(0, 0, 0, 0);
        const end = new Date(start); end.setDate(end.getDate() + 1);
        const res = await call({ action: 'events', timeMin: start.toISOString(), timeMax: end.toISOString() });
        return res.connected ? res.events : null;
    }

    // create/update/delete blocks on the app's own "Planner" calendar; returns [{key, eventId, error?}] or null if not connected
    async function syncBlocks(blocks) {
        if (!blocks.length) return [];
        const res = await call({ action: 'sync_blocks', blocks });
        return res.connected ? res.results : null;
    }

    async function refresh() {
        const now = new Date();
        const bed = new Date(now); bed.setHours(23, 0, 0, 0);
        if (bed <= now) bed.setDate(bed.getDate() + 1);
        try {
            const res = await call({ action: 'events', timeMin: now.toISOString(), timeMax: bed.toISOString() });
            if (!res.connected) {
                root.innerHTML = `<div class="cal-strip"><span class="hint">${res.reconnect
                    ? 'Calendar needs to be reconnected for event titles.' : 'Google Calendar not connected.'}</span>
          <button type="button" id="c-connect">Connect Calendar</button></div>`;
                root.querySelector('#c-connect').onclick = connect;
                return;
            }
            const timed = res.events.filter((e) => !e.allDay);
            const allDay = res.events.filter((e) => e.allDay);
            const blocking = timed.filter((e) => !e.free);
            const free = freeMinutes(blocking, now, bed);
            const items = [
                ...allDay.map((e) => `<li><span class="cal-time">All day</span> ${esc(e.title)}</li>`),
                ...timed.map((e) => `<li${e.free ? ' class="cal-free"' : ''}><span class="cal-time">${t(e.start)}–${t(e.end)}</span> ${esc(e.title)}</li>`),
            ];
            root.innerHTML = `<div class="cal-strip">
          <span><strong>${Math.floor(free / 60)}h ${free % 60}m free</strong> before ${t(bed.toISOString())}</span>
          <button type="button" id="c-disconnect" class="linkish">disconnect</button>
          ${items.length ? `<ul class="cal-list">${items.join('')}</ul>` : '<span class="hint">Nothing else on your calendar today.</span>'}
        </div>`;
            root.querySelector('#c-disconnect').onclick = disconnect;
        } catch (e) {
            root.innerHTML = `<div class="cal-strip"><span class="hint">Calendar unavailable: ${esc(e.message)}</span></div>`;
        }
    }

    return { refresh, fetchToday, syncBlocks };
}