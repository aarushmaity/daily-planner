-- Rest and busy days (doc U). A rest day gets nothing planned; a busy day only fills the minutes you set.
-- day_modes holds single days; weekly_modes holds repeating ones (e.g. every Sunday). A day's own row wins,
-- and a 'normal' row un-rests one repeating day.
create table if not exists public.day_modes (
    user_id  uuid not null default auth.uid() references auth.users on delete cascade,
    day      date not null,
    kind     text not null check (kind in ('normal', 'rest', 'busy')),
    minutes  int check (minutes is null or minutes between 0 and 1440),
    primary key (user_id, day)
);
create table if not exists public.weekly_modes (
    user_id  uuid not null default auth.uid() references auth.users on delete cascade,
    weekday  int not null check (weekday between 0 and 6),
    kind     text not null check (kind in ('rest', 'busy')),
    minutes  int check (minutes is null or minutes between 0 and 1440),
    primary key (user_id, weekday)
);
alter table public.day_modes enable row level security;
alter table public.weekly_modes enable row level security;
create policy "own day modes" on public.day_modes
    for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own weekly modes" on public.weekly_modes
    for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.day_modes, public.weekly_modes to authenticated;
