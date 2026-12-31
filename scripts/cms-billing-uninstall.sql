-- CMS billing: take migrations 078, 077, 076 and 075 back out, putting the database
-- back as it was before them. For use only if something has gone wrong and
-- you want the billing work gone. There's no backup on the free plan, so this
-- is the undo.
--
-- Run in Supabase → SQL Editor. All or nothing: if any part fails, nothing
-- changes.
--
-- It refuses to run while the billing area holds anything (sites, jobs, rate
-- cards or bills), so it can never throw away billing data by accident:
--   dummy data → run scripts/cms-billing-dummy-cleanup.sql first;
--   real data  → it stops, and that needs a deliberate decision first.
-- It also refuses while anyone has the Finance role: give them another role first.
--
-- What it removes:
--   078: importing sites.
--   077: saving and locking monthly bills.
--   076: the completion checks, the automatic billing setup, the results
--        table, and the two project fields (CMS fee, CMS change: what was
--        chosen on each project is lost).
--   075: every billing table (including its change history), the billing
--        permission rules, the Finance role.
-- Nothing else is touched: projects, sites, clients, sectors and users stay
-- as they are.
--
-- Afterwards, the app must be on code without the billing work (main), or
-- its billing pages will show errors.

begin;

do $$
begin
  if exists (select 1 from billing_sites) or exists (select 1 from billing_jobs)
     or exists (select 1 from rate_cards) or exists (select 1 from billing_runs) then
    raise exception 'The billing area still holds data. If it is the dummy data, run scripts/cms-billing-dummy-cleanup.sql first. Stopping, nothing changed.';
  end if;
  if exists (select 1 from profiles where role = 'finance') then
    raise exception 'Someone still has the Finance role. Give them another role first. Stopping, nothing changed.';
  end if;
end $$;

-- ---------- 078 ----------
drop function if exists public.import_billing_sites(jsonb);

-- ---------- 077 ----------
-- (its new columns go with the billing tables below)
drop function if exists public.lock_billing_run(date, bigint);
drop function if exists public.save_billing_draft(date, jsonb, jsonb, jsonb, uuid[]);

-- ---------- 076 ----------
drop trigger if exists project_billing_on_status on projects;
drop trigger if exists zz_check_project_completion on projects;
drop function if exists public.project_billing_on_status();
drop function if exists public.check_project_completion();
drop function if exists public.flag_project_reopened(uuid);
drop function if exists public.apply_project_billing(uuid);
drop function if exists public.billing_flag_site(uuid, text);
drop function if exists public.billing_shift_screens(uuid, date, integer, text);
drop function if exists public.billing_locked_through();
drop function if exists public.billing_loose_key(text);
drop function if exists public.billing_result(projects, uuid, text, uuid, text, text);
drop table if exists billing_project_results;
alter table projects drop constraint if exists projects_cms_change_type_known;
alter table projects drop column if exists cms_change_type;
alter table projects drop column if exists cms_fee_applies;

-- ---------- 075 ----------
drop trigger if exists clear_finance_client_grants on profiles;
drop trigger if exists refuse_finance_client_grant on profile_clients;
drop policy if exists "Billing can view sectors" on client_sectors;

-- Their triggers and rules go with them.
drop table if exists billing_adjustments;
drop table if exists billing_run_checks;
drop table if exists billing_run_lines;
drop table if exists billing_runs;
drop table if exists billing_site_projects;
drop table if exists billing_site_terms;
drop table if exists billing_sites;
drop table if exists billing_sector_settings;
drop table if exists rate_card_versions;
drop table if exists rate_cards;
drop table if exists billing_jobs;
drop table if exists billing_settings;
drop table if exists billing_history;

drop function if exists public.guard_billing_adjustment();
drop function if exists public.guard_billing_run_child();
drop function if exists public.guard_billing_run();
drop function if exists public.keep_rate_type();
drop function if exists public.check_rate_card_version();
drop function if exists public.log_billing_change();
drop function if exists public.refuse_finance_client_grant();
drop function if exists public.clear_finance_client_grants();
drop function if exists public.can_view_billing_site(uuid);
drop function if exists public.can_view_billing_client(uuid);
drop function if exists public.can_view_billing();
drop function if exists public.can_manage_billing();
drop function if exists public.is_finance();

-- The roles as they were after migration 063.
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles add constraint profiles_role_check
  check (role in ('user', 'project_manager', 'super_admin', 'client_viewer', 'engineer'));

commit;

-- Should return no rows: nothing of the billing work left.
select 'table' as kind, table_name as name from information_schema.tables
  where table_schema = 'public' and (table_name like 'billing%' or table_name like 'rate_card%')
union all
select 'column', column_name from information_schema.columns
  where table_name = 'projects' and column_name like 'cms%'
union all
select 'function', routine_name from information_schema.routines
  where routine_schema = 'public' and (routine_name like '%billing%' or routine_name = 'is_finance');
