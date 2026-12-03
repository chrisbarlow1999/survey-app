-- Run this once in Supabase → SQL Editor, after 055.
--
-- Two things:
--
-- 1. THREE DATES PER SITE
--    Each site gets a survey date (when the survey is booked) and a due date
--    (go-live), to sit beside its install date. A project with no sites gets
--    a survey date of its own; it already has install_date and due_date.
--
-- 2. CHARGING FOR SURVEYS THAT DON'T GO AHEAD
--    If we survey a site and, 16 weeks on, it hasn't gone ahead, the survey is
--    billable. `survey_charge_flags` lists every survey in that state that
--    nobody has dealt with yet; the PM marks each one Charged or Not charging.
--
--    "Gone ahead" means, for a survey linked to a site: the site is approved,
--    booked or installed, or has an install date. For a survey linked to a
--    project with no site: the project is In Progress or later, or has an
--    install date, or has an install confirmation linked. For a survey linked
--    to nothing: an install confirmation exists for the same site and client
--    on or after the survey. Cancelled never counts as going ahead — a job
--    that was called off is exactly the case this is for.
--
--    Self surveys are never flagged: the client did those themselves.

-- ============================================================
-- 1. Dates
-- ============================================================
alter table project_sites add column if not exists survey_date date;
alter table project_sites add column if not exists due_date date;
alter table projects add column if not exists survey_date date;

-- ============================================================
-- 2. Survey charges
-- ============================================================
alter table surveys add column if not exists charge_status text;
alter table surveys add column if not exists charge_decided_at timestamptz;
alter table surveys add column if not exists charge_decided_by text;
alter table surveys add column if not exists charge_note text;

alter table surveys drop constraint if exists surveys_charge_status_check;
alter table surveys add constraint surveys_charge_status_check
  check (charge_status is null or charge_status in ('charged', 'waived'));
alter table surveys drop constraint if exists surveys_charge_note_len;
alter table surveys add constraint surveys_charge_note_len
  check (charge_note is null or length(charge_note) <= 500);

-- security_invoker: the caller's own access to surveys, projects and sites
-- applies, exactly as if they had queried those tables.
drop view if exists public.survey_charge_flags;
create view public.survey_charge_flags
with (security_invoker = true)
as
  select
    s.id                    as survey_id,
    s.survey_date,
    s.survey_date + 112     as chargeable_from,
    s.site_location,
    s.client_id,
    s.project_id,
    s.project_site_id,
    p.title                 as project_title,
    p.owner_id,
    p.status                as project_status,
    ps.site_name,
    ps.status               as site_status
  from surveys s
  left join projects p on p.id = s.project_id
  left join project_sites ps on ps.id = s.project_site_id
  where s.archived_at is null
    and s.survey_kind <> 'self'
    and s.charge_status is null
    and s.survey_date is not null
    and s.survey_date + 112 <= current_date
    and not coalesce(
      case
        when ps.id is not null then
          ps.status in ('approved', 'install_booked', 'installed')
          or (ps.status <> 'cancelled' and ps.install_date is not null)
        when p.id is not null then
          p.status in ('in_progress', 'install_booked', 'closing', 'complete')
          or (p.status <> 'cancelled' and p.install_date is not null)
          or exists (
            select 1 from installations i
            where i.project_id = p.id and i.archived_at is null
          )
        else
          exists (
            select 1 from installations i
            where i.archived_at is null
              and i.client_id is not distinct from s.client_id
              and lower(trim(i.site_location)) = lower(trim(s.site_location))
              and i.install_date >= s.survey_date
          )
      end,
      false
    );

grant select on public.survey_charge_flags to authenticated;

-- ============================================================
-- 3. Tracking page: the new dates
-- ============================================================
-- 054's companion function, now also carrying each site's survey and due
-- dates, and the project's own survey date.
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
      'extra', to_jsonb(s.install_extra_dates),
      'survey', s.survey_date,
      'due', s.due_date
    ))
    from project_sites s
    join projects p on p.id = s.project_id
    where p.tracking_token = p_token and p.archived_at is null
  ), '{}'::jsonb)
  || coalesce((
    select jsonb_build_object('project', jsonb_build_object(
      'extra', to_jsonb(p.install_extra_dates),
      'survey', p.survey_date
    ))
    from projects p
    where p.tracking_token = p_token and p.archived_at is null
  ), '{}'::jsonb);
$$;

grant execute on function public.get_site_install_times(uuid) to anon, authenticated;
