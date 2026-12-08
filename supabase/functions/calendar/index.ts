// Edge Function "calendar": the only code that ever sees your Google refresh token.
// Actions (POST JSON, called with the signed-in user's token via supabase.functions.invoke):
//   { action: 'connect', code }               exchange a Google auth code, store the refresh token
//   { action: 'events', timeMin, timeMax }    events on your primary calendar (title, times, all-day, free/busy)
//   { action: 'sync_blocks', blocks: [...] }  create/update/delete planner blocks on the app's own "Planner" calendar
//                                             each block: { key, title, start, end, eventId?, remove? } -> [{ key, eventId }]
//   { action: 'disconnect' }                  revoke at Google and delete the stored token
// Secrets to set in Supabase: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET.
// Deploy with JWT verification OFF; this function checks the user itself.

import { createClient } from 'jsr:@supabase/supabase-js@2';

const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const secretKey = (() => {
    try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default; } catch (_) { return undefined; }
})() ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const admin = createClient(Deno.env.get('SUPABASE_URL'), secretKey, { auth: { persistSession: false } });

const CLIENT_ID = Deno.env.get('GOOGLE_CLIENT_ID');
const CLIENT_SECRET = Deno.env.get('GOOGLE_CLIENT_SECRET');
const GCAL = 'https://www.googleapis.com/calendar/v3';
const TIME_ZONE = 'America/Chicago';

