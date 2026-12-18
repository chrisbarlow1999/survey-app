import { createClient } from '../../../../lib/supabaseServer';
import { Pagination } from '../../../../components/Pagination';
import { PAGE_SIZE, resolveProjectSort, parsePage } from '../../../../lib/listQuery';
import { applyArchiveFilter } from '../../../../components/ArchiveFilter';
import { ProjectViewTabs } from '../../../../components/ProjectViewTabs';
import { ProjectFilters } from '../../../../components/ProjectFilters';
import { GeneralProjectTable } from '../../../../components/GeneralProjectTable';
import { loadSectors } from '../../../../lib/sectors';
import { applyStatusFilter } from '../../../../lib/projectStatus';
import { loadStageNames } from '../../../../lib/stageNames';
import { canEditRole, OWNER_ROLES } from '../../../../lib/roles';

export const dynamic = 'force-dynamic';

// General projects (migration 069) as a table: one row per project, which
// drops down to show its tasks. Same filters as the list.
export default async function GeneralProjectsTablePage({ searchParams }) {
  const params = (await searchParams) || {};
  const q = (params.q || '').trim();
  const clientId = params.client || '';
  const sectorId = params.sector || '';
  const status = params.status || '';
  const owner = params.owner || '';
  const archived = params.archived || '';
  const sort = resolveProjectSort(params.sort);
  const page = parsePage(params.page);
  const hasFilters = Boolean(q || clientId || sectorId || status || owner || archived || params.sort);

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: myProfile } = await supabase
    .from('profiles').select('full_name, email, role').eq('id', user.id).single();
  const canEdit = canEditRole(myProfile?.role);
  const actorName = myProfile?.full_name || myProfile?.email || 'Unknown user';

  let query = applyArchiveFilter(
    supabase
      .from('projects')
      .select('id, title, reference, status, priority, start_date, due_date, client_id, clients(id, name), owner:profiles!owner_id(id, full_name, email)', { count: 'exact' })
      .eq('kind', 'general'),
    archived
  );
  if (clientId) query = query.eq('client_id', clientId);
  if (sectorId) query = query.eq('sector_id', sectorId);
  query = applyStatusFilter(query, status, { openByDefault: true });
  if (owner === 'none') query = query.is('owner_id', null);
  else if (owner) query = query.eq('owner_id', owner);
  if (q) {
    const safeQ = q.replace(/[",()]/g, '');
    query = query.or(`title.ilike."%${safeQ}%",reference.ilike."%${safeQ}%"`);
  }
  query = query
    .order(sort.column, { ascending: sort.ascending, nullsFirst: sort.nullsFirst })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  const [{ data: projects, error, count }, { data: clients }, { data: owners }, sectors, stageNames] = await Promise.all([
    query,
    supabase.from('clients').select('id, name').order('name', { ascending: true }),
    supabase.from('profiles').select('id, full_name, email').in('role', OWNER_ROLES).eq('active', true).order('full_name', { ascending: true }),
    loadSectors(supabase),
    loadStageNames(supabase, 'general'),
  ]);

  // Every task for the projects on this page, in one query.
  const rows = projects || [];
  const ids = rows.map((r) => r.id);
  const { data: tasks } = ids.length
    ? await supabase.from('project_tasks')
      .select('id, project_id, title, start_date, due_date, completed_at, completed_by, position')
      .in('project_id', ids)
      .order('position', { ascending: true })
      .order('created_at', { ascending: true })
    : { data: [] };
  const tasksBy = {};
  (tasks || []).forEach((t) => { (tasksBy[t.project_id] ||= []).push(t); });
  const withTasks = rows.map((r) => ({ ...r, tasks: tasksBy[r.id] || [] }));

  const today = new Date().toISOString().slice(0, 10);

  return (
    <main className="project-main">
      <ProjectViewTabs current="table" params={params} kind="general" />

      <ProjectFilters params={params} clients={clients} sectors={sectors} owners={owners} basePath="/general-projects/table" kind="general" stageNames={stageNames} openByDefault />

      <div className="panel" style={{ padding: '12px 16px' }}>
        <div className="toolbar" style={{ margin: '0 0 10px' }}>
          <a className="btn btn-primary" href="/general-projects/new">+ New Project</a>
        </div>
        {error && <p className="error-text">Could not load projects: {error.message}</p>}
        {!error && withTasks.length === 0 && (
          <div className="empty-state">
            {archived === '1'
              ? 'No archived projects.'
              : hasFilters
                ? 'No projects match your filters.'
                : 'No projects yet. Create one with + New Project.'}
          </div>
        )}
        {withTasks.length > 0 && (
          <GeneralProjectTable
            projects={withTasks}
            params={params}
            today={today}
            canEdit={canEdit}
            actorName={actorName}
            stageNames={stageNames}
          />
        )}
        <Pagination basePath="/general-projects/table" params={params} page={page} pageSize={PAGE_SIZE} total={count || 0} />
      </div>
    </main>
  );
}
