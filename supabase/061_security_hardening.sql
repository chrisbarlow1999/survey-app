-- Run this once in Supabase → SQL Editor, after 060.
--
-- Security fixes from the December 2026 review.
--
-- 1. UPLOADED FILES
--    Any signed-in account could read every file in the survey-photos bucket
--    (photos, RAMS, attachments, signatures), so a client viewer could list
--    and download other clients' files. Now: internal staff read everything;
--    anyone else only files referenced by a survey, install or visit for a
--    client they have access to. The tracking, approval and quote pages are
--    unaffected — they hand out files through their own token-checked routes.
--
-- 3. INTERNAL FIELDS ON SURVEYS, INSTALLS AND VISITS
--    Client viewers read the whole row, including engineer phone numbers,
--    resourcing estimates, internal notes, survey charge notes and approval
--    tokens; the page only hid them visually. Now the tables themselves are
--    internal staff only, and client viewers read client_surveys,
--    client_installations and client_visits: the same rows for their client,
--    with those columns blanked. The views are generated from the tables'
--    real columns, so nothing is missed or misnamed.
--
-- 4. THE PUBLIC CLIENT LIST
--    Anyone could read every client's notification email and request-form
--    slug. Now anonymous visitors see id and name only (what the engineer
--    forms need); the request form looks its client up through
--    get_intake_client(); signed-in accounts no longer see notification
--    emails, which super admins read through admin_client_list().
--
-- 5. SITE NAME SUGGESTIONS
--    Anyone could list every site name for any client. Now only signed-in
--    staff and engineers get suggestions.
--
-- Safe to run more than once.

-- ============================================================
-- 1. Uploaded files
-- ============================================================
create or replace function public.can_view_record_file(p_path text)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  -- The path appears, quoted, somewhere in a record this person can see:
  -- an area photo, an extra photo, a proof photo, a signature or an
  -- attachment. Matching on the whole quoted path means one file can't be
  -- matched by a fragment of another's name.
  select p_path is not null and (
    exists (
      select 1 from surveys r
      where public.has_client_access(r.client_id)
        and strpos(to_jsonb(r)::text, '"' || p_path || '"') > 0
    )
    or exists (
      select 1 from installations r
      where public.has_client_access(r.client_id)
        and strpos(to_jsonb(r)::text, '"' || p_path || '"') > 0
    )
    or exists (
      select 1 from visits r
      where public.has_client_access(r.client_id)
        and strpos(to_jsonb(r)::text, '"' || p_path || '"') > 0
    )
  );
$$;

revoke all on function public.can_view_record_file(text) from public, anon;
grant execute on function public.can_view_record_file(text) to authenticated;

drop policy if exists "Authenticated users can view survey photos" on storage.objects;
drop policy if exists "Staff and record owners can view survey files" on storage.objects;
create policy "Staff and record owners can view survey files"
  on storage.objects for select
  using (
    bucket_id = 'survey-photos'
    and (public.is_internal_staff() or public.can_view_record_file(name))
  );

-- ============================================================
-- 3. Internal fields: tables for staff, blanked views for client viewers
-- ============================================================
drop policy if exists "Users can view surveys in their permitted client groups" on surveys;
drop policy if exists "Internal staff can view surveys in their permitted client groups" on surveys;
create policy "Internal staff can view surveys in their permitted client groups"
  on surveys for select
  using (public.is_super_admin() or (public.is_internal_staff() and public.has_client_access(client_id)));

drop policy if exists "Users can view installations in their permitted client groups" on installations;
drop policy if exists "Internal staff can view installations in their permitted client groups" on installations;
create policy "Internal staff can view installations in their permitted client groups"
  on installations for select
  using (public.is_super_admin() or (public.is_internal_staff() and public.has_client_access(client_id)));

drop policy if exists "Users can view visits in their permitted client groups" on visits;
drop policy if exists "Internal staff can view visits in their permitted client groups" on visits;
create policy "Internal staff can view visits in their permitted client groups"
  on visits for select
  using (public.is_super_admin() or (public.is_internal_staff() and public.has_client_access(client_id)));

