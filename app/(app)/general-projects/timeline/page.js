import { createClient } from '../../../../lib/supabaseServer';
import { ProjectViewTabs } from '../../../../components/ProjectViewTabs';
import { GanttChart } from '../../../../components/GanttChart';
import { SearchSelect } from '../../../../components/SearchSelect';
import { clientOptions } from '../../../../lib/searchOptions';
import { CLOSED_STATUSES, statusLabel, statusTone } from '../../../../lib/projectStatus';
import { projectHref } from '../../../../lib/projectBackLink';
import { OWNER_ROLES } from '../../../../lib/roles';
import { loadStageNames } from '../../../../lib/stageNames';

export const dynamic = 'force-dynamic';

const LIMIT = 200;

// Every general project (migration 069) on one Gantt chart, with its tasks
// underneath. A project's bar runs from its start date to its due date; with
// either missing, its tasks' dates fill the gap, so a project planned only
// through its tasks still gets a bar.
export default async function GeneralProjectsTimelinePage({ searchParams }) {
  const params = (await searchParams) || {};
  const clientId = params.client || '';
  const owner = params.owner || '';
  const includeClosed = params.closed === '1';
  // Tasks are shown unless switched off (tasks=0).
  const showTasks = params.tasks !== '0';

  const supabase = await createClient();
  let query = supabase
    .from('projects')
    .select('id, title, status, start_date, due_date, client_id, clients(name), owner:profiles!owner_id(full_name, email)')
    .eq('kind', 'general')
    .is('archived_at', null);
  if (!includeClosed) query = query.not('status', 'in', `(${CLOSED_STATUSES.join(',')})`);
  if (clientId === 'none') query = query.is('client_id', null);
  else if (clientId) query = query.eq('client_id', clientId);
  if (owner === 'none') query = query.is('owner_id', null);
  else if (owner) query = query.eq('owner_id', owner);

  const [{ data: projects, error }, { data: clients }, { data: owners }, stageNames] = await Promise.all([
    query.order('start_date', { ascending: true, nullsFirst: false }).order('due_date', { ascending: true, nullsFirst: false }).limit(LIMIT),
    supabase.from('clients').select('id, name').order('name', { ascending: true }),
    supabase.from('profiles').select('id, full_name, email').in('role', OWNER_ROLES).eq('active', true).order('full_name', { ascending: true }),
    loadStageNames(supabase, 'general'),
  ]);

  const ids = (projects || []).map((p) => p.id);
  const { data: tasks } = ids.length
    ? await supabase.from('project_tasks')
      .select('id, project_id, title, start_date, due_date, completed_at, position')
      .in('project_id', ids)
      .order('position', { ascending: true })
    : { data: [] };
  const tasksBy = {};
  (tasks || []).forEach((t) => { (tasksBy[t.project_id] ||= []).push(t); });

  const today = new Date().toISOString().slice(0, 10);
  const backParams = { client: clientId, owner };
  const rows = [];
  for (const p of projects || []) {
    const list = tasksBy[p.id] || [];
    const starts = list.map((t) => t.start_date || t.due_date).filter(Boolean).sort();
    const ends = list.map((t) => t.due_date || t.start_date).filter(Boolean).sort();
    const href = projectHref(p.id, '/general-projects/timeline', backParams);
    const who = p.owner?.full_name || p.owner?.email;
    rows.push({
      id: p.id,
      label: p.title,
      href,
      sub: [statusLabel(p.status, stageNames), p.clients?.name, who].filter(Boolean).join(' · '),
      start: p.start_date || starts[0] || null,
      end: p.due_date || ends[ends.length - 1] || null,
      tone: statusTone(p.status),
      done: CLOSED_STATUSES.includes(p.status),
      level: 0,
    });
    if (showTasks) {
      [...list]
        .sort((a, b) => String(a.start_date || a.due_date || '9999').localeCompare(String(b.start_date || b.due_date || '9999')))
        .forEach((t) => rows.push({
          id: t.id,
          label: t.title,
          href,
          start: t.start_date,
          end: t.due_date,
          tone: t.completed_at ? 'done' : (t.due_date && t.due_date < today ? 'warn' : 'active'),
          done: Boolean(t.completed_at),
          level: 1,
        }));
    }
  }

  return (
    <main className="project-main">
      <ProjectViewTabs current="timeline" params={params} kind="general" />

      <div className="panel" style={{ padding: '14px 16px' }}>
        <form className="filter-row" method="get">
          <SearchSelect
            name="client"
            defaultValue={clientId}
            emptyLabel="All Clients"
            ariaLabel="Client"
            options={[{ value: 'none', label: 'No client (internal)' }, ...clientOptions(clients)]}
          />
          <select name="owner" defaultValue={owner}>
            <option value="">All Owners</option>
            <option value="none">Unassigned</option>
            {(owners || []).map((o) => <option key={o.id} value={o.id}>{o.full_name || o.email}</option>)}
          </select>
          <label className="filter-check">
            <input type="checkbox" name="tasks" value="0" defaultChecked={!showTasks} /> Hide tasks
          </label>
          <label className="filter-check">
            <input type="checkbox" name="closed" value="1" defaultChecked={includeClosed} /> Include finished
          </label>
          <button className="btn btn-primary" type="submit">Filter</button>
          {(clientId || owner || includeClosed || !showTasks) && <a className="btn btn-ghost" href="/general-projects/timeline">Clear</a>}
          <a className="btn btn-primary" href="/general-projects/new" style={{ marginLeft: 'auto' }}>+ New Project</a>
        </form>
      </div>

      {error && <p className="error-text">Could not load the timeline: {error.message}</p>}

      <div className="panel">
        <h2>
          Timeline
          {(projects || []).length > 0 && <span className="panel-count">{projects.length}</span>}
        </h2>
        <p className="hint">
          {includeClosed ? 'Every project' : 'Every open project'}, with its tasks underneath. Click a
          name to open it. A diamond is a task with a due date and no start date.
        </p>
        {(projects || []).length === 0 && !error ? (
          <div className="empty-state">No projects to show. Create one with + New Project.</div>
        ) : (
          <GanttChart
            rows={rows}
            emptyText="None of these projects have dates yet. Give them, or their tasks, start and due dates to see them here."
          />
        )}
        <div className="gantt-legend">
          <span><i style={{ background: 'var(--text-tertiary)' }} />Not started / planning</span>
          <span><i style={{ background: 'var(--accent)' }} />In progress</span>
          <span><i style={{ background: 'var(--caution)' }} />On hold / overdue</span>
          <span><i style={{ background: 'var(--success)' }} />Done</span>
          <span><i style={{ background: 'var(--danger)', width: 2 }} />Today</span>
        </div>
        {(projects || []).length >= LIMIT && (
          <p className="hint">Showing the first {LIMIT}. Narrow it down with the filters to see the rest.</p>
        )}
      </div>
    </main>
  );
}
