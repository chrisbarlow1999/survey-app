-- 072: Cost sheets on install projects
--
-- Run once in Supabase → SQL Editor, after 071, BEFORE deploying the app
-- changes that go with it.
--
-- A cost sheet built from a survey already belongs to that survey's project.
-- One started from scratch (071) had no way to say which project it's for, so
-- it couldn't show on the project page or the client's tracking page.
--
--   • cost_sheets.project_id: optional, for a sheet started from scratch. A
--     survey-built sheet still finds its project through the survey; if both
--     are set, either one puts it on that project.
--   • The client tracking page (get_project_for_tracking, last defined in 044)
--     lists quotes from either route. Everything else in it is unchanged.

alter table cost_sheets add column if not exists project_id uuid references projects(id) on delete set null;
create index if not exists cost_sheets_project_id_idx on cost_sheets (project_id);

create or replace function public.get_project_for_tracking(p_token uuid)
returns jsonb
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  p projects;
  result jsonb;
begin
  select * into p
  from projects
  where tracking_token = p_token
    and archived_at is null
  limit 1;

  if p.id is null then
    return null;
  end if;

  select jsonb_build_object(
    'title', p.title,
    'reference', p.reference,
    'client_name', (select c.name from clients c where c.id = p.client_id),
    'site_location', p.site_location,
    'address', p.address,
    'status', p.status,
    'due_date', p.due_date,
    'install_date', p.install_date,
    'install_start_time', p.install_start_time,
    'install_end_time', p.install_end_time,
    'screen_count', p.screen_count,
    'source', p.source,
    'created_at', p.created_at,
    'intake_answers', p.intake_answers,
    'submission', p.intake_submission,
    'rams_required', p.rams_required,
    'rams_files', p.rams_files,
    'self_survey_eligible', public.project_self_survey_eligible(p),
    'sites', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', ps.id,
        'site_name', ps.site_name,
        'address', ps.address,
        'cost_centre', ps.cost_centre,
        'unit_number', ps.unit_number,
        'manager_name', ps.manager_name,
        'manager_phone', ps.manager_phone,
        'manager_email', ps.manager_email,
        'screen_count', ps.screen_count,
        'opening_hours', ps.opening_hours,
        'install_preferences', ps.install_preferences,
        'notes', ps.notes,
        'access_answers', ps.access_answers,
        'rams_required', ps.rams_required,
        'rams_files', ps.rams_files,
        'status', ps.status,
        'install_date', ps.install_date,
        'self_surveyed_at', (
          select max(s.submitted_at) from surveys s
          where s.project_site_id = ps.id and s.survey_kind = 'self' and s.archived_at is null
        )
      ) order by ps.position, ps.created_at)
      from project_sites ps
      where ps.project_id = p.id
    ), '[]'::jsonb),
    'tasks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'title', t.title,
        'due_date', t.due_date,
        'completed_at', t.completed_at
      ) order by (t.completed_at is not null), t.position, t.created_at)
      from project_tasks t
      where t.project_id = p.id and t.client_visible
    ), '[]'::jsonb),
    'survey_approvals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'site_location', s.site_location,
        'survey_date', s.survey_date,
        'approval_status', s.approval_status,
        'approval_token', s.approval_token
      ) order by s.survey_date desc nulls last)
      from surveys s
      where s.project_id = p.id
        and s.archived_at is null
        and s.approval_status <> 'not_sent'
    ), '[]'::jsonb),
    -- Changed in 072: a sheet linked straight to the project counts too.
    'quote_approvals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'title', cs.title,
        'reference', cs.reference,
        'approval_status', cs.approval_status,
        'approval_token', cs.approval_token
      ) order by cs.created_at desc)
      from cost_sheets cs
      left join surveys s on s.id = cs.survey_id
      where (cs.project_id = p.id or s.project_id = p.id)
        and cs.archived_at is null
        and cs.approval_status <> 'not_sent'
    ), '[]'::jsonb),
    'self_surveys', coalesce((
      select jsonb_agg(jsonb_build_object(
        'site_location', s.site_location,
        'submitted_at', s.submitted_at
      ) order by s.submitted_at desc)
      from surveys s
      where s.project_id = p.id
        and s.survey_kind = 'self'
        and s.archived_at is null
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$$;

notify pgrst, 'reload schema';
