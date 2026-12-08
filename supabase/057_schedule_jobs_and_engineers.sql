-- Run this once in Supabase → SQL Editor, after 056.
--
-- Reworks the schedule from "project installs by firm" into a planner for
-- every job the teams go out on.
--
-- 1. ENGINEER ACCOUNTS
--    A fourth role, 'engineer', for Linney's own engineers. They can sign in
--    and see the jobs they're on (my_schedule() below) and use the engineer
--    forms — nothing else. They are NOT internal staff (is_internal_staff()
--    is unchanged), so every project, client and report stays out of reach.
--
-- 2. JOBS THAT AREN'T PART OF A PROJECT
--    schedule_jobs: what the PMs used to add to Planner as a task — a visit, a
--    callout, maintenance, another team's job. Its own date(s), times, team,
--    engineers, site, address and notes. It can optionally point at a client
--    or project, but doesn't have to.
--
-- 3. SURVEY AND INSTALL BY DIFFERENT TEAMS, AND NAMED ENGINEERS
--    Sites (and projects without sites) get a survey team beside the survey
--    date, so one firm can survey and another install, and a list of named
--    engineers for each, for when the team is our own.
--
-- 4. ONE FEED FOR THE SCHEDULE
--    schedule_entries: every install booking, every booked survey and every
--    schedule job, as one list the calendar and map read.

-- ============================================================
-- 1. The engineer role
-- ============================================================
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles add constraint profiles_role_check
  check (role in ('user', 'super_admin', 'client_viewer', 'engineer'));

-- PMs need the list of engineers to assign them. Engineers' own rows only;
-- client viewers still see nobody.
drop policy if exists "Internal staff can view engineer profiles" on profiles;
create policy "Internal staff can view engineer profiles"
  on profiles for select
  using (public.is_internal_staff() and role = 'engineer');

-- ============================================================
-- 2. Schedule jobs
-- ============================================================
create table if not exists schedule_jobs (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 200),
  -- What sort of job: shown as a tag on the calendar.
  kind text not null default 'visit' check (kind in ('install', 'survey', 'visit', 'maintenance', 'other')),
  -- Same rule as installs (054): the first day, plus any further days.
  job_date date,
  extra_dates date[] not null default '{}',
  start_time time,
  end_time time,
  -- The firm or team going, by name like everywhere else (050).
  team text check (team is null or length(team) between 1 and 80),
  -- Named engineers (profiles with role 'engineer'). Usually two go together.
  engineer_ids uuid[] not null default '{}',
  client_id uuid references clients(id) on delete set null,
  project_id uuid references projects(id) on delete set null,
  project_site_id uuid references project_sites(id) on delete set null,
  site_name text check (site_name is null or length(site_name) <= 200),
  address text check (address is null or length(address) <= 500),
  contact text check (contact is null or length(contact) <= 300),
  notes text check (notes is null or length(notes) <= 5000),
  -- planned / complete / cancelled: the last two match the project words, so
  -- the schedule's Open / Closed filter treats jobs the same way.
  status text not null default 'planned' check (status in ('planned', 'complete', 'cancelled')),
  owner_id uuid references profiles(id) on delete set null,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint schedule_jobs_extra_dates_valid check (
    cardinality(extra_dates) = 0
    or (job_date is not null and job_date < all(extra_dates) and cardinality(extra_dates) <= 31)
  ),
  constraint schedule_jobs_times_ordered check (
    start_time is null or end_time is null or end_time > start_time
  ),
  constraint schedule_jobs_times_need_date check (
    job_date is not null or (start_time is null and end_time is null)
  )
);

create index if not exists schedule_jobs_date_idx on schedule_jobs (job_date);
create index if not exists schedule_jobs_engineers_idx on schedule_jobs using gin (engineer_ids);

alter table schedule_jobs enable row level security;

-- Internal staff plan everything. A job tied to a client follows that client's
-- access rules; one with no client is visible to all internal staff.
drop policy if exists "Internal staff manage schedule jobs" on schedule_jobs;
create policy "Internal staff manage schedule jobs"
  on schedule_jobs for all
  using (
    public.is_super_admin()
    or (public.is_internal_staff() and (client_id is null or public.has_client_access(client_id)))
  )
  with check (
    public.is_super_admin()
    or (public.is_internal_staff() and (client_id is null or public.has_client_access(client_id)))
  );

grant select, insert, update, delete on schedule_jobs to authenticated;

create or replace function public.touch_schedule_job()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists schedule_jobs_touch on schedule_jobs;
create trigger schedule_jobs_touch
  before update on schedule_jobs
  for each row execute function public.touch_schedule_job();

-- ============================================================
-- 3. Survey team and named engineers on sites and projects
-- ============================================================
alter table project_sites add column if not exists survey_company text;
alter table project_sites add column if not exists survey_engineer_ids uuid[] not null default '{}';
alter table project_sites add column if not exists install_engineer_ids uuid[] not null default '{}';
alter table projects add column if not exists survey_company text;
alter table projects add column if not exists survey_engineer_ids uuid[] not null default '{}';
alter table projects add column if not exists install_engineer_ids uuid[] not null default '{}';

