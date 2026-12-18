-- The end of the day (doc N, build step 9): remember which days were fully completed, so the day-complete
-- animation's web can show one node per completed day, sized by how many tasks it held.
alter table public.daily_plans add column if not exists completed_at timestamptz;
alter table public.daily_plans add column if not exists tasks_done int check (tasks_done >= 0);
