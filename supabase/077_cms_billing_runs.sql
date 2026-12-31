-- 077: CMS billing, phase 4 (the monthly bill)
--
-- Run once in Supabase → SQL Editor, after 076, before deploying the app
-- changes that go with it. Changes nothing for anyone outside billing: it
-- only touches the billing tables from 075, which nobody uses yet.
--
-- The bill itself is worked out in the app (lib/billingRun.js, using the one
-- fee calculation in lib/cmsBilling.js). This adds what the database must
-- guarantee around it:
--
--   1. save_billing_draft: saves a month's draft (lines, checks, suggested
--      adjustments) in one go, so a draft is never half-saved. Warnings
--      finance already accepted stay accepted when the draft is worked out
--      again, as long as the warning still says the same thing.
--   2. lock_billing_run: locks a month, but only if the figures are still
--      the ones finance looked at.
--   3. A month's total now includes its approved adjustments, and a month
--      can't be locked while any adjustment on it is still waiting for a
--      decision.
--
-- Safe to run more than once. All or nothing: if any part fails, none of it
-- is kept.

begin;

-- ============================================================
-- 1. New columns
-- ============================================================
-- Identifies "the same warning" from one draft to the next.
alter table billing_run_checks add column if not exists check_key text;

-- The two parts of the total, so the bill can show them.
alter table billing_runs add column if not exists lines_pence bigint;
alter table billing_runs add column if not exists adjustments_pence bigint;

