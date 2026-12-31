-- CMS billing: remove the DUMMY TEST DATA again.
--
-- Undoes scripts/private/cms-billing-dummy-data.sql and
-- scripts/private/cms-billing-dummy-projects.sql (kept out of git). Removes
-- only what they made, all named TEST:
--   the test projects ("TEST TP-…"), the TEST Client's billed sites (with
--   their dated changes, project links, bill lines and adjustments), TEST
--   billing jobs, TEST rate cards, TEST sectors and the TEST Client itself,
--   and any bill left with no lines.
-- Real clients, sectors, projects and billing setup are not touched.
--
-- Locked months are normally impossible to delete (migration 075), so this
-- switches those guards off for the length of the clean-up and back on at the
-- end (if anything fails, the whole clean-up is undone, switches included).
-- It refuses to run if a locked month has a line that isn't TEST data.
--
-- The automatic-setup go-live date the dummy data set is cleared too, unless
-- real billing setup has started (then it's left for finance).

begin;

do $$
begin
  if exists (
    select 1 from billing_run_lines l
    join billing_runs r on r.id = l.run_id
    where r.status = 'locked' and l.site_name not like 'TEST %'
  ) then
    raise exception 'A locked month here has real (non-TEST) lines. Leaving everything as it is: stopping.';
  end if;
end $$;

alter table billing_runs disable trigger guard_billing_run;
alter table billing_run_lines disable trigger guard_billing_run_lines;
alter table billing_run_checks disable trigger guard_billing_run_checks;
alter table billing_adjustments disable trigger guard_billing_adjustment;

create temp table test_sites on commit drop as
  select b.id from billing_sites b
  where b.client_id in (select id from clients where name = 'TEST Client');

delete from billing_run_lines where billing_site_id in (select id from test_sites);
delete from billing_run_checks where billing_site_id in (select id from test_sites);
delete from billing_adjustments where billing_site_id in (select id from test_sites);
delete from billing_sites where id in (select id from test_sites);  -- dated changes and links go with them

-- The test projects: titled "TEST TP-…", under TEST Client. Their billing
-- results, sites, notes and activity go with them.
delete from projects
where title like 'TEST TP-%' and client_id in (select id from clients where name = 'TEST Client');

-- Bills with nothing left on them.
delete from billing_runs r where not exists (select 1 from billing_run_lines l where l.run_id = r.id);

-- TEST rate cards and billing jobs: off any sector's defaults first.
update billing_sector_settings set default_rate_card_id = null
where default_rate_card_id in (select id from rate_cards where name like 'TEST %');
update billing_sector_settings set default_job_id = null
where default_job_id in (select id from billing_jobs where name like 'TEST %');
delete from rate_card_versions where rate_card_id in (select id from rate_cards where name like 'TEST %');
delete from rate_cards where name like 'TEST %';
delete from billing_jobs where name like 'TEST %';

-- TEST Client's sectors (their billing switches go with them), then the client.
delete from client_sectors where client_id in (select id from clients where name = 'TEST Client');
delete from clients c where c.name = 'TEST Client'
  and not exists (select 1 from projects p where p.client_id = c.id);

-- The go-live date, if nothing real depends on it.
update billing_settings set auto_go_live = null, updated_at = now()
where id
  and not exists (select 1 from billing_sites)
  and not exists (select 1 from billing_jobs)
  and not exists (select 1 from rate_cards);

alter table billing_runs enable trigger guard_billing_run;
alter table billing_run_lines enable trigger guard_billing_run_lines;
alter table billing_run_checks enable trigger guard_billing_run_checks;
alter table billing_adjustments enable trigger guard_billing_adjustment;

commit;

-- Should all be 0. (The billing history keeps its record of the test, by design.)
select
  (select count(*) from billing_sites b join clients c on c.id = b.client_id where c.name = 'TEST Client') as test_sites,
  (select count(*) from projects where title like 'TEST TP-%') as test_projects,
  (select count(*) from billing_jobs where name like 'TEST %') as test_jobs,
  (select count(*) from rate_cards where name like 'TEST %') as test_rate_cards,
  (select count(*) from clients where name = 'TEST Client') as test_client;
