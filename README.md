# Daily Planner

Personal planner: quick task capture, a daily breakdown, Google Calendar time blocks, and weekly check-ins.
Single-file HTML/JS on GitHub Pages, with Supabase for auth and data.

## Setup
1. Create a Supabase project. In **SQL Editor**, run `supabase/migrations/001_core_tables.sql`.
2. Sign in to the app once (magic link), then run `supabase/seed_courses.sql` with your email filled in.
3. In `index.html`, set `SUPABASE_URL` and `SUPABASE_ANON_KEY` (Project Settings → API).
   The anon key is safe to publish because every table has row-level security.
4. In Supabase **Auth → URL Configuration**, add your GitHub Pages URL as a redirect URL.
5. Enable GitHub Pages: Settings → Pages → Deploy from branch → `main` / root.

run once done testing
delete from public.focus_sessions;
delete from public.tasks;