-- ============================================================
-- 2. Locking (replaces 075's guard): adjustments count, and must be decided
-- ============================================================
create or replace function public.guard_billing_run()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.status = 'locked' then
    raise exception 'This month is locked and can''t be changed. Add an adjustment to an open month instead.'
      using errcode = 'check_violation';
  end if;

  if tg_op = 'INSERT' and new.status = 'locked' then
    raise exception 'A month has to be drafted and checked before it can be locked.' using errcode = 'check_violation';
  end if;

  if tg_op = 'UPDATE' and new.status = 'locked' then
    if exists (select 1 from billing_run_checks where run_id = new.id and severity = 'block') then
      raise exception 'This month still has problems that stop it being locked.' using errcode = 'check_violation';
    end if;
    if exists (select 1 from billing_run_checks where run_id = new.id and severity = 'warn' and accepted_at is null) then
      raise exception 'Every warning needs accepting, with a note, before the month can be locked.' using errcode = 'check_violation';
    end if;
    if not exists (select 1 from billing_run_lines where run_id = new.id) then
      raise exception 'There are no lines to lock. Create the draft bill first.' using errcode = 'check_violation';
    end if;
    if exists (select 1 from billing_adjustments where apply_month = new.month and status = 'suggested') then
      raise exception 'An adjustment on this month is still waiting to be approved or rejected.' using errcode = 'check_violation';
    end if;
    new.locked_at := now();
    new.locked_by := auth.uid();
    new.locked_by_name := (select full_name from profiles where id = auth.uid());
    new.lines_pence := (select coalesce(sum(amount_pence), 0) from billing_run_lines where run_id = new.id);
    new.adjustments_pence := (select coalesce(sum(amount_pence), 0) from billing_adjustments
                              where apply_month = new.month and status = 'approved');
    new.total_pence := new.lines_pence + new.adjustments_pence;
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

-- ============================================================
-- 3. Save a draft
-- ============================================================
-- Runs as the person calling it, so the billing permissions (075) apply:
-- only finance and super admins can save. Arguments:
--   p_month        the 1st of the month
--   p_lines        [{billing_site_id, client_id, site_name, ... , changes}]
--   p_checks       [{kind, severity, billing_site_id, message}]
--   p_suggestions  [{id (to update one) or null, billing_site_id,
--                    relates_to_month, amount_pence, reason}]
--   p_remove       ids of this month's suggested adjustments no longer needed
create or replace function public.save_billing_draft(
  p_month date, p_lines jsonb, p_checks jsonb, p_suggestions jsonb, p_remove uuid[]
) returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_run billing_runs;
  v_lines bigint;
  v_adj bigint;
  v_kept jsonb;
begin
  if not public.can_manage_billing() then
    raise exception 'Only finance can work out a bill.' using errcode = 'insufficient_privilege';
  end if;
  if extract(day from p_month) <> 1 then
    raise exception 'The month must be given as its 1st day.';
  end if;

  insert into billing_runs (month) values (p_month) on conflict (month) do nothing;
  select * into v_run from billing_runs where month = p_month for update;
  if v_run.status = 'locked' then
    raise exception 'This month is locked and can''t be worked out again.' using errcode = 'check_violation';
  end if;

  -- Suggested adjustments: drop the ones no longer needed, then add or update.
  delete from billing_adjustments
  where id = any (coalesce(p_remove, '{}')) and apply_month = p_month and status = 'suggested';

  update billing_adjustments a
  set amount_pence = s.amount_pence, reason = s.reason
  from jsonb_to_recordset(coalesce(p_suggestions, '[]')) as s(id uuid, billing_site_id uuid, relates_to_month date, amount_pence bigint, reason text)
  where s.id is not null and a.id = s.id and a.apply_month = p_month and a.status = 'suggested';

  insert into billing_adjustments (billing_site_id, apply_month, relates_to_month, amount_pence, reason)
  select s.billing_site_id, p_month, s.relates_to_month, s.amount_pence, s.reason
  from jsonb_to_recordset(coalesce(p_suggestions, '[]')) as s(id uuid, billing_site_id uuid, relates_to_month date, amount_pence bigint, reason text)
  where s.id is null;

  -- Lines: replaced wholesale.
  delete from billing_run_lines where run_id = v_run.id;
  insert into billing_run_lines (run_id, billing_site_id, client_id, site_name, client_name, sector_name,
    job_id, job_name, job_reference, cost_centre, billable_screens, rate_type, rate_label, fixed_pence,
    per_screen_pence, annual_method, days_charged, days_in_month, amount_pence, note, changes)
  select v_run.id, l.billing_site_id, l.client_id, l.site_name, l.client_name, l.sector_name,
    l.job_id, l.job_name, l.job_reference, l.cost_centre, l.billable_screens, l.rate_type, l.rate_label, l.fixed_pence,
    l.per_screen_pence, l.annual_method, l.days_charged, l.days_in_month, l.amount_pence, l.note, coalesce(l.changes, '{}')
  from jsonb_to_recordset(coalesce(p_lines, '[]')) as l(billing_site_id uuid, client_id uuid, site_name text,
    client_name text, sector_name text, job_id uuid, job_name text, job_reference text, cost_centre text,
    billable_screens integer, rate_type text, rate_label text, fixed_pence integer, per_screen_pence integer,
    annual_method text, days_charged integer, days_in_month integer, amount_pence bigint, note text, changes jsonb);

  -- Checks: replaced, keeping the acceptance of any warning that's unchanged.
  select coalesce(jsonb_agg(jsonb_build_object('check_key', check_key, 'accepted_at', accepted_at,
           'accepted_by', accepted_by, 'accepted_by_name', accepted_by_name, 'accept_note', accept_note)), '[]')
    into v_kept
  from billing_run_checks
  where run_id = v_run.id and accepted_at is not null and check_key is not null;

  delete from billing_run_checks where run_id = v_run.id;
  insert into billing_run_checks (run_id, kind, severity, billing_site_id, message, check_key,
    accepted_at, accepted_by, accepted_by_name, accept_note)
  select v_run.id, c.kind, c.severity, c.billing_site_id, c.message,
    c.kind || ':' || coalesce(c.billing_site_id::text, '') || ':' || md5(c.message),
    k.accepted_at, k.accepted_by, k.accepted_by_name, k.accept_note
  from jsonb_to_recordset(coalesce(p_checks, '[]')) as c(kind text, severity text, billing_site_id uuid, message text)
  left join jsonb_to_recordset(v_kept) as k(check_key text, accepted_at timestamptz, accepted_by uuid,
      accepted_by_name text, accept_note text)
    on c.severity = 'warn'
   and k.check_key = c.kind || ':' || coalesce(c.billing_site_id::text, '') || ':' || md5(c.message);

  select coalesce(sum(amount_pence), 0) into v_lines from billing_run_lines where run_id = v_run.id;
  select coalesce(sum(amount_pence), 0) into v_adj from billing_adjustments where apply_month = p_month and status = 'approved';

  update billing_runs
  set calculated_at = now(), calculated_by = auth.uid(),
      lines_pence = v_lines, adjustments_pence = v_adj, total_pence = v_lines + v_adj
  where id = v_run.id;

  return v_run.id;
end;
$$;

revoke all on function public.save_billing_draft(date, jsonb, jsonb, jsonb, uuid[]) from public, anon;
grant execute on function public.save_billing_draft(date, jsonb, jsonb, jsonb, uuid[]) to authenticated;

-- ============================================================
-- 4. Lock a month
-- ============================================================
-- p_expected_total is the total finance was looking at. If the saved draft
-- or its approved adjustments add up to anything else, nothing is locked.
create or replace function public.lock_billing_run(p_month date, p_expected_total bigint)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_run billing_runs;
  v_total bigint;
begin
  if not public.can_manage_billing() then
    raise exception 'Only finance can lock a month.' using errcode = 'insufficient_privilege';
  end if;
  select * into v_run from billing_runs where month = p_month for update;
  if v_run.id is null then
    raise exception 'There''s no draft for that month yet.' using errcode = 'check_violation';
  end if;
  select (select coalesce(sum(amount_pence), 0) from billing_run_lines where run_id = v_run.id)
       + (select coalesce(sum(amount_pence), 0) from billing_adjustments where apply_month = p_month and status = 'approved')
    into v_total;
  if v_total is distinct from p_expected_total then
    raise exception 'The figures have changed since you last looked. Work the draft out again, check it, then lock.'
      using errcode = 'check_violation';
  end if;
  update billing_runs set status = 'locked' where id = v_run.id;  -- the guard does the rest
end;
$$;

revoke all on function public.lock_billing_run(date, bigint) from public, anon;
grant execute on function public.lock_billing_run(date, bigint) to authenticated;

commit;

-- ============================================================
-- 5. Check it worked
-- ============================================================
-- Should list both functions and the three new columns.
select 'function' as kind, routine_name as name from information_schema.routines
  where routine_schema = 'public' and routine_name in ('save_billing_draft', 'lock_billing_run')
union all
select 'column', table_name || '.' || column_name from information_schema.columns
  where (table_name = 'billing_run_checks' and column_name = 'check_key')
     or (table_name = 'billing_runs' and column_name in ('lines_pence', 'adjustments_pence'));
