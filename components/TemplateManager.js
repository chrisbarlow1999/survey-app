'use client';

import { useState } from 'react';
import { SearchSelect } from './SearchSelect';
import { clientOptions } from '../lib/searchOptions';
import { useRouter } from 'next/navigation';
import { createClient } from '../lib/supabaseClient';
import { logAdminAction } from '../lib/logAdminAction';
import { uploadAttachments, newAttachmentItems } from '../lib/uploadAttachments';
import { formatBytes } from '../lib/formatBytes';
import { MAX_ATTACHMENT_BYTES } from './AttachmentPicker';
import { PROJECT_PRIORITIES } from '../lib/projectStatus';

// A template is the starting state of a project: a checklist, plus the
// description, priority, owner and files that should come with it. Everything
// here saves as you change it, the same as the project page — there's no Save
// button and no separate edit screen.
//
// Who can change what (migrations 049, 063, 064): super admins anything; PMs
// the templates they created, auto-applied or not. Turning auto-apply on or
// off, and deleting an auto-applied template, stay with super admins.
// Everything else renders read-only — the database refuses the writes regardless.
export function TemplateManager({ templates, clients, scopeClients = clients, owners, userId, isSuperAdmin = false, canCreate = true }) {
  const supabase = createClient();
  const router = useRouter();

  function canEdit(t) {
    return isSuperAdmin || (Boolean(userId) && t.created_by === userId);
  }

  function canDelete(t) {
    return isSuperAdmin || (canEdit(t) && !t.is_default);
  }

  function creatorName(t) {
    if (!t.created_by) return null;
    if (t.created_by === userId) return 'you';
    const o = owners.find((x) => x.id === t.created_by);
    return o ? (o.full_name || o.email) : 'a former user';
  }

  const [newName, setNewName] = useState('');
  const [newClient, setNewClient] = useState('');
  // 'screens', 'content' (066) or 'general' (069): which kind of job it's offered for.
  const [newKind, setNewKind] = useState('screens');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState(null);
  const [taskDrafts, setTaskDrafts] = useState({});
  const [offsetDrafts, setOffsetDrafts] = useState({});
  // Local echo of edits so a field doesn't snap back to the server value
  // between the write landing and the router refresh arriving.
  const [edits, setEdits] = useState({});

  function valueOf(template, key) {
    const local = edits[template.id];
    return local && key in local ? local[key] : (template[key] ?? '');
  }

  async function patch(template, key, raw) {
    const value = typeof raw === 'string' ? raw.trim() : raw;
    if (value === (template[key] ?? '')) return;
    setEdits((e) => ({ ...e, [template.id]: { ...e[template.id], [key]: value } }));
    const nullable = ['description', 'default_owner_id', 'client_id'];
    const { error: updErr } = await supabase
      .from('project_templates')
      .update({ [key]: nullable.includes(key) ? (value || null) : value })
      .eq('id', template.id);
    if (updErr) {
      console.error(updErr);
      setError(updErr.code === '23505' ? 'Another template already covers that client.' : 'Could not save that change.');
      setEdits((e) => ({ ...e, [template.id]: { ...e[template.id], [key]: template[key] ?? '' } }));
      return;
    }
    setError('');
    router.refresh();
  }

  async function addTemplate(e) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    setBusy(true);
    setError('');
    const { data, error: insErr } = await supabase
      .from('project_templates')
      // kind only when it's content, so this still works before migration 066.
      .insert({ name, client_id: newClient || null, ...(newKind !== 'screens' ? { kind: newKind } : {}) })
      .select('id')
      .single();
    setBusy(false);
    if (insErr) {
      console.error(insErr);
      setError('Could not create that template.');
      return;
    }
    if (isSuperAdmin) logAdminAction(supabase, 'create_project_template', name);
    setNewName('');
    setNewClient('');
    setNewKind('screens');
    setOpenId(data.id);
    router.refresh();
  }

  async function removeTemplate(t) {
    if (!confirm(`Delete the "${t.name}" template? Projects already created from it keep their tasks and files.`)) return;
    setBusy(true);
    // Deliberately no storage cleanup here — a template's files are shared by
    // path with every project made from it (see migration 023). Removing them
    // would break attachments on live projects.
    const { error: delErr } = await supabase.from('project_templates').delete().eq('id', t.id);
    setBusy(false);
    if (delErr) {
      console.error(delErr);
      setError('Could not delete that template.');
      return;
    }
    if (isSuperAdmin) logAdminAction(supabase, 'delete_project_template', t.name);
    router.refresh();
  }

  async function toggleDefault(t) {
    setBusy(true);
    setError('');
    // One default per scope (a partial unique index enforces it), so clear the
    // current holder first rather than letting the write bounce.
    if (!t.is_default) {
      const scope = supabase.from('project_templates').update({ is_default: false }).eq('is_default', true);
      // One per kind as well (066), so a content default doesn't knock out the screens one.
      const kindScope = t.kind ? scope.eq('kind', t.kind) : scope;
      await (t.client_id ? kindScope.eq('client_id', t.client_id) : kindScope.is('client_id', null));
    }
    const { error: updErr } = await supabase
      .from('project_templates')
      .update({ is_default: !t.is_default })
      .eq('id', t.id);
    setBusy(false);
    if (updErr) {
      console.error(updErr);
      setError('Could not change the default.');
      return;
    }
    logAdminAction(supabase, t.is_default ? 'unset_default_template' : 'set_default_template', t.name);
    router.refresh();
  }

  async function addTask(template) {
    const title = (taskDrafts[template.id] || '').trim();
    if (!title) return;
    const rawOffset = (offsetDrafts[template.id] || '').trim();
    const offset = rawOffset === '' ? null : Number(rawOffset);
    const position = template.tasks.length
      ? Math.max(...template.tasks.map((x) => x.position || 0)) + 1
      : 0;
    setBusy(true);
    const { error: insErr } = await supabase.from('project_template_tasks').insert({
      template_id: template.id,
      title,
      position,
      due_offset_days: Number.isFinite(offset) ? offset : null,
    });
    setBusy(false);
    if (insErr) {
      console.error(insErr);
      setError('Could not add that task.');
      return;
    }
    setTaskDrafts((d) => ({ ...d, [template.id]: '' }));
    setOffsetDrafts((d) => ({ ...d, [template.id]: '' }));
    router.refresh();
  }

  // Whether projects made from this template show the task on the client's
  // tracking page. Copies onto the project task; changing it here later
  // doesn't touch projects already made.
  async function toggleTaskVisible(task) {
    setBusy(true);
    const { error: updErr } = await supabase
      .from('project_template_tasks')
      .update({ client_visible: !task.client_visible })
      .eq('id', task.id);
    setBusy(false);
    if (updErr) {
      console.error(updErr);
      setError('Could not change that task.');
      return;
    }
    router.refresh();
  }

  // Edit a task already on the template: its name or its due offset. Projects
  // already made from the template keep their own copy of the task.
  async function updateTask(task, key, raw) {
    let value;
    if (key === 'title') {
      value = String(raw || '').trim();
      if (!value || value === task.title) return; // a task needs a name
    } else {
      const s = String(raw ?? '').trim();
      value = s === '' ? null : Math.round(Number(s));
      if (value !== null && (!Number.isFinite(value) || value < 0 || value > 365)) {
        setError('Due days must be between 0 and 365, or blank for no date.');
        return;
      }
      if (value === (task.due_offset_days ?? null)) return;
    }
    setBusy(true);
    const { error: updErr } = await supabase
      .from('project_template_tasks')
      .update({ [key]: value })
      .eq('id', task.id);
    setBusy(false);
    if (updErr) {
      console.error(updErr);
      setError('Could not change that task.');
      return;
    }
    setError('');
    router.refresh();
  }

  // Move a task up or down the list. Positions are rewritten 0, 1, 2… so
  // older templates with duplicate positions end up in a clean order too.
  async function moveTask(template, index, step) {
    const order = [...template.tasks];
    const to = index + step;
    if (to < 0 || to >= order.length) return;
    [order[index], order[to]] = [order[to], order[index]];
    setBusy(true);
    const changes = order
      .map((task, i) => ({ task, i }))
      .filter(({ task, i }) => task.position !== i)
      .map(({ task, i }) => supabase.from('project_template_tasks').update({ position: i }).eq('id', task.id));
    const results = await Promise.all(changes);
    setBusy(false);
    const failed = results.find((r) => r.error);
    if (failed) {
      console.error(failed.error);
      setError('Could not reorder those tasks.');
    }
    router.refresh();
  }

  // A new template with everything copied: details, tasks and files (files are
  // shared by path, as they are with projects, so nothing is re-uploaded).
  // The copy belongs to whoever made it and is never auto-applied, so it can
  // be edited straight away, even when the original can't be.
  async function duplicateTemplate(t) {
    setBusy(true);
    setError('');
    const { data, error: insErr } = await supabase
      .from('project_templates')
      .insert({
        name: `${t.name} (copy)`,
        client_id: t.client_id || null,
        description: t.description || null,
        priority: t.priority || 'normal',
        default_owner_id: t.default_owner_id || null,
        attachments: t.attachments || [],
        ...(t.kind && t.kind !== 'screens' ? { kind: t.kind } : {}),
      })
      .select('id')
      .single();
    if (insErr) {
      setBusy(false);
      console.error(insErr);
      setError(t.client_id
        ? 'Could not copy that template. It applies to a client you may not have access to.'
        : 'Could not copy that template.');
      return;
    }
    if (t.tasks.length) {
      const rows = t.tasks.map((task, i) => {
        const row = { template_id: data.id, title: task.title, position: i, due_offset_days: task.due_offset_days ?? null };
        if (task.client_visible !== undefined) row.client_visible = Boolean(task.client_visible);
        return row;
      });
      const { error: taskErr } = await supabase.from('project_template_tasks').insert(rows);
      if (taskErr) {
        console.error(taskErr);
        setError('The copy was made, but its tasks could not be copied. Add them to the copy, or delete it and try again.');
      }
    }
    setBusy(false);
    if (isSuperAdmin) logAdminAction(supabase, 'create_project_template', `${t.name} (copy)`);
    setOpenId(data.id);
    router.refresh();
  }

  async function removeTask(task) {
    setBusy(true);
    const { error: delErr } = await supabase.from('project_template_tasks').delete().eq('id', task.id);
    setBusy(false);
    if (delErr) {
      console.error(delErr);
      setError('Could not remove that task.');
      return;
    }
    router.refresh();
  }

  async function addFiles(template, fileList) {
    if (!fileList || !fileList.length) return;
    const picked = Array.from(fileList);
    const tooBig = picked.filter((f) => f.size > MAX_ATTACHMENT_BYTES);
    const ok = picked.filter((f) => f.size <= MAX_ATTACHMENT_BYTES);
    if (tooBig.length) {
      setError(`Skipped ${tooBig.map((f) => f.name).join(', ')} — over ${formatBytes(MAX_ATTACHMENT_BYTES)}.`);
    }
    if (!ok.length) return;
    setBusy(true);
    try {
      const uploaded = await uploadAttachments(supabase, newAttachmentItems(ok));
      const next = [...(template.attachments || []), ...uploaded];
      const { error: updErr } = await supabase
        .from('project_templates')
        .update({ attachments: next })
        .eq('id', template.id);
      if (updErr) throw updErr;
      router.refresh();
    } catch (err) {
      console.error(err);
      setError('Could not upload that file.');
    }
    setBusy(false);
  }

  async function removeFile(template, item) {
    if (!confirm(`Remove ${item.name} from this template? Projects already created from it keep the file.`)) return;
    setBusy(true);
    const next = (template.attachments || []).filter((a) => a.path !== item.path);
    const { error: updErr } = await supabase
      .from('project_templates')
      .update({ attachments: next })
      .eq('id', template.id);
    setBusy(false);
    if (updErr) {
      console.error(updErr);
      setError('Could not remove that file.');
      return;
    }
    // No storage delete, for the same reason as removeTemplate.
    router.refresh();
  }

  return (
    <div>
      {canCreate && (
      <form onSubmit={addTemplate} className="field-row" style={{ alignItems: 'flex-end', marginBottom: 18 }}>
        <div className="field" style={{ flex: '2 1 220px' }}>
          <label>New Template Name</label>
          <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Standard screen install" />
        </div>
        <div className="field" style={{ flex: '1 1 180px' }}>
          <label>Applies To</label>
          <SearchSelect ariaLabel="Client" value={newClient} onChange={setNewClient} emptyLabel="All clients" options={clientOptions(scopeClients)} placeholder="Type the client's name…" />
        </div>
        <div className="field" style={{ flex: '1 1 150px' }}>
          <label>For</label>
          <select value={newKind} onChange={(e) => setNewKind(e.target.value)}>
            <option value="screens">Install projects</option>
            <option value="content">Content jobs</option>
            <option value="general">General projects</option>
          </select>
        </div>
        <button className="btn btn-primary" type="submit" disabled={busy}>Add Template</button>
      </form>
      )}

      {error && <p className="error-text">{error}</p>}

      {templates.length === 0 && (
        <div className="empty-state">No templates yet{canCreate ? ' — add one above.' : '.'}</div>
      )}

      {templates.map((t) => {
        const open = openId === t.id;
        const editable = canEdit(t);
        const by = creatorName(t);
        return (
          <div className="template-card" key={t.id}>
            <div className="template-head">
              <button type="button" className="template-name" onClick={() => setOpenId(open ? null : t.id)}>
                {t.name}
                <span className="panel-count">{t.tasks.length} task{t.tasks.length === 1 ? '' : 's'}</span>
              </button>
              <span className="client-badge">
                {t.client_id ? (clients.find((c) => c.id === t.client_id)?.name || 'Unknown client') : 'All clients'}
              </span>
              {t.kind === 'content' && <span className="client-badge content-badge">Content</span>}
              {t.kind === 'general' && <span className="client-badge">General</span>}
              {t.is_default && <span className="client-badge intake-badge">Auto-applied</span>}
              {by && <span className="template-by">by {by}</span>}
              {isSuperAdmin && (
                <button className="btn btn-ghost" type="button" onClick={() => toggleDefault(t)} disabled={busy}>
                  {t.is_default ? 'Stop auto-applying' : 'Auto-apply to requests'}
                </button>
              )}
              {canCreate && (
                <button className="btn btn-ghost" type="button" onClick={() => duplicateTemplate(t)} disabled={busy} title="Make an editable copy of this template, with its tasks and files">
                  Duplicate
                </button>
              )}
              {canDelete(t) && (
                <button className="btn btn-danger" type="button" onClick={() => removeTemplate(t)} disabled={busy}>
                  Delete
                </button>
              )}
              {!editable && <span className="client-badge archived-badge">View only</span>}
            </div>

            {open && (
              <div className="template-body">
                <p className="hint">
                  {editable
                    ? (t.is_default && !isSuperAdmin
                      ? 'Everything here saves as you change it. This template is auto-applied to client requests, so changes apply to the next request that comes in.'
                      : 'Everything here saves as you change it.')
                    : 'Only the person who created this template (or a super admin) can change it. Duplicate it to make your own copy.'}
                </p>

                <fieldset disabled={!editable} className="template-fields">
                <div className="field-row">
                  <div className="field" style={{ flex: '2 1 220px' }}>
                    <label>Template Name</label>
                    <input
                      type="text"
                      defaultValue={valueOf(t, 'name')}
                      onBlur={(e) => patch(t, 'name', e.target.value)}
                    />
                  </div>
                  <div className="field" style={{ flex: '1 1 170px' }}>
                    <label>Applies To</label>
                    <SearchSelect
                      ariaLabel="Client"
                      value={valueOf(t, 'client_id') || ''}
                      onChange={(v) => patch(t, 'client_id', v)}
                      emptyLabel="All clients"
                      options={clientOptions(editable ? scopeClients : clients)}
                      placeholder="Type the client's name…"
                    />
                  </div>
                  {'kind' in t && (
                    <div className="field" style={{ flex: '1 1 150px' }}>
                      <label>For</label>
                      <select value={valueOf(t, 'kind') || 'screens'} onChange={(e) => patch(t, 'kind', e.target.value)}>
                        <option value="screens">Install projects</option>
                        <option value="content">Content jobs</option>
                        <option value="general">General projects</option>
                      </select>
                    </div>
                  )}
                </div>

                <div className="field-row">
                  <div className="field" style={{ flex: '1 1 160px' }}>
                    <label>Default Priority</label>
                    <select value={valueOf(t, 'priority') || 'normal'} onChange={(e) => patch(t, 'priority', e.target.value)}>
                      {PROJECT_PRIORITIES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                    </select>
                  </div>
                  <div className="field" style={{ flex: '1 1 200px' }}>
                    <label>Default Owner</label>
                    <select value={valueOf(t, 'default_owner_id') || ''} onChange={(e) => patch(t, 'default_owner_id', e.target.value)}>
                      <option value="">Unassigned</option>
                      {owners.map((o) => <option key={o.id} value={o.id}>{o.full_name || o.email}</option>)}
                    </select>
                  </div>
                </div>

                <div className="field-row">
                  <div className="field" style={{ flex: '1 1 100%' }}>
                    <label>Default Description</label>
                    <textarea
                      defaultValue={valueOf(t, 'description')}
                      onBlur={(e) => patch(t, 'description', e.target.value)}
                      placeholder="Used only when the request doesn't come with its own description."
                    />
                  </div>
                </div>

                <label className="screen-list-label" style={{ marginTop: 6 }}>Tasks</label>
                {t.tasks.length === 0 && <div className="empty-state">No tasks in this template yet.</div>}
                {t.tasks.length > 0 && (
                  <ol className="template-task-list">
                    {t.tasks.map((task, index) => (
                      <li key={task.id}>
                        {editable ? (
                          <>
                            <input
                              type="text"
                              className="template-task-title"
                              aria-label="Task name"
                              defaultValue={task.title}
                              key={`title-${task.id}-${task.title}`}
                              onBlur={(e) => { if (!e.target.value.trim()) e.target.value = task.title; else updateTask(task, 'title', e.target.value); }}
                              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
                            />
                            <input
                              type="number"
                              min="0"
                              max="365"
                              className="template-task-offset"
                              aria-label="Due in how many days"
                              title="Days after the project is raised that this task is due. Blank for no date."
                              placeholder="No date"
                              defaultValue={task.due_offset_days ?? ''}
                              key={`offset-${task.id}-${task.due_offset_days ?? ''}`}
                              onBlur={(e) => updateTask(task, 'due_offset_days', e.target.value)}
                              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
                            />
                            <span className="template-task-days">days</span>
                            <button type="button" className="template-task-move" onClick={() => moveTask(t, index, -1)} disabled={busy || index === 0} aria-label="Move up" title="Move up">↑</button>
                            <button type="button" className="template-task-move" onClick={() => moveTask(t, index, 1)} disabled={busy || index === t.tasks.length - 1} aria-label="Move down" title="Move down">↓</button>
                          </>
                        ) : (
                          <>
                            <span>{task.title}</span>
                            {task.due_offset_days != null && (
                              <span className="template-task-due">
                                due +{task.due_offset_days} day{task.due_offset_days === 1 ? '' : 's'}
                              </span>
                            )}
                          </>
                        )}
                        {task.client_visible !== undefined && (
                          <button
                            type="button"
                            className={`task-visibility${task.client_visible ? ' on' : ''}`}
                            onClick={() => toggleTaskVisible(task)}
                            disabled={busy}
                            aria-pressed={Boolean(task.client_visible)}
                            title={task.client_visible ? 'Shown on the client tracking page — click to hide' : 'Internal only — click to show on the client tracking page'}
                          >
                            {task.client_visible ? 'Client sees' : 'Internal'}
                          </button>
                        )}
                        {editable && <button type="button" onClick={() => removeTask(task)} disabled={busy}>Remove</button>}
                      </li>
                    ))}
                  </ol>
                )}
                {editable && (
                <div className="task-add-row" style={{ marginTop: 12, marginBottom: 0 }}>
                  <input
                    type="text"
                    value={taskDrafts[t.id] || ''}
                    onChange={(e) => setTaskDrafts((d) => ({ ...d, [t.id]: e.target.value }))}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTask(t); } }}
                    placeholder="Add a task — e.g. Order hardware"
                  />
                  <input
                    type="number"
                    min="0"
                    max="365"
                    value={offsetDrafts[t.id] || ''}
                    onChange={(e) => setOffsetDrafts((d) => ({ ...d, [t.id]: e.target.value }))}
                    placeholder="Due in ? days"
                    title="Days after the project is raised that this task is due. Leave blank for no date."
                    style={{ flex: '0 1 140px', width: 'auto' }}
                  />
                  <button className="btn btn-primary" type="button" onClick={() => addTask(t)} disabled={busy}>Add</button>
                </div>
                )}

                <label className="screen-list-label" style={{ marginTop: 20 }}>Files</label>
                {editable && (
                  <p className="hint" style={{ marginBottom: 10 }}>
                    Copied onto every project made from this template. The file itself is shared, so
                    removing it here leaves existing projects untouched.
                  </p>
                )}
                {(t.attachments || []).length === 0 && <div className="empty-state">No files on this template.</div>}
                {(t.attachments || []).length > 0 && (
                  <div className="attachment-list">
                    {t.attachments.map((a) => (
                      <div className="attachment-row" key={a.path}>
                        <span className="attachment-name">{a.name}</span>
                        <span className="attachment-size">{formatBytes(a.size)}</span>
                        {editable && (
                          <button type="button" className="attachment-remove" onClick={() => removeFile(t, a)} disabled={busy}>
                            Remove
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {editable && (
                  <label className={`attachment-add${busy ? ' busy' : ''}`}>
                    <input type="file" multiple disabled={busy} onChange={(e) => { addFiles(t, e.target.files); e.target.value = ''; }} />
                    <span>{busy ? 'Working…' : '+ Add files'}</span>
                  </label>
                )}
                </fieldset>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
