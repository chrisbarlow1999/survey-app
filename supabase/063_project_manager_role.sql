-- Run this once in Supabase → SQL Editor, after 062.
--
-- Adds a 'project_manager' role and makes 'user' view-only.
--
--   super_admin      everything, every client (unchanged)
--   project_manager  NEW: views and edits everything for the clients they've
--                    been given access to (a Compass PM edits Compass work only)
--   user             views the same as before, edits nothing
--   client_viewer    unchanged
--   engineer         unchanged
--
-- Nobody's role is changed here: every existing 'user' becomes view-only the
-- moment this runs. Promote the people who edit to Project Manager on
-- Admin → Accounts afterwards.
--
-- How the edit rights move: viewing still goes through is_internal_staff()
-- (now including project_manager). Every rule that lets internal staff
-- CHANGE something is switched to the new is_editor() check:
--   * the helper functions behind them (templates, renames, request links)
--     are redefined below;
--   * the table rules themselves are rewritten by section 4, which reads
--     them from the database rather than from earlier migrations, so it
--     catches every one, whatever order things were run in. A rule that both
--     reads and writes ("for all") is split: a copy keeps reading open to
--     everyone it was before, the original becomes editors-only.
-- The last statement lists every rule section 4 changed.
--
-- Safe to run more than once: rules already switched aren't touched again.
-- Public forms (surveys, installs, visits submitted by engineers, intake
-- requests, self-surveys) are untouched: they never depended on the role.

-- ============================================================
-- 1. The role
-- ============================================================
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles add constraint profiles_role_check
  check (role in ('user', 'project_manager', 'super_admin', 'client_viewer', 'engineer'));

-- ============================================================
-- 2. Who can view, who can edit
-- ============================================================
-- Viewing: all internal office staff, as before plus PMs.
create or replace function public.is_internal_staff()
returns boolean
language sql security definer stable
set search_path = public
as $$
  select exists (
    select 1 from profiles where id = auth.uid() and role in ('user', 'project_manager', 'super_admin')
  );
$$;

-- Editing: PMs and super admins. Client access is still checked separately
-- by each rule (has_client_access), exactly as it was for viewing.
create or replace function public.is_editor()
returns boolean
language sql security definer stable
set search_path = public
as $$
  select exists (
    select 1 from profiles where id = auth.uid() and role in ('project_manager', 'super_admin')
  );
$$;
revoke all on function public.is_editor() from public, anon;
grant execute on function public.is_editor() to authenticated;

-- Child tables of a project (sites, tasks, notes, activity) and of a menu
-- venue: may view the parent and is an editor.
create or replace function public.can_edit_project(check_project_id uuid)
returns boolean
language sql security definer stable
set search_path = public
as $$
  select public.is_editor() and public.can_access_project(check_project_id);
$$;
revoke all on function public.can_edit_project(uuid) from public, anon;
grant execute on function public.can_edit_project(uuid) to authenticated;

create or replace function public.can_edit_menu_venue(check_venue_id uuid)
returns boolean
language sql security definer stable
set search_path = public
as $$
  select public.is_editor() and public.can_manage_menu_venue(check_venue_id);
$$;
revoke all on function public.can_edit_menu_venue(uuid) from public, anon;
grant execute on function public.can_edit_menu_venue(uuid) to authenticated;

-- PMs must be able to see each other and be picked as owners. Same rule as
-- 018, with the new role added.
drop policy if exists "Internal staff can view internal profiles" on profiles;
create policy "Internal staff can view internal profiles"
  on profiles for select
  using (public.is_internal_staff() and role in ('user', 'project_manager', 'super_admin'));

-- ============================================================
-- 3. Functions that make changes themselves
-- ============================================================
-- Only used by the template-task edit rules (049).
create or replace function public.owns_editable_template(p_template uuid)
returns boolean
language sql security definer stable
set search_path = public
as $$
  select exists (
    select 1 from project_templates
    where id = p_template and created_by = auth.uid() and not is_default
  ) and public.is_editor();
