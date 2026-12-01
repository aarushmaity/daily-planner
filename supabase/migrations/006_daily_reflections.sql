-- One end-of-day reflection per user per day.
create table public.daily_reflections (
    user_id        uuid not null default auth.uid() references auth.users on delete cascade,
    day            date not null,
    went_well      text,
    got_in_way     text,
    tomorrow_first text,
    focused_min    int,           -- snapshot of the day's focused minutes when saved
    tasks_done     int,           -- snapshot of tasks completed that day when saved
    created_at     timestamptz not null default now(),
    updated_at     timestamptz not null default now(),
    primary key (user_id, day)
);

create trigger daily_reflections_touch before update on public.daily_reflections
    for each row execute function public.touch_updated_at();

alter table public.daily_reflections enable row level security;
create policy "own reflections" on public.daily_reflections
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.daily_reflections to authenticated;