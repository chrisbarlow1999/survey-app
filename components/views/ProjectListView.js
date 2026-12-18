import { createClient } from '../../lib/supabaseServer';
import { Pagination } from '../Pagination';
import { PAGE_SIZE, resolveProjectSort, parsePage } from '../../lib/listQuery';
import { formatDate } from '../../lib/formatDate';
import { applyArchiveFilter } from '../ArchiveFilter';
import { statusLabel, statusTone, isClosed, applyStatusFilter, CLOSED_STATUSES, onlyKind } from '../../lib/projectStatus';
import { ProjectFilters } from '../ProjectFilters';
import { projectHref } from '../../lib/projectBackLink';
import { ProjectViewTabs } from '../ProjectViewTabs';
import { ExportCsvButton } from '../ExportCsvButton';
import { screenTotals, screenLabel } from '../../lib/screenCount';
import { valueTotals, formatGBPShort } from '../../lib/money';
import { SECTOR_EMBED, loadSectors, projectClientLabel } from '../../lib/sectors';
import { OWNER_ROLES } from '../../lib/roles';
import { loadStageNames } from '../../lib/stageNames';

// The List view, for install projects (/projects), content jobs
// (/content-jobs, migration 066) or general projects (/general-projects,
// migration 069). The pages are thin wrappers that pass the kind. Only install
// projects show the screens figures.
const PATHS = {
  screens: { list: '/projects', newHref: '/projects/new', newLabel: '+ New Install Project', noun: 'install projects', open: 'Open Install Projects' },
  content: { list: '/content-jobs', newHref: '/content-jobs/new', newLabel: '+ New Content Job', noun: 'content jobs', open: 'Open Content Jobs' },
  general: { list: '/general-projects', newHref: '/general-projects/new', newLabel: '+ New Project', noun: 'projects', open: 'Open Projects' },
};

