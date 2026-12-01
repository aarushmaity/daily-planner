-- Run in the SQL Editor AFTER signing in to the app once.
-- Replace the email below with the one you signed in with.
with me as (select id from auth.users where email = 'YOUR_EMAIL@gmail.com')
insert into public.courses (user_id, name, aliases, area)
select me.id, c.name, c.aliases, c.area
from me, (values
  ('Data Structures',      array['ds','csc'],       'school'),
  ('Calc 3',               array['calc','calc3'],   'school'),
  ('AP Chem',              array['chem','apchem'],  'school'),
  ('Financial Management', array['fin','finmgmt'],  'school'),
  ('Fellowship',           array['vf','fellowship'],'fellowship'),
  ('College apps',         array['apps','essay'],   'apps'),
  ('Planner build',        array['planner'],        'projects')
) as c(name, aliases, area)
on conflict (user_id, name) do nothing;
