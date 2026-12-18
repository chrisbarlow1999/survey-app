-- 070: Renameable stages for general projects
--
-- Run once in Supabase → SQL Editor, after 069, BEFORE deploying the app
-- changes that go with it.
--
-- The stages themselves (their keys, order and colours) stay in
-- lib/projectStatus.js. This only stores a different name for one, so
-- "Not Started" can read "Backlog" without touching any project: projects
-- store the key, never the name.
--
-- Keyed by kind as well as stage, because some keys are shared between
-- kinds (in_progress, on_hold, complete, cancelled): renaming General's
-- In Progress mustn't rename the install projects' one. The app only offers
-- renaming for general projects for now.

create table if not exists project_status_labels (
  kind text not null check (kind in ('screens', 'content', 'general')),
  key text not null,
  label text not null check (char_length(btrim(label)) between 1 and 40),
  updated_at timestamptz not null default now(),
  updated_by uuid references profiles(id) on delete set null,
  primary key (kind, key)
);

alter table project_status_labels enable row level security;

-- Everyone inside the business reads them (they're just names); anyone who
-- can edit projects can change them.
drop policy if exists "Internal staff can read stage names" on project_status_labels;
create policy "Internal staff can read stage names"
  on project_status_labels for select
  using (public.is_internal_staff());

drop policy if exists "Editors can add stage names" on project_status_labels;
create policy "Editors can add stage names"
  on project_status_labels for insert
  with check (public.is_editor());

drop policy if exists "Editors can change stage names" on project_status_labels;
create policy "Editors can change stage names"
  on project_status_labels for update
  using (public.is_editor())
  with check (public.is_editor());

drop policy if exists "Editors can reset stage names" on project_status_labels;
create policy "Editors can reset stage names"
  on project_status_labels for delete
  using (public.is_editor());

notify pgrst, 'reload schema';