export async function ProjectListView({ searchParams, kind = 'screens' }) {
  const paths = PATHS[kind] || PATHS.screens;
  const isContent = kind === 'content';
  const isGeneral = kind === 'general';
  const isScreens = !isContent && !isGeneral;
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

  let query = onlyKind(
    supabase
      .from('projects')
      .select(
        `id, title, reference, site_location, status, priority, due_date, install_date, source, created_at, archived_at, client_id, screen_count, value_gbp, content_type, start_date, clients(id, name), ${SECTOR_EMBED}, owner:profiles!owner_id(id, full_name, email)`,
        { count: 'exact' }
      ),
    kind
  );

  query = applyArchiveFilter(query, archived);
  if (clientId) query = query.eq('client_id', clientId);
  if (sectorId) query = query.eq('sector_id', sectorId);
  // Open work unless the filter says otherwise — finished jobs are under
  // "Closed" rather than archived, so the client's tracking link keeps working.
  query = applyStatusFilter(query, status, { openByDefault: true });
  // 'none' is a real filter, not an empty one — "what has nobody picked up?"
  if (owner === 'none') query = query.is('owner_id', null);
  else if (owner) query = query.eq('owner_id', owner);
  if (q) {
    const safeQ = q.replace(/[",()]/g, '');
    query = query.or(
      `title.ilike."%${safeQ}%",reference.ilike."%${safeQ}%",site_location.ilike."%${safeQ}%"`
    );
  }
  query = query
    .order(sort.column, { ascending: sort.ascending, nullsFirst: sort.nullsFirst })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  // The stats row deliberately counts open work rather than "this month" — a
  // project list is about what's outstanding, not throughput. It follows the
  // client, sector, owner and search filters, so picking a client shows that
  // client's figures (as the Table view's totals do). It stays on open,
  // unarchived work whatever the status filter says: "Open Projects" showing
  // a count of completed ones would be wrong.
  //
  // `col` prefixes the column names, for the task count, which filters on its
  // project through the embed (projects!inner).
  const scope = (qb, col = '') => {
    if (clientId) qb = qb.eq(`${col}client_id`, clientId);
    if (sectorId) qb = qb.eq(`${col}sector_id`, sectorId);
    if (owner === 'none') qb = qb.is(`${col}owner_id`, null);
    else if (owner) qb = qb.eq(`${col}owner_id`, owner);
    if (q) {
      const safeQ = q.replace(/[",()]/g, '');
      const cond = `title.ilike."%${safeQ}%",reference.ilike."%${safeQ}%",site_location.ilike."%${safeQ}%"`;
      qb = col ? qb.or(cond, { referencedTable: 'projects' }) : qb.or(cond);
    }
    return qb;
  };
  const closedList = `(${CLOSED_STATUSES.join(',')})`;
  const [{ data: projects, error, count }, { data: clients }, { data: statsRows }, { data: openTasks }, { data: owners }, sectors] = await Promise.all([
    query,
    supabase.from('clients').select('id, name').order('name', { ascending: true }),
    scope(onlyKind(supabase.from('projects').select(`status, screen_count, value_gbp, clients(name), ${SECTOR_EMBED}`), kind).is('archived_at', null)),
    // Open tasks on the open projects counted beside it.
    scope(
      supabase
        .from('project_tasks')
        .select('id, projects!inner(id)')
        .is('completed_at', null)
        .eq('projects.kind', isContent ? 'content' : isGeneral ? 'general' : 'screens')
        .is('projects.archived_at', null)
        .not('projects.status', 'in', closedList),
      'projects.'
    ),
    supabase.from('profiles').select('id, full_name, email').in('role', OWNER_ROLES).eq('active', true).order('full_name', { ascending: true }),
    loadSectors(supabase),
  ]);

  // Custom stage names (migration 070); empty for kinds that can't have them.
  const stageNames = isGeneral ? await loadStageNames(supabase, kind) : undefined;

  const allOpen = (statsRows || []).filter((r) => !isClosed(r.status));
  const byClient = {};
  allOpen.forEach((r) => {
    // Split by sector where there is one — "Compass · 40" says nothing about
    // where the work is when Eurest and Levy are run by different people.
    // A general project needn't have a client (migration 069).
    const name = projectClientLabel(r) || (isGeneral ? 'Internal' : 'Unassigned');
    byClient[name] = (byClient[name] || 0) + 1;
  });
  const clientStats = Object.entries(byClient).sort((a, b) => b[1] - a[1]);
  // Across open projects only, matching the Open Projects tile beside it — a
  // pipeline figure that quietly included completed work would be nonsense.
  const screens = screenTotals(allOpen);
  const value = valueTotals(allOpen);
  const total = count || 0;

  return (
    <main className="project-main">
      <ProjectViewTabs current="list" params={params} kind={kind} />

      <div className="stats-strip">
        <div className="stat-tile">
          <div className="stat-value">{allOpen.length}</div>
          <div className="stat-label">{paths.open}</div>
        </div>
        <div className="stat-tile">
          <div className="stat-value">{(openTasks || []).length}</div>
          <div className="stat-label">Open Tasks</div>
        </div>
        {isScreens && <div className="stat-tile">
          <div className="stat-value">{screens.total}</div>
          <div className="stat-label">Screens In Pipeline</div>
          {screens.unestimated > 0 && (
            <div className="stat-note">{screens.unestimated} not estimated</div>
          )}
        </div>}
        {!isGeneral && <div className="stat-tile">
          <div className="stat-value">{value.quoted > 0 ? formatGBPShort(value.total) : '—'}</div>
          <div className="stat-label">{isContent ? 'Open Value' : 'Pipeline Value'}</div>
          {value.unquoted > 0 && (
            <div className="stat-note">{value.unquoted} not quoted</div>
          )}
        </div>}
        {clientStats.length > 0 && (
          <div className="stat-tile stat-tile-clients">
            <div className="stat-label">Open By Client</div>
            <div className="stat-client-list">
              {clientStats.map(([name, n]) => (
                <span key={name} className="stat-client-badge">{name} · {n}</span>
              ))}
            </div>
          </div>
        )}
      </div>

      <ProjectFilters params={params} clients={clients} sectors={sectors} owners={owners} basePath={paths.list} kind={kind} stageNames={stageNames} openByDefault />

      <div className="panel" style={{ padding: '12px 16px' }}>
        <div className="toolbar" style={{ margin: '0 0 10px' }}>
          <a className="btn btn-primary" href={paths.newHref}>{paths.newLabel}</a>
          {isScreens && <ExportCsvButton kind="projects" filters={{ q, clientId, sectorId, status, owner, archived }} />}
        </div>
        {error && <p className="error-text">Could not load {paths.noun}: {error.message}</p>}
        {!error && (!projects || projects.length === 0) && (
          <div className="empty-state">
            {archived === '1'
              ? `No archived ${paths.noun}.`
              : hasFilters
                ? `No ${paths.noun} match your filters.`
                : isContent
                  ? 'No content jobs yet. Create one with + New Content Job.'
                  : isGeneral
                  ? 'No projects yet. Create one with + New Project.'
                  : 'No projects yet. Create one, or share a client’s request link so they can raise one.'}
          </div>
        )}
        {projects && projects.map((p) => (
          <a className="sub-row" key={p.id} href={projectHref(p.id, paths.list, params)}>
            <div>
              <div className="site">
                {p.title}
                {p.clients?.name ? <span className="client-badge">{projectClientLabel(p)}</span> : null}
                {p.source === 'intake' ? <span className="client-badge intake-badge">Request</span> : null}
                {p.archived_at ? <span className="client-badge archived-badge">Archived</span> : null}
              </div>
              <div className="meta">
                {p.reference ? `${p.reference} · ` : ''}
                {isContent
                  ? (p.content_type || 'Content')
                  : isGeneral
                    ? (p.start_date ? `Starts ${formatDate(p.start_date)}` : 'No start date')
                    : (p.site_location || 'No site set')}
                {p.screen_count != null ? ` · ${screenLabel(p.screen_count)}` : ''}
                {` · ${p.owner?.full_name || p.owner?.email || 'Unassigned'}`}
                {p.install_date ? ` · Install ${formatDate(p.install_date)}` : ''}
                {p.due_date ? ` · Due ${formatDate(p.due_date)}` : ''}
              </div>
            </div>
            <div className="count">
              <span className={`status-pill status-${statusTone(p.status)}`}>{statusLabel(p.status, stageNames)}</span>
            </div>
          </a>
        ))}
        <Pagination basePath={paths.list} params={params} page={page} pageSize={PAGE_SIZE} total={total} />
      </div>
    </main>
  );
}
