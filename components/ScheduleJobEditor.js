'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { createClient } from '../lib/supabaseClient';
import { daysToColumns, installDays } from '../lib/installDays';
import { isInternalTeam } from '../lib/engineers';
import { InstallDaysField } from './InstallDaysField';
import { EngineerPicker } from './EngineerPicker';
import { SearchSelect } from './SearchSelect';

// Add or edit a job on the schedule that isn't (necessarily) part of a
// project (migration 057): the kind of thing that used to be a Planner task —
// a visit, a callout, maintenance, another team's job. Opened from the
// schedule's "+ New job" button, the "+" in a calendar cell, or by clicking a
// job on the calendar. Closing goes back to the schedule as it was.
//
// The engineers picked last time are remembered on this browser and offered
// for the next new job, since the same pair usually go out together.
const KINDS = [
  { value: 'visit', label: 'Visit / callout' },
  { value: 'install', label: 'Install' },
  { value: 'survey', label: 'Survey' },
  { value: 'maintenance', label: 'Maintenance' },
  { value: 'other', label: 'Other' },
];
const LAST_CREW_KEY = 'schedule-last-engineers';

function hhmm(t) {
  return typeof t === 'string' ? t.slice(0, 5) : '';
}

export function ScheduleJobEditor({ job, defaults = {}, clients, firms, engineers, projects, closeHref, userId, actorName }) {
  const supabase = createClient();
  const router = useRouter();
  const isNew = !job;

  const [form, setForm] = useState(() => ({
    title: job?.title || '',
    kind: job?.kind || 'visit',
    install_date: job?.job_date || defaults.date || '',
    install_extra_dates: job?.extra_dates || [],
    start: hhmm(job?.start_time),
    end: hhmm(job?.end_time),
    team: job?.team ?? defaults.team ?? '',
    engineer_ids: job?.engineer_ids || (defaults.engineer ? [defaults.engineer] : []),
    client_id: job?.client_id || '',
    project_id: job?.project_id || '',
    site_name: job?.site_name || '',
    address: job?.address || '',
    contact: job?.contact || '',
    notes: job?.notes || '',
    status: job?.status || 'planned',
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Opened from a link, so first rendered on the server, where there's no
  // <body> to draw into yet; it appears once the page is in the browser.
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  // A brand-new job with no engineer chosen yet starts with last time's crew,
  // as long as it's going to our own team.
  useEffect(() => {
    if (!isNew || defaults.engineer || !isInternalTeam(form.team)) return;
    try {
      const last = JSON.parse(localStorage.getItem(LAST_CREW_KEY) || '[]');
      const known = last.filter((id) => engineers.some((e) => e.id === id && e.active));
      if (known.length && form.engineer_ids.length === 0) set('engineer_ids', known);
    } catch { /* nothing remembered */ }
  }, [form.team]); // eslint-disable-line react-hooks/exhaustive-deps

  // Escape closes, and the page behind doesn't scroll.
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') router.push(closeHref); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [closeHref, router]);

  const teamOptions = [...new Set([...(firms || []), ...(form.team && !firms.includes(form.team) ? [form.team] : [])])];
  const projectChoices = (projects || []).filter((p) => !form.client_id || p.client_id === form.client_id);

  async function save(e) {
    e.preventDefault();
    const title = form.title.trim();
    if (!title) {
      setError('Give the job a title.');
      return;
    }
    if (form.start && form.end && form.end <= form.start) {
      setError('The finish time needs to be after the start time.');
      return;
    }
    const days = daysToColumns(installDays(form));
    if (!days.install_date && (form.start || form.end)) {
      setError('Pick a date before adding times.');
      return;
    }
    const picked = projects.find((p) => p.id === form.project_id);
    const row = {
      title: title.slice(0, 200),
      kind: form.kind,
      job_date: days.install_date,
      extra_dates: days.install_extra_dates,
      start_time: form.start || null,
      end_time: form.end || null,
      team: form.team || null,
      engineer_ids: form.engineer_ids,
      // A chosen project brings its client with it.
      client_id: form.client_id || picked?.client_id || null,
      project_id: form.project_id || null,
      site_name: form.site_name.trim() || null,
      address: form.address.trim() || null,
      contact: form.contact.trim() || null,
      notes: form.notes.trim() || null,
      status: form.status,
    };
    setBusy(true);
    setError('');
    const result = isNew
      ? await supabase.from('schedule_jobs').insert({ ...row, owner_id: userId, created_by: actorName })
      : await supabase.from('schedule_jobs').update(row).eq('id', job.id);
    if (result.error) {
      console.error(result.error);
      setError('Could not save the job. Has migration 057 been run?');
      setBusy(false);
      return;
    }
    if (form.engineer_ids.length) {
      try { localStorage.setItem(LAST_CREW_KEY, JSON.stringify(form.engineer_ids)); } catch { /* fine */ }
    }
    router.push(closeHref);
    router.refresh();
  }

  async function remove() {
    if (!confirm(`Delete "${job.title}" from the schedule? This can't be undone.`)) return;
    setBusy(true);
    const { error: delErr } = await supabase.from('schedule_jobs').delete().eq('id', job.id);
    if (delErr) {
      console.error(delErr);
      setError('Could not delete the job.');
      setBusy(false);
      return;
    }
    router.push(closeHref);
    router.refresh();
  }

  if (!mounted) return null;

  return createPortal(
    <div className="peek-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) router.push(closeHref); }}>
      <form className="job-modal" onSubmit={save} role="dialog" aria-modal="true" aria-label={isNew ? 'New job' : 'Edit job'}>
        <div className="job-modal-head">
          <h2>{isNew ? 'New job' : 'Edit job'}</h2>
          <button type="button" className="btn btn-ghost" onClick={() => router.push(closeHref)}>Close</button>
        </div>
        <div className="job-modal-body">
          <div className="field-row">
            <div className="field" style={{ flex: '3 1 260px' }}>
              <label className="req">Title</label>
              <input autoFocus value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="e.g. Callout — Screen 3 no signal" maxLength={200} />
            </div>
            <div className="field" style={{ flex: '1 1 150px' }}>
              <label>Type</label>
              <select value={form.kind} onChange={(e) => set('kind', e.target.value)}>
                {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
              </select>
            </div>
          </div>

          <div className="field-row">
            <div className="field" style={{ flex: '2 1 240px' }}>
              <label>Date</label>
              <InstallDaysField
                row={form}
                idPrefix="job"
                onSave={(days) => {
                  const cols = daysToColumns(days);
                  setForm((f) => ({ ...f, install_date: cols.install_date || '', install_extra_dates: cols.install_extra_dates }));
                  return true;
                }}
              />
            </div>
            <div className="field" style={{ flex: '1 1 110px' }}>
              <label>Start</label>
              <input type="time" value={form.start} onChange={(e) => set('start', e.target.value)} />
            </div>
            <div className="field" style={{ flex: '1 1 110px' }}>
              <label>Finish</label>
              <input type="time" value={form.end} onChange={(e) => set('end', e.target.value)} />
            </div>
          </div>

          <div className="field-row">
            <div className="field" style={{ flex: '1 1 180px' }}>
              <label>Team</label>
              <select value={form.team} onChange={(e) => set('team', e.target.value)}>
                <option value="">Nobody booked</option>
                {teamOptions.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            {(isInternalTeam(form.team) || form.engineer_ids.length > 0) && (
              <div className="field" style={{ flex: '2 1 220px' }}>
                <label>Engineers</label>
                <EngineerPicker engineers={engineers} value={form.engineer_ids} onChange={(ids) => set('engineer_ids', ids)} />
                {engineers.length === 0 && <p className="hint" style={{ margin: '4px 0 0' }}>No engineer accounts yet: add them in Admin → Accounts with the Engineer role.</p>}
              </div>
            )}
          </div>

          <div className="field-row">
            <div className="field" style={{ flex: '1 1 200px' }}>
              <label>Client (optional)</label>
              <SearchSelect
                ariaLabel="Client"
                value={form.client_id}
                onChange={(v) => setForm((f) => ({ ...f, client_id: v, project_id: f.project_id && projects.find((p) => p.id === f.project_id)?.client_id !== v ? '' : f.project_id }))}
                emptyLabel="No client"
                options={(clients || []).map((c) => ({ value: c.id, label: c.name }))}
              />
            </div>
            <div className="field" style={{ flex: '2 1 260px' }}>
              <label>Project (optional)</label>
              <SearchSelect
                ariaLabel="Project"
                value={form.project_id}
                onChange={(v) => set('project_id', v)}
                emptyLabel="Not part of a project"
                placeholder="Type a project, reference or site…"
                options={projectChoices.map((p) => ({ value: p.id, label: p.reference ? `${p.title} (${p.reference})` : p.title, hint: p.site_location || undefined }))}
              />
            </div>
          </div>

          <div className="field-row">
            <div className="field" style={{ flex: '1 1 200px' }}>
              <label>Site</label>
              <input value={form.site_name} onChange={(e) => set('site_name', e.target.value)} placeholder="e.g. Head office, Unit 4" maxLength={200} />
            </div>
            <div className="field" style={{ flex: '1 1 200px' }}>
              <label>Site contact</label>
              <input value={form.contact} onChange={(e) => set('contact', e.target.value)} placeholder="Name and phone" maxLength={300} />
            </div>
          </div>
          <div className="field-row">
            <div className="field" style={{ flex: '1 1 100%' }}>
              <label>Address</label>
              <textarea rows={2} value={form.address} onChange={(e) => set('address', e.target.value)} placeholder="Street, town, postcode or Eircode (puts it on the map)" maxLength={500} />
            </div>
          </div>
          <div className="field-row">
            <div className="field" style={{ flex: '1 1 100%' }}>
              <label>Notes for the engineers</label>
              <textarea rows={4} value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="What's needed, access, parking, parts to bring…" maxLength={5000} />
            </div>
          </div>

          {!isNew && (
            <div className="field-row">
              <div className="field" style={{ flex: '0 1 200px' }}>
                <label>Status</label>
                <select value={form.status} onChange={(e) => set('status', e.target.value)}>
                  <option value="planned">Planned</option>
                  <option value="complete">Done</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
            </div>
          )}

          {error && <p className="error-text">{error}</p>}
        </div>
        <div className="job-modal-foot">
          {!isNew && <button type="button" className="btn btn-danger" onClick={remove} disabled={busy}>Delete</button>}
          <span style={{ flex: 1 }} />
          <button type="button" className="btn btn-ghost" onClick={() => router.push(closeHref)} disabled={busy}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : isNew ? 'Add to schedule' : 'Save'}</button>
        </div>
      </form>
    </div>,
    document.body
  );
}
