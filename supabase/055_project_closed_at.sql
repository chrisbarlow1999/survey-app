-- Run this once in Supabase → SQL Editor, after 054.
--
-- When a project was closed. The board shows Complete and Cancelled projects
-- from the last 30 days only, so its last two columns hold recent wins rather
-- than every job ever finished; older ones are a click away under Projects →
-- List with the "Closed" filter. That needs to know when each one closed,
-- which neither the status nor last_activity_at says (a note added to a
-- finished job bumps the latter).
--
-- Set by trigger, so it holds however the status changes: board drag, the
-- project page, the table's bulk bar, or by hand.

alter table projects add column if not exists closed_at timestamptz;

create or replace function public.set_project_closed_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status in ('complete', 'cancelled') then
    -- Moving between the two closed states keeps the original date.
    if tg_op = 'INSERT' or old.status is null or old.status not in ('complete', 'cancelled') then
      new.closed_at := coalesce(new.closed_at, now());
      if tg_op = 'UPDATE' then new.closed_at := now(); end if;
    end if;
  else
    -- Reopened: it's live work again.
    new.closed_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists set_project_closed_at on projects;
create trigger set_project_closed_at
  before insert or update of status on projects
  for each row execute function public.set_project_closed_at();

-- Existing closed projects: the last time someone logged a status change,
-- or failing that, the last activity on the project.
update projects p
set closed_at = coalesce(
  (select max(a.created_at) from project_activity a
   where a.project_id = p.id and a.action = 'Status changed'),
  p.last_activity_at,
  p.created_at
)
where p.status in ('complete', 'cancelled') and p.closed_at is null;

create index if not exists projects_closed_at_idx on projects (closed_at);
