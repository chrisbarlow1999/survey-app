-- CMS billing: end-to-end check (phase 6). SAFE ON THE LIVE DATABASE.
--
-- Runs the whole journey inside the database, from completing a fake project
-- to locking its bill, and checks every rule on the way. Everything happens
-- inside a block that is UNDONE at the end: nothing it creates or changes is
-- kept (no projects, sites, bills, settings or history). Your real projects
-- are never touched, and nobody else sees anything while it runs (it takes
-- a second or two).
--
-- Needs migrations 075 to 078. Run the whole file in Supabase → SQL Editor.
-- The result is a report, one row per check: PASS, FAIL or SKIP. Every row
-- should say PASS (SKIP only means there was no account of that kind to test
-- with). The last row confirms everything was undone.
--
-- What it checks, in order:
--   1. Completing a project with no sector, or a site with no screen count,
--      is refused.
--   2. Completing a new-site project puts it on the billing list: Active,
--      the sector's default job and rate card, starting next month.
--   3. Reopening and completing it again adds nothing.
--   4. An extra-screens project adds screens to the same record.
--   5. A switched-off sector, or "CMS fee doesn't apply", adds nothing.
--   6. A bill can't be locked with a warning not accepted, or with the wrong
--      total; accepting survives working the bill out again; then it locks.
--   7. A locked month can't be edited, deleted or worked out again.
--   8. A rate change after locking leaves the locked month unchanged.
--   9. Adjustments can't go on a locked month; a month can't lock while one
--      waits for a decision; once approved it counts in the total.
--  10. A site that has been billed can't be deleted; changes are in the
--      history.
--  11. Anyone not signed in, client viewers and engineers can't read prices.
--
-- It uses the months January and February 2099 for its test bills, and
-- refuses to run if bills for those months exist.

drop table if exists cms_e2e_report;
create temp table cms_e2e_report (n serial, result text, step text, detail text);

do $$
declare
  r text[] := '{}';
  v_admin uuid;
  v_client uuid;
  v_on uuid;
  v_off uuid;
  v_job uuid;
  v_card uuid;
  v_p uuid;
  v_bs billing_sites;
  v_term billing_site_terms;
  v_run billing_runs;
  v_start date;
  v_count integer;
  v_num bigint;
  v_num2 bigint;
  v_user uuid;
  v_role text;
  v_lines jsonb;
  v_checks jsonb;
  m1 date := '2099-01-01';
  m2 date := '2099-02-01';
