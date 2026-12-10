-- Run this once in Supabase → SQL Editor, after 057.
--
-- Opens everything under Setup to normal internal accounts ('user'), not just
-- super admins:
--
--   Hardware            add, edit, retire and reorder screens and mounts.
--                       Adding one still gives it a blank line in the
--                       cost-sheet price list; setting prices stays with super
--                       admins (a price list everyone can edit is one nobody
--                       owns — see 036).
--   Engineer Companies  add, rename, retire and reorder firms.
--   Request Links       open or close a client's request form, for the clients
--                       that person already has access to. Editing clients
--                       themselves stays in Admin → Clients, super admins only.
--
-- Changes made by staff are written to the admin log like a super admin's, so
-- Admin → Activity still shows who changed what. Only super admins can read it.

-- ============================================================
-- Hardware
-- ============================================================
drop policy if exists "Super admins can add hardware" on hardware_items;
drop policy if exists "Internal staff can add hardware" on hardware_items;
create policy "Internal staff can add hardware"
  on hardware_items for insert
  with check (public.is_internal_staff());

drop policy if exists "Super admins can edit hardware" on hardware_items;
drop policy if exists "Internal staff can edit hardware" on hardware_items;
create policy "Internal staff can edit hardware"
  on hardware_items for update
  using (public.is_internal_staff())
  with check (public.is_internal_staff());

-- A new hardware item's catalogue line: staff may add the line, unpriced.
-- Super admins keep "for all" from 036, which is how prices get set.
drop policy if exists "Internal staff can add unpriced catalogue lines" on price_items;
create policy "Internal staff can add unpriced catalogue lines"
  on price_items for insert
  with check (public.is_internal_staff() and default_cost is null and default_price is null);

-- ============================================================
-- Engineer companies
-- ============================================================
drop policy if exists "Super admins can add engineer companies" on engineer_companies;
drop policy if exists "Internal staff can add engineer companies" on engineer_companies;
create policy "Internal staff can add engineer companies"
  on engineer_companies for insert
  with check (public.is_internal_staff());

drop policy if exists "Super admins can edit engineer companies" on engineer_companies;
drop policy if exists "Internal staff can edit engineer companies" on engineer_companies;
create policy "Internal staff can edit engineer companies"
  on engineer_companies for update
  using (public.is_internal_staff())
  with check (public.is_internal_staff());

-- 057's rename function, with the permission check widened to staff.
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
  if not public.is_internal_staff() then
    raise exception 'Only internal staff can rename engineer companies.' using errcode = 'insufficient_privilege';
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
-- Request links: open or close a form
-- ============================================================
-- Through a function rather than an update policy on clients, so staff can
-- change this one switch and nothing else about a client.
create or replace function public.set_client_intake(p_client uuid, p_enabled boolean)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if not (public.is_super_admin() or (public.is_internal_staff() and public.has_client_access(p_client))) then
    raise exception 'You don''t have access to that client.' using errcode = 'insufficient_privilege';
  end if;
  update clients set intake_enabled = coalesce(p_enabled, false) where id = p_client;
end;
$$;

revoke all on function public.set_client_intake(uuid, boolean) from public, anon;
grant execute on function public.set_client_intake(uuid, boolean) to authenticated;

-- ============================================================
-- The admin log records staff changes too
-- ============================================================
drop policy if exists "Super admins can log admin actions" on admin_actions;
drop policy if exists "Internal staff can log admin actions" on admin_actions;
create policy "Internal staff can log admin actions"
  on admin_actions for insert
  with check (public.is_internal_staff() and (actor_id = auth.uid() or actor_id is null));
