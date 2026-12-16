-- 065: Charging for surveys, by the project's or site's own Survey date
--
-- 056 flags survey RECORDS (submitted through the survey form) that are 16+
-- weeks old and haven't gone ahead. A project or site can also carry its own
-- Survey date with no survey record behind it (surveyed some other way, or the
-- form never filled in), and those were never checked. This adds that check.
--
-- `project_survey_charge_flags` lists, 16 weeks (112 days) after the date:
--   * each SITE with a Survey date that hasn't gone ahead: not approved,
--     booked or installed, and no install date (same rule as 056);
--   * each PROJECT with a Survey date that hasn't gone ahead (not In Progress
--     or later, no install date, no install confirmation linked), when none of
--     its sites has a Survey date of its own (those are flagged per site).
--
-- Never flagged twice: a site or project that has a survey record linked is
-- left to 056's check, which flags (and records the decision on) the survey
-- itself. Self surveys don't count as a survey record here, as in 056.
-- Archived projects are left out. Cancelled never counts as going ahead.
--
-- The PM marks each one Charged or Not charging on the project page; that is
-- stored on the site or project below and clears the flag.

-- ============================================================
-- 1. Where the decision is kept
-- ============================================================
alter table projects add column if not exists survey_charge_status text;
alter table projects add column if not exists survey_charge_decided_at timestamptz;
alter table projects add column if not exists survey_charge_decided_by text;
alter table projects add column if not exists survey_charge_note text;

alter table project_sites add column if not exists survey_charge_status text;
alter table project_sites add column if not exists survey_charge_decided_at timestamptz;
alter table project_sites add column if not exists survey_charge_decided_by text;
alter table project_sites add column if not exists survey_charge_note text;

alter table projects drop constraint if exists projects_survey_charge_status_check;
alter table projects add constraint projects_survey_charge_status_check
  check (survey_charge_status is null or survey_charge_status in ('charged', 'waived'));
alter table projects drop constraint if exists projects_survey_charge_note_len;
alter table projects add constraint projects_survey_charge_note_len
  check (survey_charge_note is null or length(survey_charge_note) <= 500);

alter table project_sites drop constraint if exists project_sites_survey_charge_status_check;
alter table project_sites add constraint project_sites_survey_charge_status_check
  check (survey_charge_status is null or survey_charge_status in ('charged', 'waived'));
alter table project_sites drop constraint if exists project_sites_survey_charge_note_len;
alter table project_sites add constraint project_sites_survey_charge_note_len
  check (survey_charge_note is null or length(survey_charge_note) <= 500);

-- ============================================================
-- 2. The flags
-- ============================================================
-- security_invoker: the caller's own access to projects and sites applies.
drop view if exists public.project_survey_charge_flags;
create view public.project_survey_charge_flags
with (security_invoker = true)
as
  select
    'site'::text            as kind,
    ps.id                   as flag_id,
    p.id                    as project_id,
    ps.id                   as project_site_id,
    p.title                 as project_title,
    ps.site_name,
    p.owner_id,
    ps.survey_date,
    ps.survey_date + 112    as chargeable_from
  from project_sites ps
  join projects p on p.id = ps.project_id
  where p.archived_at is null
    and ps.survey_date is not null
    and ps.survey_date + 112 <= current_date
    and ps.survey_charge_status is null
    and not coalesce(
      ps.status in ('approved', 'install_booked', 'installed')
      or (ps.status is distinct from 'cancelled' and ps.install_date is not null),
      false
    )
    and not exists (
      select 1 from surveys s
      where s.project_site_id = ps.id
        and s.archived_at is null
        and coalesce(s.survey_kind, '') <> 'self'
    )

  union all

  select
    'project'::text,
    p.id,
    p.id,
    null::uuid,
    p.title,
    null::text,
    p.owner_id,
    p.survey_date,
    p.survey_date + 112
  from projects p
  where p.archived_at is null
    and p.survey_date is not null
    and p.survey_date + 112 <= current_date
    and p.survey_charge_status is null
    and not coalesce(
      p.status in ('in_progress', 'install_booked', 'closing', 'complete')
      or (p.status is distinct from 'cancelled' and p.install_date is not null)
      or exists (
        select 1 from installations i
        where i.project_id = p.id and i.archived_at is null
      ),
      false
    )
    and not exists (
      select 1 from surveys s
      where s.project_id = p.id
        and s.archived_at is null
        and coalesce(s.survey_kind, '') <> 'self'
    )
    and not exists (
      select 1 from project_sites ps
      where ps.project_id = p.id and ps.survey_date is not null
    );

grant select on public.project_survey_charge_flags to authenticated;
