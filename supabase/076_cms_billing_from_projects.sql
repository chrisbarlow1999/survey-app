-- 076: CMS billing, phase 3 (completion checks, automatic setup)
--
-- Run once in Supabase → SQL Editor, after 075, BEFORE deploying the app
-- changes that go with it (the project page reads the new columns).
--
-- 1. COMPLETION CHECKS. A screens project can't be marked Complete unless
--    every site on it has a screen count (0 is fine, blank isn't; cancelled
--    sites don't count), a project with no sites has its own screen count, and
--    the project has a sector. Enforced here, so it holds for the board, the
--    project page, the table's bulk bar and anything else. The refusal names
--    what's missing. It applies only to the move INTO Complete: projects
--    already complete are left alone.
--
-- 2. TWO NEW PROJECT FIELDS. "CMS fee applies" (yes by default) and the "CMS
--    change" the project makes: new site, extra screens, replacement screens,
--    or screens removed.
--
-- 3. AUTOMATIC SETUP. When a screens project is marked Complete, each of its
--    sites (or the project itself, if it has none) is put on the billing list
--    or updated there, unless: automatic setup is off (no go-live date in
--    billing settings), the project completed before that date, the CMS fee
--    doesn't apply, or the sector's billing switch is off.
--      new site       → a new billing record with the sector's default job and
--                       rate card, starting as the settings say. Active if
--                       nothing is missing, Needs review (saying why) if it is.
--      extra screens  → the existing record gains the screens, from the start
--                       date. Never a second record.
--      replacement    → the existing record is linked, screens unchanged.
--      screens removed→ the existing record loses the screens, from the start
--                       date.
--    A site with a similar name already on the list, or a change for a site
--    that isn't on it, goes to Needs review rather than guessing.
--    Each project site is applied once only (billing_site_projects), so
--    completing, reopening and completing again never adds anything twice.
--    Reopening a project whose site has been billed flags the site for finance;
--    past bills are never touched.
--    A billing problem never stops the project completing: any error is
--    recorded as a result and the completion goes through.
--
-- 4. RESULTS. Every outcome is written to billing_project_results, shown on
--    the project page to people who can see billing, and on the billing list.
--
-- Projects completed before this runs are never added (and automatic setup
-- stays off until finance sets a go-live date in Billing setup).
--
-- Safe to run more than once. All or nothing: if any part fails, none of it
-- is kept.

begin;

-- ============================================================
-- 1. New project fields
-- ============================================================
alter table projects add column if not exists cms_fee_applies boolean not null default true;
alter table projects add column if not exists cms_change_type text not null default 'new_site';

alter table projects drop constraint if exists projects_cms_change_type_known;
alter table projects add constraint projects_cms_change_type_known
  check (cms_change_type in ('new_site', 'extra_screens', 'replacement', 'removed'));

-- ============================================================
-- 2. Completion checks
-- ============================================================
create or replace function public.check_project_completion()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  missing text[] := '{}';
  blank_sites text;
begin
  if new.status is distinct from 'complete' or coalesce(new.kind, 'screens') <> 'screens' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'complete' then
    return new;
  end if;

  if new.sector_id is null then
    if exists (select 1 from client_sectors where client_id = new.client_id) then
      missing := missing || 'choose a sector'::text;
    else
      missing := missing || 'choose a sector (this client has none yet: a super admin can add one in Admin → Clients)'::text;
    end if;
  end if;

  if exists (select 1 from project_sites where project_id = new.id) then
    select string_agg(site_name, ', ' order by position, created_at) into blank_sites
    from project_sites
    where project_id = new.id and screen_count is null and status is distinct from 'cancelled';
    if blank_sites is not null then
      missing := missing || ('add a screen count for ' || blank_sites);
    end if;
  elsif new.screen_count is null then
    missing := missing || 'add the screen count'::text;
  end if;

  if cardinality(missing) > 0 then
    raise exception 'Can''t complete "%": %.', new.title, array_to_string(missing, '; ')
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- Named to run after the other before-triggers on projects (they fire in name
-- order), so it sees the sector after check_project_sector has had its say.
drop trigger if exists zz_check_project_completion on projects;
create trigger zz_check_project_completion
  before insert or update of status on projects
  for each row execute function public.check_project_completion();

-- ============================================================
-- 3. Results
-- ============================================================
create table if not exists billing_project_results (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references projects(id) on delete cascade,
  client_id uuid,
  project_site_id uuid references project_sites(id) on delete set null,
  billing_site_id uuid references billing_sites(id) on delete set null,
  -- Copies, so finance (who can't read projects) can see what it was.
  project_reference text,
  project_title text,
  site_name text,
  outcome text not null check (outcome in ('added', 'updated', 'linked', 'unchanged', 'needs_review', 'flagged', 'skipped', 'error')),
  message text not null,
  created_at timestamptz not null default now()
);

create index if not exists billing_project_results_project_idx on billing_project_results (project_id, created_at desc);
create index if not exists billing_project_results_created_idx on billing_project_results (created_at desc);

alter table billing_project_results enable row level security;

drop policy if exists "Billing viewers can read" on billing_project_results;
create policy "Billing viewers can read" on billing_project_results
  for select using (public.can_view_billing_client(client_id));

-- Written only by the functions below.
revoke insert, update, delete, truncate on billing_project_results from public, anon, authenticated;
revoke all on billing_project_results from anon;

create or replace function public.billing_result(
  p projects, p_site uuid, p_site_name text, p_billing_site uuid, p_outcome text, p_message text
) returns void
language sql security definer
set search_path = public
as $$
  insert into billing_project_results (project_id, client_id, project_site_id, billing_site_id,
    project_reference, project_title, site_name, outcome, message)
  values ((p).id, (p).client_id, p_site, p_billing_site, (p).reference, (p).title, p_site_name, p_outcome, p_message);
$$;
revoke all on function public.billing_result(projects, uuid, text, uuid, text, text) from public, anon, authenticated;

-- ============================================================
-- 4. Helpers
-- ============================================================
-- Looser than the billing list's own key: also ignores "the", "ltd" and all
-- punctuation, so "The Mill Ltd." and "Mill" are spotted as the same place.
create or replace function public.billing_loose_key(p text)
returns text
language sql immutable
as $$
  select regexp_replace(
    regexp_replace(lower(coalesce(p, '')), '\m(the|ltd|limited|plc)\M', '', 'g'),
    '[^a-z0-9]', '', 'g');
$$;

-- The last day of the latest locked billing month, or null.
create or replace function public.billing_locked_through()
returns date
language sql stable security definer
set search_path = public
as $$
  select (max(month) + interval '1 month' - interval '1 day')::date from billing_runs where status = 'locked';
$$;

-- Adds a change in screens to a billed site from a date: a new dated row
-- copied from the one in force then, or the row already starting that day.
-- Later rows move by the same amount, so a change finance has already dated
-- further ahead keeps its meaning. Returns the new billable count.
create or replace function public.billing_shift_screens(
  p_site uuid, p_from date, p_delta integer, p_reason text
) returns integer
language plpgsql security definer
set search_path = public
as $$
declare
  base billing_site_terms;
  new_count integer;
begin
  select * into base from billing_site_terms
  where billing_site_id = p_site and effective_from <= p_from
  order by effective_from desc limit 1;
  if base.id is null then
    select * into base from billing_site_terms where billing_site_id = p_site order by effective_from limit 1;
  end if;
  if base.id is null then
    raise exception 'The site has no screens or rate set yet.';
  end if;

  new_count := greatest(coalesce(base.billable_screens, 0) + p_delta, 0);

  if base.effective_from = p_from then
    update billing_site_terms
    set billable_screens = new_count,
        installed_screens = greatest(installed_screens + p_delta, 0),  -- blank stays blank
        change_reason = coalesce(change_reason || '; ', '') || p_reason
    where id = base.id;
  else
    insert into billing_site_terms (billing_site_id, effective_from, installed_screens, billable_screens,
      screens_reason, job_id, rate_card_id, custom_monthly_pence, custom_reason, status, charging_months,
      frequency, billing_month, change_reason)
    values (p_site, p_from, greatest(base.installed_screens + p_delta, 0), new_count,
      base.screens_reason, base.job_id, base.rate_card_id, base.custom_monthly_pence, base.custom_reason,
      base.status, base.charging_months, base.frequency, base.billing_month, p_reason);
  end if;

  update billing_site_terms
  set billable_screens = greatest(billable_screens + p_delta, 0),
      installed_screens = greatest(installed_screens + p_delta, 0)
  where billing_site_id = p_site and effective_from > p_from;

  return new_count;
end;
$$;
revoke all on function public.billing_shift_screens(uuid, date, integer, text) from public, anon, authenticated;

create or replace function public.billing_flag_site(p_site uuid, p_reason text)
returns void
language sql security definer
set search_path = public
as $$
  update billing_sites
  set needs_review = true,
      review_reasons = case when p_reason = any (review_reasons) then review_reasons else review_reasons || p_reason end
  where id = p_site;
$$;
revoke all on function public.billing_flag_site(uuid, text) from public, anon, authenticated;

-- ============================================================
-- 5. Automatic setup for one completed project
-- ============================================================
create or replace function public.apply_project_billing(p_project uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  p projects;
  cfg billing_settings;
  ss billing_sector_settings;
  sector_label text;
  done_on date;
  start_on date;
  start_text text;
  locked_note text := '';
  signoff integer;
  has_signoff boolean;
  site_total integer := 0;
  signoff_note text := '';
  ref text;
  r record;
  key_ text;
  existing billing_sites;
  similar_ text;
  link billing_site_projects;
  reasons text[];
  new_id uuid;
  card_ok boolean;
  before_count integer;
  after_count integer;
  delta integer;
begin
  select * into p from projects where id = p_project;
  if p.id is null or coalesce(p.kind, 'screens') <> 'screens' then
    return;
  end if;
  ref := coalesce(nullif(trim(p.reference), ''), p.title);

  select * into cfg from billing_settings where id;
  done_on := (coalesce(p.closed_at, now()) at time zone 'Europe/London')::date;

  if cfg.auto_go_live is null then
    perform billing_result(p, null, null, null, 'skipped', 'Not added to CMS billing: automatic setup isn''t switched on yet.');
    return;
  end if;
  if done_on < cfg.auto_go_live then
    perform billing_result(p, null, null, null, 'skipped',
      format('Not added to CMS billing: completed %s, before automatic setup started on %s.',
             to_char(done_on, 'FMDD Mon YYYY'), to_char(cfg.auto_go_live, 'FMDD Mon YYYY')));
    return;
  end if;
  if not p.cms_fee_applies then
    perform billing_result(p, null, null, null, 'skipped', 'Not added to CMS billing: the CMS fee doesn''t apply to this project.');
    return;
  end if;

  select name into sector_label from client_sectors where id = p.sector_id;
  select * into ss from billing_sector_settings where sector_id = p.sector_id;
  if p.sector_id is null or ss.sector_id is null or not ss.enabled then
    perform billing_result(p, null, null, null, 'skipped',
      format('Not added to CMS billing: billing is switched off for %s.', coalesce('the ' || sector_label || ' sector', 'this project''s sector')));
    return;
  end if;

  start_on := case cfg.start_rule
    when 'same_month_full' then date_trunc('month', done_on)::date
    when 'same_month_days' then done_on
    else (date_trunc('month', done_on) + interval '1 month')::date
  end;
  start_text := to_char(start_on, 'FMDD Mon YYYY');
  if start_on <= billing_locked_through() then
    locked_note := ' That month is already locked, so an adjustment will be suggested on the next open month.';
  end if;

  -- Screens signed off on the install form(s): every screen answered "Yes".
  has_signoff := exists (select 1 from installations where project_id = p.id and archived_at is null);
  select count(*) into signoff
  from installations i
  cross join lateral jsonb_array_elements(case when jsonb_typeof(i.locations) = 'array' then i.locations else '[]'::jsonb end) a
  cross join lateral jsonb_array_elements(case when jsonb_typeof(a -> 'screens') = 'array' then a -> 'screens' else jsonb_build_array(a) end) s
  where i.project_id = p.id and i.archived_at is null
    and lower(coalesce(s ->> 'installed', '')) in ('yes', 'true');

  select coalesce(sum(screen_count), 0) into site_total
  from (
    select ps.screen_count from project_sites ps where ps.project_id = p.id and ps.status is distinct from 'cancelled'
    union all
    select p.screen_count where not exists (select 1 from project_sites where project_id = p.id)
  ) x;

  if has_signoff and signoff <> site_total then
    signoff_note := format(' Check the screens: the install sign-off shows %s, the project says %s.', signoff, site_total);
  end if;

  for r in
    select ps.id as site_id, ps.site_name, ps.cost_centre, ps.screen_count
    from project_sites ps
    where ps.project_id = p.id and ps.status is distinct from 'cancelled'
    union all
    select null::uuid, coalesce(nullif(trim(p.site_location), ''), p.title), null::text, p.screen_count
    where not exists (select 1 from project_sites where project_id = p.id)
  loop
    key_ := lower(regexp_replace(btrim(r.site_name), '[[:space:]]+', ' ', 'g'));

    -- Already applied by an earlier completion: never again.
    select * into link from billing_site_projects
    where project_id = p.id and project_site_id is not distinct from r.site_id
    limit 1;
    if link.id is not null then
      if p.cms_change_type in ('new_site', 'extra_screens', 'removed')
         and abs(coalesce(link.screens_delta, 0)) <> coalesce(r.screen_count, 0) then
        perform billing_flag_site(link.billing_site_id,
          format('Project %s was completed again with %s screens (it was %s): check the screens.', ref, coalesce(r.screen_count, 0), abs(coalesce(link.screens_delta, 0))));
        perform billing_result(p, r.site_id, r.site_name, link.billing_site_id, 'flagged',
          format('Already on CMS billing from the first completion. The screens have changed since (%s now, %s then), so finance has been asked to check.', coalesce(r.screen_count, 0), abs(coalesce(link.screens_delta, 0))));
      else
        perform billing_result(p, r.site_id, r.site_name, link.billing_site_id, 'unchanged',
          'Already on CMS billing from an earlier completion: nothing changed.');
      end if;
      continue;
    end if;

    select * into existing from billing_sites where client_id = p.client_id and site_key = key_;
    similar_ := null;
    if existing.id is null then
      select string_agg(site_name, ', ' order by site_name) into similar_
      from billing_sites
      where client_id = p.client_id and billing_loose_key(site_name) = billing_loose_key(r.site_name);
    end if;

    -- ---------- new site ----------
    if p.cms_change_type = 'new_site' and existing.id is null then
      reasons := '{}';
      if similar_ is not null then reasons := reasons || format('A site with a very similar name is already on the list: %s', similar_); end if;
      if ss.default_job_id is null then reasons := reasons || format('The %s sector has no default billing job', sector_label); end if;
      if ss.default_rate_card_id is null then
        reasons := reasons || format('The %s sector has no default rate card', sector_label);
      else
        select exists (select 1 from rate_card_versions where rate_card_id = ss.default_rate_card_id) into card_ok;
        if not card_ok then reasons := reasons || 'The default rate card has no price yet'::text; end if;
      end if;
      if r.screen_count is null then reasons := reasons || 'No screen count'::text; end if;

      -- A similar (not identical) name gets its own record, in Needs review:
      -- finance decides whether it's really the same site.
      insert into billing_sites (client_id, sector_id, site_name, cost_centre, start_date, needs_review, review_reasons, source, notes)
      values (p.client_id, p.sector_id, r.site_name, r.cost_centre, start_on, cardinality(reasons) > 0, reasons, 'project',
              format('From project %s.', ref) || signoff_note)
      returning id into new_id;

      insert into billing_site_terms (billing_site_id, effective_from, installed_screens, billable_screens, job_id, rate_card_id, change_reason)
      values (new_id, start_on, r.screen_count, r.screen_count, ss.default_job_id, ss.default_rate_card_id,
              format('Project %s completed', ref));

      insert into billing_site_projects (billing_site_id, project_id, project_site_id, project_reference, project_title,
        change_type, screens_delta, applied_from, note)
      values (new_id, p.id, r.site_id, p.reference, p.title, 'new_site', r.screen_count, start_on, nullif(trim(signoff_note), ''));

      if cardinality(reasons) > 0 then
        perform billing_result(p, r.site_id, r.site_name, new_id, 'needs_review',
          format('Added to CMS billing for review, from %s: %s.', start_text, array_to_string(reasons, '; ')) || signoff_note || locked_note);
      else
        perform billing_result(p, r.site_id, r.site_name, new_id, 'added',
          format('Added to CMS billing with %s screens, starts %s.', r.screen_count, start_text) || signoff_note || locked_note);
      end if;
      continue;
    end if;

    -- ---------- new site that is already on the list ----------
    if p.cms_change_type = 'new_site' then
      insert into billing_site_projects (billing_site_id, project_id, project_site_id, project_reference, project_title,
        change_type, screens_delta, applied_from, note)
      values (existing.id, p.id, r.site_id, p.reference, p.title, 'new_site', r.screen_count, start_on,
              'Marked as a new site, but the site was already on the list: screens not changed');
      perform billing_flag_site(existing.id,
        format('Project %s says this is a new site with %s screens, but it was already on the list: check the screens.', ref, coalesce(r.screen_count, 0)));
      perform billing_result(p, r.site_id, r.site_name, existing.id, 'needs_review',
        'This site is already on CMS billing, so no second record was made. The project is marked as a new site, so finance has been asked to check the screens.' || signoff_note);
      continue;
    end if;

    -- ---------- changes to a site that isn't on the list ----------
    if existing.id is null then
      perform billing_result(p, r.site_id, r.site_name, null, 'needs_review',
        format('Not on CMS billing: the project says %s, but %s isn''t on the billing list%s. Finance needs to add or match it by hand.',
          case p.cms_change_type when 'extra_screens' then 'extra screens' when 'removed' then 'screens removed' else 'replacement screens' end,
          r.site_name,
          case when similar_ is not null then format(' (a similar name is: %s)', similar_) else '' end));
      continue;
    end if;

    -- ---------- replacement: link only ----------
    if p.cms_change_type = 'replacement' then
      insert into billing_site_projects (billing_site_id, project_id, project_site_id, project_reference, project_title,
        change_type, screens_delta, applied_from)
      values (existing.id, p.id, r.site_id, p.reference, p.title, 'replacement', 0, start_on);
      perform billing_result(p, r.site_id, r.site_name, existing.id, 'linked',
        'Linked to its CMS billing record. Replacement screens, so the screen count is unchanged.');
      continue;
    end if;

    -- ---------- extra screens / screens removed ----------
    if existing.end_date is not null and existing.end_date < start_on then
      insert into billing_site_projects (billing_site_id, project_id, project_site_id, project_reference, project_title,
        change_type, screens_delta, applied_from, note)
      values (existing.id, p.id, r.site_id, p.reference, p.title, p.cms_change_type, 0, start_on, 'Site had ended: screens not changed');
      perform billing_flag_site(existing.id, format('Project %s changes screens here, but billing for this site has ended.', ref));
      perform billing_result(p, r.site_id, r.site_name, existing.id, 'needs_review',
        'This site''s CMS billing has ended, so the screens weren''t changed. Finance has been asked to check.');
      continue;
    end if;

    delta := case when p.cms_change_type = 'removed' then -coalesce(r.screen_count, 0) else coalesce(r.screen_count, 0) end;
    before_count := null;
    select coalesce(billable_screens, 0) into before_count from billing_site_terms
    where billing_site_id = existing.id and effective_from <= start_on order by effective_from desc limit 1;
    after_count := billing_shift_screens(existing.id, start_on, delta,
      format('Project %s: %s %s screen%s', ref, case when delta < 0 then 'removed' else 'added' end, abs(delta), case when abs(delta) = 1 then '' else 's' end));

    insert into billing_site_projects (billing_site_id, project_id, project_site_id, project_reference, project_title,
      change_type, screens_delta, applied_from, note)
    values (existing.id, p.id, r.site_id, p.reference, p.title, p.cms_change_type, delta, start_on, nullif(trim(signoff_note), ''));

    perform billing_result(p, r.site_id, r.site_name, existing.id, 'updated',
      format('CMS billing updated: %s to %s screens from %s.', coalesce(before_count, 0), after_count, start_text) || signoff_note || locked_note);
  end loop;
end;
$$;
revoke all on function public.apply_project_billing(uuid) from public, anon, authenticated;

-- A project reopened after its site has been billed: flag it, change nothing.
create or replace function public.flag_project_reopened(p_project uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  p projects;
  l record;
begin
  select * into p from projects where id = p_project;
  for l in
    select distinct on (bsp.billing_site_id) bsp.billing_site_id, b.site_name
    from billing_site_projects bsp join billing_sites b on b.id = bsp.billing_site_id
    where bsp.project_id = p_project
      and exists (select 1 from billing_run_lines rl where rl.billing_site_id = bsp.billing_site_id)
  loop
    perform billing_flag_site(l.billing_site_id,
      format('Project %s was reopened after this site had been billed: check its screens. Past bills are unchanged.', coalesce(nullif(trim(p.reference), ''), p.title)));
    perform billing_result(p, null, l.site_name, l.billing_site_id, 'flagged',
      'Reopened after this site had been billed: finance has been asked to check it. Past bills are unchanged.');
  end loop;
end;
$$;
revoke all on function public.flag_project_reopened(uuid) from public, anon, authenticated;

-- ============================================================
-- 6. The trigger. Never stops the status change.
-- ============================================================
create or replace function public.project_billing_on_status()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if new.status = 'complete' and old.status is distinct from 'complete' then
    begin
      perform public.apply_project_billing(new.id);
    exception when others then
      perform public.billing_result(new, null, null, null, 'error',
        'CMS billing couldn''t be set up automatically (' || sqlerrm || '). Finance will need to add it by hand.');
    end;
  elsif old.status = 'complete' and new.status is distinct from 'complete' then
    begin
      perform public.flag_project_reopened(new.id);
    exception when others then
      perform public.billing_result(new, null, null, null, 'error',
        'Reopening couldn''t be checked against CMS billing (' || sqlerrm || ').');
    end;
  end if;
  return null;
end;
$$;

drop trigger if exists project_billing_on_status on projects;
create trigger project_billing_on_status
  after update of status on projects
  for each row execute function public.project_billing_on_status();

commit;

-- ============================================================
-- 7. Check it worked
-- ============================================================
-- Should list the two new columns and both triggers.
select 'column' as kind, column_name as name from information_schema.columns
  where table_name = 'projects' and column_name in ('cms_fee_applies', 'cms_change_type')
union all
select 'trigger', tgname from pg_trigger
  where tgrelid = 'public.projects'::regclass and tgname in ('zz_check_project_completion', 'project_billing_on_status');
