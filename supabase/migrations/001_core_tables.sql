-- Core planner tables: settings, courses, tasks, focus_sessions.
-- Every table is owned by one user and locked down with RLS.

-- ---------- settings (one row per user; values tuned after the time audit) ----------
create table public.settings (
  user_id               uuid primary key default auth.uid() references auth.users on delete cascade,
  timezone              text not null default 'America/Chicago',
  sleep_start           time,
  sleep_end             time,
  work_start            time,
  work_end              time,
  max_continuous_min    int  check (max_continuous_min > 0),
  break_min             int  check (break_min >= 0),
  daily_buffer_min      int  check (daily_buffer_min >= 0),
  after_school_prompt_at time,
  updated_at            timestamptz not null default now()
);

-- ---------- courses (classes plus non-class areas so #tags work for everything) ----------
create table public.courses (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  name       text not null,
  aliases    text[] not null default '{}',          -- quick-add tags, e.g. {calc, calc3}
  area       text not null default 'school'
             check (area in ('school','fellowship','apps','projects','personal')),
  meets      jsonb not null default '[]',           -- weekly timetable, e.g. [{"day":1,"start":"08:00","end":"08:50"}]
  active     boolean not null default true,         -- set false when the semester ends
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

-- ---------- tasks (due_at is the deadline only, never a scheduled time) ----------
create table public.tasks (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users on delete cascade,
  title            text not null,
  course_id        uuid references public.courses on delete set null,
  due_at           timestamptz,
  type             text not null default 'hw'
                   check (type in ('hw','lab','reading','test','project','research','application','personal','admin')),
  importance       text not null default 'should'
                   check (importance in ('must','should','could')),   -- urgency is computed from due_at, never stored
  earliest_start   timestamptz,
  estimate_min     int check (estimate_min > 0),
  estimate_source  text not null default 'default'
                   check (estimate_source in ('default','history','manual')),
  remaining_min    int check (remaining_min >= 0),
  units            int check (units > 0),                             -- problems / pages / sections
  splittable       boolean not null default true,
  min_chunk_min    int check (min_chunk_min > 0),
  max_chunk_min    int check (max_chunk_min > 0),
  parent_id        uuid references public.tasks on delete cascade,
  status           text not null default 'inbox'
                   check (status in ('inbox','ready','scheduled','done','paused','dropped')),
  if_then          text,
  source           text not null default 'manual' check (source in ('manual','ics','voice')),
  source_uid       text,
  raw_input        text,
  parse_confidence real check (parse_confidence between 0 and 1),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  completed_at     timestamptz,
  unique (user_id, source_uid)
);
create index tasks_open_idx on public.tasks (user_id, status, due_at);

-- ---------- focus_sessions (the only source of actual minutes) ----------
create table public.focus_sessions (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null default auth.uid() references auth.users on delete cascade,
  task_id             uuid references public.tasks on delete set null,
  course_id           uuid references public.courses on delete set null,  -- kept even if the task is deleted
  task_type           text,                                               -- snapshot for estimate calibration
  gut_estimate_min    int check (gut_estimate_min > 0),                   -- asked BEFORE showing a prediction
  understanding_before smallint check (understanding_before between 1 and 5),
  units_planned       int check (units_planned >= 0),
  units_done          int check (units_done >= 0),
  mode                text not null default 'flex' check (mode in ('25/5','50/10','flex')),
  started_at          timestamptz not null default now(),
  ended_at            timestamptz,
  paused_seconds      int not null default 0 check (paused_seconds >= 0),
  outcome             text check (outcome in ('done','partial')),
  worth_it            text check (worth_it in ('needed','partly','not_needed')),
  actual_min          numeric generated always as (
                        case when ended_at is null then null
                        else round(((extract(epoch from (ended_at - started_at)) - paused_seconds) / 60.0)::numeric, 1)
                        end) stored,
  created_at          timestamptz not null default now(),
  check (ended_at is null or ended_at >= started_at)
);
create index focus_sessions_user_idx on public.focus_sessions (user_id, started_at desc);

-- ---------- updated_at trigger ----------
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger tasks_touch    before update on public.tasks    for each row execute function public.touch_updated_at();
create trigger settings_touch before update on public.settings for each row execute function public.touch_updated_at();

-- ---------- row-level security: each user sees only their own rows ----------
alter table public.settings       enable row level security;
alter table public.courses        enable row level security;
alter table public.tasks          enable row level security;
alter table public.focus_sessions enable row level security;

create policy "own settings" on public.settings
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own courses" on public.courses
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own tasks" on public.tasks
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own focus sessions" on public.focus_sessions
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