alter table project_sites drop constraint if exists project_sites_survey_company_len;
alter table project_sites add constraint project_sites_survey_company_len
  check (survey_company is null or length(survey_company) between 1 and 80);
alter table projects drop constraint if exists projects_survey_company_len;
alter table projects add constraint projects_survey_company_len
  check (survey_company is null or length(survey_company) between 1 and 80);

-- Renaming a firm (050) renames it on survey teams and schedule jobs too.
create or replace function public.rename_engineer_company(p_id uuid, p_name text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  old_name text;
  new_name text := trim(coalesce(p_name, ''));
  n_surveys integer;
  n_installs integer;
  n_visits integer;
  n_sites integer;
  n_projects integer;
  n_jobs integer;
begin
  if not public.is_super_admin() then
    raise exception 'Only super admins can rename engineer companies.' using errcode = 'insufficient_privilege';
  end if;
  if length(new_name) not between 1 and 80 then
    raise exception 'A firm''s name must be 1–80 characters.' using errcode = 'check_violation';
  end if;

  old_name := (select name from engineer_companies where id = p_id);
  if old_name is null then
    raise exception 'That firm no longer exists.' using errcode = 'no_data_found';
  end if;
  if old_name = new_name then
    return jsonb_build_object('surveys', 0, 'installations', 0, 'visits', 0, 'sites', 0, 'projects', 0, 'jobs', 0);
  end if;

  perform set_config('app.engineer_company_rename', 'on', true);
  update engineer_companies set name = new_name where id = p_id;

  update surveys       set engineer_company = new_name where engineer_company = old_name;
  get diagnostics n_surveys = row_count;
  update installations set engineer_company = new_name where engineer_company = old_name;
  get diagnostics n_installs = row_count;
  update visits        set engineer_company = new_name where engineer_company = old_name;
  get diagnostics n_visits = row_count;

  update project_sites set install_company = new_name where install_company = old_name;
  get diagnostics n_sites = row_count;
  update project_sites set survey_company = new_name where survey_company = old_name;
  perform set_config('app.site_install_sync', 'on', true);
  update projects set install_company = new_name where install_company = old_name;
  get diagnostics n_projects = row_count;
  update projects set survey_company = new_name where survey_company = old_name;
  perform set_config('app.site_install_sync', 'off', true);
  update schedule_jobs set team = new_name where team = old_name;
  get diagnostics n_jobs = row_count;
  perform set_config('app.engineer_company_rename', 'off', true);

  return jsonb_build_object('surveys', n_surveys, 'installations', n_installs, 'visits', n_visits,
                            'sites', n_sites, 'projects', n_projects, 'jobs', n_jobs);
end;
$$;

-- ============================================================
-- 4. One feed for the schedule
-- ============================================================
-- One row per thing on the calendar:
--   install  a booked install — a site, or a project with no sites (046)
--   survey   a booked survey — the same, from survey_date (056)
--   job      a schedule job (above), whose own kind says what it is
-- `source` says which, `kind` what to call it. security_invoker, so the
-- caller's own access applies: engineers see none of it (they use
-- my_schedule() instead) and staff see what they'd see anyway.
drop view if exists public.schedule_entries;
create view public.schedule_entries
with (security_invoker = true)
as
  -- Installs
  select
    'install:' || j.job_key           as entry_key,
    'project'::text                   as source,
    'install'::text                   as kind,
    null::uuid                        as job_id,
    j.project_id, j.site_id, j.title, p.reference, j.site_location,
    j.status, j.site_status, j.client_id, j.sector_id, j.owner_id, j.archived_at,
    j.install_date                    as start_date,
    j.install_extra_dates             as extra_dates,
    j.install_last_date               as last_date,
    j.install_start_time              as start_time,
    j.install_end_time                as end_time,
    j.install_company                 as team,
    coalesce(s.install_engineer_ids, p.install_engineer_ids, '{}') as engineer_ids,
    j.screen_count,
    coalesce(s.address, p.address)    as address
  from install_jobs j
  join projects p on p.id = j.project_id
  left join project_sites s on s.id = j.site_id
  union all
  -- Surveys at sites
  select
    'survey:site:' || s.id, 'project', 'survey', null,
    p.id, s.id, p.title, p.reference, s.site_name,
    p.status, s.status, p.client_id, p.sector_id, p.owner_id, p.archived_at,
    s.survey_date, '{}'::date[], s.survey_date, null::time, null::time,
    s.survey_company, s.survey_engineer_ids, s.screen_count,
    coalesce(s.address, p.address)
  from project_sites s
  join projects p on p.id = s.project_id
  where s.survey_date is not null
  union all
  -- Surveys on projects without sites
  select
    'survey:project:' || p.id, 'project', 'survey', null,
    p.id, null, p.title, p.reference, p.site_location,
    p.status, null, p.client_id, p.sector_id, p.owner_id, p.archived_at,
    p.survey_date, '{}'::date[], p.survey_date, null::time, null::time,
    p.survey_company, p.survey_engineer_ids, p.screen_count, p.address
  from projects p
  where p.survey_date is not null
    and not exists (select 1 from project_sites s where s.project_id = p.id)
  union all
  -- Schedule jobs
  select
    'job:' || sj.id, 'job', sj.kind, sj.id,
    sj.project_id, sj.project_site_id, sj.title, p.reference,
    coalesce(sj.site_name, s.site_name, p.site_location),
    sj.status, null, sj.client_id, p.sector_id, sj.owner_id, null::timestamptz,
    sj.job_date, sj.extra_dates,
    coalesce((select max(d) from unnest(sj.extra_dates) d), sj.job_date),
    sj.start_time, sj.end_time, sj.team, sj.engineer_ids, null::integer,
    coalesce(sj.address, s.address, p.address)
  from schedule_jobs sj
  left join projects p on p.id = sj.project_id
  left join project_sites s on s.id = sj.project_site_id;

