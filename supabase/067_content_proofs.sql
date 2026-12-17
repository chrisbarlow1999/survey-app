-- 067: Content for client approval (steps 2 and 3 of docs/content-jobs-plan.md)
--
-- Run once in Supabase → SQL Editor, after 066.
--
-- A content job holds PIECES of content (a menu board, a promo video, a
-- poster). Each piece has VERSIONS: the files the team uploads. The client gets
-- one private link per job (/proof/<projects.proof_token>, from 066), sees
-- every piece that has been sent, and approves each one or asks for changes.
--
--   draft             uploaded, not yet sent: the client can't see it
--   awaiting          sent, waiting on the client
--   approved          the client approved the current version
--   changes_requested the client asked for changes (their note says what)
--
-- Uploading a new version puts a piece back to draft until it's sent again, so
-- an approval always belongs to the version the client actually looked at.

-- ============================================================
-- 1. Tables
-- ============================================================
create table if not exists content_pieces (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  name text not null,
  position integer not null default 0,
  status text not null default 'draft',
  current_version integer not null default 0,
  sent_at timestamptz,
  -- The client's latest decision, and which version it was on.
  decided_version integer,
  decided_name text,
  decided_note text,
  decided_at timestamptz,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table content_pieces drop constraint if exists content_pieces_status_check;
alter table content_pieces add constraint content_pieces_status_check
  check (status in ('draft', 'awaiting', 'approved', 'changes_requested'));
alter table content_pieces drop constraint if exists content_pieces_name_len;
alter table content_pieces add constraint content_pieces_name_len
  check (length(name) between 1 and 200);
create index if not exists content_pieces_project_idx on content_pieces (project_id, position);

create table if not exists content_piece_versions (
  id uuid primary key default gen_random_uuid(),
  piece_id uuid not null references content_pieces(id) on delete cascade,
  -- Copied from the piece so the access rule is one function call.
  project_id uuid not null references projects(id) on delete cascade,
  version integer not null,
  path text not null,
  file_name text not null,
  mime_type text,
  size_bytes bigint,
  -- What changed in this version, shown to the client beside it.
  note text,
  uploaded_by uuid references profiles(id) on delete set null,
  uploaded_by_name text,
  created_at timestamptz not null default now(),
  unique (piece_id, version)
);
alter table content_piece_versions drop constraint if exists content_piece_versions_note_len;
alter table content_piece_versions add constraint content_piece_versions_note_len
  check (note is null or length(note) <= 2000);
create index if not exists content_piece_versions_piece_idx on content_piece_versions (piece_id, version desc);

-- ============================================================
-- 2. Access: whoever can open the job can work on its content
-- ============================================================
alter table content_pieces enable row level security;
alter table content_piece_versions enable row level security;

drop policy if exists "Project access governs content pieces" on content_pieces;
create policy "Project access governs content pieces"
  on content_pieces for all
  using (public.can_access_project(project_id))
  with check (public.can_access_project(project_id));

drop policy if exists "Project access governs content versions" on content_piece_versions;
create policy "Project access governs content versions"
  on content_piece_versions for all
  using (public.can_access_project(project_id))
  with check (public.can_access_project(project_id));

-- ============================================================
-- 3. The client's view, by token
-- ============================================================
-- Security definer: the client has no account. Returns nothing for an unknown
-- token, a screens project, an archived job, or a job with nothing sent yet,
-- so all of those look the same. Draft pieces are never included. Each piece
-- carries every version that has been sent, newest first, so the client can
-- look back at what they saw before.
create or replace function public.get_content_for_approval(p_token uuid)
returns jsonb
language sql
security definer
stable
set search_path = public
as $$
  select jsonb_build_object(
    'id', p.id,
    'title', p.title,
    'reference', p.reference,
    'content_type', p.content_type,
    'due_date', p.due_date,
    'client_name', c.name,
    'pieces', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', cp.id,
        'name', cp.name,
        'status', cp.status,
        'current_version', cp.current_version,
        'sent_at', cp.sent_at,
        'decided_version', cp.decided_version,
        'decided_name', cp.decided_name,
        'decided_note', cp.decided_note,
        'decided_at', cp.decided_at,
        'versions', coalesce((
          select jsonb_agg(jsonb_build_object(
            'version', v.version,
            'path', v.path,
            'file_name', v.file_name,
            'mime_type', v.mime_type,
            'size_bytes', v.size_bytes,
            'note', v.note,
            'created_at', v.created_at
          ) order by v.version desc)
          from content_piece_versions v
          where v.piece_id = cp.id and v.version <= cp.current_version
        ), '[]'::jsonb)
      ) order by cp.position, cp.created_at)
      from content_pieces cp
      where cp.project_id = p.id and cp.status <> 'draft'
    ), '[]'::jsonb)
  )
  from projects p
  left join clients c on c.id = p.client_id
  where p.proof_token = p_token
    and p.kind = 'content'
    and p.archived_at is null
    and exists (select 1 from content_pieces x where x.project_id = p.id and x.status <> 'draft');
$$;

-- ============================================================
-- 4. The client's decision on one piece
-- ============================================================
-- Narrow on purpose: it can only set a piece's decision columns. A decision
-- can be changed while the version is unchanged (someone who asked for changes
-- may approve after a call). Writes a line to the job's activity, and when
-- every sent piece is approved and nothing is waiting as a draft, moves a job
-- that's in Proofing on to Approved.
create or replace function public.submit_proof_decision(
  p_token uuid,
  p_piece_id uuid,
  p_decision text,
  p_name text,
  p_note text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  proj projects%rowtype;
  piece content_pieces%rowtype;
  who text := left(trim(coalesce(p_name, '')), 200);
  note text := left(trim(coalesce(p_note, '')), 4000);
begin
  if p_decision not in ('approved', 'changes_requested') then
    raise exception 'Invalid decision';
  end if;
  if who = '' then
    raise exception 'A name is required';
  end if;
  if p_decision = 'changes_requested' and note = '' then
    raise exception 'Say what needs changing';
  end if;

  select * into proj from projects
  where proof_token = p_token and kind = 'content' and archived_at is null;
  if not found then return false; end if;

  select * into piece from content_pieces
  where id = p_piece_id and project_id = proj.id and status <> 'draft'
  for update;
  if not found then return false; end if;

  update content_pieces
  set status = p_decision,
      decided_version = piece.current_version,
      decided_name = who,
      decided_note = case when p_decision = 'approved' then nullif(note, '') else note end,
      decided_at = now()
  where id = piece.id;

  insert into project_activity (project_id, actor_name, action, detail)
  values (
    proj.id,
    who || ' (client)',
    case when p_decision = 'approved' then 'Content approved' else 'Content changes requested' end,
    piece.name || ' v' || piece.current_version || case when note <> '' then ': ' || left(note, 300) else '' end
  );

  if proj.status = 'proofing'
     and not exists (
       select 1 from content_pieces x
       where x.project_id = proj.id and x.status <> 'approved'
     ) then
    update projects set status = 'approved' where id = proj.id;
    insert into project_activity (project_id, actor_name, action, detail)
    values (proj.id, 'System', 'Status changed', 'Proofing → Approved (every piece approved by the client)');
  end if;

  return true;
end;
$$;

revoke all on function public.get_content_for_approval(uuid) from public;
revoke all on function public.submit_proof_decision(uuid, uuid, text, text, text) from public;
grant execute on function public.get_content_for_approval(uuid) to anon, authenticated;
grant execute on function public.submit_proof_decision(uuid, uuid, text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
