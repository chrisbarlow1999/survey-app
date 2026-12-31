-- CMS billing: fix the guard on bill lines and checks (found by
-- scripts/cms-billing-end-to-end-check.sql).
--
-- guard_billing_run_child (075) is shared by billing_run_lines and
-- billing_run_checks. It read new.accepted_at in one condition with the
-- table-name test, but the database works out the whole condition at once,
-- and billing_run_lines has no accepted_at, so saving any bill line failed:
--   record "new" has no field "accepted_at"
-- This version only looks at accepted_at once it knows it's the checks table.
-- Nothing else changes.
--
-- Safe to run: billing only, no data changed. All or nothing.
-- Check it worked: the last result shows guard_billing_run_child. Then run
-- scripts/cms-billing-end-to-end-check.sql again: every row should PASS.

begin;

create or replace function public.guard_billing_run_child()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_run uuid;
begin
  if tg_op = 'DELETE' then v_run := old.run_id; else v_run := new.run_id; end if;
  if exists (select 1 from billing_runs where id = v_run and status = 'locked') then
    raise exception 'This month is locked and can''t be changed.' using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE' then
    if exists (select 1 from billing_runs where id = old.run_id and status = 'locked') then
      raise exception 'This month is locked and can''t be changed.' using errcode = 'check_violation';
    end if;
    -- Who accepted a warning is filled in here, not trusted from the browser.
    if tg_table_name = 'billing_run_checks' then
      if new.accepted_at is not null and old.accepted_at is null then
        new.accepted_by := auth.uid();
        new.accepted_by_name := (select full_name from profiles where id = auth.uid());
      end if;
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

commit;

select routine_name from information_schema.routines
where routine_schema = 'public' and routine_name = 'guard_billing_run_child';
