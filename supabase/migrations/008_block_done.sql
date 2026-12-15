-- Today: a time block can be stamped done (the stamp on Today's plan). Run once in the SQL Editor.
-- Until this runs, the app keeps stamps on the device you stamped them on.
alter table public.time_blocks drop constraint if exists time_blocks_state_check;
alter table public.time_blocks add constraint time_blocks_state_check check (state in ('accepted', 'skipped', 'done'));