-- client_surveys / client_installations / client_visits: every column of the
-- table, in the same order, with the internal ones replaced by an empty value
-- of the same type. Built from the live column list, so a column added later
-- is picked up by re-running this section. They run as their owner (so the
-- table policies above don't hide the rows) and filter to the caller's own
-- clients themselves; security_barrier stops a crafted filter seeing past it.
do $$
declare
  t text;
  hidden text[];
  cols text;
begin
  foreach t in array array['surveys', 'installations', 'visits'] loop
    hidden := case t
      when 'surveys' then array[
        'phone', 'engineer_hours', 'engineer_count', 'additional_info', 'edit_history',
        'charge_status', 'charge_decided_at', 'charge_decided_by', 'charge_note',
        'approval_token', 'counts_in_totals'
      ]
      else array['phone', 'additional_info', 'edit_history']
    end;

    select string_agg(
             case when a.attname = any(hidden)
                  then format('null::%s as %I', format_type(a.atttypid, a.atttypmod), a.attname)
                  else format('r.%I', a.attname)
             end,
             ', ' order by a.attnum)
      into cols
      from pg_attribute a
     where a.attrelid = format('public.%I', t)::regclass
       and a.attnum > 0
       and not a.attisdropped;

    execute format('drop view if exists public.%I', 'client_' || t);
    execute format(
      'create view public.%I with (security_barrier = true) as select %s from public.%I r where public.has_client_access(r.client_id)',
      'client_' || t, cols, t);
    execute format('revoke all on public.%I from public, anon', 'client_' || t);
    execute format('grant select on public.%I to authenticated', 'client_' || t);
  end loop;
end;
$$;

-- Site History (028) groups records as the caller, so it has to read the same
-- place the caller now reads: the tables for staff, the client_ views for
-- client viewers. Each half only ever returns rows for one kind of account,
-- so nothing is counted twice. Same output as before.
create or replace function public.site_record_rows()
returns table (site_key text, site_location text, client_id uuid, submitted_at timestamptz, kind text)
language sql
security invoker
stable
set search_path = public
as $$
  select lower(regexp_replace(trim(r.site_location), '[[:space:]]+', ' ', 'g')), r.site_location, r.client_id, r.submitted_at, 'survey'
    from surveys r where public.is_internal_staff() and r.archived_at is null and coalesce(trim(r.site_location), '') <> ''
  union all
  select lower(regexp_replace(trim(r.site_location), '[[:space:]]+', ' ', 'g')), r.site_location, r.client_id, r.submitted_at, 'install'
    from installations r where public.is_internal_staff() and r.archived_at is null and coalesce(trim(r.site_location), '') <> ''
  union all
  select lower(regexp_replace(trim(r.site_location), '[[:space:]]+', ' ', 'g')), r.site_location, r.client_id, r.submitted_at, 'visit'
    from visits r where public.is_internal_staff() and r.archived_at is null and coalesce(trim(r.site_location), '') <> ''
  union all
  select lower(regexp_replace(trim(r.site_location), '[[:space:]]+', ' ', 'g')), r.site_location, r.client_id, r.submitted_at, 'survey'
    from client_surveys r where not public.is_internal_staff() and r.archived_at is null and coalesce(trim(r.site_location), '') <> ''
  union all
  select lower(regexp_replace(trim(r.site_location), '[[:space:]]+', ' ', 'g')), r.site_location, r.client_id, r.submitted_at, 'install'
    from client_installations r where not public.is_internal_staff() and r.archived_at is null and coalesce(trim(r.site_location), '') <> ''
  union all
  select lower(regexp_replace(trim(r.site_location), '[[:space:]]+', ' ', 'g')), r.site_location, r.client_id, r.submitted_at, 'visit'
    from client_visits r where not public.is_internal_staff() and r.archived_at is null and coalesce(trim(r.site_location), '') <> '';
$$;

grant execute on function public.site_record_rows() to authenticated;

-- The live functions' output columns can differ from 028's (Postgres won't let
-- CREATE OR REPLACE change them), so drop and recreate. Same names and inputs,
-- so the Site History and search pages carry on calling them as before.
drop function if exists public.site_summaries(text, integer, integer);
drop function if exists public.site_summaries_count(text);

create or replace function public.site_summaries(
  p_search text default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  site_key text,
  display_name text,
  client_names text[],
  last_activity timestamptz,
  survey_count bigint,
  install_count bigint,
  visit_count bigint,
  total_count bigint
)
language sql
security invoker
stable
set search_path = public
as $$
  with grouped as (
    select
      u.site_key,
      (array_agg(u.site_location order by u.submitted_at desc))[1] as display_name,
      array_remove(array_agg(distinct c.name), null) as client_names,
      max(u.submitted_at) as last_activity,
      count(*) filter (where u.kind = 'survey') as survey_count,
      count(*) filter (where u.kind = 'install') as install_count,
      count(*) filter (where u.kind = 'visit') as visit_count,
      count(*) as total_count
    from public.site_record_rows() u
    left join clients c on c.id = u.client_id
    group by u.site_key
  )
  select * from grouped
  where p_search is null
     or trim(p_search) = ''
     or display_name ilike '%' || trim(p_search) || '%'
     or exists (select 1 from unnest(client_names) n where n ilike '%' || trim(p_search) || '%')
  order by last_activity desc nulls last
  limit greatest(1, least(coalesce(p_limit, 25), 100))
  offset greatest(0, coalesce(p_offset, 0));
$$;

create or replace function public.site_summaries_count(p_search text default null)
returns bigint
language sql
security invoker
stable
set search_path = public
as $$
  with grouped as (
    select
      u.site_key,
      (array_agg(u.site_location order by u.submitted_at desc))[1] as display_name,
      array_remove(array_agg(distinct c.name), null) as client_names
    from public.site_record_rows() u
    left join clients c on c.id = u.client_id
    group by u.site_key
  )
  select count(*) from grouped
  where p_search is null
     or trim(p_search) = ''
     or display_name ilike '%' || trim(p_search) || '%'
     or exists (select 1 from unnest(client_names) n where n ilike '%' || trim(p_search) || '%');
$$;

grant execute on function public.site_summaries(text, integer, integer) to authenticated;
grant execute on function public.site_summaries_count(text) to authenticated;

-- ============================================================
-- 4. The client list
-- ============================================================
-- Column-level: rows stay visible (the forms need the list), but only these
-- columns can be read. Writes are unaffected; they're still super admin only.
revoke select on clients from anon, authenticated;
grant select (id, name, created_at) on clients to anon;
grant select (id, name, created_at, slug, intake_enabled) on clients to authenticated;

-- The request form: one client, by its link, only while its form is open.
create or replace function public.get_intake_client(p_slug text)
returns table (id uuid, name text)
language sql
security definer
stable
set search_path = public
as $$
  select c.id, c.name from clients c
  where c.slug = p_slug and c.intake_enabled
  limit 1;
$$;

revoke all on function public.get_intake_client(text) from public;
grant execute on function public.get_intake_client(text) to anon, authenticated;

-- Admin → Clients: the full list, notification inboxes included, super admins only.
create or replace function public.admin_client_list()
returns table (id uuid, name text, notification_email text, slug text, intake_enabled boolean)
language plpgsql
security definer
stable
set search_path = public
as $$
begin
  if not public.is_super_admin() then
    raise exception 'Only super admins can see client settings.' using errcode = 'insufficient_privilege';
  end if;
  return query
    select c.id, c.name, c.notification_email, c.slug, c.intake_enabled
    from clients c order by c.name;
end;
$$;

revoke all on function public.admin_client_list() from public, anon;
grant execute on function public.admin_client_list() to authenticated;

-- ============================================================
-- 5. Site name suggestions: signed-in staff and engineers only
-- ============================================================
create or replace function public.site_name_suggestions(p_client_id uuid)
returns table (site_location text)
language sql
security definer
stable
set search_path = public
as $$
  select distinct s.site_location
  from (
    select site_location, client_id, archived_at from surveys
    union all
    select site_location, client_id, archived_at from installations
    union all
    select site_location, client_id, archived_at from visits
  ) s
  where (public.is_internal_staff()
         or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'engineer' and p.active))
    and s.client_id = p_client_id
    and s.archived_at is null
    and s.site_location is not null
    and length(trim(s.site_location)) > 0
  order by s.site_location
  limit 200;
$$;

revoke all on function public.site_name_suggestions(uuid) from public, anon;
grant execute on function public.site_name_suggestions(uuid) to authenticated;

-- Pick up the new views and functions straight away.
notify pgrst, 'reload schema';
