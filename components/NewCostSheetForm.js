'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../lib/supabaseClient';
import { SearchSelect } from './SearchSelect';
import { clientOptions } from '../lib/searchOptions';

// Starts a blank cost sheet for a client (migration 071), then opens it so the
// lines can be added there: from the price list (with this client's own prices
// where set) or by hand.
// projects: install projects it can be linked to (migration 072), shown for the
// chosen client. initialProject: the one it was started from, if any.
export function NewCostSheetForm({ clients, projects = [], userId, initialClientId = '', initialProject = null }) {
  const supabase = createClient();
  const router = useRouter();
  const [clientId, setClientId] = useState(clients.some((c) => c.id === initialClientId) ? initialClientId : '');
  const [projectId, setProjectId] = useState(initialProject?.id || '');
  const [title, setTitle] = useState('');
  const [site, setSite] = useState(initialProject?.site_location || '');
  const clientProjects = projects.filter((p) => p.client_id === clientId);

  function pickClient(id) {
    setClientId(id);
    // A project belongs to one client.
    if (projectId && !projects.some((p) => p.id === projectId && p.client_id === id)) setProjectId('');
  }

  function pickProject(id) {
    setProjectId(id);
    const p = projects.find((x) => x.id === id);
    if (p && !site.trim() && p.site_location) setSite(p.site_location);
  }
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!clientId) { setError('Pick the client this quote is for.'); return; }
    if (!title.trim()) { setError('Give the cost sheet a title, so it can be found in the list.'); return; }
    setBusy(true);
    const { data, error: err } = await supabase
      .from('cost_sheets')
      .insert({
        client_id: clientId,
        title: title.trim(),
        site_location: site.trim() || null,
        reference: reference.trim() || null,
        items: [],
        // Only sent when set, so creating still works before migration 072.
        ...(projectId ? { project_id: projectId } : {}),
        created_by: userId,
      })
      .select('id')
      .single();
    if (err) {
      console.error(err);
      setError(/survey_id/.test(err.message || '')
        ? 'Cost sheets without a survey need supabase/071_cost_sheets_from_scratch.sql run first.'
        : /project_id/.test(err.message || '')
        ? 'Linking a cost sheet to a project needs supabase/072_cost_sheet_projects.sql run first.'
        : 'Could not create the cost sheet. You may not have access to that client.');
      setBusy(false);
      return;
    }
    router.push(`/cost-sheets/${data.id}`);
  }

  return (
    <form className="panel" onSubmit={submit}>
      <p className="hint">
        A blank quote for a client, without a survey. Once it&apos;s created you add the lines from the
        price list (using this client&apos;s own prices where they have them) or type them in.
      </p>
      <div className="field-row">
        <div className="field" style={{ flex: 2, minWidth: 240 }}>
          <label className="req">Client</label>
          <SearchSelect value={clientId} onChange={pickClient} emptyLabel="Choose a client" ariaLabel="Client" options={clientOptions(clients)} />
        </div>
        <div className="field">
          <label>Reference</label>
          <input type="text" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. Q-1042" maxLength={80} />
        </div>
      </div>
      {clientId && (
        <div className="field-row">
          <div className="field" style={{ flex: '1 1 100%' }}>
            <label>Install Project</label>
            <SearchSelect
              value={projectId}
              onChange={pickProject}
              emptyLabel={clientProjects.length ? 'None — not for a particular project' : 'This client has no install projects'}
              ariaLabel="Install project"
              disabled={clientProjects.length === 0}
              options={clientProjects.map((p) => ({ value: p.id, label: p.reference ? `${p.title} (${p.reference})` : p.title }))}
            />
            <p className="hint">Optional. Linked, the sheet shows on that project&apos;s page and on the client&apos;s tracking page once sent.</p>
          </div>
        </div>
      )}
      <div className="field-row">
        <div className="field" style={{ flex: '1 1 100%' }}>
          <label className="req">Title</label>
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Additional 4G routers" maxLength={200} />
        </div>
      </div>
      <div className="field-row">
        <div className="field" style={{ flex: '1 1 100%' }}>
          <label>Site</label>
          <input type="text" value={site} onChange={(e) => setSite(e.target.value)} placeholder="Optional — where the work is" maxLength={200} />
        </div>
      </div>
      {error && <p className="error-text">{error}</p>}
      <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create Cost Sheet'}</button>
    </form>
  );
}
