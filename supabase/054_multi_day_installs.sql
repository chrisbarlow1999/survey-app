-- Run this once in Supabase → SQL Editor, after 053.
--
-- Multi-day installs. A big site (a university campus, a stadium) can take two
-- or three days, and not always back to back — a Friday and the following
-- Monday is common. So rather than a start and end date, a booking keeps its
-- first day where it always was, in install_date, and any further days in
-- install_extra_dates.
--
-- Keeping install_date as the first day means everything that sorts, filters
-- or shows "the install date" (the list, board, table, home page, CSV export)
-- carries on working and reads as "starts on". Only the places that need every
-- day — the schedule and the client's tracking page — look at the extra days.
--
-- Same split as 046: a project with no sites carries its own booking; a
-- project with sites is booked per site, and its own fields are a summary.

alter table projects add column if not exists install_extra_dates date[] not null default '{}';
alter table project_sites add column if not exists install_extra_dates date[] not null default '{}';

-- Extra days only make sense after a first day, and the app keeps them sorted
-- with no repeats. 31 is far beyond any real install and stops a runaway list.
alter table projects drop constraint if exists projects_install_extra_dates_valid;
alter table projects add constraint projects_install_extra_dates_valid check (
  cardinality(install_extra_dates) = 0
  or (install_date is not null
      and install_date < all(install_extra_dates)
      and cardinality(install_extra_dates) <= 31)
);

alter table project_sites drop constraint if exists project_sites_install_extra_dates_valid;
alter table project_sites add constraint project_sites_install_extra_dates_valid check (
  cardinality(install_extra_dates) = 0
  or (install_date is not null
      and install_date < all(install_extra_dates)
      and cardinality(install_extra_dates) <= 31)
);

-- ============================================================
-- The project summary follows its sites' extra days too
-- ============================================================
-- 046's function with install_extra_dates added. "Still to happen" now means
-- the site's last day hasn't passed, rather than its first.
create or replace function public.sync_project_install_from_sites(p_project uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  pick project_sites;
begin
  if not exists (select 1 from project_sites where project_id = p_project) then
    return;
  end if;

  select * into pick
  from project_sites
  where project_id = p_project
    and install_date is not null
    and status not in ('installed', 'cancelled')
  order by install_date, install_start_time nulls last, position
  limit 1;

  if pick.id is null then
    select * into pick
    from project_sites
    where project_id = p_project and install_date is not null
    order by install_date desc, install_start_time desc nulls last
    limit 1;
  end if;

  perform set_config('app.site_install_sync', 'on', true);
  update projects
  set install_date = pick.install_date,
      install_extra_dates = coalesce(pick.install_extra_dates, '{}'),
      install_company = pick.install_company,
      install_start_time = pick.install_start_time,
      install_end_time = pick.install_end_time
  where id = p_project
    and (install_date, install_extra_dates, install_company, install_start_time, install_end_time)
        is distinct from (pick.install_date, coalesce(pick.install_extra_dates, '{}'), pick.install_company, pick.install_start_time, pick.install_end_time);
  perform set_config('app.site_install_sync', 'off', true);
end;
$$;

create or replace function public.guard_project_install_fields()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(current_setting('app.site_install_sync', true), 'off') <> 'on'
     and (new.install_date, new.install_extra_dates, new.install_company, new.install_start_time, new.install_end_time)
         is distinct from (old.install_date, old.install_extra_dates, old.install_company, old.install_start_time, old.install_end_time)
     and exists (select 1 from project_sites where project_id = new.id) then
    raise exception 'This project is booked site by site — set install dates on its sites instead.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- ============================================================
-- The schedule: every day of a job, and when it finishes
-- ============================================================
-- 047's view with two columns added at the end. install_last_date lets the
-- schedule find a job that started last month but is still running in this
-- one, and lets "install date has passed" wait until the final day.
drop view if exists public.install_jobs;
create view public.install_jobs
with (security_invoker = true)
as
  select
    'project:' || p.id     as job_key,
    p.id                   as project_id,
    null::uuid             as site_id,
    p.title,
    p.reference,
    p.site_location,
    p.status,
    p.client_id,
    p.owner_id,
    p.archived_at,
    p.install_date,
    p.install_company,
    p.install_start_time,
    p.install_end_time,
    p.screen_count,
    null::text             as site_status,
    p.sector_id,
    p.install_extra_dates,
    coalesce((select max(d) from unnest(p.install_extra_dates) d), p.install_date) as install_last_date
  from projects p
  where not exists (select 1 from project_sites s where s.project_id = p.id)
  union all
  select
    'site:' || s.id,
    p.id,
    s.id,
    p.title,
    p.reference,
    s.site_name,
    p.status,
    p.client_id,
    p.owner_id,
    p.archived_at,
    s.install_date,
    s.install_company,
    s.install_start_time,
    s.install_end_time,
    s.screen_count,
    s.status,
    p.sector_id,
    s.install_extra_dates,
    coalesce((select max(d) from unnest(s.install_extra_dates) d), s.install_date)
  from project_sites s
  join projects p on p.id = s.project_id;

grant select on public.install_jobs to authenticated;

-- ============================================================
-- Tracking page: the extra days
-- ============================================================
-- 046's companion function, now also carrying each site's extra days, plus a
-- 'project' entry for a project booked without sites. Site keys are uuids, so
-- 'project' can't collide with one.
create or replace function public.get_site_install_times(p_token uuid)
returns jsonb
language sql
security definer
stable
set search_path = public
as $$
  select coalesce((
    select jsonb_object_agg(s.id::text, jsonb_build_object(
      'start', s.install_start_time,
      'end', s.install_end_time,
      'extra', to_jsonb(s.install_extra_dates)
    ))
    from project_sites s
    join projects p on p.id = s.project_id
    where p.tracking_token = p_token and p.archived_at is null
  ), '{}'::jsonb)
  || coalesce((
    select jsonb_build_object('project', jsonb_build_object('extra', to_jsonb(p.install_extra_dates)))
    from projects p
    where p.tracking_token = p_token and p.archived_at is null
  ), '{}'::jsonb);
$$;

grant execute on function public.get_site_install_times(uuid) to anon, authenticated;
