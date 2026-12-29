/*
  Delete the Starbucks / TUI demo projects made by
  scripts/demo-projects-starbucks-tui.sql.

  Run in the Supabase SQL Editor. Matches only the references that script
  used (DEMO-SBX-001 to 005 and DEMO-TUI-001 to 005), so no real project can
  be caught by it.

  STEP 1 (optional): select and run just the preview query below to see what
  will go.
  STEP 2: run the whole file (or just the do $$ block).

  Goes with each project (cascades): its sites, tasks, notes, activity,
  content pieces.
  Kept, but unlinked from the project:
    - surveys, installs and site visits someone linked to a demo project
      (unlinked here first, because those links would otherwise stop the
      delete);
    - schedule jobs, cost sheets and content jobs linked to one (the
      database unlinks these itself).
  Not touched: the Starbucks and TUI clients, and the sectors the demo
  script added (High Street, Drive Thru, Retail Stores, Airport), since real
  projects may use them.
*/

-- Preview -------------------------------------------------------------------
select p.reference, p.title, c.name as client, p.status,
  (select count(*) from surveys s where s.project_id = p.id) as linked_surveys,
  (select count(*) from installations i where i.project_id = p.id) as linked_installs,
  (select count(*) from visits v where v.project_id = p.id) as linked_visits
from projects p
left join clients c on c.id = p.client_id
where p.reference ~ '^DEMO-(SBX|TUI)-[0-9]{3}$'
order by p.reference;

-- Delete --------------------------------------------------------------------
do $$
declare
  v_ids uuid[];
  v_surveys int;
  v_installs int;
  v_visits int;
  v_deleted int;
begin
  select array_agg(id) into v_ids
  from projects
  where reference ~ '^DEMO-(SBX|TUI)-[0-9]{3}$';

  if v_ids is null then
    raise notice 'No Starbucks/TUI demo projects found; nothing to delete.';
    return;
  end if;

  update surveys set project_id = null where project_id = any(v_ids);
  get diagnostics v_surveys = row_count;
  update installations set project_id = null where project_id = any(v_ids);
  get diagnostics v_installs = row_count;
  update visits set project_id = null where project_id = any(v_ids);
  get diagnostics v_visits = row_count;

  delete from projects where id = any(v_ids);
  get diagnostics v_deleted = row_count;

  raise notice 'Deleted % demo projects. Unlinked % surveys, % installs, % site visits.',
    v_deleted, v_surveys, v_installs, v_visits;
end $$;