$$;

-- 060's request-link switch, editors only.
create or replace function public.set_client_intake(p_client uuid, p_enabled boolean)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if not (public.is_super_admin() or (public.is_editor() and public.has_client_access(p_client))) then
    raise exception 'You don''t have permission to change that client''s request form.' using errcode = 'insufficient_privilege';
  end if;
  update clients set intake_enabled = coalesce(p_enabled, false) where id = p_client;
end;
$$;

-- 060's engineer-company rename, editors only. Body unchanged apart from
-- the check.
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
  if not public.is_editor() then
    raise exception 'Only project managers and admins can rename engineer companies.' using errcode = 'insufficient_privilege';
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
-- 4. Every write rule: internal staff → editors
-- ============================================================
create temp table if not exists role_migration_log (
  table_name text, rule text, kind text, change text
) on commit preserve rows;
truncate role_migration_log;

do $$
declare
  r record;
  pat constant text := '(public\.)?(is_internal_staff\(\)|can_access_project\(|can_manage_menu_venue\()';
  new_qual text;
  new_check text;
  to_roles text;
  view_name text;
  stmt text;
begin
  for r in
    select schemaname, tablename, policyname, cmd, qual, with_check, roles, permissive
    from pg_policies
    where schemaname in ('public', 'storage')
      and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
      and (coalesce(qual, '') ~ pat or coalesce(with_check, '') ~ pat)
  loop
    new_qual  := r.qual;
    new_check := r.with_check;
    new_qual  := regexp_replace(new_qual,  '(public\.)?is_internal_staff\(\)', 'public.is_editor()', 'g');
    new_check := regexp_replace(new_check, '(public\.)?is_internal_staff\(\)', 'public.is_editor()', 'g');
    new_qual  := regexp_replace(new_qual,  '(public\.)?can_access_project\(', 'public.can_edit_project(', 'g');
    new_check := regexp_replace(new_check, '(public\.)?can_access_project\(', 'public.can_edit_project(', 'g');
    new_qual  := regexp_replace(new_qual,  '(public\.)?can_manage_menu_venue\(', 'public.can_edit_menu_venue(', 'g');
    new_check := regexp_replace(new_check, '(public\.)?can_manage_menu_venue\(', 'public.can_edit_menu_venue(', 'g');

    select string_agg(case when x = 'public' then 'public' else quote_ident(x) end, ', ')
      into to_roles from unnest(r.roles) as x;

    begin
      -- A "for all" rule also governs reading: keep reading as it was.
      if r.cmd = 'ALL' and r.qual is not null then
        view_name := left('View: ' || r.policyname, 63);
        if not exists (select 1 from pg_policies where schemaname = r.schemaname and tablename = r.tablename and policyname = view_name) then
          execute format('create policy %I on %I.%I as %s for select to %s using (%s)',
            view_name, r.schemaname, r.tablename, lower(r.permissive), to_roles, r.qual);
          insert into role_migration_log values (r.schemaname || '.' || r.tablename, view_name, 'SELECT', 'added: keeps viewing as before');
        end if;
      end if;

      stmt := format('alter policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
      if r.cmd in ('UPDATE', 'DELETE', 'ALL') and new_qual is not null then
        stmt := stmt || format(' using (%s)', new_qual);
      end if;
      if r.cmd in ('INSERT', 'UPDATE', 'ALL') and new_check is not null then
        stmt := stmt || format(' with check (%s)', new_check);
      end if;
      execute stmt;
      insert into role_migration_log values (r.schemaname || '.' || r.tablename, r.policyname, r.cmd, 'now editors only');
    exception when others then
      insert into role_migration_log values (r.schemaname || '.' || r.tablename, r.policyname, r.cmd, 'NOT CHANGED: ' || sqlerrm);
    end;
  end loop;
end $$;

-- What changed. Any row saying NOT CHANGED needs a look before relying on
-- the new role. An empty list on a second run means it was all done first time.
select * from role_migration_log order by change like 'NOT%' desc, table_name, rule;
