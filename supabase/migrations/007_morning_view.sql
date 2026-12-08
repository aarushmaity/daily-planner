-- Morning view: settings for the scheduler, snoozing, must-dos, accepted time blocks,
-- and the id of the app-created "Planner" Google calendar.

-- settings: reuse work_start (weekday start), work_end (cutoff), max_continuous_min, break_min,
-- daily_buffer_min from 001; add a weekend start and the pause-check threshold.
alter table public.settings add column if not exists weekend_start time;
alter table public.settings add column if not exists pause_check_min int check (pause_check_min > 0);

-- "not today": hide a task from today's plan without changing its due date
alter table public.tasks add column if not exists snoozed_until date;

-- up to 3 must-dos picked each morning
create table public.daily_plans (
                                    user_id      uuid not null default auth.uid() references auth.users on delete cascade,
                                    day          date not null,
                                    must_do_ids  uuid[] not null default '{}',
                                    created_at   timestamptz not null default now(),
                                    primary key (user_id, day)
);

-- blocks you accepted (or skipped) for a day; accepted ones are mirrored to the Planner calendar
create table public.time_blocks (
                                    id              uuid primary key default gen_random_uuid(),
                                    user_id         uuid not null default auth.uid() references auth.users on delete cascade,
                                    task_id         uuid references public.tasks on delete cascade,
                                    day             date not null,
                                    starts_at       timestamptz not null,
                                    ends_at         timestamptz not null,
                                    state           text not null default 'accepted' check (state in ('accepted', 'skipped')),
                                    google_event_id text,
                                    created_at      timestamptz not null default now(),
                                    check (ends_at > starts_at)
);
create index time_blocks_user_day_idx on public.time_blocks (user_id, day);

alter table public.daily_plans enable row level security;
alter table public.time_blocks enable row level security;
create policy "own daily plans" on public.daily_plans
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own time blocks" on public.time_blocks
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.daily_plans, public.time_blocks to authenticated;

-- the Planner calendar the Edge Function creates on first sync
alter table public.calendar_connections add column if not exists planner_calendar_id text;