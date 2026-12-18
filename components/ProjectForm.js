'use client';

import { useState } from 'react';
import { SearchSelect } from './SearchSelect';
import { clientOptions } from '../lib/searchOptions';
import { useRouter } from 'next/navigation';
import { createClient } from '../lib/supabaseClient';
import { AttachmentPicker } from './AttachmentPicker';
import { uploadAttachments, newAttachmentItems } from '../lib/uploadAttachments';
import { logProjectActivity } from '../lib/logProjectActivity';
import { statusesFor, firstStatus, PROJECT_PRIORITIES, CONTENT_TYPES } from '../lib/projectStatus';
import { formatDate } from '../lib/formatDate';
import { jobPath } from '../lib/projectBackLink';

// Create only. Editing happens in place on the project page itself — there is
// no Edit screen any more, so nothing here needs an update branch.
//
// kind 'content' (migration 066) makes a content job: its own stages, a content
// type and optional links to the screens project, event or menu venue it's
// for, and none of the site, install or screens fields.
//
// kind 'general' (migration 069) makes a general project: a start date for
// the Gantt chart, a client only if it's for one, and none of the site,
// install, screens or value fields.
export function ProjectForm({ clients, sectors = [], owners, templates, actorName, userId, kind = 'screens', parentProjects = [], events = [], menuVenues = [], initial = {}, stageNames }) {
  const isContent = kind === 'content';
  const isGeneral = kind === 'general';
  const isScreens = !isContent && !isGeneral;
  const noun = isContent ? 'content job' : isGeneral ? 'project' : 'install project';
  const listHref = isContent ? '/content-jobs' : isGeneral ? '/general-projects' : '/projects';
  const supabase = createClient();
  const router = useRouter();

  const [form, setForm] = useState({
    title: '',
    reference: '',
    clientId: '',
    sectorId: '',
    siteLocation: '',
    address: '',
    description: '',
    requestedBy: '',
    requesterEmail: '',
    status: firstStatus(kind),
    contentType: '',
    parentProjectId: '',
    eventId: '',
    menuVenueId: '',
    priority: 'normal',
    dueDate: '',
    startDate: '',
    screenCount: '',
    valueGbp: '',
    installDate: '',
    // Defaults to whoever is creating it — the common case, and it stops
    // projects being raised with nobody answerable for them.
    ownerId: userId,
    templateId: '',
    // Prefilled when started from a project or an event (?project= / ?event=).
    ...initial,
  });
  const [attachments, setAttachments] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Templates scoped to the chosen client, plus the all-client ones.
  const availableTemplates = templates.filter((t) => (t.kind || 'screens') === kind && (!t.client_id || t.client_id === form.clientId));
  // Links offered are the chosen client's own.
  const clientProjects = parentProjects.filter((x) => x.client_id === form.clientId);
  const clientEvents = events.filter((x) => x.client_id === form.clientId);
  const clientMenuVenues = menuVenues.filter((x) => x.client_id === form.clientId);
  const clientSectors = sectors.filter((s) => s.client_id === form.clientId);

  function setField(key, value) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (!form.title || (!isGeneral && !form.clientId)) {
      setError(isGeneral ? 'Please give the project a title.' : `Please give the ${noun} a title and pick a client.`);
      return;
    }
    if (isGeneral && form.startDate && form.dueDate && form.startDate > form.dueDate) {
      setError('The start date needs to be on or before the due date.');
      return;
    }
    setSubmitting(true);
    try {
      const savedAttachments = await uploadAttachments(supabase, attachments);
      const payload = {
        title: form.title,
        reference: form.reference || null,
        client_id: form.clientId || null,
        // Only sent when set, so creating a project still works before
        // migration 047 adds the column.
        ...(form.sectorId ? { sector_id: form.sectorId } : {}),
        site_location: form.siteLocation || null,
        address: form.address || null,
        description: form.description || null,
        requested_by: form.requestedBy || null,
        requester_email: form.requesterEmail || null,
        status: form.status,
        priority: form.priority,
        due_date: form.dueDate || null,
        install_date: form.installDate || null,
        // Null, not 0, when left blank: the pipeline figure reports
        // "not estimated yet" separately from "no screens needed".
        screen_count: form.screenCount === '' ? null : Number(form.screenCount),
        // To the penny (the column is numeric(12,2)).
        value_gbp: form.valueGbp === '' ? null : Math.round(Number(form.valueGbp) * 100) / 100,
        owner_id: form.ownerId || null,
        attachments: savedAttachments,
        // Content jobs only; screens projects leave kind to its default so this
        // form keeps working before migration 066.
        ...(isContent ? {
          kind: 'content',
          content_type: form.contentType || null,
          parent_project_id: form.parentProjectId || null,
          event_id: form.eventId || null,
          menu_venue_id: form.menuVenueId || null,
          site_location: null,
          address: null,
          install_date: null,
          screen_count: null,
        } : {}),
        ...(isGeneral ? {
          kind: 'general',
          start_date: form.startDate || null,
          site_location: null,
          address: null,
          install_date: null,
          screen_count: null,
          value_gbp: null,
        } : {}),
      };

      function ownerName(id) {
        if (!id) return 'Unassigned';
        const o = owners.find((x) => x.id === id);
        return o ? (o.full_name || o.email) : 'Someone else';
      }

      // A chosen template fills in whatever this form was left blank — the
      // same rule the database trigger uses for client requests: anything the
      // person actually typed wins.
      const template = form.templateId ? templates.find((t) => t.id === form.templateId) : null;
      if (template) {
        if (!payload.description) payload.description = template.description || null;
        if (!form.ownerId && template.default_owner_id) payload.owner_id = template.default_owner_id;
        if (template.priority) payload.priority = template.priority;
        // Files are shared by path rather than duplicated in storage, matching
        // the trigger. Removing one from the template later won't break this
        // project — see migration 023.
        payload.attachments = [...savedAttachments, ...(template.attachments || [])];
      }

      const { data, error: insertErr } = await supabase
        .from('projects')
        .insert({ ...payload, source: 'manual', created_by: userId })
        .select('id')
        .single();
      if (insertErr) throw insertErr;

      await logProjectActivity(supabase, {
        projectId: data.id,
        actorName,
        action: isContent ? 'Content job created' : 'Project created',
        detail: `Created manually · owner ${ownerName(payload.owner_id)}`,
      });

      // Tasks are copied here rather than by the database trigger — that one
      // only fires for client requests, so a PM choosing a template in this
      // form doesn't end up with the checklist twice.
      if (template) {
        if (template.tasks.length) {
          const rows = template.tasks.map((t, i) => ({
            project_id: data.id,
            title: t.title,
            position: i,
            due_date: t.due_offset_days == null
              ? null
              : new Date(Date.now() + t.due_offset_days * 86400000).toISOString().slice(0, 10),
            // Present once migration 043 has run; omitted before, so the
            // insert doesn't name a column that isn't there.
            ...(t.client_visible !== undefined ? { client_visible: Boolean(t.client_visible) } : {}),
          }));
          const { error: taskErr } = await supabase.from('project_tasks').insert(rows);
          if (taskErr) console.error(taskErr);
        }
        await logProjectActivity(supabase, {
          projectId: data.id, actorName, action: 'Template applied', detail: template.name,
        });
      }

      router.push(jobPath(data.id, kind));
      router.refresh();
    } catch (err) {
      console.error(err);
      setError(`Something went wrong saving this ${noun}. Please try again.`);
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <div className="panel">
        <h2>{isContent ? 'Content Job Details' : isGeneral ? 'Project Details' : 'Install Project Details'}</h2>
        <div className="field-row">
          <div className="field" style={{ flex: 3, minWidth: 260 }}>
            <label className="req">Title</label>
            <input value={form.title} onChange={(e) => setField('title', e.target.value)} placeholder={isContent ? 'e.g. Starbucks — winter menu boards' : isGeneral ? 'e.g. Office move to the new building' : 'e.g. Compass — 12 site screen rollout'} />
          </div>
          <div className="field" style={{ flex: 1, minWidth: 160 }}>
            <label>Reference</label>
            <input value={form.reference} onChange={(e) => setField('reference', e.target.value)} placeholder="Your job number" />
          </div>
        </div>
        <div className="field-row">
          <div className="field" style={{ flex: 1, minWidth: 200 }}>
            <label className={isGeneral ? '' : 'req'}>Client</label>
            <SearchSelect
              ariaLabel="Client"
              value={form.clientId}
              // A sector belongs to one client, so a new client starts with none.
              onChange={(v) => setForm((f) => ({ ...f, clientId: v, sectorId: '', parentProjectId: '', eventId: '', menuVenueId: '' }))}
              options={clientOptions(clients)}
              placeholder={isGeneral ? 'Optional — leave blank for an internal project' : "Type the client's name…"}
            />
          </div>
          {clientSectors.length > 0 && (
            <div className="field" style={{ flex: 1, minWidth: 180 }}>
              <label>Sector</label>
              <select value={form.sectorId} onChange={(e) => setField('sectorId', e.target.value)}>
                <option value="">None</option>
                {clientSectors.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
          )}
          {isContent ? (
            <div className="field" style={{ flex: 2, minWidth: 220 }}>
              <label>Content Type</label>
              <select value={form.contentType} onChange={(e) => setField('contentType', e.target.value)}>
                <option value="">Not set</option>
                {CONTENT_TYPES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          ) : isGeneral ? null : (
            <div className="field" style={{ flex: 2, minWidth: 220 }}>
              <label>Site Name</label>
              <input value={form.siteLocation} onChange={(e) => setField('siteLocation', e.target.value)} />
            </div>
          )}
        </div>
        {isContent && (
          <div className="field-row">
            <div className="field" style={{ flex: 1, minWidth: 220 }}>
              <label>For Screens Project</label>
              <select value={form.parentProjectId} onChange={(e) => setField('parentProjectId', e.target.value)} disabled={!form.clientId}>
                <option value="">{form.clientId ? 'None' : 'Pick a client first'}</option>
                {clientProjects.map((x) => <option key={x.id} value={x.id}>{x.reference ? `${x.reference} · ` : ''}{x.title}</option>)}
              </select>
            </div>
            <div className="field" style={{ flex: 1, minWidth: 220 }}>
              <label>For Event</label>
              <select value={form.eventId} onChange={(e) => setField('eventId', e.target.value)} disabled={!form.clientId}>
                <option value="">{form.clientId ? 'None' : 'Pick a client first'}</option>
                {clientEvents.map((x) => <option key={x.id} value={x.id}>{formatDate(x.event_date)} · {x.title}{x.venue ? ` (${x.venue})` : ''}</option>)}
              </select>
            </div>
            {clientMenuVenues.length > 0 && (
              <div className="field" style={{ flex: 1, minWidth: 200 }}>
                <label>For Menu Venue</label>
                <select value={form.menuVenueId} onChange={(e) => setField('menuVenueId', e.target.value)}>
                  <option value="">None</option>
                  {clientMenuVenues.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </div>
            )}
          </div>
        )}
        <div className="field-row">
          <div className="field" style={{ flex: '1 1 100%' }}>
            <label>Start From a Template</label>
            <select value={form.templateId} onChange={(e) => setField('templateId', e.target.value)}>
              <option value="">No template — start empty</option>
              {availableTemplates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.tasks.length} task{t.tasks.length === 1 ? '' : 's'})
                </option>
              ))}
            </select>
            <p className="hint" style={{ margin: '4px 0 0' }}>
              Copies a standard checklist onto the {noun}. Pick a client first to see templates
              scoped to them.
            </p>
          </div>
        </div>
        {isScreens && (
          <div className="field-row">
            <div className="field" style={{ flex: '1 1 100%' }}>
              <label>Address</label>
              <input value={form.address} onChange={(e) => setField('address', e.target.value)} />
            </div>
          </div>
        )}
        <div className="field-row">
          <div className="field" style={{ flex: '1 1 100%' }}>
            <label>{isContent ? 'Brief' : 'Description'}</label>
            <textarea value={form.description} onChange={(e) => setField('description', e.target.value)} />
          </div>
        </div>
      </div>

      <div className="panel">
        <h2>Ownership &amp; Scheduling</h2>
        <p className="hint">
          The owner is the internal person answerable for this {noun}. Tasks below sit under
          them — they don&apos;t get owners of their own.
        </p>
        <div className="field-row">
          <div className="field" style={{ flex: '1 1 100%' }}>
            <label>Owner</label>
            <select value={form.ownerId} onChange={(e) => setField('ownerId', e.target.value)}>
              <option value="">Unassigned</option>
              {owners.map((o) => <option key={o.id} value={o.id}>{o.full_name || o.email}</option>)}
            </select>
          </div>
        </div>
        <div className="field-row">
          <div className="field">
            <label>Status</label>
            <select value={form.status} onChange={(e) => setField('status', e.target.value)}>
              {statusesFor(kind, stageNames).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Priority</label>
            <select value={form.priority} onChange={(e) => setField('priority', e.target.value)}>
              {PROJECT_PRIORITIES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          </div>
          {isGeneral && (
            <div className="field">
              <label>Start Date</label>
              <input type="date" min="2000-01-01" max="2100-12-31" value={form.startDate} onChange={(e) => setField('startDate', e.target.value)} />
            </div>
          )}
          <div className="field">
            <label>{isContent ? 'Due Live' : 'Due Date'}</label>
            <input type="date" min="2000-01-01" max="2100-12-31" value={form.dueDate} onChange={(e) => setField('dueDate', e.target.value)} />
          </div>
          {isScreens && <div className="field">
            <label>Install Date</label>
            <input type="date" min="2000-01-01" max="2100-12-31" value={form.installDate} onChange={(e) => setField('installDate', e.target.value)} />
            <p className="hint">When engineers are booked. Leave blank until it&apos;s scheduled.</p>
          </div>}
          {!isGeneral && <div className="field">
            <label>Value (£)</label>
            <input
              type="number"
              min="0"
              max="10000000"
              step="0.01"
              inputMode="decimal"
              placeholder="Leave blank until quoted"
              value={form.valueGbp}
              onChange={(e) => setField('valueGbp', e.target.value)}
            />
          </div>}
          {isScreens && <div className="field">
            <label>Screens</label>
            <input
              type="number"
              min="0"
              max="10000"
              step="1"
              placeholder="Leave blank if unknown"
              value={form.screenCount}
              onChange={(e) => setField('screenCount', e.target.value)}
            />
            <p className="hint">Best estimate is fine — it feeds the pipeline figures and can be changed later.</p>
          </div>}
        </div>
      </div>

      <div className="panel">
        <h2>Requested By</h2>
        <p className="hint">Who asked for this.{isScreens ? ' Filled in automatically when a project comes in through a client request link.' : ''}</p>
        <div className="field-row">
          <div className="field"><label>Name</label><input value={form.requestedBy} onChange={(e) => setField('requestedBy', e.target.value)} /></div>
          <div className="field"><label>Email</label><input type="email" value={form.requesterEmail} onChange={(e) => setField('requesterEmail', e.target.value)} /></div>
        </div>
      </div>

      <div className="panel">
        <h2>Attachments</h2>
        <p className="hint">Briefs, floor plans, spec sheets, anything the team needs to hand.</p>
        <div className="field-row">
          <AttachmentPicker
            attachments={attachments}
            onAdd={(files) => setAttachments((a) => [...a, ...newAttachmentItems(files)])}
            onRemove={(key) => setAttachments((a) => a.filter((x) => x.key !== key))}
            label="Files"
            hint="PDFs, images, spreadsheets — up to 10MB each."
          />
        </div>
      </div>

      {error && <p className="error-text">{error}</p>}
      <div className="actions-row">
        <button className="btn btn-ghost" type="button" onClick={() => router.push(listHref)}>Cancel</button>
        <button className="btn btn-primary" type="submit" disabled={submitting}>
          {submitting ? 'Creating…' : isContent ? 'Create Content Job' : isGeneral ? 'Create Project' : 'Create Install Project'}
        </button>
      </div>
    </form>
  );
}
