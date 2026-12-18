'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../lib/supabaseClient';
import { logProjectActivity } from '../lib/logProjectActivity';
import { formatDate } from '../lib/formatDate';

// A flat checklist under the project. Tasks have no owner of their own — the
// project has one, and these are that person's list. Per-task assignees were
// tried first and made no sense: engineers have no accounts, so every task
// ended up owned by the same PM anyway.
//
// Open tasks can be put in order (arrows, or drag a row) and any task can be
// edited in place: its wording and its due date. Both are stored on the task
// itself (`position`, `title`, `due_date`), so the order and the edits show
// wherever tasks are read: the client's tracking page, the Home page's due
// list, the task counts on the board and table, and a duplicated project.
//
// withStartDates (general projects, migration 069): each task also gets a start
// date, which with its due date draws its bar on the Gantt chart. Those
// projects have no client tracking page, so the Show to client switch goes.
export function ProjectTaskList({ projectId, tasks, actorName, readOnly, withStartDates = false }) {
  const showClientToggle = !withStartDates;
  const supabase = createClient();
  const router = useRouter();

  const [newTitle, setNewTitle] = useState('');
  const [newDue, setNewDue] = useState('');
  const [newStart, setNewStart] = useState('');
  const [newVisible, setNewVisible] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');

  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState({ title: '', due: '', start: '' });

  // The order a move just produced, shown straight away and dropped as soon as
  // fresh tasks arrive from the server.
  const [localOrder, setLocalOrder] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [overId, setOverId] = useState(null);
  const [reordering, setReordering] = useState(false);
  useEffect(() => { setLocalOrder(null); }, [tasks]);

  const byOrder = (a, b) => (a.position ?? 0) - (b.position ?? 0) || String(a.created_at).localeCompare(String(b.created_at));
  let open = tasks.filter((t) => !t.completed_at).sort(byOrder);
  if (localOrder) {
    const byId = new Map(open.map((t) => [t.id, t]));
    open = [...localOrder.map((id) => byId.get(id)).filter(Boolean), ...open.filter((t) => !localOrder.includes(t.id))];
  }
  const done = tasks.filter((t) => t.completed_at).sort(byOrder);

  async function addTask(e) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    if (newStart && newDue && newStart > newDue) {
      setError('The start date needs to be on or before the due date.');
      return;
    }
    setAdding(true);
    setError('');
    // Append to the end of the open list rather than the very end, so a new
    // task doesn't sort below everything that's already been completed.
    const position = tasks.length ? Math.max(...tasks.map((t) => t.position || 0)) + 1 : 0;
    const { error: insertErr } = await supabase.from('project_tasks').insert({
      project_id: projectId,
      title,
      due_date: newDue || null,
      ...(withStartDates && newStart ? { start_date: newStart } : {}),
      position,
      // Only sent when ticked, so adding tasks still works before migration 043.
      ...(newVisible ? { client_visible: true } : {}),
    });
    if (insertErr) {
      console.error(insertErr);
      setError('Could not add that task.');
      setAdding(false);
      return;
    }
    await logProjectActivity(supabase, { projectId, actorName, action: 'Task added', detail: title });
    setNewTitle('');
    setNewDue('');
    setNewStart('');
    setNewVisible(false);
    setAdding(false);
    router.refresh();
  }

  async function toggleTask(task) {
    setBusyId(task.id);
    setError('');
    const completing = !task.completed_at;
    const { error: updateErr } = await supabase
      .from('project_tasks')
      .update({
        completed_at: completing ? new Date().toISOString() : null,
        completed_by: completing ? actorName : null,
      })
      .eq('id', task.id);
    if (updateErr) {
      console.error(updateErr);
      setError('Could not update that task.');
      setBusyId(null);
      return;
    }
    await logProjectActivity(supabase, {
      projectId,
      actorName,
      action: completing ? 'Task completed' : 'Task reopened',
      detail: task.title,
    });
    setBusyId(null);
    router.refresh();
  }

  // Whether this task appears on the client's tracking page.
  async function toggleVisible(task) {
    setBusyId(task.id);
    setError('');
    const showing = !task.client_visible;
    const { error: updateErr } = await supabase
      .from('project_tasks')
      .update({ client_visible: showing })
      .eq('id', task.id);
    if (updateErr) {
      console.error(updateErr);
      setError('Could not change who can see that task.');
      setBusyId(null);
      return;
    }
    await logProjectActivity(supabase, {
      projectId,
      actorName,
      action: showing ? 'Task shown to client' : 'Task hidden from client',
      detail: task.title,
    });
    setBusyId(null);
    router.refresh();
  }

  async function deleteTask(task) {
    if (!confirm(`Delete "${task.title}"? This can't be undone.`)) return;
    setBusyId(task.id);
    setError('');
    const { error: delErr } = await supabase.from('project_tasks').delete().eq('id', task.id);
    if (delErr) {
      console.error(delErr);
      setError('Could not delete that task.');
      setBusyId(null);
      return;
    }
    await logProjectActivity(supabase, { projectId, actorName, action: 'Task deleted', detail: task.title });
    setBusyId(null);
    router.refresh();
  }

  // ---------- editing ----------

  function startEdit(task) {
    setEditingId(task.id);
    setDraft({ title: task.title || '', due: task.due_date || '', start: task.start_date || '' });
    setError('');
  }

  async function saveEdit(task) {
    const title = draft.title.trim();
    if (!title) {
      setError('A task needs some wording.');
      return;
    }
    const due = draft.due || null;
    const start = draft.start || null;
    if (start && due && start > due) {
      setError('The start date needs to be on or before the due date.');
      return;
    }
    const changes = [];
    if (withStartDates && start !== (task.start_date || null)) {
      changes.push(`start ${task.start_date ? formatDate(task.start_date) : 'none'} → ${start ? formatDate(start) : 'none'}`);
    }
    if (title !== task.title) changes.push(`"${task.title}" → "${title}"`);
    if (due !== (task.due_date || null)) {
      changes.push(`due ${task.due_date ? formatDate(task.due_date) : 'none'} → ${due ? formatDate(due) : 'none'}`);
    }
    if (!changes.length) {
      setEditingId(null);
      return;
    }
    setBusyId(task.id);
    setError('');
    const { error: updateErr } = await supabase
      .from('project_tasks')
      .update({ title, due_date: due, ...(withStartDates ? { start_date: start } : {}) })
      .eq('id', task.id);
    if (updateErr) {
      console.error(updateErr);
      setError('Could not save that task.');
      setBusyId(null);
      return;
    }
    await logProjectActivity(supabase, {
      projectId,
      actorName,
      action: 'Task edited',
      detail: `${title}: ${changes.join('; ')}`,
    });
    setBusyId(null);
    setEditingId(null);
    router.refresh();
  }

  // ---------- ordering ----------

  // Writes the new order of the open tasks as positions 0, 1, 2… Completed
  // tasks keep theirs; they're listed separately and can't be moved.
  async function applyOrder(ids, movedTask, how) {
    const current = open.map((t) => t.id);
    if (ids.join() === current.join()) return;
    setLocalOrder(ids);
    setReordering(true);
    setError('');
    const byId = new Map(open.map((t) => [t.id, t]));
    const updates = ids
      .map((id, i) => ({ id, position: i }))
      .filter(({ id, position }) => byId.get(id)?.position !== position);
    const results = await Promise.all(
      updates.map((u) => supabase.from('project_tasks').update({ position: u.position }).eq('id', u.id))
    );
    const failed = results.find((r) => r.error);
    if (failed) {
      console.error(failed.error);
      setError('Could not save the new order.');
      setLocalOrder(null);
      setReordering(false);
      return;
    }
    await logProjectActivity(supabase, { projectId, actorName, action: 'Tasks reordered', detail: `${movedTask.title} ${how}` });
    setReordering(false);
    router.refresh();
  }

  function move(task, delta) {
    const ids = open.map((t) => t.id);
    const from = ids.indexOf(task.id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= ids.length) return;
    ids.splice(from, 1);
    ids.splice(to, 0, task.id);
    applyOrder(ids, task, delta < 0 ? 'moved up' : 'moved down');
  }

  function dropOn(target) {
    const moving = open.find((t) => t.id === dragId);
    setDragId(null);
    setOverId(null);
    if (!moving || moving.id === target.id) return;
    const ids = open.map((t) => t.id).filter((id) => id !== moving.id);
    ids.splice(ids.indexOf(target.id), 0, moving.id);
    applyOrder(ids, moving, `moved above ${target.title}`);
  }

  // ---------- rendering ----------

  function renderEditor(task) {
    const busy = busyId === task.id;
    return (
      <form
        className="task-row task-editing"
        key={task.id}
        onSubmit={(e) => { e.preventDefault(); saveEdit(task); }}
        onKeyDown={(e) => { if (e.key === 'Escape') setEditingId(null); }}
      >
        <input
          type="text"
          className="task-edit-title"
          autoFocus
          value={draft.title}
          onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
          aria-label="Task"
        />
        {withStartDates && (
          <label className="task-date-field task-edit-due">
            <span>Start</span>
            <input
              type="date"
              min="2000-01-01"
              max="2100-12-31"
              value={draft.start}
              onChange={(e) => setDraft((d) => ({ ...d, start: e.target.value }))}
              title="When work on this task begins — clear it for no start date"
            />
          </label>
        )}
        <label className="task-date-field task-edit-due">
          <span>Due</span>
          <input
            type="date"
            min="2000-01-01"
            max="2100-12-31"
            value={draft.due}
            onChange={(e) => setDraft((d) => ({ ...d, due: e.target.value }))}
            title="When this task needs to be finished — clear it for no due date"
          />
        </label>
        <div className="task-edit-actions">
          <button type="button" className="btn btn-ghost" onClick={() => setEditingId(null)} disabled={busy}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    );
  }

  function renderTask(task, index, list, movable) {
    if (editingId === task.id) return renderEditor(task);
    const overdue = !task.completed_at && task.due_date && new Date(task.due_date) < new Date(new Date().toDateString());
    const busy = busyId === task.id || reordering;
    const canDrag = movable && !readOnly && list.length > 1;
    return (
      <div
        className={`task-row${task.completed_at ? ' done' : ''}${dragId === task.id ? ' dragging' : ''}${overId === task.id && dragId !== task.id ? ' drop-above' : ''}`}
        key={task.id}
        draggable={canDrag && !busy}
        onDragStart={(e) => {
          if (e.target.closest && e.target.closest('button, input, a')) { e.preventDefault(); return; }
          setDragId(task.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragEnd={() => { setDragId(null); setOverId(null); }}
        onDragOver={(e) => { if (dragId && canDrag) { e.preventDefault(); setOverId(task.id); } }}
        onDrop={(e) => { e.preventDefault(); if (dragId) dropOn(task); }}
      >
        {canDrag && (
          <div className="task-reorder">
            <button type="button" onClick={() => move(task, -1)} disabled={busy || index === 0} aria-label={`Move up: ${task.title}`} title="Move up">
              <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4 10l4-4 4 4" /></svg>
            </button>
            <button type="button" onClick={() => move(task, 1)} disabled={busy || index === list.length - 1} aria-label={`Move down: ${task.title}`} title="Move down">
              <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4 6l4 4 4-4" /></svg>
            </button>
          </div>
        )}
        <button
          type="button"
          className={`task-check${task.completed_at ? ' on' : ''}`}
          onClick={() => toggleTask(task)}
          disabled={readOnly || busy}
          aria-label={task.completed_at ? 'Reopen task' : 'Mark task complete'}
        >
          {task.completed_at ? '✓' : ''}
        </button>
        <div className="task-body">
          <div className="task-title">{task.title}</div>
          <div className="task-meta">
            {withStartDates && task.start_date && (
              <span>Starts {formatDate(task.start_date)}{task.due_date ? ' · ' : ''}</span>
            )}
            {task.due_date && (
              <span className={overdue ? 'task-overdue' : ''}>Due {formatDate(task.due_date)}</span>
            )}
            {task.completed_at && task.completed_by
              ? `${task.due_date ? ' · ' : ''}Done by ${task.completed_by}`
              : ''}
          </div>
        </div>
        {/* Absent before migration 043 — no toggle until the column exists. */}
        {showClientToggle && task.client_visible !== undefined && (
          <button
            type="button"
            className={`task-visibility${task.client_visible ? ' on' : ''}`}
            onClick={() => toggleVisible(task)}
            disabled={readOnly || busy}
            aria-pressed={Boolean(task.client_visible)}
            title={task.client_visible ? 'Shown on the client tracking page — click to hide' : 'Internal only — click to show on the client tracking page'}
          >
            {task.client_visible ? 'Client sees' : 'Internal'}
          </button>
        )}
        {!readOnly && (
          <button
            type="button"
            className="task-delete task-edit"
            onClick={() => startEdit(task)}
            disabled={busy}
            aria-label={`Edit task: ${task.title}`}
            title="Edit task and due date"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <path d="M10.8 2.7l2.5 2.5M3 13l.6-3 7.2-7.3 2.5 2.5L6 12.4z" />
            </svg>
          </button>
        )}
        {!readOnly && (
          <button
            type="button"
            className="task-delete"
            onClick={() => deleteTask(task)}
            disabled={busy}
            aria-label={`Delete task: ${task.title}`}
            title="Delete task"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <path d="M6 2.5h4M2.5 4.5h11M4.6 4.5l.6 8.2a1 1 0 0 0 1 .93h3.6a1 1 0 0 0 1-.93l.6-8.2M6.8 7.1v4M9.2 7.1v4" />
            </svg>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="panel">
      <h2>Tasks {tasks.length > 0 && <span className="area-screen-count">{open.length} open / {tasks.length}</span>}</h2>

      {!readOnly && (
        <form className="task-add-row" onSubmit={addTask}>
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Add a task…"
          />
          {withStartDates && (
            <label className="task-date-field">
              <span>Start</span>
              <input type="date" min="2000-01-01" max="2100-12-31" value={newStart} onChange={(e) => setNewStart(e.target.value)} title="When work on this task begins (optional)" />
            </label>
          )}
          <label className="task-date-field">
            <span>Due</span>
            <input type="date" min="2000-01-01" max="2100-12-31" value={newDue} onChange={(e) => setNewDue(e.target.value)} title="When this task needs to be finished (optional)" />
          </label>
          {showClientToggle && (
            <label className="task-add-visible" title="Show this task on the client tracking page">
              <input type="checkbox" checked={newVisible} onChange={(e) => setNewVisible(e.target.checked)} />
              Show to client
            </label>
          )}
          <button className="btn btn-primary" type="submit" disabled={adding || !newTitle.trim()}>
            {adding ? 'Adding…' : 'Add'}
          </button>
        </form>
      )}
      {!readOnly && withStartDates && (
        <p className="task-dates-hint">
          Both dates are optional. A task with a start and a due date shows as a bar on the Gantt chart;
          one with only a due date shows as a diamond (a milestone).
        </p>
      )}

      {error && <p className="error-text">{error}</p>}

      {tasks.length === 0 && <div className="empty-state">No tasks on this project yet.</div>}

      {open.length > 0 && (
        <div className="task-list">{open.map((t, i, list) => renderTask(t, i, list, true))}</div>
      )}
      {!readOnly && open.length > 1 && (
        <p className="task-order-hint">Use the arrows or drag a task to change the order.</p>
      )}

      {done.length > 0 && (
        <>
          <div className="task-group-label">Completed ({done.length})</div>
          <div className="task-list">{done.map((t, i, list) => renderTask(t, i, list, false))}</div>
        </>
      )}
    </div>
  );
}