grant select on public.schedule_entries to authenticated;

-- ============================================================
-- 5. An engineer's own jobs
-- ============================================================
-- Everything the signed-in engineer is named on between two dates: installs,
-- surveys and schedule jobs, with where to go and who to ask for. Security
-- definer so it can read the bookings an engineer otherwise can't, and it
-- only ever returns rows naming auth.uid(). Never notes, values or anything
-- else from the project.
create or replace function public.my_schedule(p_from date, p_to date)
returns table (
  entry_key text, kind text, title text, site_name text, address text, contact text, notes text,
  start_date date, extra_dates date[], start_time time, end_time time, team text,
  engineers text[], status text
)
language sql
security definer
stable
set search_path = public
as $$
  with mine as (
    -- Site installs
    select 'install:site:' || s.id as entry_key, 'install' as kind, p.title, s.site_name,
      coalesce(s.address, p.address) as address,
      nullif(concat_ws(' · ', s.manager_name, s.manager_phone), '') as contact,
      null::text as notes, s.install_date as start_date, s.install_extra_dates as extra_dates,
      s.install_start_time as start_time, s.install_end_time as end_time, s.install_company as team,
      s.install_engineer_ids as engineer_ids, s.status
    from project_sites s join projects p on p.id = s.project_id
    where p.archived_at is null and s.install_date is not null and auth.uid() = any(s.install_engineer_ids)
    union all
    -- Project installs (no sites)
    select 'install:project:' || p.id, 'install', p.title, p.site_location, p.address, null, null,
      p.install_date, p.install_extra_dates, p.install_start_time, p.install_end_time, p.install_company,
      p.install_engineer_ids, p.status
    from projects p
    where p.archived_at is null and p.install_date is not null and auth.uid() = any(p.install_engineer_ids)
      and not exists (select 1 from project_sites s where s.project_id = p.id)
    union all
    -- Site surveys
    select 'survey:site:' || s.id, 'survey', p.title, s.site_name, coalesce(s.address, p.address),
      nullif(concat_ws(' · ', s.manager_name, s.manager_phone), ''), null,
      s.survey_date, '{}'::date[], null::time, null::time, s.survey_company, s.survey_engineer_ids, s.status
    from project_sites s join projects p on p.id = s.project_id
    where p.archived_at is null and s.survey_date is not null and auth.uid() = any(s.survey_engineer_ids)
    union all
    -- Project surveys (no sites)
    select 'survey:project:' || p.id, 'survey', p.title, p.site_location, p.address, null, null,
      p.survey_date, '{}'::date[], null::time, null::time, p.survey_company, p.survey_engineer_ids, p.status
    from projects p
    where p.archived_at is null and p.survey_date is not null and auth.uid() = any(p.survey_engineer_ids)
      and not exists (select 1 from project_sites s where s.project_id = p.id)
    union all
    -- Schedule jobs
    select 'job:' || sj.id, sj.kind, sj.title, coalesce(sj.site_name, s.site_name, p.site_location),
      coalesce(sj.address, s.address, p.address), sj.contact, sj.notes,
      sj.job_date, sj.extra_dates, sj.start_time, sj.end_time, sj.team, sj.engineer_ids, sj.status
    from schedule_jobs sj
    left join projects p on p.id = sj.project_id
    left join project_sites s on s.id = sj.project_site_id
    where sj.job_date is not null and auth.uid() = any(sj.engineer_ids)
  )
  select m.entry_key, m.kind, m.title, m.site_name, m.address, m.contact, m.notes,
    m.start_date, m.extra_dates, m.start_time, m.end_time, m.team,
    array(select coalesce(nullif(pr.full_name, ''), pr.email) from profiles pr
          where pr.id = any(m.engineer_ids) order by pr.full_name) as engineers,
    m.status
  from mine m
  where exists (select 1 from profiles me where me.id = auth.uid() and me.role = 'engineer' and me.active)
    and coalesce((select max(d) from unnest(m.extra_dates) d), m.start_date) >= p_from
    and m.start_date <= p_to
  order by m.start_date, m.start_time nulls last;
$$;

revoke all on function public.my_schedule(date, date) from public, anon;
grant execute on function public.my_schedule(date, date) to authenticated;
