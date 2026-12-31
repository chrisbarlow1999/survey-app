-- 075: CMS billing, phase 1 (tables, permissions, history)
--
-- Run once in Supabase → SQL Editor, after 074. Nothing in the app uses these
-- tables yet, so this can go in before or after the phase 1 deploy.
--
-- Replaces the monthly CMS fee spreadsheet. Everything here starts EMPTY:
-- jobs, rate cards and prices are typed in by finance through the app. The only
-- row this file inserts is the default settings row (no money in it).
--
-- WHO SEES WHAT
--   finance          NEW role. Billing only: manages setup, the billing list,
--                    runs and exports. Sees no projects, surveys or client
--                    records, and is given no client grants (a client grant on
--                    its own opens surveys and installations, so section 1
--                    removes any when an account becomes finance).
--   super_admin      everything, as ever.
--   project_manager  reads billing, prices included, for the clients they
--                    have access to. Changes nothing.
--   everyone else    nothing. No anonymous access at all: no public page,
--                    engineer form, self-survey, sign-off or tracking link
--                    reads any of these tables.
--
-- WHAT LIVES WHERE
--   billing_settings         one row: when billing starts after completion,
--                            the go-live date for automatic creation, the
--                            "charge changed by more than X%" check.
--   billing_jobs             what finance bills against.
--   billing_sector_settings  per sector: billing switch (off by default),
--                            "never allowed", default job and rate card.
--   rate_cards / rate_card_versions
--                            a rate card's type is fixed; its prices are
--                            dated versions, so a price change never touches
--                            earlier months.
--   billing_sites            the billing list, one row per billed site. No
--                            money here: screens, rate and status are dated
--                            terms in billing_site_terms.
--   billing_site_projects    which projects a site came from. Also what stops
--                            a project being counted twice (phase 3).
--   billing_runs / billing_run_lines / billing_run_checks
--                            a month's bill. A locked run is frozen: its lines
--                            hold their own copies of every value used.
--   billing_adjustments      late changes and mistakes, applied to an open
--                            month, never to a locked one.
--   billing_history          who changed what, when, old and new values.
--                            Written by trigger; nobody can edit it.
--
-- Money is whole pence (integer / bigint), never floating point. The fee
-- itself is worked out in one place, lib/cmsBilling.js; the database stores
-- inputs and, in locked runs, results.
--
-- Safe to run more than once. All or nothing: if any part fails, none of it
-- is kept.

begin;

-- ============================================================
-- 1. The finance role
-- ============================================================
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles add constraint profiles_role_check
  check (role in ('user', 'project_manager', 'super_admin', 'client_viewer', 'engineer', 'finance'));

create or replace function public.is_finance()
returns boolean
language sql security definer stable
set search_path = public
as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'finance');
$$;

-- Can change billing: finance and super admins.
create or replace function public.can_manage_billing()
returns boolean
language sql security definer stable
set search_path = public
as $$
  select public.is_super_admin() or public.is_finance();
$$;

-- Can read billing in general (jobs, rate cards, settings): the above plus PMs.
create or replace function public.can_view_billing()
returns boolean
language sql security definer stable
set search_path = public
as $$
  select public.can_manage_billing()
      or exists (select 1 from profiles where id = auth.uid() and role = 'project_manager');
$$;

-- Can read one client's billed sites: finance and super admins for every
-- client, PMs for the clients they've been given.
create or replace function public.can_view_billing_client(p_client uuid)
returns boolean
language sql security definer stable
set search_path = public
as $$
  select public.can_manage_billing()
      or (exists (select 1 from profiles where id = auth.uid() and role = 'project_manager')
          and public.has_client_access(p_client));
$$;

revoke all on function public.is_finance() from public, anon;
revoke all on function public.can_manage_billing() from public, anon;
revoke all on function public.can_view_billing() from public, anon;
revoke all on function public.can_view_billing_client(uuid) from public, anon;
grant execute on function public.is_finance() to authenticated;
grant execute on function public.can_manage_billing() to authenticated;
grant execute on function public.can_view_billing() to authenticated;
grant execute on function public.can_view_billing_client(uuid) to authenticated;

