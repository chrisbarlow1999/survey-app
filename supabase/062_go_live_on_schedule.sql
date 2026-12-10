-- Run this once in Supabase → SQL Editor, after 061.
--
-- Puts go-live dates on the schedule and the office screen's calendar.
--
-- A go-live date is the "Due date (go-live)" already kept on each site and on
-- projects without sites (due_date, migrations 018 and 056). Nothing new is
-- stored: schedule_entries (057) just gains a row per go-live date, with
-- kind 'golive', beside the installs, surveys and schedule jobs it already
-- lists. The columns are unchanged, so everything reading the view keeps
-- working; readers that only want installs already filter on kind.
--
-- A go-live is a date, not a visit: no times and no engineers. `team` carries
-- the install team, for information only.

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
  -- Go-live dates at sites
  select
    'golive:site:' || s.id, 'project', 'golive', null,
    p.id, s.id, p.title, p.reference, s.site_name,
    p.status, s.status, p.client_id, p.sector_id, p.owner_id, p.archived_at,
    s.due_date, '{}'::date[], s.due_date, null::time, null::time,
    s.install_company, '{}'::uuid[], s.screen_count,
    coalesce(s.address, p.address)
  from project_sites s
  join projects p on p.id = s.project_id
  where s.due_date is not null
  union all
  -- Go-live dates on projects without sites
  select
    'golive:project:' || p.id, 'project', 'golive', null,
    p.id, null, p.title, p.reference, p.site_location,
    p.status, null, p.client_id, p.sector_id, p.owner_id, p.archived_at,
    p.due_date, '{}'::date[], p.due_date, null::time, null::time,
    p.install_company, '{}'::uuid[], p.screen_count, p.address
  from projects p
  where p.due_date is not null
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

notify pgrst, 'reload schema';
