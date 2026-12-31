-- 078: CMS billing, phase 5 (importing existing sites)
--
-- Run once in Supabase → SQL Editor, after 077, before deploying the app
-- changes that go with it. Touches only the billing tables: nobody outside
-- billing notices anything.
--
-- import_billing_sites saves the rows finance confirmed on the import screen
-- (Billing list → Import sites) in one go: all of them or none. The screen
-- has already checked every row and shown the preview; this is the final
-- word, so a duplicate the screen couldn't see (someone added the same site a
-- moment ago) still stops the whole import with a clear message.
--
-- Imported sites always start in Needs review, marked as imported.
--
-- Safe to run more than once. All or nothing: if any part fails, none of it
-- is kept.

begin;

-- p_rows: [{ client_id, sector_id, site_name, cost_centre, start_date,
--            end_date, end_reason, notes,
--            terms: [{ effective_from, installed_screens, billable_screens,
--                      screens_reason, job_id, rate_card_id,
--                      custom_monthly_pence, custom_reason, status,
--                      charging_months, frequency, billing_month,
--                      change_reason }] }]
-- Returns how many sites were added.
create or replace function public.import_billing_sites(p_rows jsonb)
returns integer
language plpgsql
set search_path = public
as $$
declare
  r jsonb;
  v_id uuid;
  v_count integer := 0;
begin
  if not public.can_manage_billing() then
    raise exception 'Only finance can import sites.' using errcode = 'insufficient_privilege';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'There are no rows to import.';
  end if;
  if jsonb_array_length(p_rows) > 2000 then
    raise exception 'Import at most 2,000 sites at a time.';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    begin
      insert into billing_sites (client_id, sector_id, site_name, cost_centre, start_date, end_date, end_reason,
        needs_review, review_reasons, source, notes)
      values ((r ->> 'client_id')::uuid, nullif(r ->> 'sector_id', '')::uuid, r ->> 'site_name',
        nullif(r ->> 'cost_centre', ''), (r ->> 'start_date')::date, nullif(r ->> 'end_date', '')::date,
        nullif(r ->> 'end_reason', ''), true, array['Imported: check before billing'], 'import',
        nullif(r ->> 'notes', ''))
      returning id into v_id;
    exception when unique_violation then
      raise exception '"%" is already on the billing list for that client. Nothing was imported.', r ->> 'site_name'
        using errcode = 'unique_violation';
    end;

    insert into billing_site_terms (billing_site_id, effective_from, installed_screens, billable_screens,
      screens_reason, job_id, rate_card_id, custom_monthly_pence, custom_reason, status, charging_months,
      frequency, billing_month, change_reason)
    select v_id, t.effective_from, t.installed_screens, t.billable_screens, t.screens_reason, t.job_id,
      t.rate_card_id, t.custom_monthly_pence, t.custom_reason, coalesce(t.status, 'active'),
      coalesce(t.charging_months, '{1,2,3,4,5,6,7,8,9,10,11,12}'), coalesce(t.frequency, 'monthly'),
      t.billing_month, coalesce(t.change_reason, 'Imported')
    from jsonb_to_recordset(coalesce(r -> 'terms', '[]')) as t(effective_from date, installed_screens integer,
      billable_screens integer, screens_reason text, job_id uuid, rate_card_id uuid, custom_monthly_pence integer,
      custom_reason text, status text, charging_months smallint[], frequency text, billing_month smallint,
      change_reason text);

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.import_billing_sites(jsonb) from public, anon;
grant execute on function public.import_billing_sites(jsonb) to authenticated;

commit;

-- Check it worked: should return one row, import_billing_sites.
select routine_name from information_schema.routines
where routine_schema = 'public' and routine_name = 'import_billing_sites';
