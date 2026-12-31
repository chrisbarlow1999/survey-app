-- CMS billing: remove the DUMMY TEST DATA again. TEST DATABASE ONLY.
--
-- Undoes scripts/private/cms-billing-dummy-data.sql and
-- scripts/private/cms-billing-dummy-projects.sql (kept out of git). Removes only what starts with
-- TEST: the TEST Client and its billed sites (with their dated changes,
-- project links, bill lines and adjustments), TEST rate cards, TEST sectors,
-- and any bill left with no lines. Real sectors and billing jobs are left in
-- place; their switches and defaults are put back to off / none.
--
-- Locked months are normally impossible to delete (migration 075), so this
-- switches those guards off for the length of the clean-up and back on at the
-- end. That's why it must never be run on the live database: it refuses to if
-- any locked month has a line that isn't TEST data.

begin;

do $$
begin
  if exists (
    select 1 from billing_run_lines l
    join billing_runs r on r.id = l.run_id
    where r.status = 'locked' and l.site_name not like 'TEST %'
  ) then
    raise exception 'A locked month here has real (non-TEST) lines. This looks like the live database: stopping.';
  end if;
  -- It also switches billing off for every sector, which would undo finance's
  -- real setup.
  if exists (select 1 from projects where title not like 'TEST %') then
    raise exception 'This database has real projects. This clean-up is for a separate test database only: stopping.';
  end if;
end $$;

alter table billing_runs disable trigger guard_billing_run;
alter table billing_run_lines disable trigger guard_billing_run_lines;
alter table billing_run_checks disable trigger guard_billing_run_checks;
alter table billing_adjustments disable trigger guard_billing_adjustment;

create temp table test_sites on commit drop as
  select b.id from billing_sites b
  where b.site_name like 'TEST %'
     or b.client_id in (select id from clients where name like 'TEST %');

delete from billing_run_lines where billing_site_id in (select id from test_sites);
delete from billing_run_checks where billing_site_id in (select id from test_sites);
delete from billing_adjustments where billing_site_id in (select id from test_sites);
delete from billing_sites where id in (select id from test_sites);  -- dated changes and links go with them

-- The test projects (cms-billing-dummy-projects.sql): titled "TEST TP-…".
-- Their billing results, sites, notes and activity go with them.
delete from projects where title like 'TEST TP-%';

-- Bills with nothing left on them.
delete from billing_runs r where not exists (select 1 from billing_run_lines l where l.run_id = r.id);

-- TEST rate cards: off any real sector's defaults first, then their prices, then the cards.
update billing_sector_settings set default_rate_card_id = null
where default_rate_card_id in (select id from rate_cards where name like 'TEST %');
delete from rate_card_versions where rate_card_id in (select id from rate_cards where name like 'TEST %');
delete from rate_cards where name like 'TEST %';

-- Real sectors: billing back off, no defaults. TEST sectors and the TEST client go.
update billing_sector_settings set enabled = false, default_job_id = null, default_rate_card_id = null, updated_at = now();
delete from client_sectors where name like 'TEST %'
   or client_id in (select id from clients where name like 'TEST %');
delete from clients c where c.name like 'TEST %'
  and not exists (select 1 from projects p where p.client_id = c.id);

alter table billing_runs enable trigger guard_billing_run;
alter table billing_run_lines enable trigger guard_billing_run_lines;
alter table billing_run_checks enable trigger guard_billing_run_checks;
alter table billing_adjustments enable trigger guard_billing_adjustment;

commit;

-- Should all be 0. (The billing history keeps its record of the test, by design.)
select
  (select count(*) from billing_sites where site_name like 'TEST %') as test_sites,
  (select count(*) from projects where title like 'TEST TP-%') as test_projects,
  (select count(*) from rate_cards where name like 'TEST %') as test_rate_cards,
  (select count(*) from clients where name like 'TEST %') as test_clients,
  (select count(*) from billing_sector_settings where enabled) as sectors_still_switched_on;
