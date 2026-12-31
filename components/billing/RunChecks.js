'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../../lib/supabaseClient';
import { CHECK_KINDS } from '../../lib/billingRun';
import { formatDateTime } from '../../lib/formatDate';

// The month's checks. Problems (block) are fixed on the site or in setup,
// then the bill is worked out again; warnings can be accepted with a note,
// which stays with the month (and its export) for good.
export function RunChecks({ checks, canManage, locked }) {
  const supabase = createClient();
  const router = useRouter();
  const [openId, setOpenId] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function accept(e, check) {
    e.preventDefault();
    if (!note.trim()) { setError('Say why this is fine.'); return; }
    setBusy(true); setError('');
    const { data, error: err } = await supabase.from('billing_run_checks')
      .update({ accepted_at: new Date().toISOString(), accept_note: note.trim() })
      .eq('id', check.id).select('id');
    setBusy(false);
    if (err || !data?.length) {
      console.error(err);
      setError(`Could not accept that warning. ${err?.message || ''}`.trim());
      return;
    }
    setOpenId(null); setNote('');
    router.refresh();
  }

  if (!checks.length) {
    return <div className="empty-state">No problems or warnings.</div>;
  }

  const sorted = [...checks].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'block' ? -1 : 1));

  return (
    <div>
      {sorted.map((c) => {
        const kind = CHECK_KINDS[c.kind];
        const block = c.severity === 'block';
        return (
          <div className="event-row" key={c.id}>
            <div className="event-main">
              <div className="site">
                <span className={`status-pill status-${block ? 'no' : c.accepted_at ? 'done' : 'warn'}`} style={{ marginRight: 8 }}>
                  {block ? 'Must fix' : c.accepted_at ? 'Accepted' : 'Warning'}
                </span>
                {kind?.label || c.kind}
              </div>
              <div className="meta">
                {c.message}
                {c.billing_site_id && <> · <a href={`/billing/${c.billing_site_id}`}>Open site</a></>}
              </div>
              {c.accepted_at && (
                <div className="meta">
                  Accepted by {c.accepted_by_name || 'someone'} on {formatDateTime(c.accepted_at)}: &ldquo;{c.accept_note}&rdquo;
                </div>
              )}
              {!block && !c.accepted_at && canManage && !locked && (
                openId === c.id ? (
                  <form className="filter-row" onSubmit={(e) => accept(e, c)} style={{ marginTop: 6 }}>
                    <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why this is fine…" maxLength={500} style={{ minWidth: 280 }} autoFocus />
                    <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Accept'}</button>
                    <button className="btn btn-ghost" type="button" onClick={() => { setOpenId(null); setError(''); }}>Cancel</button>
                  </form>
                ) : (
                  <button className="btn btn-ghost" type="button" style={{ marginTop: 6 }} onClick={() => { setOpenId(c.id); setNote(''); setError(''); }}>
                    Accept with a note
                  </button>
                )
              )}
            </div>
          </div>
        );
      })}
      {error && <p className="error-text">{error}</p>}
    </div>
  );
}