async function googleToken(params) {
    const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, ...params }),
    });
    return { ok: res.ok, body: await res.json() };
}

Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
    if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

    // who is calling?
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: { user }, error: authError } = await admin.auth.getUser(jwt);
    if (authError || !user) return json({ error: 'Not signed in' }, 401);

    let body;
    try { body = await req.json(); } catch (_) { return json({ error: 'Bad JSON' }, 400); }

    if (body.action === 'connect') {
        if (!body.code) return json({ error: 'Missing code' }, 400);
        const { ok, body: tok } = await googleToken({ code: body.code, grant_type: 'authorization_code', redirect_uri: 'postmessage' });
        if (!ok) return json({ error: `Google: ${tok.error_description ?? tok.error}` }, 400);
        if (!tok.refresh_token) {
            const { data: existing } = await admin.from('calendar_connections').select('user_id').eq('user_id', user.id).maybeSingle();
            if (existing) return json({ connected: true });
            return json({ error: 'Google did not return a refresh token. Remove "Planner" at myaccount.google.com/permissions, then connect again.' }, 400);
        }
        const { error } = await admin.from('calendar_connections').upsert({
            user_id: user.id, refresh_token: tok.refresh_token, scopes: tok.scope ?? '', connected_at: new Date().toISOString(),
        });
        if (error) return json({ error: error.message }, 500);
        return json({ connected: true });
    }

    const { data: conn, error: connError } = await admin.from('calendar_connections')
        .select('refresh_token, planner_calendar_id').eq('user_id', user.id).maybeSingle();
    if (connError) return json({ error: connError.message }, 500);

    if (body.action === 'disconnect') {
        if (conn) {
            await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(conn.refresh_token), { method: 'POST' });
            await admin.from('calendar_connections').delete().eq('user_id', user.id);
        }
        return json({ connected: false });
    }

    if (!conn) return json({ connected: false, events: [], results: [] });

    // fresh access token for the remaining actions
    const { ok: tokOk, body: tok } = await googleToken({ refresh_token: conn.refresh_token, grant_type: 'refresh_token' });
    if (!tokOk) {
        if (tok.error === 'invalid_grant') {          // revoked or expired: forget it so the UI offers Connect again
            await admin.from('calendar_connections').delete().eq('user_id', user.id);
            return json({ connected: false, events: [], results: [] });
        }
        return json({ error: `Google: ${tok.error_description ?? tok.error}` }, 502);
    }
    const auth = { Authorization: `Bearer ${tok.access_token}` };
    const insufficient = (status, data) => status === 403 && /insufficient/i.test(JSON.stringify(data?.error ?? ''));

    if (body.action === 'events') {
        const url = new URL(`${GCAL}/calendars/primary/events`);
        url.search = new URLSearchParams({
            timeMin: body.timeMin, timeMax: body.timeMax, singleEvents: 'true', orderBy: 'startTime', maxResults: '50',
            fields: 'items(summary,start,end,transparency,status)',
        }).toString();
        const res = await fetch(url, { headers: auth });
        const data = await res.json();
        if (!res.ok) {
            if (insufficient(res.status, data)) {        // older connection without this scope: ask to reconnect
                await admin.from('calendar_connections').delete().eq('user_id', user.id);
                return json({ connected: false, events: [], reconnect: true });
            }
            return json({ error: `Calendar: ${data.error?.message ?? res.status}` }, 502);
        }
        const events = (data.items ?? []).filter((e) => e.status !== 'cancelled').map((e) => ({
            title: e.summary || '(no title)',
            start: e.start?.dateTime ?? e.start?.date,
            end: e.end?.dateTime ?? e.end?.date,
            allDay: !e.start?.dateTime,
            free: e.transparency === 'transparent',     // events marked "Free" in Google Calendar don't block time
        }));
        return json({ connected: true, events });
    }

    if (body.action === 'sync_blocks') {
        const blocks = Array.isArray(body.blocks) ? body.blocks.slice(0, 50) : [];

        // the app's own calendar: create it once, remember its id
        let calId = conn.planner_calendar_id;
        const ensureCalendar = async (force = false) => {
            if (calId && !force) return calId;
            const res = await fetch(`${GCAL}/calendars`, {
                method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' },
                body: JSON.stringify({ summary: 'Planner', description: 'Time blocks from your Planner app', timeZone: TIME_ZONE }),
            });
            const data = await res.json();
            if (!res.ok) {
                if (insufficient(res.status, data)) throw Object.assign(new Error('reconnect'), { reconnect: true });
                throw new Error(`Calendar: ${data.error?.message ?? res.status}`);
            }
            calId = data.id;
            await admin.from('calendar_connections').update({ planner_calendar_id: calId }).eq('user_id', user.id);
            return calId;
        };

        const eventBody = (b) => JSON.stringify({
            summary: b.title,
            start: { dateTime: b.start, timeZone: TIME_ZONE },
            end: { dateTime: b.end, timeZone: TIME_ZONE },
            reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 5 }] },
        });

        const results = [];
        try {
            await ensureCalendar();
            for (const b of blocks) {
                const send = async () => {
                    const base = `${GCAL}/calendars/${encodeURIComponent(calId)}/events`;
                    if (b.remove) {
                        if (!b.eventId) return { key: b.key, eventId: null };
                        const r = await fetch(`${base}/${encodeURIComponent(b.eventId)}`, { method: 'DELETE', headers: auth });
                        if (!r.ok && r.status !== 404 && r.status !== 410) return { key: b.key, error: `delete ${r.status}`, status: r.status };
                        return { key: b.key, eventId: null };
                    }
                    const r = await fetch(b.eventId ? `${base}/${encodeURIComponent(b.eventId)}` : base, {
                        method: b.eventId ? 'PATCH' : 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: eventBody(b),
                    });
                    const d = await r.json();
                    if (!r.ok) return { key: b.key, error: d.error?.message ?? String(r.status), status: r.status };
                    return { key: b.key, eventId: d.id };
                };
                let out = await send();
                // the event was deleted in Google: create it fresh
                if (out.status === 404 && !b.remove && b.eventId) { b.eventId = undefined; out = await send(); }
                // the whole Planner calendar was deleted in Google: recreate it once and retry
                if (out.status === 404 && !b.remove) { await ensureCalendar(true); out = await send(); }
                delete out.status;
                results.push(out);
            }
        } catch (e) {
            if (e.reconnect) {
                await admin.from('calendar_connections').delete().eq('user_id', user.id);
                return json({ connected: false, reconnect: true, results });
            }
            return json({ error: e.message, results }, 502);
        }
        return json({ connected: true, results });
    }

    return json({ error: 'Unknown action' }, 400);
});