-- Finance gets no client grants. Surveys and installations are readable by
-- anyone with a grant for the client (010, 013), so a PM moved to finance
-- would otherwise keep reading them.
create or replace function public.clear_finance_client_grants()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if new.role = 'finance' then
    delete from profile_clients where profile_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists clear_finance_client_grants on profiles;
create trigger clear_finance_client_grants
  after insert or update of role on profiles
  for each row execute function public.clear_finance_client_grants();

create or replace function public.refuse_finance_client_grant()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if exists (select 1 from profiles where id = new.profile_id and role = 'finance') then
    raise exception 'Finance accounts don''t get client access: they see billing only.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists refuse_finance_client_grant on profile_clients;
create trigger refuse_finance_client_grant
  before insert or update on profile_clients
  for each row execute function public.refuse_finance_client_grant();

-- Billing lines show the sector's name, so finance needs to read sectors
-- (names only matter; there's nothing else in the table).
drop policy if exists "Billing can view sectors" on client_sectors;
create policy "Billing can view sectors"
  on client_sectors for select using (public.can_manage_billing());

-- ============================================================
-- 2. History (before the tables, so their triggers can use it)
-- ============================================================
create table if not exists billing_history (
  id bigint generated always as identity primary key,
  table_name text not null,
  record_id text,
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  changed_at timestamptz not null default now(),
  changed_by uuid,
  -- Kept as text: finance can't read other people's profiles, and the name
  -- should survive the account being removed.
  changed_by_name text,
  old_row jsonb,
  new_row jsonb,
  reason text
);

create index if not exists billing_history_record_idx on billing_history (table_name, record_id, changed_at desc);
create index if not exists billing_history_changed_at_idx on billing_history (changed_at desc);

alter table billing_history enable row level security;

-- Read-only for finance and super admins. No insert, update or delete rules,
-- and the privileges are taken away too: only the trigger below writes here.
drop policy if exists "Billing managers can read history" on billing_history;
create policy "Billing managers can read history"
  on billing_history for select using (public.can_manage_billing());

revoke insert, update, delete, truncate on billing_history from public, anon, authenticated;

create or replace function public.log_billing_change()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_old jsonb;
  v_new jsonb;
begin
  if tg_op in ('UPDATE', 'DELETE') then v_old := to_jsonb(old); end if;
  if tg_op in ('INSERT', 'UPDATE') then v_new := to_jsonb(new); end if;
  if tg_op = 'UPDATE' and v_old = v_new then
    return null;
  end if;

  insert into billing_history (table_name, record_id, action, changed_by, changed_by_name, old_row, new_row, reason)
  values (
    tg_table_name,
    coalesce(v_new ->> 'id', v_old ->> 'id', v_new ->> 'sector_id', v_old ->> 'sector_id'),
    tg_op,
    auth.uid(),
    (select full_name from profiles where id = auth.uid()),
    v_old,
    v_new,
    coalesce(v_new ->> 'change_reason', v_new ->> 'end_reason', v_new ->> 'reason',
             v_new ->> 'custom_reason', v_new ->> 'screens_reason')
  );
  return null;
end;
$$;

-- ============================================================
-- 3. Setup: settings, jobs, sectors, rate cards
-- ============================================================
create table if not exists billing_settings (
  id boolean primary key default true check (id),
  -- When billing starts after a project completes:
  --   next_month       the 1st of the month after completion (default)
  --   same_month_full  the 1st of the month it completed in
  --   same_month_days  the completion date itself, charged by days
  start_rule text not null default 'next_month'
    check (start_rule in ('next_month', 'same_month_full', 'same_month_days')),
  -- Projects completed on or after this date create billing records
  -- automatically (phase 3). Empty means automatic creation is off.
  auto_go_live date,
  -- The monthly run warns when a site's charge moves by more than this
  -- percentage, leaving out the effect of days in the month.
  change_alert_pct numeric(6, 2) not null default 10 check (change_alert_pct >= 0),
  updated_at timestamptz not null default now()
);

insert into billing_settings (id) values (true) on conflict (id) do nothing;

create table if not exists billing_jobs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  reference text check (reference is null or length(reference) <= 60),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create unique index if not exists billing_jobs_name_key on billing_jobs (lower(trim(name)));

-- A rate card's type never changes: changing it would reprice every month it
-- was used. Make a new card instead.
create table if not exists rate_cards (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  rate_type text not null check (rate_type in (
    'per_screen_monthly',  -- per_screen_pence × billable screens, a month
    'per_site_monthly',    -- fixed_pence a month, whatever the screens
    'annual_screens',      -- (fixed_pence + per_screen_pence × screens) a year
    'annual_fixed'         -- fixed_pence a year
  )),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create unique index if not exists rate_cards_name_key on rate_cards (lower(trim(name)));

-- Prices, from a date. A price change is a new row; earlier months keep using
-- the row that applied to them.
create table if not exists rate_card_versions (
  id uuid primary key default gen_random_uuid(),
  rate_card_id uuid not null references rate_cards(id) on delete restrict,
  effective_from date not null,
  fixed_pence integer check (fixed_pence is null or fixed_pence between 0 and 100000000),
  per_screen_pence integer check (per_screen_pence is null or per_screen_pence between 0 and 100000000),
  -- Annual cards only: 'daily' charges annual ÷ 365 × days in the month (365
  -- in leap years too); 'twelfths' charges annual ÷ 12.
  annual_method text not null default 'daily' check (annual_method in ('daily', 'twelfths')),
  change_reason text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (rate_card_id, effective_from)
);

create or replace function public.check_rate_card_version()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  t text := (select rate_type from rate_cards where id = new.rate_card_id);
begin
  if t in ('per_screen_monthly') and new.per_screen_pence is null then
    raise exception 'A per-screen rate needs a price per screen.' using errcode = 'check_violation';
  end if;
  if t in ('per_site_monthly', 'annual_fixed') and new.fixed_pence is null then
    raise exception 'This rate needs a fixed amount.' using errcode = 'check_violation';
  end if;
  if t = 'annual_screens' and (new.fixed_pence is null or new.per_screen_pence is null) then
    raise exception 'An annual by-screens rate needs a base fee (0 is fine) and a price per screen.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists check_rate_card_version on rate_card_versions;
create trigger check_rate_card_version
  before insert or update on rate_card_versions
  for each row execute function public.check_rate_card_version();

create or replace function public.keep_rate_type()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.rate_type is distinct from old.rate_type then
    raise exception 'A rate card''s type can''t be changed. Make a new rate card instead.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists keep_rate_type on rate_cards;
create trigger keep_rate_type
  before update of rate_type on rate_cards
  for each row execute function public.keep_rate_type();

create table if not exists billing_sector_settings (
  sector_id uuid primary key references client_sectors(id) on delete cascade,
  -- Off by default: nothing is created or billed for a sector until finance
  -- switches it on.
  enabled boolean not null default false,
  -- Some sectors may never be billed here. While this is false the switch
  -- can't be turned on.
  allowed boolean not null default true,
  default_job_id uuid references billing_jobs(id) on delete set null,
  default_rate_card_id uuid references rate_cards(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (allowed or not enabled)
);

-- ============================================================
-- 4. The billing list
-- ============================================================
create table if not exists billing_sites (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients(id) on delete restrict,
  sector_id uuid references client_sectors(id) on delete set null,
  site_name text not null check (length(trim(site_name)) between 1 and 200),
  -- The same loose match as Site History (lib/siteName.js, 028): trim,
  -- lowercase, collapse spaces. One record per site per client.
  site_key text generated always as (lower(regexp_replace(btrim(site_name), '[[:space:]]+', ' ', 'g'))) stored,
  -- Several areas of one site billed together as one, listed here.
  areas text check (areas is null or length(areas) <= 2000),
  cost_centre text check (cost_centre is null or length(cost_centre) <= 100),
  start_date date not null,
  end_date date,
  end_reason text,
  -- Separate from the dated status in billing_site_terms: a record anything
  -- is missing or unclear on waits here until finance has looked at it.
  needs_review boolean not null default true,
  review_reasons text[] not null default '{}',
  source text not null default 'manual' check (source in ('manual', 'project', 'import')),
  notes text check (notes is null or length(notes) <= 5000),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  check (end_date is null or end_date >= start_date),
  check (end_date is null or length(trim(coalesce(end_reason, ''))) > 0)
);

create unique index if not exists billing_sites_client_site_key on billing_sites (client_id, site_key);
create index if not exists billing_sites_sector_idx on billing_sites (sector_id);

-- Screens, rate, job and status, from a date. A change is a new row with its
-- own date; the rows before it are the history.
create table if not exists billing_site_terms (
  id uuid primary key default gen_random_uuid(),
  billing_site_id uuid not null references billing_sites(id) on delete cascade,
  effective_from date not null,
  installed_screens integer check (installed_screens is null or installed_screens between 0 and 10000),
  billable_screens integer check (billable_screens is null or billable_screens between 0 and 10000),
  screens_reason text,
  job_id uuid references billing_jobs(id) on delete restrict,
  -- One or the other: a rate card, or a custom monthly amount with a reason.
  rate_card_id uuid references rate_cards(id) on delete restrict,
  custom_monthly_pence integer check (custom_monthly_pence is null or custom_monthly_pence between 0 and 100000000),
  custom_reason text,
  status text not null default 'active' check (status in ('active', 'on_hold', 'ended')),
  -- Months the site pays in (1 = January). All twelve unless it's seasonal.
  charging_months smallint[] not null default '{1,2,3,4,5,6,7,8,9,10,11,12}',
  frequency text not null default 'monthly' check (frequency in ('monthly', 'annual_advance')),
  billing_month smallint check (billing_month is null or billing_month between 1 and 12),
  change_reason text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (billing_site_id, effective_from),
  check (rate_card_id is null or custom_monthly_pence is null),
  check (custom_monthly_pence is null or length(trim(coalesce(custom_reason, ''))) > 0),
  check (installed_screens is null or billable_screens is null or installed_screens = billable_screens
         or length(trim(coalesce(screens_reason, ''))) > 0),
  check (frequency = 'monthly' or billing_month is not null),
  check (cardinality(charging_months) between 1 and 12 and charging_months <@ '{1,2,3,4,5,6,7,8,9,10,11,12}'::smallint[])
);

create index if not exists billing_site_terms_site_idx on billing_site_terms (billing_site_id, effective_from);

-- Which projects a site came from, and what each one changed. One row per
-- project site (or per project, for a project with no sites), so completing
-- the same project twice can't add its screens twice (phase 3).
create table if not exists billing_site_projects (
  id uuid primary key default gen_random_uuid(),
  billing_site_id uuid not null references billing_sites(id) on delete cascade,
  project_id uuid references projects(id) on delete set null,
  project_site_id uuid references project_sites(id) on delete set null,
  -- Copies, so the link still reads sensibly if the project is deleted, and
  -- finance (who can't read projects) can see what it was.
  project_reference text,
  project_title text,
  change_type text not null check (change_type in ('new_site', 'extra_screens', 'replacement', 'removed', 'manual')),
  screens_delta integer,
  applied_from date,
  note text,
  created_at timestamptz not null default now()
);

create unique index if not exists billing_site_projects_once
  on billing_site_projects (project_id, project_site_id) nulls not distinct
  where project_id is not null;
create index if not exists billing_site_projects_site_idx on billing_site_projects (billing_site_id);

-- ============================================================
-- 5. Monthly runs
-- ============================================================
create table if not exists billing_runs (
  id uuid primary key default gen_random_uuid(),
  month date not null unique check (extract(day from month) = 1),
  status text not null default 'draft' check (status in ('draft', 'locked')),
  total_pence bigint,
  calculated_at timestamptz,
  calculated_by uuid,
  locked_at timestamptz,
  locked_by uuid,
  locked_by_name text,
  created_at timestamptz not null default now()
);

-- One line per site. Every value used is copied in, so later edits to the
-- site, job or rate card can never change a locked month.
create table if not exists billing_run_lines (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references billing_runs(id) on delete cascade,
  -- restrict: a site that has been billed can never be deleted.
  billing_site_id uuid not null references billing_sites(id) on delete restrict,
  client_id uuid not null,
  site_name text not null,
  client_name text,
  sector_name text,
  job_id uuid,
  job_name text,
  job_reference text,
  cost_centre text,
  billable_screens integer,
  rate_type text,
  rate_label text,
  fixed_pence integer,
  per_screen_pence integer,
  annual_method text,
  days_charged integer,
  days_in_month integer,
  amount_pence bigint not null,
  note text,
  -- The "what changed since last month" split for this site.
  changes jsonb not null default '{}'::jsonb,
  unique (run_id, billing_site_id)
);

create index if not exists billing_run_lines_site_idx on billing_run_lines (billing_site_id);

create table if not exists billing_run_checks (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references billing_runs(id) on delete cascade,
  kind text not null,
  -- 'block' stops the month being locked; 'warn' can be accepted with a note.
  severity text not null check (severity in ('block', 'warn')),
  billing_site_id uuid references billing_sites(id) on delete set null,
  message text not null,
  accepted_at timestamptz,
  accepted_by uuid,
  accepted_by_name text,
  accept_note text,
  check (accepted_at is null or (severity = 'warn' and length(trim(coalesce(accept_note, ''))) > 0))
);

create index if not exists billing_run_checks_run_idx on billing_run_checks (run_id);

-- Late completions and mistakes found after locking: a signed amount on the
-- next open month. Needs a reason and a finance approval.
create table if not exists billing_adjustments (
  id uuid primary key default gen_random_uuid(),
  billing_site_id uuid not null references billing_sites(id) on delete restrict,
  apply_month date not null check (extract(day from apply_month) = 1),
  -- The locked month the adjustment corrects, if any.
  relates_to_month date check (relates_to_month is null or extract(day from relates_to_month) = 1),
  amount_pence bigint not null,
  reason text not null check (length(trim(reason)) between 1 and 2000),
  status text not null default 'suggested' check (status in ('suggested', 'approved', 'rejected')),
  suggested_at timestamptz not null default now(),
  suggested_by uuid default auth.uid(),
  decided_at timestamptz,
  decided_by uuid,
  decided_by_name text
);

create index if not exists billing_adjustments_month_idx on billing_adjustments (apply_month);

-- Locked is final. A locked run can't be edited, recalculated or deleted, and
-- neither can its lines or checks. Locking needs every blocking check gone and
-- every warning accepted.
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
    new.locked_at := now();
    new.locked_by := auth.uid();
    new.locked_by_name := (select full_name from profiles where id = auth.uid());
    new.total_pence := (select coalesce(sum(amount_pence), 0) from billing_run_lines where run_id = new.id);
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists guard_billing_run on billing_runs;
create trigger guard_billing_run
  before insert or update or delete on billing_runs
  for each row execute function public.guard_billing_run();

create or replace function public.guard_billing_run_child()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_run uuid;
begin
  if tg_op = 'DELETE' then v_run := old.run_id; else v_run := new.run_id; end if;
  if exists (select 1 from billing_runs where id = v_run and status = 'locked')
     or (tg_op = 'UPDATE' and exists (select 1 from billing_runs where id = old.run_id and status = 'locked')) then
    raise exception 'This month is locked and can''t be changed.' using errcode = 'check_violation';
  end if;
  if tg_table_name = 'billing_run_checks' and tg_op = 'UPDATE'
     and new.accepted_at is not null and old.accepted_at is null then
    new.accepted_by := auth.uid();
    new.accepted_by_name := (select full_name from profiles where id = auth.uid());
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists guard_billing_run_lines on billing_run_lines;
create trigger guard_billing_run_lines
  before insert or update or delete on billing_run_lines
  for each row execute function public.guard_billing_run_child();

drop trigger if exists guard_billing_run_checks on billing_run_checks;
create trigger guard_billing_run_checks
  before insert or update or delete on billing_run_checks
  for each row execute function public.guard_billing_run_child();

-- Adjustments go on open months only, and are frozen once their month locks.
-- Who approved one is filled in here, not trusted from the browser.
create or replace function public.guard_billing_adjustment()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if tg_op in ('UPDATE', 'DELETE')
     and exists (select 1 from billing_runs where month = old.apply_month and status = 'locked') then
    raise exception 'That adjustment is in a locked month and can''t be changed.' using errcode = 'check_violation';
  end if;
  if tg_op in ('INSERT', 'UPDATE')
     and exists (select 1 from billing_runs where month = new.apply_month and status = 'locked') then
    raise exception 'Adjustments can only go on a month that isn''t locked yet.' using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    new.decided_at := case when new.status = 'suggested' then null else now() end;
    new.decided_by := case when new.status = 'suggested' then null else auth.uid() end;
    new.decided_by_name := case when new.status = 'suggested' then null
                                else (select full_name from profiles where id = auth.uid()) end;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists guard_billing_adjustment on billing_adjustments;
create trigger guard_billing_adjustment
  before insert or update or delete on billing_adjustments
  for each row execute function public.guard_billing_adjustment();

-- ============================================================
-- 6. Who can read and change what
-- ============================================================
alter table billing_settings enable row level security;
alter table billing_jobs enable row level security;
alter table rate_cards enable row level security;
alter table rate_card_versions enable row level security;
alter table billing_sector_settings enable row level security;
alter table billing_sites enable row level security;
alter table billing_site_terms enable row level security;
alter table billing_site_projects enable row level security;
alter table billing_runs enable row level security;
alter table billing_run_lines enable row level security;
alter table billing_run_checks enable row level security;
alter table billing_adjustments enable row level security;

-- Setup tables: PMs, finance and super admins read; finance and super admins change.
do $$
declare
  t text;
begin
  foreach t in array array['billing_settings', 'billing_jobs', 'rate_cards', 'rate_card_versions',
                           'billing_sector_settings', 'billing_runs']
  loop
    execute format('drop policy if exists "Billing viewers can read" on %I', t);
    execute format('create policy "Billing viewers can read" on %I for select using (public.can_view_billing())', t);
    execute format('drop policy if exists "Billing managers can insert" on %I', t);
    execute format('create policy "Billing managers can insert" on %I for insert with check (public.can_manage_billing())', t);
    execute format('drop policy if exists "Billing managers can update" on %I', t);
    execute format('create policy "Billing managers can update" on %I for update using (public.can_manage_billing()) with check (public.can_manage_billing())', t);
    execute format('drop policy if exists "Billing managers can delete" on %I', t);
    execute format('create policy "Billing managers can delete" on %I for delete using (public.can_manage_billing())', t);
  end loop;
end $$;

-- The settings row is never deleted, only changed.
drop policy if exists "Billing managers can delete" on billing_settings;
drop policy if exists "Billing managers can insert" on billing_settings;

-- Site-level tables: PMs only for their own clients.
drop policy if exists "Billing viewers can read" on billing_sites;
create policy "Billing viewers can read" on billing_sites
  for select using (public.can_view_billing_client(client_id));

create or replace function public.can_view_billing_site(p_site uuid)
returns boolean
language sql security definer stable
set search_path = public
as $$
  select exists (
    select 1 from billing_sites s
    where s.id = p_site and public.can_view_billing_client(s.client_id)
  );
$$;
revoke all on function public.can_view_billing_site(uuid) from public, anon;
grant execute on function public.can_view_billing_site(uuid) to authenticated;

drop policy if exists "Billing viewers can read" on billing_site_terms;
create policy "Billing viewers can read" on billing_site_terms
  for select using (public.can_view_billing_site(billing_site_id));
drop policy if exists "Billing viewers can read" on billing_site_projects;
create policy "Billing viewers can read" on billing_site_projects
  for select using (public.can_view_billing_site(billing_site_id));
drop policy if exists "Billing viewers can read" on billing_run_checks;
create policy "Billing viewers can read" on billing_run_checks
  for select using (public.can_manage_billing()
                    or (billing_site_id is not null and public.can_view_billing_site(billing_site_id)));
drop policy if exists "Billing viewers can read" on billing_adjustments;
create policy "Billing viewers can read" on billing_adjustments
  for select using (public.can_view_billing_site(billing_site_id));
drop policy if exists "Billing viewers can read" on billing_run_lines;
create policy "Billing viewers can read" on billing_run_lines
  for select using (public.can_view_billing_client(client_id));

do $$
declare
  t text;
begin
  foreach t in array array['billing_sites', 'billing_site_terms', 'billing_site_projects',
                           'billing_run_lines', 'billing_run_checks', 'billing_adjustments']
  loop
    execute format('drop policy if exists "Billing managers can insert" on %I', t);
    execute format('create policy "Billing managers can insert" on %I for insert with check (public.can_manage_billing())', t);
    execute format('drop policy if exists "Billing managers can update" on %I', t);
    execute format('create policy "Billing managers can update" on %I for update using (public.can_manage_billing()) with check (public.can_manage_billing())', t);
    execute format('drop policy if exists "Billing managers can delete" on %I', t);
    execute format('create policy "Billing managers can delete" on %I for delete using (public.can_manage_billing())', t);
  end loop;
end $$;

-- Nothing here is ever readable without signing in.
revoke all on billing_settings, billing_jobs, rate_cards, rate_card_versions, billing_sector_settings,
  billing_sites, billing_site_terms, billing_site_projects, billing_runs, billing_run_lines,
  billing_run_checks, billing_adjustments, billing_history
  from anon;

-- ============================================================
-- 7. History triggers
-- ============================================================
-- Run lines are left out: they are calculations, rewritten on every draft
-- recalculation, and frozen once locked. The run itself (locking) is logged.
do $$
declare
  t text;
begin
  foreach t in array array['billing_settings', 'billing_jobs', 'rate_cards', 'rate_card_versions',
                           'billing_sector_settings', 'billing_sites', 'billing_site_terms',
                           'billing_site_projects', 'billing_runs', 'billing_run_checks',
                           'billing_adjustments']
  loop
    execute format('drop trigger if exists log_billing_change on %I', t);
    execute format('create trigger log_billing_change after insert or update or delete on %I
                    for each row execute function public.log_billing_change()', t);
  end loop;
end $$;

commit;

-- ============================================================
-- 8. Check it worked
-- ============================================================
-- Should list 13 tables, each with RLS on (true).
select c.relname as table_name, c.relrowsecurity as rls_on
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('billing_settings', 'billing_jobs', 'rate_cards', 'rate_card_versions',
                    'billing_sector_settings', 'billing_sites', 'billing_site_terms',
                    'billing_site_projects', 'billing_runs', 'billing_run_lines',
                    'billing_run_checks', 'billing_adjustments', 'billing_history')
order by c.relname;
