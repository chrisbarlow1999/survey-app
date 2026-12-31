'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../lib/supabaseClient';
import { logProjectActivity } from '../lib/logProjectActivity';
import { formatDate, formatDateTime } from '../lib/formatDate';
import { statusesFor, projectKind, CONTENT_TYPES, PROJECT_PRIORITIES, statusLabel, statusTone, priorityLabel, completionRefusal, CMS_CHANGE_TYPES, cmsChangeLabel } from '../lib/projectStatus';
import { screenLabel } from '../lib/screenCount';
import { formatGBPExact } from '../lib/money';
import { companyOptions } from '../lib/engineerCompanies';
import { contentRequested } from '../lib/intakeQuestions';
import { useEngineerCompanies } from '../lib/useEngineerCompanies';
import { formatTimeRange } from '../lib/installCalendar';
import { formatInstallDays, daysToColumns, lastInstallDay, installDaysError } from '../lib/installDays';
import { InstallDaysField } from './InstallDaysField';
import { DateSaveInput } from './DateSaveInput';
import { SearchSelect } from './SearchSelect';
import { EngineerPicker } from './EngineerPicker';
import { useEngineers } from '../lib/useEngineers';
import { engineerNames, isInternalTeam } from '../lib/engineers';

// Planner-style editing: change a field in place, it saves, no Edit button and
// no separate page. The full form still exists for creating a project and for
// attachments, but day-to-day nudging happens here.
//
// Everything saves through one `save()` so the activity trail is written the
// same way regardless of which field moved, and so a failure can roll the
// display back rather than leaving the screen lying about what's stored.
// For a project with sites: how many are booked, and the next one coming up.
function InstallSummary({ sites }) {
  const open = sites.filter((s) => s.status !== 'cancelled');
  const booked = open.filter((s) => s.install_date);
  const upcoming = booked
    .filter((s) => s.status !== 'installed')
    .sort((a, b) => a.install_date.localeCompare(b.install_date) || (a.install_start_time || '').localeCompare(b.install_start_time || ''));
  const next = upcoming[0];
  const dates = booked.flatMap((s) => [s.install_date, lastInstallDay(s)]).sort();
  return (
    <div className="kv install-summary" style={{ gridColumn: 'span 2' }}>
      <div className="k">Installs · per site</div>
      <div className="v">
        {booked.length === 0
          ? `None booked yet — set each site's date in Sites below`
          : `${booked.length} of ${open.length} site${open.length === 1 ? '' : 's'} booked`}
        {next && (
          <div className="install-summary-next">
            Next: {formatInstallDays(next)} ·{formatTimeRange(next.install_start_time, next.install_end_time)} · {next.site_name}
            {next.install_company ? ` · ${next.install_company}` : ' · no firm booked'}
          </div>
        )}
        {dates.length > 1 && dates[0] !== dates[dates.length - 1] && booked.length > 1 && (
          <div className="install-summary-next">Runs {formatDate(dates[0])} – {formatDate(dates[dates.length - 1])}</div>
        )}
      </div>
    </div>
  );
}

