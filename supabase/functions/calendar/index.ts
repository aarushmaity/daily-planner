// Edge Function "calendar": the only code that ever sees your Google refresh token.
// Actions (POST JSON, called with the signed-in user's token via supabase.functions.invoke):
//   { action: 'connect', code }               exchange a Google auth code, store the refresh token
//   { action: 'busy', timeMin, timeMax }      free/busy for your primary calendar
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
        .select('refresh_token').eq('user_id', user.id).maybeSingle();
    if (connError) return json({ error: connError.message }, 500);

    if (body.action === 'disconnect') {
        if (conn) {
            await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(conn.refresh_token), { method: 'POST' });
            await admin.from('calendar_connections').delete().eq('user_id', user.id);
        }
        return json({ connected: false });
    }

    if (body.action === 'busy') {
        if (!conn) return json({ connected: false, busy: [] });
        const { ok, body: tok } = await googleToken({ refresh_token: conn.refresh_token, grant_type: 'refresh_token' });
        if (!ok) {
            if (tok.error === 'invalid_grant') {          // revoked or expired: forget it so the UI offers Connect again
                await admin.from('calendar_connections').delete().eq('user_id', user.id);
                return json({ connected: false, busy: [] });
            }
            return json({ error: `Google: ${tok.error_description ?? tok.error}` }, 502);
        }
        const res = await fetch('https://www.googleapis.com/calendar/v3/freeBusy', {
            method: 'POST',
            headers: { Authorization: `Bearer ${tok.access_token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ timeMin: body.timeMin, timeMax: body.timeMax, items: [{ id: 'primary' }] }),
        });
        const fb = await res.json();
        if (!res.ok) return json({ error: `Calendar: ${fb.error?.message ?? res.status}` }, 502);
        return json({ connected: true, busy: fb.calendars?.primary?.busy ?? [] });
    }

    return json({ error: 'Unknown action' }, 400);
});