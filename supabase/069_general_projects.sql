-- 069: General projects, with Gantt charts
--
-- Run once in Supabase → SQL Editor, after 068, BEFORE deploying the app
-- changes that go with it.
--
-- A third kind of project beside install projects ('screens') and content
-- jobs ('content'): 'general', for anything else the business runs: an office
-- move, a trade show, a system rollout. They live under Projects in the
-- sidebar; the screens projects are now labelled Installs.
--
--   • A general project needn't belong to a client. Those without one are
--     visible to every internal account, and editable by anyone who can edit
--     (the same people who can edit any project).
--   • Projects and tasks get a start date. With the existing due date, that's
--     what draws the bars on the Gantt charts. A task with only a due date is
--     drawn as a milestone.

-- ============================================================
-- 1. The new kind
-- ============================================================
alter table projects drop constraint if exists projects_kind_check;
alter table projects add constraint projects_kind_check check (kind in ('screens', 'content', 'general'));

alter table project_templates drop constraint if exists project_templates_kind_check;
alter table project_templates add constraint project_templates_kind_check check (kind in ('screens', 'content', 'general'));

-- ============================================================
-- 2. No client needed for a general project
-- ============================================================
alter table projects alter column client_id drop not null;
alter table projects drop constraint if exists projects_client_required;
alter table projects add constraint projects_client_required
  check (client_id is not null or kind = 'general');

-- Every access rule on projects goes through has_client_access(client_id),
-- which is false for no client, so without these only super admins would
-- see a client-less project. Permissive policies, so they add to the
-- existing ones rather than replacing them.
drop policy if exists "Internal staff can view general projects" on projects;
create policy "Internal staff can view general projects"
  on projects for select
  using (kind = 'general' and client_id is null and public.is_internal_staff());

drop policy if exists "Editors can create general projects" on projects;
create policy "Editors can create general projects"
  on projects for insert
  with check (kind = 'general' and client_id is null and public.is_editor());

drop policy if exists "Editors can update general projects" on projects;
create policy "Editors can update general projects"
  on projects for update
  using (kind = 'general' and client_id is null and public.is_editor())
  with check (kind = 'general' and public.is_editor());

drop policy if exists "Editors can delete general projects" on projects;
create policy "Editors can delete general projects"
  on projects for delete
  using (kind = 'general' and client_id is null and public.is_editor());

-- Tasks, notes, attachments and activity follow the project (018). Same rule
-- plus the client-less general project. can_edit_project (063) builds on this,
-- so editing tasks still needs an editor.
create or replace function public.can_access_project(check_project_id uuid)
returns boolean
language sql security definer stable
set search_path = public
as $$
  select exists (
    select 1 from projects p
    where p.id = check_project_id
      and (
        public.is_super_admin()
        or (public.is_internal_staff() and public.has_client_access(p.client_id))
        or (public.is_internal_staff() and p.kind = 'general' and p.client_id is null)
      )
  );
$$;

-- ============================================================
-- 3. Start dates, for the Gantt charts
-- ============================================================
alter table projects add column if not exists start_date date;
alter table projects drop constraint if exists projects_start_before_due;
alter table projects add constraint projects_start_before_due
  check (start_date is null or due_date is null or start_date <= due_date);

alter table project_tasks add column if not exists start_date date;
alter table project_tasks drop constraint if exists project_tasks_start_before_due;
alter table project_tasks add constraint project_tasks_start_before_due
  check (start_date is null or due_date is null or start_date <= due_date);

notify pgrst, 'reload schema';
