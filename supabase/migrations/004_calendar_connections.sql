-- Stores the Google refresh token for the Calendar connection.
-- Only the "calendar" Edge Function (secret key) can read or write it:
-- RLS is on with NO policies, and signed-in/anon users get no grants.
create table public.calendar_connections (
                                             user_id       uuid primary key references auth.users on delete cascade,
                                             refresh_token text not null,
                                             scopes        text not null default '',
                                             connected_at  timestamptz not null default now()
);

alter table public.calendar_connections enable row level security;
revoke all on public.calendar_connections from anon, authenticated;
grant all on public.calendar_connections to service_role;