begin
  begin  -- ===== everything from here to the end of this block is undone =====

    select id into v_admin from profiles where role = 'super_admin' order by created_at limit 1;
    if v_admin is null then raise exception 'There is no super admin account to run the bill checks as.'; end if;
    if exists (select 1 from billing_runs where month in (m1, m2)) then
      raise exception 'Bills for January or February 2099 exist already, and this check uses those months.';
    end if;

    -- ---------- setup: a test client, sectors, job and rate card ----------
    update billing_settings
    set start_rule = 'next_month', auto_go_live = (now() at time zone 'Europe/London')::date - 1
    where id;
    v_start := (date_trunc('month', (now() at time zone 'Europe/London')::date) + interval '1 month')::date;

    insert into clients (name) values ('TEST E2E Client') returning id into v_client;
    insert into client_sectors (client_id, name) values (v_client, 'TEST E2E Sector') returning id into v_on;
    insert into client_sectors (client_id, name) values (v_client, 'TEST E2E Off Sector') returning id into v_off;
    insert into billing_jobs (name, reference) values ('TEST E2E Job', 'TEST-E2E') returning id into v_job;
    insert into rate_cards (name, rate_type) values ('TEST E2E £10 a screen', 'per_screen_monthly') returning id into v_card;
    insert into rate_card_versions (rate_card_id, effective_from, per_screen_pence, change_reason)
    values (v_card, '2000-01-01', 1000, 'End-to-end check');
    insert into billing_sector_settings (sector_id, enabled, default_job_id, default_rate_card_id)
    values (v_on, true, v_job, v_card), (v_off, false, null, null);

    -- ---------- 1. completion checks ----------
    insert into projects (client_id, title, status, kind) values (v_client, 'TEST E2E No sector', 'closing', 'screens') returning id into v_p;
    insert into project_sites (project_id, site_name, screen_count) values (v_p, 'TEST E2E Site X', 2);
    begin
      update projects set status = 'complete' where id = v_p;
      r := r || 'FAIL|1. Completing with no sector|It was allowed.'::text;
    exception when check_violation then
      r := r || ('PASS|1. Completing with no sector|Refused: ' || sqlerrm);
    end;

    insert into projects (client_id, sector_id, title, status, kind) values (v_client, v_on, 'TEST E2E No count', 'closing', 'screens') returning id into v_p;
    insert into project_sites (project_id, site_name, screen_count) values (v_p, 'TEST E2E Site Y', null);
    begin
      update projects set status = 'complete' where id = v_p;
      r := r || 'FAIL|1. Completing with a site missing its screen count|It was allowed.'::text;
    exception when check_violation then
      r := r || ('PASS|1. Completing with a site missing its screen count|Refused: ' || sqlerrm);
    end;

    -- ---------- 2. a new site goes on the billing list ----------
    insert into projects (client_id, sector_id, title, reference, status, kind)
    values (v_client, v_on, 'TEST E2E New site', 'E2E-1', 'closing', 'screens') returning id into v_p;
    insert into project_sites (project_id, site_name, screen_count) values (v_p, 'TEST E2E Site A', 4);
    update projects set status = 'complete' where id = v_p;

    select * into v_bs from billing_sites where client_id = v_client and site_key = 'test e2e site a';
    select * into v_term from billing_site_terms where billing_site_id = v_bs.id order by effective_from limit 1;
    if v_bs.id is not null and not v_bs.needs_review and v_bs.start_date = v_start and v_bs.source = 'project'
       and v_term.billable_screens = 4 and v_term.job_id = v_job and v_term.rate_card_id = v_card then
      r := r || format('PASS|2. New site added to the billing list|Active, 4 screens, default job and rate card, starts %s.', to_char(v_start, 'FMDD Mon YYYY'));
    else
      r := r || format('FAIL|2. New site added to the billing list|Found: site %s, needs review %s, starts %s, screens %s. Result: %s',
        coalesce(v_bs.id::text, 'none'), v_bs.needs_review, v_bs.start_date, v_term.billable_screens,
        (select string_agg(outcome || ': ' || message, ' / ') from billing_project_results where project_id = v_p));
    end if;

    -- ---------- 3. completing again adds nothing ----------
    update projects set status = 'closing' where id = v_p;
    update projects set status = 'complete' where id = v_p;
    select count(*) into v_count from billing_sites where client_id = v_client and site_key = 'test e2e site a';
    select count(*) into v_num from billing_site_terms where billing_site_id = v_bs.id;
    if v_count = 1 and v_num = 1 then
      r := r || 'PASS|3. Reopened and completed again|Still one record with 4 screens.'::text;
    else
      r := r || format('FAIL|3. Reopened and completed again|%s records, %s screen/rate rows.', v_count, v_num);
    end if;

    -- ---------- 4. extra screens go on the same record ----------
    insert into projects (client_id, sector_id, title, reference, status, kind, cms_change_type)
    values (v_client, v_on, 'TEST E2E Extra screens', 'E2E-2', 'closing', 'screens', 'extra_screens') returning id into v_p;
    insert into project_sites (project_id, site_name, screen_count) values (v_p, 'TEST E2E Site A', 2);
    update projects set status = 'complete' where id = v_p;
    select count(*) into v_count from billing_sites where client_id = v_client and site_key = 'test e2e site a';
    select billable_screens into v_num from billing_site_terms
      where billing_site_id = v_bs.id and effective_from <= v_start order by effective_from desc limit 1;
    if v_count = 1 and v_num = 6 then
      r := r || 'PASS|4. Extra-screens project|Same record, now 6 screens. No second record.'::text;
    else
      r := r || format('FAIL|4. Extra-screens project|%s records, %s screens.', v_count, v_num);
    end if;

    -- ---------- 5. switched-off sector, and no CMS fee ----------
    insert into projects (client_id, sector_id, title, status, kind)
    values (v_client, v_off, 'TEST E2E Off sector', 'closing', 'screens') returning id into v_p;
    insert into project_sites (project_id, site_name, screen_count) values (v_p, 'TEST E2E Site B', 3);
    update projects set status = 'complete' where id = v_p;
    if not exists (select 1 from billing_sites where client_id = v_client and site_key = 'test e2e site b')
       and exists (select 1 from billing_project_results where project_id = v_p and outcome = 'skipped') then
      r := r || 'PASS|5. Project in a switched-off sector|Nothing created.'::text;
    else
      r := r || 'FAIL|5. Project in a switched-off sector|Something was created, or no result was recorded.'::text;
    end if;

    insert into projects (client_id, sector_id, title, status, kind, cms_fee_applies)
    values (v_client, v_on, 'TEST E2E No fee', 'closing', 'screens', false) returning id into v_p;
    insert into project_sites (project_id, site_name, screen_count) values (v_p, 'TEST E2E Site C', 3);
    update projects set status = 'complete' where id = v_p;
    if not exists (select 1 from billing_sites where client_id = v_client and site_key = 'test e2e site c') then
      r := r || 'PASS|5. Project with "CMS fee doesn''t apply"|Nothing created.'::text;
    else
      r := r || 'FAIL|5. Project with "CMS fee doesn''t apply"|A billing record was created.'::text;
    end if;

    -- ---------- 6. a bill: checks, then locking (as a super admin, through the app's own permissions) ----------
    perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';

    v_lines := jsonb_build_array(jsonb_build_object(
      'billing_site_id', v_bs.id, 'client_id', v_client, 'site_name', 'TEST E2E Site A', 'client_name', 'TEST E2E Client',
      'job_id', v_job, 'job_name', 'TEST E2E Job', 'billable_screens', 6, 'rate_type', 'per_screen_monthly',
      'rate_label', 'TEST E2E £10 a screen', 'per_screen_pence', 1000, 'days_charged', 31, 'days_in_month', 31,
      'amount_pence', 6000, 'note', '6 screens × £10.00 a month'));
    v_checks := jsonb_build_array(jsonb_build_object(
      'kind', 'big_change', 'severity', 'warn', 'billing_site_id', v_bs.id, 'message', 'End-to-end check warning'));

    perform save_billing_draft(m1, v_lines, v_checks, '[]'::jsonb, '{}'::uuid[]);
    begin
      perform lock_billing_run(m1, 6000);
      r := r || 'FAIL|6. Locking with a warning not accepted|It locked.'::text;
    exception when others then
      r := r || ('PASS|6. Locking with a warning not accepted|Refused: ' || sqlerrm);
    end;

    update billing_run_checks set accepted_at = now(), accept_note = 'Fine: end-to-end check'
    where run_id = (select id from billing_runs where month = m1);
    perform save_billing_draft(m1, v_lines, v_checks, '[]'::jsonb, '{}'::uuid[]);  -- worked out again
    select count(*) into v_count from billing_run_checks
      where run_id = (select id from billing_runs where month = m1) and accepted_at is not null and accepted_by = v_admin;
    if v_count = 1 then
      r := r || 'PASS|6. Accepted warning kept when worked out again|Still accepted, with who and the note.'::text;
    else
      r := r || 'FAIL|6. Accepted warning kept when worked out again|The acceptance was lost.'::text;
    end if;

    begin
      perform lock_billing_run(m1, 5000);
      r := r || 'FAIL|6. Locking with the wrong total|It locked.'::text;
    exception when others then
      r := r || ('PASS|6. Locking with the wrong total|Refused: ' || sqlerrm);
    end;

    perform lock_billing_run(m1, 6000);
    select * into v_run from billing_runs where month = m1;
    if v_run.status = 'locked' and v_run.total_pence = 6000 and v_run.locked_by = v_admin and v_run.locked_at is not null then
      r := r || format('PASS|6. Locking|Locked at £60.00 by %s.', coalesce(v_run.locked_by_name, 'the super admin'));
    else
      r := r || format('FAIL|6. Locking|Status %s, total %s.', v_run.status, v_run.total_pence);
    end if;

    -- ---------- 7. locked is final ----------
    begin
      update billing_run_lines set amount_pence = 1 where run_id = v_run.id;
      r := r || 'FAIL|7. Editing a locked line|It was changed.'::text;
    exception when others then
      r := r || ('PASS|7. Editing a locked line|Refused: ' || sqlerrm);
    end;
    begin
      delete from billing_runs where id = v_run.id;
      r := r || 'FAIL|7. Deleting a locked month|It was deleted.'::text;
    exception when others then
      r := r || ('PASS|7. Deleting a locked month|Refused: ' || sqlerrm);
    end;
    begin
      perform save_billing_draft(m1, v_lines, '[]'::jsonb, '[]'::jsonb, '{}'::uuid[]);
      r := r || 'FAIL|7. Working out a locked month again|It was allowed.'::text;
    exception when others then
      r := r || ('PASS|7. Working out a locked month again|Refused: ' || sqlerrm);
    end;

    -- ---------- 8. a rate change after locking ----------
    insert into rate_card_versions (rate_card_id, effective_from, per_screen_pence, change_reason)
    values (v_card, m1, 1200, 'End-to-end check: price rise');
    select amount_pence, per_screen_pence into v_num, v_num2 from billing_run_lines where run_id = v_run.id;
    if v_num = 6000 and v_num2 = 1000 then
      r := r || 'PASS|8. Rate changed after the month was locked|Locked month unchanged: still £60.00 at £10.00 a screen.'::text;
    else
      r := r || format('FAIL|8. Rate changed after the month was locked|Now %s at %s.', v_num, v_num2);
    end if;

    -- ---------- 9. adjustments ----------
    begin
      insert into billing_adjustments (billing_site_id, apply_month, amount_pence, reason)
      values (v_bs.id, m1, 500, 'End-to-end check');
      r := r || 'FAIL|9. Adjustment on a locked month|It was allowed.'::text;
    exception when others then
      r := r || ('PASS|9. Adjustment on a locked month|Refused: ' || sqlerrm);
    end;

    perform save_billing_draft(m2, v_lines, '[]'::jsonb,
      jsonb_build_array(jsonb_build_object('id', null, 'billing_site_id', v_bs.id, 'relates_to_month', m1,
        'amount_pence', 1200, 'reason', 'End-to-end check: January should have been £72.00')),
      '{}'::uuid[]);
    begin
      perform lock_billing_run(m2, 6000);
      r := r || 'FAIL|9. Locking with an adjustment waiting|It locked.'::text;
    exception when others then
      r := r || ('PASS|9. Locking with an adjustment waiting|Refused: ' || sqlerrm);
    end;

    update billing_adjustments set status = 'approved' where apply_month = m2 and billing_site_id = v_bs.id;
    perform save_billing_draft(m2, v_lines, '[]'::jsonb, '[]'::jsonb, '{}'::uuid[]);
    perform lock_billing_run(m2, 7200);
    select * into v_run from billing_runs where month = m2;
    if v_run.status = 'locked' and v_run.total_pence = 7200 and v_run.adjustments_pence = 1200
       and exists (select 1 from billing_adjustments where apply_month = m2 and decided_by = v_admin) then
      r := r || 'PASS|9. Approved adjustment|Counted in the next month: £60.00 + £12.00 = £72.00, with who approved it.'::text;
    else
      r := r || format('FAIL|9. Approved adjustment|Status %s, total %s, adjustments %s.', v_run.status, v_run.total_pence, v_run.adjustments_pence);
    end if;

    -- ---------- 10. billed sites stay; history ----------
    begin
      delete from billing_sites where id = v_bs.id;
      r := r || 'FAIL|10. Deleting a site that has been billed|It was deleted.'::text;
    exception when others then
      r := r || ('PASS|10. Deleting a site that has been billed|Refused: ' || sqlerrm);
    end;
    select count(*) into v_count from billing_history
      where record_id = v_bs.id::text or new_row ->> 'billing_site_id' = v_bs.id::text;
    if v_count > 0 then
      r := r || format('PASS|10. Change history|%s changes recorded for the site.', v_count);
    else
      r := r || 'FAIL|10. Change history|Nothing recorded.'::text;
    end if;
    begin
      update billing_history set reason = 'edited' where record_id = v_bs.id::text;
      get diagnostics v_count = row_count;
      if v_count = 0 then
        r := r || 'PASS|10. Editing the history|Nothing could be changed.'::text;
      else
        r := r || 'FAIL|10. Editing the history|It was changed.'::text;
      end if;
    exception when others then
      r := r || ('PASS|10. Editing the history|Refused: ' || sqlerrm);
    end;

    execute 'reset role';

    -- ---------- 11. who can read prices ----------
    -- Refused outright, or allowed to ask but shown nothing: both are safe
    -- (the test prices and bills above exist, so "nothing" means blocked).
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    execute 'set local role anon';
    begin
      select (select count(*) from rate_card_versions) + (select count(*) from billing_site_terms)
           + (select count(*) from billing_run_lines) + (select count(*) from billing_runs)
        into v_num;
      if v_num = 0 then
        r := r || 'PASS|11. Not signed in: reading prices|Sees nothing.'::text;
      else
        r := r || format('FAIL|11. Not signed in: reading prices|Could see %s billing rows.', v_num);
      end if;
    exception when insufficient_privilege then
      r := r || 'PASS|11. Not signed in: reading prices|Refused by the database.'::text;
    end;
    execute 'reset role';

    foreach v_role in array array['client_viewer', 'engineer', 'user'] loop
      v_user := null;
      select id into v_user from profiles where role = v_role order by created_at limit 1;
      if v_user is null then
        r := r || format('SKIP|11. %s: reading prices|There is no %s account to test with.', initcap(replace(v_role, '_', ' ')), replace(v_role, '_', ' '));
        continue;
      end if;
      perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
      begin
        select (select count(*) from rate_card_versions) + (select count(*) from billing_site_terms)
             + (select count(*) from billing_run_lines) + (select count(*) from billing_runs)
          into v_num;
      exception when insufficient_privilege then
        v_num := 0;
      end;
      execute 'reset role';
      if v_num = 0 then
        r := r || format('PASS|11. %s: reading prices|Sees nothing.', initcap(replace(v_role, '_', ' ')));
      else
        r := r || format('FAIL|11. %s: reading prices|Could see %s billing rows.', initcap(replace(v_role, '_', ' ')), v_num);
      end if;
    end loop;

    raise exception 'CMS_E2E_DONE';
  exception when others then
    if sqlerrm <> 'CMS_E2E_DONE' then
      r := r || ('FAIL|Stopped early|' || sqlerrm);
    end if;
  end;  -- ===== everything above has now been undone =====

  insert into cms_e2e_report (result, step, detail)
  select split_part(x, '|', 1), split_part(x, '|', 2),
         substr(x, length(split_part(x, '|', 1)) + length(split_part(x, '|', 2)) + 3)
  from unnest(r) with ordinality as u(x, i)
  order by i;
  insert into cms_e2e_report (result, step, detail)
  values ('DONE', 'Undone', 'Everything the check created or changed has been undone. Nothing was kept.');
end $$;

select result, step, detail from cms_e2e_report order by n;
