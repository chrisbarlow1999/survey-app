-- 068: Content requests (step 5 of docs/content-jobs-plan.md)
--
-- Run once in Supabase → SQL Editor, after 067.
--
-- 1. A screens request (/request/<slug>) answered "Do you require new
--    content? Yes" now also creates a content job, linked to the new screens
--    project, with the client's content answers as its brief.
-- 2. Each client can have a separate CONTENT request link,
--    /request/<slug>/content, for content on its own (no screens). It's
--    switched on and off apart from the project request link, from
--    Admin → Request Links.
--
-- Both make kind = 'content' projects with source = 'intake', so they show as
-- Requests, appear in "New requests" on the home page until someone takes
-- them, get the client's auto-applied content template (066), and count
-- towards the hourly request limit (026).

-- ============================================================
-- 1. Content job from a screens request
-- ============================================================
-- A trigger rather than app code: the person submitting is anonymous and
-- can't create content jobs themselves (066 pins their insert to 'screens').
create or replace function public.content_job_from_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  details text := nullif(trim(coalesce(new.intake_answers ->> 'content_details', '')), '');
  needed_by text := new.intake_answers ->> 'content_needed_by';
  job_id uuid := gen_random_uuid();
begin
  insert into projects (
    id, client_id, kind, parent_project_id, title, description,
    requested_by, requester_email, due_date, source, status, attachments
  ) values (
    job_id,
    new.client_id,
    'content',
    new.id,
    left(new.title || ' – content', 300),
    left(
      coalesce(details, 'New content requested with this screens request.')
      || E'\n\nRaised from the screens request "' || new.title || '".',
      5000
    ),
    new.requested_by,
    new.requester_email,
    case when needed_by ~ '^\d{4}-\d{2}-\d{2}$' then needed_by::date else null end,
    'intake',
    'brief',
    '[]'::jsonb
  );

  insert into project_activity (project_id, actor_name, action, detail)
  values
    (job_id, 'System', 'Content job created', 'From the client''s screens request: ' || left(new.title, 200)),
    (new.id, 'System', 'Content job created', 'The client asked for new content, so a linked content job was raised');

  return new;
end;
$$;

drop trigger if exists content_job_from_request on projects;
create trigger content_job_from_request
  after insert on projects
  for each row
  when (
    new.source = 'intake'
    and new.kind = 'screens'
    and new.intake_answers ->> 'content_required' = 'Yes'
  )
  execute function public.content_job_from_request();

-- ============================================================
-- 2. A content request link per client
-- ============================================================
alter table clients add column if not exists content_intake_enabled boolean not null default false;
-- 061 limits which client columns can be read; staff need this one for the
-- Request Links page.
grant select (content_intake_enabled) on clients to authenticated;

-- The same permission as the project request link switch (063).
create or replace function public.set_client_content_intake(p_client uuid, p_enabled boolean)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if not (public.is_super_admin() or (public.is_editor() and public.has_client_access(p_client))) then
    raise exception 'You don''t have permission to change that client''s request form.' using errcode = 'insufficient_privilege';
  end if;
  update clients set content_intake_enabled = coalesce(p_enabled, false) where id = p_client;
end;
$$;
revoke all on function public.set_client_content_intake(uuid, boolean) from public, anon;
grant execute on function public.set_client_content_intake(uuid, boolean) to authenticated;

-- The content form: one client, by its link, only while that form is open.
create or replace function public.get_content_intake_client(p_slug text)
returns table (id uuid, name text)
language sql
security definer
stable
set search_path = public
as $$
  select c.id, c.name from clients c
  where c.slug = p_slug and c.content_intake_enabled
  limit 1;
$$;
revoke all on function public.get_content_intake_client(text) from public;
grant execute on function public.get_content_intake_client(text) to anon, authenticated;

-- ============================================================
-- 3. Submitting a content request
-- ============================================================
-- The whole public surface for content requests: checks the link is open,
-- checks every field, and creates one content job at Brief Received. The
-- answers that have no column of their own (where it will be shown, and the
-- event or occasion) are kept in intake_answers.
create or replace function public.submit_content_request(p_slug text, p_request jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  c clients;
  attachments jsonb := coalesce(p_request -> 'attachments', '[]'::jsonb);
  needed_by text := p_request ->> 'due_date';
  answers jsonb;
begin
  select * into c from clients where slug = p_slug and content_intake_enabled limit 1;
  if c.id is null then
    raise exception 'This request form is not available';
  end if;

  if length(coalesce(trim(p_request ->> 'title'), '')) not between 1 and 300 then
    raise exception 'A request title is required (up to 300 characters)';
  end if;
  if coalesce(trim(p_request ->> 'requested_by'), '') = '' then
    raise exception 'A contact name is required';
  end if;
  if length(coalesce(p_request ->> 'description', '')) > 5000 then
    raise exception 'Details are too long';
  end if;
  if jsonb_typeof(attachments) <> 'array' or jsonb_array_length(attachments) > 10 then
    raise exception 'Too many attachments';
  end if;
  -- Only files a request form itself uploaded.
  if exists (
    select 1 from jsonb_array_elements(attachments) a
    where coalesce(a ->> 'path', '') not like 'attachments/%'
  ) then
    raise exception 'Invalid attachment';
  end if;
  if pg_column_size(p_request) > 100000 then
    raise exception 'Request is too large';
  end if;

  answers := jsonb_strip_nulls(jsonb_build_object(
    'where_shown', nullif(left(trim(coalesce(p_request ->> 'where_shown', '')), 1000), ''),
    'occasion', nullif(left(trim(coalesce(p_request ->> 'occasion', '')), 300), '')
  ));

  insert into projects (
    client_id, kind, title, description, content_type,
    requested_by, requester_email, due_date, attachments,
    source, status, intake_answers
  ) values (
    c.id,
    'content',
    left(trim(p_request ->> 'title'), 300),
    -- The brief as typed, with the other answers underneath, so it all reads
    -- in one place on the job.
    nullif(left(concat_ws(E'\n\n',
      nullif(trim(coalesce(p_request ->> 'description', '')), ''),
      case when answers ? 'where_shown' then 'Where it will be shown: ' || (answers ->> 'where_shown') end,
      case when answers ? 'occasion' then 'What it''s for: ' || (answers ->> 'occasion') end
    ), 5000), ''),
    nullif(left(trim(coalesce(p_request ->> 'content_type', '')), 60), ''),
    left(trim(p_request ->> 'requested_by'), 200),
    nullif(left(trim(coalesce(p_request ->> 'requester_email', '')), 200), ''),
    case when needed_by ~ '^\d{4}-\d{2}-\d{2}$' then needed_by::date else null end,
    attachments,
    'intake',
    'brief',
    answers
  );

  return true;
end;
$$;
revoke all on function public.submit_content_request(text, jsonb) from public;
grant execute on function public.submit_content_request(text, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