export function ProjectDetailsPanel({ project, clients, sectors = [], owners, actorName, canEdit, surveyedScreens = 0, sites = [], stageNames }) {
  const supabase = createClient();
  const companies = useEngineerCompanies();
  const engineers = useEngineers();
  const router = useRouter();
  // Content jobs (migration 066) have their own stages and a content type,
  // and none of the site, survey, install or screens fields.
  const kind = projectKind(project);
  const isContent = kind === 'content';
  // General projects (migration 069): a start date, an optional client, and
  // no site, install, screens or value fields.
  const isGeneral = kind === 'general';
  const isScreens = !isContent && !isGeneral;

  const [values, setValues] = useState({
    content_type: project.content_type || '',
    title: project.title || '',
    reference: project.reference || '',
    site_location: project.site_location || '',
    address: project.address || '',
    description: project.description || '',
    status: project.status || 'new',
    priority: project.priority || 'normal',
    due_date: project.due_date || '',
    start_date: project.start_date || '',
    survey_date: project.survey_date || '',
    survey_company: project.survey_company || '',
    survey_engineer_ids: project.survey_engineer_ids || [],
    install_engineer_ids: project.install_engineer_ids || [],
    install_date: project.install_date || '',
    install_extra_dates: project.install_extra_dates || [],
    // Who is booked to do it, and when. Separate from the engineer_company
    // recorded on a submitted form, which is who actually turned up.
    install_company: project.install_company || '',
    install_start_time: (project.install_start_time || '').slice(0, 5),
    install_end_time: (project.install_end_time || '').slice(0, 5),
    // Kept as '' rather than 0 when unset — see lib/screenCount.js. An empty
    // box means nobody has estimated it, which the pipeline figure reports
    // separately from a project that genuinely needs no screens.
    screen_count: project.screen_count ?? '',
    value_gbp: project.value_gbp ?? '',
    owner_id: project.owner_id || '',
    client_id: project.client_id || '',
    sector_id: project.sector_id || '',
    requested_by: project.requested_by || '',
    requester_email: project.requester_email || '',
    // CMS billing (migration 076): what completing this project does to the
    // billing list. 'yes'/'no' here, true/false in the database.
    cms_fee_applies: project.cms_fee_applies === false ? 'no' : 'yes',
    cms_change_type: project.cms_change_type || 'new_site',
  });
  const [editingKey, setEditingKey] = useState(null);
  const [draft, setDraft] = useState('');
  const [savingKey, setSavingKey] = useState(null);
  const [error, setError] = useState('');

  function ownerName(id) {
    if (!id) return 'Unassigned';
    const o = owners.find((x) => x.id === id);
    return o ? (o.full_name || o.email) : 'Someone else';
  }
  function clientName(id) {
    return clients.find((c) => c.id === id)?.name || '—';
  }
  function sectorName(id) {
    if (!id) return 'None';
    return sectors.find((s) => s.id === id)?.name || '—';
  }
  // Only the current client's sectors. The field is left off for a client
  // with none, unless this project somehow still carries one.
  const clientSectors = sectors.filter((s) => s.client_id === values.client_id);

  // What gets written to the activity feed. Only the changes worth a line get
  // one — retyping an address shouldn't read like a milestone.
  function activityFor(key, from, to) {
    if (key === 'status') {
      return { action: 'Status changed', detail: `${statusLabel(from, stageNames)} → ${statusLabel(to, stageNames)}` };
    }
    if (key === 'owner_id') {
      return { action: 'Owner changed', detail: `${ownerName(from)} → ${ownerName(to)}` };
    }
    if (key === 'start_date') {
      return { action: 'Start date changed', detail: `${from ? formatDate(from) : 'None'} → ${to ? formatDate(to) : 'None'}` };
    }
    if (key === 'due_date') {
      return { action: 'Go-live date changed', detail: `${from ? formatDate(from) : 'None'} → ${to ? formatDate(to) : 'None'}` };
    }
    if (key === 'survey_date') {
      return { action: 'Survey date changed', detail: `${from ? formatDate(from) : 'None'} → ${to ? formatDate(to) : 'None'}` };
    }
    // Worth its own line in the trail: this is the date engineers are booked
    // against, so "who moved it and when" is a real question later.
    if (key === 'install_date') {
      return { action: 'Install date changed', detail: `${from ? formatDate(from) : 'Not booked'} → ${to ? formatDate(to) : 'Not booked'}` };
    }
    if (key === 'install_company') {
      return { action: 'Install firm changed', detail: `${from || 'Nobody'} → ${to || 'Nobody'}` };
    }
    if (key === 'survey_company') {
      return { action: 'Survey team changed', detail: `${from || 'Not decided'} → ${to || 'Not decided'}` };
    }
    if (key === 'client_id') {
      return { action: 'Client changed', detail: `${clientName(from)} → ${clientName(to)}` };
    }
    if (key === 'sector_id') {
      return { action: 'Sector changed', detail: `${sectorName(from)} → ${sectorName(to)}` };
    }
    if (key === 'screen_count') {
      const show = (v) => (v === '' || v == null ? 'Not estimated' : v);
      return { action: 'Screen count changed', detail: show(from) + ' → ' + show(to) };
    }
    if (key === 'value_gbp') {
      const show = (v) => (v === '' || v == null ? 'Not quoted' : formatGBPExact(v));
      return { action: 'Value changed', detail: show(from) + ' → ' + show(to) };
    }
    if (key === 'content_type') {
      return { action: 'Content type changed', detail: `${from || 'Not set'} → ${to || 'Not set'}` };
    }
    if (key === 'priority') {
      return { action: 'Priority changed', detail: `${priorityLabel(from)} → ${priorityLabel(to)}` };
    }
    if (key === 'cms_fee_applies') {
      return { action: 'CMS fee changed', detail: to === 'yes' ? 'Now applies' : 'No longer applies' };
    }
    if (key === 'cms_change_type') {
      return { action: 'CMS change changed', detail: `${cmsChangeLabel(from)} → ${cmsChangeLabel(to)}` };
    }
    return null;
  }

  async function save(key, rawValue) {
    const previous = values[key];
    const value = typeof rawValue === 'string' ? rawValue.trim() : rawValue;
    if (value === previous) {
      setEditingKey(null);
      return;
    }
    // The number input hands back a string while the stored value is a
    // number, so the check above never matches for screens. Without this,
    // tabbing out of an untouched box writes a row and logs "6 → 6".
    // Both number inputs hand back a string while the stored value is a
    // number, so the equality check above never matches for them. Without this,
    // tabbing out of an untouched box writes a row and logs "6 → 6".
    if (key === 'screen_count' || key === 'value_gbp') {
      const norm = (v) => (v === '' || v == null ? null : Number(v));
      if (norm(value) === norm(previous)) {
        setEditingKey(null);
        return;
      }
    }
    if (key === 'title' && !value) {
      setError('A project needs a title.');
      setEditingKey(null);
      return;
    }
    if (key === 'client_id' && !value && !isGeneral) {
      setError('A project needs a client.');
      setEditingKey(null);
      return;
    }
    // Same rule as the check constraint in migration 069.
    const startAfter = (s, d) => s && d && s > d;
    if ((key === 'start_date' && startAfter(value, values.due_date)) || (key === 'due_date' && isGeneral && startAfter(values.start_date, value))) {
      setError('The start date needs to be on or before the due date.');
      setEditingKey(null);
      return;
    }
    // Caught here as well as by the check constraint in migration 029, so a
    // typo reads as a sentence rather than as a raw Postgres violation.
    if (key === 'screen_count' && value !== '') {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 0 || n > 10000) {
        setError('Screens needs to be a whole number between 0 and 10,000.');
        setEditingKey(null);
        return;
      }
    }
    if (key === 'value_gbp' && value !== '') {
      const n = Number(value);
      if (!Number.isFinite(n) || n < 0 || n > 10000000) {
        setError('Value needs to be a number between 0 and 10,000,000.');
        setEditingKey(null);
        return;
      }
    }

    setSavingKey(key);
    setError('');
    setEditingKey(null);
    // Optimistic: the field shows the new value straight away and rolls back if
    // the write is refused.
    // A sector belongs to one client, so moving client clears it — the same
    // thing the database trigger in migration 047 does.
    const previousSector = values.sector_id;
    setValues((v) => ({
      ...v,
      [key]: value,
      ...(key === 'install_date' && !value ? { install_start_time: '', install_end_time: '' } : {}),
      ...(key === 'client_id' ? { sector_id: '' } : {}),
    }));

    const nullable = [...(isGeneral ? ['client_id', 'start_date'] : []), 'content_type', 'reference', 'site_location', 'address', 'description', 'due_date', 'survey_date', 'survey_company', 'install_date', 'install_company', 'install_start_time', 'install_end_time', 'owner_id', 'requested_by', 'requester_email', 'screen_count', 'value_gbp', 'sector_id'];
    // screen_count is an integer column, so a cleared box has to be written as
    // null. Sending '' would be rejected outright, and sending 0 would claim
    // the project needs no screens.
    const toWrite = (key === 'screen_count' || key === 'value_gbp')
      ? (value === '' ? null : key === 'value_gbp' ? Math.round(Number(value) * 100) / 100 : Number(value))
      : key === 'cms_fee_applies'
        ? value === 'yes'
        : (nullable.includes(key) ? (value || null) : value);
    const patch = { [key]: toWrite };
    if (key === 'install_date' && !toWrite) {
      patch.install_start_time = null;
      patch.install_end_time = null;
    }
    if (key === 'client_id' && previousSector) patch.sector_id = null;
    const { error: updErr } = await supabase
      .from('projects')
      .update(patch)
      .eq('id', project.id);

    if (updErr) {
      console.error(updErr);
      setValues((v) => ({ ...v, [key]: previous, ...(key === 'client_id' ? { sector_id: previousSector } : {}) }));
      setError(completionRefusal(updErr) || 'Could not save that change.');
      setSavingKey(null);
      return;
    }

    const entry = activityFor(key, previous, value);
    if (entry) await logProjectActivity(supabase, { projectId: project.id, actorName, ...entry });

    setSavingKey(null);
    router.refresh();
  }

  // Named engineers for the survey or install (migration 057). Lists, so they
  // don't go through save(), which deals in single values.
  async function saveEngineers(key, ids) {
    const before = values[key];
    setSavingKey(key);
    setError('');
    setValues((v) => ({ ...v, [key]: ids }));
    const { error: updErr } = await supabase.from('projects').update({ [key]: ids }).eq('id', project.id);
    if (updErr) {
      console.error(updErr);
      setValues((v) => ({ ...v, [key]: before }));
      setError('Could not save the engineers.');
      setSavingKey(null);
      return;
    }
    await logProjectActivity(supabase, {
      projectId: project.id,
      actorName,
      action: key === 'survey_engineer_ids' ? 'Survey engineers changed' : 'Install engineers changed',
      detail: engineerNames(ids, engineers) || 'Nobody',
    });
    setSavingKey(null);
    router.refresh();
  }

  // The install day or days (migration 054). Both columns are written together,
  // since the extra days must all fall after the first. No days clears the
  // booking, times included, as clearing the date always has.
  async function saveInstallDays(days) {
    const cols = daysToColumns(days);
    const before = { install_date: values.install_date, install_extra_dates: values.install_extra_dates };
    const patch = { ...cols };
    // Before migration 054 the column doesn't exist; a single day still saves.
    if (!('install_extra_dates' in project) && !patch.install_extra_dates.length) delete patch.install_extra_dates;
    if (!cols.install_date) {
      patch.install_start_time = null;
      patch.install_end_time = null;
    }
    setSavingKey('install_date');
    setError('');
    setValues((v) => ({
      ...v,
      install_date: cols.install_date || '',
      install_extra_dates: cols.install_extra_dates,
      ...(cols.install_date ? {} : { install_start_time: '', install_end_time: '' }),
    }));
    const { error: updErr } = await supabase.from('projects').update(patch).eq('id', project.id);
    if (updErr) {
      console.error(updErr);
      setValues((v) => ({ ...v, ...before }));
      setError(installDaysError(updErr, 'Could not save the install date.'));
      setSavingKey(null);
      return false;
    }
    await logProjectActivity(supabase, {
      projectId: project.id,
      actorName,
      action: 'Install date changed',
      detail: `${formatInstallDays(before) || 'Not booked'} → ${formatInstallDays(cols) || 'Not booked'}`,
    });
    setSavingKey(null);
    router.refresh();
    return true;
  }

  // Click-to-edit text field. Enter commits, Escape abandons, blur commits —
  // the same contract as a spreadsheet cell.
  //
  // Called as a plain function ({textField({...})}), never as <TextField />.
  // Declared inside this component, a JSX component would be a brand-new type
  // on every render, so React would throw the input away on each keystroke and
  // mount a fresh one with the cursor at the start — typing came out backwards.
  function textField({ label, fieldKey, placeholder, multiline }) {
    const editing = editingKey === fieldKey;
    const value = values[fieldKey];
    if (!canEdit) {
      return (
        <div className="kv">
          <div className="k">{label}</div>
          <div className="v">{value || '—'}</div>
        </div>
      );
    }
    return (
      <div className={`kv inline-kv${savingKey === fieldKey ? ' saving' : ''}`}>
        <div className="k">{label}</div>
        {editing ? (
          multiline ? (
            <textarea
              className="inline-input inline-textarea"
              autoFocus
              rows={Math.max(3, draft.split('\n').length + 1)}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => save(fieldKey, draft)}
              onKeyDown={(e) => { if (e.key === 'Escape') setEditingKey(null); }}
            />
          ) : (
            <input
              type="text"
              className="inline-input"
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => save(fieldKey, draft)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
                if (e.key === 'Escape') setEditingKey(null);
              }}
            />
          )
        ) : (
          <button
            type="button"
            className={`v inline-value${value ? '' : ' empty'}`}
            onClick={() => { setEditingKey(fieldKey); setDraft(value); }}
            title="Click to edit"
          >
            {value || placeholder || 'Add…'}
          </button>
        )}
      </div>
    );
  }

  // Same reason as textField: a plain function, not a component.
  // `searchable` swaps the drop-down for a type-to-search one, for lists
  // that keep growing (clients).
  function selectField({ label, fieldKey, options, render, searchable }) {
    const value = values[fieldKey];
    if (!canEdit) {
      return (
        <div className="kv">
          <div className="k">{label}</div>
          <div className="v">{render ? render(value) : value}</div>
        </div>
      );
    }
    return (
      <div className={`kv inline-kv${savingKey === fieldKey ? ' saving' : ''}`}>
        <div className="k">{label}</div>
        {searchable ? (
          <SearchSelect
            className="inline-search"
            ariaLabel={label}
            value={value}
            onChange={(v) => save(fieldKey, v)}
            options={options.filter((o) => o.value !== '')}
            emptyLabel={options.find((o) => o.value === '')?.label || `Choose a ${label.toLowerCase()}`}
          />
        ) : (
          <select className="inline-select" value={value} onChange={(e) => save(fieldKey, e.target.value)}>
            {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        )}
      </div>
    );
  }

  return (
    <div className="panel">
      <div className="project-title-row">
        {canEdit && editingKey === 'title' ? (
          <input
            type="text"
            className="inline-input project-title-input"
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => save('title', draft)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
              if (e.key === 'Escape') setEditingKey(null);
            }}
          />
        ) : (
          <h2
            className={`project-title${canEdit ? ' editable' : ''}`}
            onClick={() => { if (canEdit) { setEditingKey('title'); setDraft(values.title); } }}
            title={canEdit ? 'Click to edit' : undefined}
          >
            {values.title}
          </h2>
        )}
        <span className={`status-pill status-${statusTone(values.status)}`}>{statusLabel(values.status, stageNames)}</span>
        {project.source === 'intake' && <span className="client-badge intake-badge">Request</span>}
        {/* From the request form (migration 052) — so it isn't buried in the answers. */}
        {contentRequested(project.intake_answers) && <span className="client-badge content-badge">Content requested</span>}
        {project.intake_answers?.delivery_different === 'Yes' && <span className="client-badge">Separate delivery address</span>}
      </div>

      {error && <p className="error-text">{error}</p>}
      {canEdit && <p className="hint">Click any field to change it — everything saves as you go.</p>}

      <div className="kv-grid">
        {selectField({
          label: 'Status',
          fieldKey: 'status',
          options: statusesFor(kind, stageNames).map((s) => ({ value: s.key, label: s.label })),
        })}
        {selectField({
          label: 'Owner',
          fieldKey: 'owner_id',
          options: [{ value: '', label: 'Unassigned' }, ...owners.map((o) => ({ value: o.id, label: o.full_name || o.email }))],
          render: ownerName,
        })}
        {selectField({
          label: 'Client',
          fieldKey: 'client_id',
          options: [...(isGeneral ? [{ value: '', label: 'No client (internal)' }] : []), ...clients.map((c) => ({ value: c.id, label: c.name }))],
          searchable: true,
          render: (id) => (isGeneral && !id ? 'No client (internal)' : clientName(id)),
        })}
        {(clientSectors.length > 0 || values.sector_id) && selectField({
          label: 'Sector',
          fieldKey: 'sector_id',
          options: [{ value: '', label: 'None' }, ...clientSectors.map((s) => ({ value: s.id, label: s.name }))],
          render: sectorName,
        })}
        {/* CMS billing (migration 076): what completing this project does to
            the billing list. */}
        {isScreens && selectField({
          label: 'CMS Fee',
          fieldKey: 'cms_fee_applies',
          options: [{ value: 'yes', label: 'Applies' }, { value: 'no', label: "Doesn't apply" }],
          render: (v) => (v === 'no' ? "Doesn't apply" : 'Applies'),
        })}
        {isScreens && values.cms_fee_applies !== 'no' && selectField({
          label: 'CMS Change',
          fieldKey: 'cms_change_type',
          options: CMS_CHANGE_TYPES.map((t) => ({ value: t.key, label: t.label })),
          render: cmsChangeLabel,
        })}
        {isContent && selectField({
          label: 'Content Type',
          fieldKey: 'content_type',
          // Keeps a type no longer in the list selectable, so it isn't lost.
          options: [{ value: '', label: 'Not set' }, ...[...new Set([...CONTENT_TYPES, ...(values.content_type ? [values.content_type] : [])])].map((c) => ({ value: c, label: c }))],
          render: (v) => v || 'Not set',
        })}
        {selectField({
          label: 'Priority',
          fieldKey: 'priority',
          options: PROJECT_PRIORITIES.map((p) => ({ value: p.key, label: p.label })),
          render: priorityLabel,
        })}
        {/* The three dates side by side, in the order they happen: survey,
            install, go-live (migration 056). A project with sites dates each
            site in the Sites panel, so here it gets the install summary and
            the overall go-live date only. */}
        <div className="project-dates">
          {isScreens && sites.length === 0 && (
            <div className={`kv inline-kv${savingKey === 'survey_date' ? ' saving' : ''}`}>
              <div className="k" title="When the site survey is booked">Survey Date</div>
              {canEdit ? (
                <DateSaveInput className="inline-select" value={values.survey_date} onSave={(v) => save('survey_date', v || '')} />
              ) : (
                <div className="v">{values.survey_date ? formatDate(values.survey_date) : '—'}</div>
              )}
            </div>
          )}
          {isScreens && sites.length > 0 && <InstallSummary sites={sites} />}
          {isScreens && sites.length === 0 && (
            <div className={`kv inline-kv${savingKey === 'install_date' ? ' saving' : ''}`}>
              <div className="k" title="When engineers are booked to fit it. Separate from the go-live date.">Install Date</div>
              {canEdit ? (
                <InstallDaysField
                  row={values}
                  idPrefix={`project-${project.id}`}
                  inputClassName="inline-select"
                  disabled={savingKey === 'install_date'}
                  onSave={saveInstallDays}
                />
              ) : (
                <div className="v">{formatInstallDays(values) || '—'}</div>
              )}
            </div>
          )}
          {isGeneral && (
            <div className={`kv inline-kv${savingKey === 'start_date' ? ' saving' : ''}`}>
              <div className="k" title="When the project starts. With the due date, it draws the project's bar on the Timeline.">Start Date</div>
              {canEdit ? (
                <DateSaveInput className="inline-select" value={values.start_date} onSave={(v) => save('start_date', v || '')} />
              ) : (
                <div className="v">{values.start_date ? formatDate(values.start_date) : '—'}</div>
              )}
            </div>
          )}
          <div className={`kv inline-kv${savingKey === 'due_date' ? ' saving' : ''}`}>
            <div className="k" title={isContent ? 'When the content needs to be live on screen' : isGeneral ? 'When the project should be finished' : 'When the screens need to be live'}>{isContent ? 'Due Live' : isGeneral ? 'Due Date' : 'Due Date (go-live)'}</div>
            {canEdit ? (
              <DateSaveInput className="inline-select" value={values.due_date} onSave={(v) => save('due_date', v || '')} />
            ) : (
              <div className="v">{values.due_date ? formatDate(values.due_date) : '—'}</div>
            )}
          </div>
        </div>
        {/* Not click-to-edit like the text fields: this is the number
            management reports on, so it's always visible and always ready to
            type into, the same as Due Date. Saves on blur rather than on every
            keystroke. */}
        {isScreens && <div className={`kv inline-kv${savingKey === 'screen_count' ? ' saving' : ''}`}>
          <div className="k" title={surveyedScreens > 0 ? 'Forecast for the pipeline. The surveyed figure is what engineers have actually recorded.' : undefined}>
            Screens{surveyedScreens > 0 ? ` · ${surveyedScreens} surveyed` : ''}
          </div>
          {canEdit ? (
            <input
              className="inline-select"
              type="number"
              min="0"
              max="10000"
              step="1"
              placeholder="Not estimated"
              // Remounts when the stored value changes, so a rejected save
              // rolls the box back instead of leaving the bad number on screen.
              key={`screens-${values.screen_count}`}
              defaultValue={values.screen_count}
              onBlur={(e) => save('screen_count', e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
            />
          ) : (
            <div className="v">{screenLabel(values.screen_count === '' ? null : values.screen_count)}</div>
          )}
        </div>}
        {!isGeneral && <div className={`kv inline-kv${savingKey === 'value_gbp' ? ' saving' : ''}`}>
          <div className="k" title="What the job has been quoted at. Leave blank until it has been.">Value</div>
          {canEdit ? (
            <input
              className="inline-select"
              type="number"
              min="0"
              max="10000000"
              step="0.01"
              inputMode="decimal"
              placeholder="Not quoted"
              key={`value-${values.value_gbp}`}
              defaultValue={values.value_gbp}
              onBlur={(e) => save('value_gbp', e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
            />
          ) : (
            <div className="v">{formatGBPExact(values.value_gbp === '' ? null : values.value_gbp)}</div>
          )}
        </div>}
        {/* A project with sites is booked site by site (migration 046), in
            the Sites panel. Its own install fields are then a summary kept in
            step by the database, so they're shown, not edited, here. */}
        {isScreens && sites.length === 0 && (<>
        {/* Survey and install can be different teams (migration 057); our
            own engineers are picked by name. */}
        {'survey_company' in project && selectField({
          label: 'Survey Team',
          fieldKey: 'survey_company',
          options: [{ value: '', label: 'Not decided' }, ...companyOptions(companies, values.survey_company, { withOther: false })],
          render: (v) => v || 'Not decided',
        })}
        {'survey_company' in project && (isInternalTeam(values.survey_company) || values.survey_engineer_ids.length > 0) && (
          <div className={`kv inline-kv${savingKey === 'survey_engineer_ids' ? ' saving' : ''}`}>
            <div className="k">Survey Engineers</div>
            {canEdit ? (
              <EngineerPicker label="Survey engineers" engineers={engineers} value={values.survey_engineer_ids} onChange={(ids) => saveEngineers('survey_engineer_ids', ids)} />
            ) : (
              <div className="v">{engineerNames(values.survey_engineer_ids, engineers) || '—'}</div>
            )}
          </div>
        )}
        {selectField({
          label: 'Install Team',
          fieldKey: 'install_company',
          options: [{ value: '', label: 'Nobody booked' }, ...companyOptions(companies, values.install_company, { withOther: false })],
          render: (v) => v || 'Nobody booked',
        })}
        {'survey_company' in project && (isInternalTeam(values.install_company) || values.install_engineer_ids.length > 0) && (
          <div className={`kv inline-kv${savingKey === 'install_engineer_ids' ? ' saving' : ''}`}>
            <div className="k">Install Engineers</div>
            {canEdit ? (
              <EngineerPicker label="Install engineers" engineers={engineers} value={values.install_engineer_ids} onChange={(ids) => saveEngineers('install_engineer_ids', ids)} />
            ) : (
              <div className="v">{engineerNames(values.install_engineer_ids, engineers) || '—'}</div>
            )}
          </div>
        )}
        {/* Only offered once there's a date: migration 041 refuses a time with
            no day to sit on, and the calendar would have nowhere to put it. */}
        <div className={`kv inline-kv${savingKey === 'install_start_time' ? ' saving' : ''}`}>
          <div className="k">Install Start</div>
          {canEdit && values.install_date ? (
            <input
              className="inline-select"
              type="time"
              value={values.install_start_time || ''}
              onChange={(e) => save('install_start_time', e.target.value)}
            />
          ) : (
            <div className="v">{values.install_start_time || (values.install_date ? 'All day' : '—')}</div>
          )}
        </div>
        <div className={`kv inline-kv${savingKey === 'install_end_time' ? ' saving' : ''}`}>
          <div className="k">Install Finish</div>
          {canEdit && values.install_date ? (
            <input
              className="inline-select"
              type="time"
              value={values.install_end_time || ''}
              onChange={(e) => save('install_end_time', e.target.value)}
            />
          ) : (
            <div className="v">{values.install_end_time || '—'}</div>
          )}
        </div>
        </>)}
        {textField({ label: 'Reference', fieldKey: 'reference', placeholder: 'Add a job number…' })}
        {isScreens && textField({ label: 'Site', fieldKey: 'site_location', placeholder: 'Add a site…' })}
        {isScreens && textField({ label: 'Address', fieldKey: 'address', placeholder: 'Add an address…', multiline: true })}
      </div>

      {textField({ label: isContent ? 'Brief' : 'Description', fieldKey: 'description', placeholder: isContent ? 'Add the brief…' : 'Add a description…', multiline: true })}

      <div className="kv-grid">
        {textField({ label: 'Requested By', fieldKey: 'requested_by', placeholder: 'Add a name…' })}
        {textField({ label: 'Requester Email', fieldKey: 'requester_email', placeholder: 'Add an email…' })}
      </div>

      <p className="project-raised">Raised {formatDateTime(project.created_at)}</p>
    </div>
  );
}
