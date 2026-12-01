-- Add a 'service' area for volunteering/leadership roles (e.g., SEWA).
alter table public.courses drop constraint courses_area_check;
alter table public.courses add constraint courses_area_check
  check (area in ('school','fellowship','apps','projects','personal','service'));
