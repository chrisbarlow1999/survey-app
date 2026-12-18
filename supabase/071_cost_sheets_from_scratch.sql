-- 071: Cost sheets from scratch
--
-- Run once in Supabase → SQL Editor, after 070, BEFORE deploying the app
-- changes that go with it.
--
-- Until now every cost sheet was built from a survey (036 made survey_id
-- required). A sheet can now be started blank, for a client, with no survey:
-- a quote for extra hardware, a support contract, content work.
--
--   • survey_id is optional. A survey-built sheet is unchanged.
--   • site_location on the sheet itself, for the site a from-scratch sheet is
--     for. A survey-built sheet keeps showing its survey's site.
--   • The client approval page (get_cost_sheet_for_approval) now works for a
--     sheet with no survey: it joined to surveys, which would have hidden
--     every from-scratch sheet from the client. Same columns as before, cost
--     still stripped out of the lines.
--
-- Deleting needs nothing new: 036 already lets internal staff delete sheets
-- for clients they can see.

alter table cost_sheets alter column survey_id drop not null;

alter table cost_sheets add column if not exists site_location text;
alter table cost_sheets drop constraint if exists cost_sheets_site_location_len;
alter table cost_sheets add constraint cost_sheets_site_location_len
  check (site_location is null or char_length(site_location) <= 200);

create or replace function public.get_cost_sheet_for_approval(p_token uuid)
returns table (
  id uuid,
  reference text,
  title text,
  site_location text,
  client_name text,
  survey_date date,
  items jsonb,
  total_price numeric,
  terms text,
  approval_status text,
  approval_name text,
  approval_comment text,
  approval_decided_at timestamptz
)
language sql
security definer
stable
set search_path = public
as $$
  select
    cs.id,
    cs.reference,
    cs.title,
    coalesce(nullif(btrim(cs.site_location), ''), s.site_location),
    c.name,
    s.survey_date,
    coalesce((
      select jsonb_agg(e - 'unit_cost' - 'line_cost' order by ord)
      from jsonb_array_elements(cs.items) with ordinality as t(e, ord)
    ), '[]'::jsonb),
    cs.total_price,
    cs.terms,
    cs.approval_status,
    cs.approval_name,
    cs.approval_comment,
    cs.approval_decided_at
  from cost_sheets cs
  left join surveys s on s.id = cs.survey_id
  left join clients c on c.id = cs.client_id
  where cs.approval_token = p_token
    and cs.archived_at is null
    and cs.approval_status <> 'not_sent'
  limit 1;
$$;

grant execute on function public.get_cost_sheet_for_approval(uuid) to anon, authenticated;

notify pgrst, 'reload schema';
