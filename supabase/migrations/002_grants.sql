-- New Supabase projects don't auto-grant table access to API roles.
-- RLS policies in 001 still limit each user to their own rows.
grant usage on schema public to authenticated;
grant select, insert, update, delete
  on public.settings, public.courses, public.tasks, public.focus_sessions
  to authenticated;
