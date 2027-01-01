-- Goals, weekly objectives and the Sunday check-in (doc Q).
-- A goal belongs to one subject (course) and is measured by milestones or by linked tasks done.
-- At most 2 active goals per subject; the app enforces that. Ending a goal archives it, never deletes it.
create table if not exists public.goals (
    id          uuid primary key default gen_random_uuid(),
    user_id     uuid not null default auth.uid() references auth.users on delete cascade,
    course_id   uuid references public.courses on delete set null,
    title       text not null,
    measure     text not null default 'milestones' check (measure in ('milestones', 'tasks')),
    started_on  date not null default current_date,
    ends_on     date,
    archived_at timestamptz,
    created_at  timestamptz not null default now()
);
create table if not exists public.goal_milestones (
    id        uuid primary key default gen_random_uuid(),
    user_id   uuid not null default auth.uid() references auth.users on delete cascade,
    goal_id   uuid not null references public.goals on delete cascade,
    title     text not null,
    position  int not null default 0,
    done_at   timestamptz
);
-- 1–3 per week, set in the check-in. done stays null until ticked (Today, Reflect, or next Sunday).
create table if not exists public.weekly_objectives (
    id          uuid primary key default gen_random_uuid(),
    user_id     uuid not null default auth.uid() references auth.users on delete cascade,
    week_start  date not null,
    title       text not null,
    goal_id     uuid references public.goals on delete set null,
    done        boolean,
    position    int not null default 0
);
create table if not exists public.weekly_reviews (
    user_id     uuid not null default auth.uid() references auth.users on delete cascade,
    week_start  date not null,
    if_then     text,
    notes       text,
    finished_at timestamptz,
    primary key (user_id, week_start)
);
alter table public.tasks add column if not exists goal_id uuid references public.goals on delete set null;
alter table public.daily_reflections add column if not exists plan_kept boolean;

alter table public.goals enable row level security;
alter table public.goal_milestones enable row level security;
alter table public.weekly_objectives enable row level security;
alter table public.weekly_reviews enable row level security;
drop policy if exists "own goals" on public.goals;
create policy "own goals" on public.goals
    for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "own goal milestones" on public.goal_milestones;
create policy "own goal milestones" on public.goal_milestones
    for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "own weekly objectives" on public.weekly_objectives;
create policy "own weekly objectives" on public.weekly_objectives
    for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "own weekly reviews" on public.weekly_reviews;
create policy "own weekly reviews" on public.weekly_reviews
    for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.goals, public.goal_milestones, public.weekly_objectives, public.weekly_reviews to authenticated;
