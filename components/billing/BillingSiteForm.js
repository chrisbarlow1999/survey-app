'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../../lib/supabaseClient';
import { SearchSelect } from '../SearchSelect';
import { clientOptions } from '../../lib/searchOptions';
import { termGaps } from '../../lib/billing';
import { TermFields, emptyTermForm, termFromForm } from './TermFields';

// Adding a site to the billing list by hand (finance and super admins). The
// site and its first screens/rate row are saved together; if the second part
// fails the site is removed again, so a half-made record isn't left behind.
// Anything missing puts the site in Needs review rather than refusing it.
export function BillingSiteForm({ clients, sectors, jobs, rateCards, today }) {
  const supabase = createClient();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const blankSite = { client_id: '', sector_id: '', site_name: '', cost_centre: '', areas: '', start_date: today, notes: '' };
  const [site, setSite] = useState(blankSite);
  const [term, setTerm] = useState(emptyTermForm());

  const clientSectors = sectors.filter((s) => s.client_id === site.client_id);
  const rateCardMap = Object.fromEntries(rateCards.map((c) => [c.id, c]));

  async function save(e) {
    e.preventDefault();
    setError('');
    if (!site.client_id || !site.site_name.trim() || !site.start_date) {
      setError('A site needs a client, a name and a billing start date.');
      return;
    }
    const { row, problems } = termFromForm(term);
    if (problems.length) {
      setError(problems.join(' '));
      return;
    }

    const reasons = termGaps(row, rateCardMap);
    if (!site.sector_id) reasons.push('No sector');

    setBusy(true);
    const { data: created, error: siteErr } = await supabase.from('billing_sites').insert({
      client_id: site.client_id,
      sector_id: site.sector_id || null,
      site_name: site.site_name.trim(),
      cost_centre: site.cost_centre.trim() || null,
      areas: site.areas.trim() || null,
      start_date: site.start_date,
      notes: site.notes.trim() || null,
      source: 'manual',
      needs_review: reasons.length > 0,
      review_reasons: reasons,
    }).select('id');
    if (siteErr || !created?.length) {
      setBusy(false);
      console.error(siteErr);
      setError(siteErr?.code === '23505'
        ? 'That site is already on the billing list for this client. Open it from the list to change it.'
        : `Could not add that site. ${siteErr?.message || ''}`);
      return;
    }

    const siteId = created[0].id;
    const { error: termErr } = await supabase.from('billing_site_terms').insert({
      ...row,
      billing_site_id: siteId,
      effective_from: site.start_date,
      change_reason: 'Added by hand',
    });
    if (termErr) {
      console.error(termErr);
      await supabase.from('billing_sites').delete().eq('id', siteId);
      setBusy(false);
      setError(`Could not save the site's screens and rate, so it wasn't added. ${termErr.message || ''}`);
      return;
    }

    setBusy(false);
    setSite({ ...blankSite, client_id: site.client_id, sector_id: site.sector_id });
    setTerm(emptyTermForm());
    setOpen(false);
    router.push(`/billing/${siteId}`);
  }

  if (!open) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <span className="hint" style={{ margin: 0 }}>
          Sites are added automatically when projects complete. Add one by hand for anything else.
        </span>
        <button className="btn btn-ghost" type="button" onClick={() => setOpen(true)}>Add a site by hand</button>
      </div>
    );
  }

  return (
    <form onSubmit={save}>
      <h2 style={{ fontSize: 15 }}>Add a site by hand</h2>
      <div className="field-row">
        <div className="field">
          <label className="req">Client</label>
          <SearchSelect
            ariaLabel="Client"
            value={site.client_id}
            onChange={(v) => setSite({ ...site, client_id: v, sector_id: '' })}
            emptyLabel="Choose…"
            options={clientOptions(clients)}
            placeholder="Type the client's name…"
          />
        </div>
        <div className="field">
          <label>Sector</label>
          <select value={site.sector_id} onChange={(e) => setSite({ ...site, sector_id: e.target.value })} disabled={!site.client_id}>
            <option value="">{site.client_id && clientSectors.length === 0 ? 'This client has no sectors' : 'Choose…'}</option>
            {clientSectors.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div className="field" style={{ flex: 2, minWidth: 220 }}>
          <label className="req">Site name</label>
          <input value={site.site_name} onChange={(e) => setSite({ ...site, site_name: e.target.value })} />
        </div>
      </div>
      <div className="field-row">
        <div className="field">
          <label>Cost centre or PO</label>
          <input value={site.cost_centre} onChange={(e) => setSite({ ...site, cost_centre: e.target.value })} />
        </div>
        <div className="field">
          <label className="req">Billing starts</label>
          <input type="date" value={site.start_date} onChange={(e) => setSite({ ...site, start_date: e.target.value })} />
        </div>
        <div className="field" style={{ flex: 2, minWidth: 220 }}>
          <label>Areas billed together</label>
          <input value={site.areas} onChange={(e) => setSite({ ...site, areas: e.target.value })} placeholder="If one record covers several areas, list them" />
        </div>
      </div>

      <TermFields form={term} setForm={setTerm} jobs={jobs} rateCards={rateCards} showStatus={false} />

      <div className="field-row">
        <div className="field" style={{ flex: '1 1 100%' }}>
          <label>Notes</label>
          <textarea rows={2} value={site.notes} onChange={(e) => setSite({ ...site, notes: e.target.value })} />
        </div>
      </div>

      {error && <p className="error-text">{error}</p>}
      <div className="actions-row" style={{ marginBottom: 0 }}>
        <button className="btn btn-ghost" type="button" onClick={() => { setOpen(false); setError(''); }}>Cancel</button>
        <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Adding…' : 'Add site'}</button>
      </div>
    </form>
  );
}
