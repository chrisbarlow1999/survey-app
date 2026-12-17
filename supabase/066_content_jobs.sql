-- 066: Content jobs (step 1 of docs/content-jobs-plan.md)
--
-- Run once in Supabase → SQL Editor, after 065, BEFORE deploying the app
-- changes that go with it: the project views now filter on projects.kind,
-- and fail until the column exists.
--
-- A content job is a project with kind = 'content'. It shares everything a
-- project has (tasks, templates, notes, attachments, activity, permissions,
-- tracking link) and adds:
--   content_type       menu boards, promo loop, event artwork, ...
--   parent_project_id  the screens project it's for (optional)
--   event_id           the event it's for (optional)
--   menu_venue_id      the menu venue it's for (optional)
--   proof_token        the private link clients will approve proofs on
--                      (used from step 3; created now so every job has one)
-- Its stages are its own (lib/projectStatus.js, CONTENT_STATUSES); status
-- has no check constraint, as before.
--
-- Every existing project becomes kind 'screens', so nothing changes for them.

-- ============================================================
-- 1. Projects
-- ============================================================
alter table projects add column if not exists kind text not null default 'screens';
alter table projects drop constraint if exists projects_kind_check;
alter table projects add constraint projects_kind_check check (kind in ('screens', 'content'));
create index if not exists projects_kind_idx on projects (kind);

alter table projects add column if not exists content_type text;
alter table projects drop constraint if exists projects_content_type_len;
alter table projects add constraint projects_content_type_len
  check (content_type is null or length(content_type) between 1 and 60);

-- on delete set null: deleting the screens project, event or venue unlinks
-- the content job rather than deleting it.
alter table projects add column if not exists parent_project_id uuid references projects(id) on delete set null;
alter table projects add column if not exists event_id uuid references venue_events(id) on delete set null;
alter table projects add column if not exists menu_venue_id uuid references menu_venues(id) on delete set null;
create index if not exists projects_parent_project_idx on projects (parent_project_id) where parent_project_id is not null;
create index if not exists projects_event_idx on projects (event_id) where event_id is not null;

alter table projects drop constraint if exists projects_parent_not_self;
alter table projects add constraint projects_parent_not_self
  check (parent_project_id is null or parent_project_id <> id);

alter table projects add column if not exists proof_token uuid not null default gen_random_uuid();
create unique index if not exists projects_proof_token_key on projects (proof_token);

-- Client requests (/request/<slug>) still only create screens projects; the
-- content request form comes in step 5 through its own function.
-- 047's policy with the kind pinned to 'screens' and the content links empty.
drop policy if exists "Anyone can submit an intake request" on projects;
create policy "Anyone can submit an intake request"
  on projects for insert
  with check (
    source = 'intake'
    and status = 'new'
    and kind = 'screens'
    and parent_project_id is null
    and event_id is null
    and menu_venue_id is null
    and archived_at is null
    and install_date is null
    and install_company is null
    and install_start_time is null
    and install_end_time is null
    and value_gbp is null
    and sector_id is null
    and rams_files = '[]'::jsonb
    and jsonb_typeof(intake_answers) = 'object'
    and pg_column_size(intake_answers) <= 8000
    and jsonb_array_length(coalesce(attachments, '[]'::jsonb)) <= 10
    and length(coalesce(title, '')) between 1 and 300
    and length(coalesce(description, '')) <= 5000
    and (screen_count is null or screen_count between 0 and 500)
    and exists (
      select 1 from clients c
      where c.id = client_id and c.intake_enabled
    )
  );

-- A content job's Closed stage is keyed 'finished' ('closed' is already the
-- list filter's Closed group). 055's closed_at trigger learns it, so the board
-- keeps a recently closed job in view and then lets it drop off, as it does
-- for complete and cancelled.
create or replace function public.set_project_closed_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status in ('complete', 'finished', 'cancelled') then
    -- Moving between closed states keeps the original date.
    if tg_op = 'INSERT' or old.status is null or old.status not in ('complete', 'finished', 'cancelled') then
      new.closed_at := coalesce(new.closed_at, now());
      if tg_op = 'UPDATE' then new.closed_at := now(); end if;
    end if;
  else
    -- Reopened: it's live work again.
    new.closed_at := null;
  end if;
  return new;
end;
$$;

-- ============================================================
-- 2. Templates: screens or content
-- ============================================================
alter table project_templates add column if not exists kind text not null default 'screens';
alter table project_templates drop constraint if exists project_templates_kind_check;
alter table project_templates add constraint project_templates_kind_check check (kind in ('screens', 'content'));

-- One auto-applied template per client PER KIND (and one catch-all per kind).
drop index if exists project_templates_default_per_client;
drop index if exists project_templates_global_default;
create unique index if not exists project_templates_default_per_client_kind
  on project_templates (client_id, kind) where is_default and client_id is not null;
create unique index if not exists project_templates_global_default_kind
  on project_templates (kind) where is_default and client_id is null;

-- Auto-apply picks a template of the new project's kind. Otherwise 043's
-- function unchanged.
create or replace function public.apply_default_project_template()
returns trigger
language plpgsql security definer
as $$
declare
  tpl record;
begin
  select * into tpl
  from project_templates
  where is_default and client_id = new.client_id and kind = coalesce(new.kind, 'screens')
  limit 1;

  if tpl is null then
    select * into tpl
    from project_templates
    where is_default and client_id is null and kind = coalesce(new.kind, 'screens')
    limit 1;
  end if;

  if tpl is null then
    return new;
  end if;

  insert into project_tasks (project_id, title, position, due_date, client_visible)
  select
    new.id,
    t.title,
    t.position,
    case when t.due_offset_days is null then null
         else (current_date + t.due_offset_days) end,
    coalesce(t.client_visible, false)
  from project_template_tasks t
  where t.template_id = tpl.id;

  update projects
  set
    description = coalesce(nullif(new.description, ''), tpl.description),
    priority    = coalesce(tpl.priority, priority),
    owner_id    = coalesce(new.owner_id, tpl.default_owner_id),
    attachments = case
                    when jsonb_array_length(new.attachments) > 0
                      then new.attachments || coalesce(tpl.attachments, '[]'::jsonb)
                    else coalesce(tpl.attachments, '[]'::jsonb)
                  end
  where id = new.id;

  insert into project_activity (project_id, actor_name, action, detail)
  values (new.id, 'System', 'Template applied', tpl.name);

  return new;
end;
$$;

-- ============================================================
-- 3. The schedule: no content jobs as go-lives
-- ============================================================
-- 062's view, with content jobs left out of the go-live rows (a content job's
-- due date isn't an install go-live). Content jobs have no install or survey
-- dates, so the other branches never pick them up.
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
  -- Go-live dates on projects without sites (screens projects only)
  select
    'golive:project:' || p.id, 'project', 'golive', null,
    p.id, null, p.title, p.reference, p.site_location,
    p.status, null, p.client_id, p.sector_id, p.owner_id, p.archived_at,
    p.due_date, '{}'::date[], p.due_date, null::time, null::time,
    p.install_company, '{}'::uuid[], p.screen_count, p.address
  from projects p
  where p.due_date is not null
    and p.kind = 'screens'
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
