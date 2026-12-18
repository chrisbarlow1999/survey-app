'use client';

import { Fragment, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../lib/supabaseClient';
import { logProjectActivity } from '../lib/logProjectActivity';
import { formatDate } from '../lib/formatDate';
import { statusLabel, statusTone, isClosed } from '../lib/projectStatus';
import { projectHref } from '../lib/projectBackLink';

const BASE = '/general-projects/table';
const STORE = 'general-table-open';

// General projects (migration 069) as a table. Each project row drops down to
// show its tasks underneath, and tasks can be ticked off from here, writing
// the same activity line as ticking them on the project page. Which projects
// are open is remembered on this browser.
export function GeneralProjectTable({ projects, params, today, canEdit, actorName, stageNames }) {
  const supabase = createClient();
  const router = useRouter();
  const [open, setOpen] = useState([]);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  // Ticks show straight away; cleared when fresh data arrives.
  const [ticked, setTicked] = useState({});
  useEffect(() => { setTicked({}); }, [projects]);

  useEffect(() => {
    try { setOpen(JSON.parse(localStorage.getItem(STORE) || '[]')); } catch { /* none */ }
  }, []);
  function remember(next) {
    setOpen(next);
    try { localStorage.setItem(STORE, JSON.stringify(next.slice(-200))); } catch { /* this visit only */ }
  }
  function toggle(id) {
    remember(open.includes(id) ? open.filter((x) => x !== id) : [...open, id]);
  }
  const withTasks = projects.filter((p) => p.tasks.length > 0).map((p) => p.id);
  const allOpen = withTasks.length > 0 && withTasks.every((id) => open.includes(id));
  function toggleAll() {
    remember(allOpen ? open.filter((id) => !withTasks.includes(id)) : [...new Set([...open, ...withTasks])]);
  }

  function isDone(t) {
    return t.id in ticked ? ticked[t.id] : Boolean(t.completed_at);
  }

  async function tick(project, task) {
    if (!canEdit || busyId) return;
    const completing = !isDone(task);
    setBusyId(task.id);
    setError('');
    setTicked((m) => ({ ...m, [task.id]: completing }));
    const { error: updErr } = await supabase
      .from('project_tasks')
      .update({
        completed_at: completing ? new Date().toISOString() : null,
        completed_by: completing ? actorName : null,
      })
      .eq('id', task.id);
    if (updErr) {
      console.error(updErr);
      setError('Could not update that task.');
      setTicked((m) => { const n = { ...m }; delete n[task.id]; return n; });
      setBusyId(null);
      return;
    }
    await logProjectActivity(supabase, {
      projectId: project.id,
      actorName,
      action: completing ? 'Task completed' : 'Task reopened',
      detail: task.title,
    });
    setBusyId(null);
    router.refresh();
  }

  function taskState(t) {
    if (isDone(t)) return { label: 'Done', tone: 'done' };
    if (t.due_date && t.due_date < today) return { label: 'Overdue', tone: 'warn' };
    if (t.start_date && t.start_date <= today) return { label: 'In progress', tone: 'active' };
    return { label: 'Not started', tone: 'open' };
  }

  return (
    <>
      {error && <p className="error-text">{error}</p>}
      {withTasks.length > 0 && (
        <div className="gtable-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={toggleAll}>
            {allOpen ? 'Collapse all' : 'Expand all'}
          </button>
        </div>
      )}
      <div className="table-scroll">
        <table className="data-table gtable">
          <thead>
            <tr>
              <th className="gtable-toggle" aria-label="Show tasks" />
              <th>Project</th>
              <th>Client</th>
              <th>Owner</th>
              <th>Stage</th>
              <th>Start</th>
              <th>Due</th>
              <th>Tasks</th>
            </tr>
          </thead>
          <tbody>
            {projects.map((p) => {
              const expanded = open.includes(p.id);
              const done = p.tasks.filter(isDone).length;
              const total = p.tasks.length;
              const overdue = !isClosed(p.status) && p.due_date && p.due_date < today;
              const href = projectHref(p.id, BASE, params);
              return (
                <Fragment key={p.id}>
                  <tr className={`gtable-project${expanded ? ' open' : ''}`}>
                    <td className="gtable-toggle">
                      {total > 0 ? (
                        <button
                          type="button"
                          className="gtable-chevron"
                          onClick={() => toggle(p.id)}
                          aria-expanded={expanded}
                          aria-label={`${expanded ? 'Hide' : 'Show'} tasks for ${p.title}`}
                        >
                          {expanded ? '▾' : '▸'}
                        </button>
                      ) : null}
                    </td>
                    <td className="gtable-title">
                      <a className="table-title" href={href}>{p.title}</a>
                      {p.reference && <span className="gtable-ref">{p.reference}</span>}
                    </td>
                    <td>{p.clients?.name || <span className="muted">Internal</span>}</td>
                    <td>{p.owner?.full_name || p.owner?.email || <span className="muted">Unassigned</span>}</td>
                    <td><span className={`status-pill status-${statusTone(p.status)}`}>{statusLabel(p.status, stageNames)}</span></td>
                    <td>{p.start_date ? formatDate(p.start_date) : '—'}</td>
                    <td className={overdue ? 'gtable-overdue' : ''}>{p.due_date ? formatDate(p.due_date) : '—'}</td>
                    <td>
                      {total > 0 ? (
                        <button type="button" className="gtable-progress" onClick={() => toggle(p.id)} title={`${done} of ${total} tasks done`}>
                          <span className="gtable-bar"><span style={{ width: `${Math.round((done / total) * 100)}%` }} /></span>
                          {done}/{total}
                        </button>
                      ) : <span className="muted">None</span>}
                    </td>
                  </tr>
                  {expanded && p.tasks.map((t) => {
                    const state = taskState(t);
                    const isTaskDone = isDone(t);
                    return (
                      <tr className={`gtable-task${isTaskDone ? ' done' : ''}`} key={t.id}>
                        <td className="gtable-toggle" />
                        <td className="gtable-task-title" colSpan={3}>
                          <label>
                            <input
                              type="checkbox"
                              checked={isTaskDone}
                              disabled={!canEdit || busyId === t.id}
                              onChange={() => tick(p, t)}
                              aria-label={`Mark "${t.title}" ${isTaskDone ? 'not done' : 'done'}`}
                            />
                            <span>{t.title}</span>
                          </label>
                          {isTaskDone && t.completed_by && <span className="gtable-ref">Done by {t.completed_by}</span>}
                        </td>
                        <td><span className={`status-pill status-${state.tone}`}>{state.label}</span></td>
                        <td>{t.start_date ? formatDate(t.start_date) : '—'}</td>
                        <td className={state.label === 'Overdue' ? 'gtable-overdue' : ''}>{t.due_date ? formatDate(t.due_date) : '—'}</td>
                        <td />
                      </tr>
                    );
                  })}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
