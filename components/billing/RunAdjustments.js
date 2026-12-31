'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../../lib/supabaseClient';
import { workOutDraft } from '../../lib/billingRunData';
import { monthLabel, monthToDate, dateToMonth } from '../../lib/billingRun';
import { formatPence, parsePounds } from '../../lib/cmsBilling';
import { formatDateTime } from '../../lib/formatDate';

const STATUS = {
  suggested: { label: 'Waiting for a decision', tone: 'warn' },
  approved: { label: 'Approved', tone: 'done' },
  rejected: { label: 'Rejected', tone: 'open' },
};

// Adjustments on one open month: corrections to locked months (suggested
// automatically when a locked month now works out differently) and any
// finance adds by hand. Each needs a reason and a decision; approved ones
// count in the month's total. A locked month's adjustments are read-only.
export function RunAdjustments({ month, adjustments, sites, canManage, locked }) {
  const supabase = createClient();
  const router = useRouter();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ site: '', relates: '', amount: '', reason: '' });

  const editable = canManage && !locked;

  // Any change to an adjustment changes the month's total and checks, so the
  // draft is worked out again straight after.
  async function refresh() {
    const { error: err } = await workOutDraft(supabase, month);
    if (err) setError(`Saved, but the bill couldn't be worked out again: ${err.message}. Use "Work out again".`);
    router.refresh();
  }

  async function decide(a, status) {
    setBusy(a.id); setError('');
    const { data, error: err } = await supabase.from('billing_adjustments')
      .update({ status }).eq('id', a.id).select('id');
    if (err || !data?.length) {
      setBusy('');
      console.error(err);
      setError(`Could not save that decision. ${err?.message || ''}`.trim());
      return;
    }
    await refresh();
    setBusy('');
  }

  async function add(e) {
    e.preventDefault();
    const pence = parsePounds(form.amount);
    if (!form.site) { setError('Choose the site.'); return; }
    if (pence == null || pence === 0) { setError('Enter the amount in pounds, e.g. 25.00, or -25.00 for a credit.'); return; }
    if (!form.reason.trim()) { setError('Give a reason.'); return; }
    if (form.relates && form.relates >= month) { setError('The month it corrects must be before this one.'); return; }
    setBusy('add'); setError('');
    const { error: err } = await supabase.from('billing_adjustments').insert({
      billing_site_id: form.site,
      apply_month: monthToDate(month),
      relates_to_month: form.relates ? monthToDate(form.relates) : null,
      amount_pence: pence,
      reason: form.reason.trim(),
    });
    if (err) {
      setBusy('');
      console.error(err);
      setError(`Could not add the adjustment. ${err.message || ''}`.trim());
      return;
    }
    setForm({ site: '', relates: '', amount: '', reason: '' });
    setAdding(false);
    await refresh();
    setBusy('');
  }

  return (
    <div>
      {adjustments.length === 0 ? (
        <div className="empty-state">No adjustments on {monthLabel(month)}.</div>
      ) : adjustments.map((a) => {
        const st = STATUS[a.status] || STATUS.suggested;
        return (
          <div className="event-row" key={a.id}>
            <div className="event-main">
              <div className="site">
                {a.site_name || 'Site'}: {formatPence(a.amount_pence)}
                <span className={`status-pill status-${st.tone}`} style={{ marginLeft: 8 }}>{st.label}</span>
              </div>
              <div className="meta">
                {a.relates_to_month ? `Corrects ${monthLabel(dateToMonth(a.relates_to_month))}. ` : ''}{a.reason}
              </div>
              {a.decided_at && (
                <div className="meta">{st.label} by {a.decided_by_name || 'someone'} on {formatDateTime(a.decided_at)}</div>
              )}
              {editable && (
                <div className="filter-row" style={{ marginTop: 6 }}>
                  {a.status !== 'approved' && (
                    <button className="btn btn-primary" type="button" disabled={!!busy} onClick={() => decide(a, 'approved')}>
                      {busy === a.id ? 'Saving…' : 'Approve'}
                    </button>
                  )}
                  {a.status !== 'rejected' && (
                    <button className="btn btn-ghost" type="button" disabled={!!busy} onClick={() => decide(a, 'rejected')}>Reject</button>
                  )}
                  {a.status !== 'suggested' && (
                    <button className="btn btn-ghost" type="button" disabled={!!busy} onClick={() => decide(a, 'suggested')}>Undo decision</button>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}

      {editable && (
        adding ? (
          <form onSubmit={add} style={{ marginTop: 12 }}>
            <div className="filter-row">
              <select value={form.site} onChange={(e) => setForm({ ...form, site: e.target.value })} aria-label="Site">
                <option value="">Choose the site…</option>
                {sites.map((s) => <option key={s.id} value={s.id}>{s.site_name}{s.client_name ? ` (${s.client_name})` : ''}</option>)}
              </select>
              <label className="meta">
                Corrects{' '}
                <input type="month" value={form.relates} onChange={(e) => setForm({ ...form, relates: e.target.value })} aria-label="Month it corrects" />
              </label>
              <input type="text" inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="£ amount (− for a credit)" aria-label="Amount in pounds" style={{ width: 170 }} />
            </div>
            <div className="filter-row">
              <input type="text" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Reason" maxLength={2000} style={{ minWidth: 320, flex: 1 }} aria-label="Reason" />
              <button className="btn btn-primary" type="submit" disabled={!!busy}>{busy === 'add' ? 'Adding…' : 'Add adjustment'}</button>
              <button className="btn btn-ghost" type="button" onClick={() => { setAdding(false); setError(''); }}>Cancel</button>
            </div>
            <p className="hint">It starts as waiting for a decision: approve it to count it in this month.</p>
          </form>
        ) : (
          <button className="btn btn-ghost" type="button" style={{ marginTop: 10 }} onClick={() => setAdding(true)}>Add an adjustment</button>
        )
      )}
      {error && <p className="error-text">{error}</p>}
    </div>
  );
}
