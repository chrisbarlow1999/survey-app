'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../../lib/supabaseClient';
import { TermFields, termFromForm, termToForm } from './TermFields';

function firstOfNextMonth(today) {
  const [y, m] = today.split('-').map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
}

// What finance and super admins can do to one billed site: change its screens,
// rate or status from a date, edit its details, end it, or mark it reviewed.
// The database records every change in the billing history.
export function BillingSiteDetail({ site, current, jobs, rateCards, sectors, gaps, today }) {
  const supabase = createClient();
  const router = useRouter();
  const [mode, setMode] = useState(null); // 'change' | 'details' | 'end'
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [term, setTerm] = useState(termToForm(current));
  const [changeFrom, setChangeFrom] = useState(firstOfNextMonth(today));
  const [changeReason, setChangeReason] = useState('');

  const [details, setDetails] = useState({
    site_name: site.site_name,
    sector_id: site.sector_id || '',
    cost_centre: site.cost_centre || '',
    areas: site.areas || '',
    start_date: site.start_date,
    notes: site.notes || '',
  });

  const [end, setEnd] = useState({ end_date: site.end_date || today, end_reason: site.end_reason || '' });

  function open(next) {
    setError('');
    setMode(mode === next ? null : next);
    if (next === 'change') setTerm(termToForm(current));
  }

  async function done(err, failText, data) {
    setBusy(false);
    if (err) {
      console.error(err);
      setError(`${failText} ${err.message || ''}`.trim());
      return false;
    }
    if (Array.isArray(data) && data.length === 0) {
      setError('That change was refused: you may not have permission to change billing.');
      return false;
    }
    setMode(null);
    router.refresh();
    return true;
  }

  async function saveChange(e) {
    e.preventDefault();
    if (!changeFrom) { setError('Choose the date the change applies from.'); return; }
    if (changeFrom < site.start_date) { setError('A change can\'t start before the site\'s billing start date.'); return; }
    if (!changeReason.trim()) { setError('Give a reason for the change.'); return; }
    const { row, problems } = termFromForm(term);
    if (problems.length) { setError(problems.join(' ')); return; }
    setBusy(true);
    const { data, error: err } = await supabase.from('billing_site_terms').insert({
      ...row,
      billing_site_id: site.id,
      effective_from: changeFrom,
      change_reason: changeReason.trim(),
    }).select('id');
    if (err?.code === '23505') {
      setBusy(false);
      setError('There is already a change starting on that date. Pick another date.');
      return;
    }
    if (await done(err, 'Could not save that change.', data)) setChangeReason('');
  }

  async function saveDetails(e) {
    e.preventDefault();
    if (!details.site_name.trim() || !details.start_date) { setError('A site needs a name and a billing start date.'); return; }
    setBusy(true);
    const { data, error: err } = await supabase.from('billing_sites').update({
      site_name: details.site_name.trim(),
      sector_id: details.sector_id || null,
      cost_centre: details.cost_centre.trim() || null,
      areas: details.areas.trim() || null,
      start_date: details.start_date,
      notes: details.notes.trim() || null,
    }).eq('id', site.id).select('id');
    // The first row of screens and rate starts on the billing start date; keep
    // them together so the site isn't left with days that have no rate.
    if (!err && current && details.start_date !== site.start_date) {
      const { data: first } = await supabase.from('billing_site_terms')
        .select('id, effective_from').eq('billing_site_id', site.id)
        .order('effective_from', { ascending: true }).limit(1);
      if (first?.[0] && first[0].effective_from === site.start_date) {
        await supabase.from('billing_site_terms').update({ effective_from: details.start_date }).eq('id', first[0].id);
      }
    }
    await done(err?.code === '23505' ? { message: 'Another site for this client already has that name.' } : err, 'Could not save those details.', data);
  }

  async function saveEnd(e) {
    e.preventDefault();
    if (!end.end_date || !end.end_reason.trim()) { setError('Ending a site needs an end date and a reason.'); return; }
    if (end.end_date < site.start_date) { setError('The end date can\'t be before billing started.'); return; }
    setBusy(true);
    const { data, error: err } = await supabase.from('billing_sites')
      .update({ end_date: end.end_date, end_reason: end.end_reason.trim() })
      .eq('id', site.id).select('id');
    await done(err, 'Could not end the site.', data);
  }

  async function undoEnd() {
    if (!confirm('Take the end date off this site? It will be charged again from the day after its old end date.')) return;
    setBusy(true);
    const { data, error: err } = await supabase.from('billing_sites')
      .update({ end_date: null, end_reason: null }).eq('id', site.id).select('id');
    await done(err, 'Could not take the end date off.', data);
  }

  async function markReviewed() {
    setBusy(true);
    const { data, error: err } = await supabase.from('billing_sites')
      .update({ needs_review: false, review_reasons: [] }).eq('id', site.id).select('id');
    await done(err, 'Could not mark it reviewed.', data);
  }

  async function sendToReview() {
    const why = prompt('Why does this site need reviewing?');
    if (!why || !why.trim()) return;
    setBusy(true);
    const { data, error: err } = await supabase.from('billing_sites')
      .update({ needs_review: true, review_reasons: [why.trim()] }).eq('id', site.id).select('id');
    await done(err, 'Could not send it to review.', data);
  }

  async function remove() {
    if (!confirm(`Delete ${site.site_name} from the billing list? Only do this for a site added by mistake. A site that has been on a bill can't be deleted: end it instead.`)) return;
    setBusy(true);
    const { error: err } = await supabase.from('billing_sites').delete().eq('id', site.id);
    setBusy(false);
    if (err) {
      console.error(err);
      setError(err.code === '23503'
        ? 'This site has been on a bill, so it can\'t be deleted. End it instead.'
        : `Could not delete the site. ${err.message || ''}`);
      return;
    }
    router.push('/billing');
    router.refresh();
  }

  return (
    <div className="panel" style={{ padding: '14px 16px' }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className={`btn ${mode === 'change' ? 'btn-primary' : 'btn-ghost'}`} type="button" onClick={() => open('change')}>
          Change screens, rate or status
        </button>
        <button className={`btn ${mode === 'details' ? 'btn-primary' : 'btn-ghost'}`} type="button" onClick={() => open('details')}>
          Edit details
        </button>
        {site.end_date ? (
          <button className="btn btn-ghost" type="button" disabled={busy} onClick={undoEnd}>Take end date off</button>
        ) : (
          <button className={`btn ${mode === 'end' ? 'btn-primary' : 'btn-ghost'}`} type="button" onClick={() => open('end')}>
            End this site
          </button>
        )}
        {site.needs_review ? (
          <button
            className="btn btn-ghost"
            type="button"
            disabled={busy || gaps.length > 0}
            title={gaps.length ? `Fix first: ${gaps.join(', ')}` : undefined}
            onClick={markReviewed}
          >
            Mark as reviewed
          </button>
        ) : (
          <button className="btn btn-ghost" type="button" disabled={busy} onClick={sendToReview}>Send to review</button>
        )}
        <button className="btn btn-ghost" type="button" disabled={busy} onClick={remove} style={{ marginLeft: 'auto' }}>Delete</button>
      </div>
      {site.needs_review && gaps.length > 0 && (
        <p className="hint" style={{ margin: '8px 0 0' }}>
          To mark it reviewed, first fix: {gaps.join(', ')}.
        </p>
      )}

      {error && <p className="error-text" style={{ marginTop: 10 }}>{error}</p>}

      {mode === 'change' && (
        <form onSubmit={saveChange} style={{ marginTop: 14 }}>
          <p className="hint">
            The change applies from the date you choose; months before it keep the old values. A month
            that has already been locked never changes: if this corrects one, an adjustment will be
            suggested on the next open month.
          </p>
          <div className="field-row">
            <div className="field">
              <label className="req">Applies from</label>
              <input type="date" value={changeFrom} onChange={(e) => setChangeFrom(e.target.value)} />
            </div>
            <div className="field" style={{ flex: 3, minWidth: 260 }}>
              <label className="req">Reason</label>
              <input value={changeReason} onChange={(e) => setChangeReason(e.target.value)} placeholder="e.g. Two extra screens installed" />
            </div>
          </div>
          <TermFields form={term} setForm={setTerm} jobs={jobs} rateCards={rateCards} />
          <div className="actions-row" style={{ marginBottom: 0 }}>
            <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save change'}</button>
          </div>
        </form>
      )}

      {mode === 'details' && (
        <form onSubmit={saveDetails} style={{ marginTop: 14 }}>
          <div className="field-row">
            <div className="field" style={{ flex: 2, minWidth: 220 }}>
              <label className="req">Site name</label>
              <input value={details.site_name} onChange={(e) => setDetails({ ...details, site_name: e.target.value })} />
            </div>
            <div className="field">
              <label>Sector</label>
              <select value={details.sector_id} onChange={(e) => setDetails({ ...details, sector_id: e.target.value })}>
                <option value="">{sectors.length ? 'None' : 'This client has no sectors'}</option>
                {sectors.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Cost centre or PO</label>
              <input value={details.cost_centre} onChange={(e) => setDetails({ ...details, cost_centre: e.target.value })} />
            </div>
            <div className="field">
              <label className="req">Billing starts</label>
              <input type="date" value={details.start_date} onChange={(e) => setDetails({ ...details, start_date: e.target.value })} />
            </div>
          </div>
          <div className="field-row">
            <div className="field" style={{ flex: '1 1 100%' }}>
              <label>Areas billed together</label>
              <input value={details.areas} onChange={(e) => setDetails({ ...details, areas: e.target.value })} />
            </div>
          </div>
          <div className="field-row">
            <div className="field" style={{ flex: '1 1 100%' }}>
              <label>Notes</label>
              <textarea rows={3} value={details.notes} onChange={(e) => setDetails({ ...details, notes: e.target.value })} />
            </div>
          </div>
          <div className="actions-row" style={{ marginBottom: 0 }}>
            <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save details'}</button>
          </div>
        </form>
      )}

      {mode === 'end' && (
        <form onSubmit={saveEnd} style={{ marginTop: 14 }}>
          <p className="hint">
            The site is charged up to and including its end date, then nothing. It stays on the list and
            in the history.
          </p>
          <div className="field-row">
            <div className="field">
              <label className="req">Last day billed</label>
              <input type="date" value={end.end_date} onChange={(e) => setEnd({ ...end, end_date: e.target.value })} />
            </div>
            <div className="field" style={{ flex: 3, minWidth: 260 }}>
              <label className="req">Reason</label>
              <input value={end.end_reason} onChange={(e) => setEnd({ ...end, end_reason: e.target.value })} />
            </div>
          </div>
          <div className="actions-row" style={{ marginBottom: 0 }}>
            <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'End site'}</button>
          </div>
        </form>
      )}
    </div>
  );
}
