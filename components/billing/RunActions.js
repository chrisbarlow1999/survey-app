'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../../lib/supabaseClient';
import { workOutDraft, lockMonth } from '../../lib/billingRunData';
import { monthLabel } from '../../lib/billingRun';
import { formatPence } from '../../lib/cmsBilling';

// Work out (or work out again) and lock one month's bill. Finance and super
// admins only; the database refuses anyone else.
//   exists        a draft has been saved for the month
//   fingerprint   runFingerprint of the saved lines and checks
//   blocking      problems that stop locking
//   unaccepted    warnings not yet accepted
export function RunActions({ month, exists, fingerprint, blocking, unaccepted, total }) {
  const supabase = createClient();
  const router = useRouter();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function workOut() {
    setBusy('work'); setError(''); setNotice('');
    const { error: err } = await workOutDraft(supabase, month);
    setBusy('');
    if (err) {
      console.error(err);
      setError(`Could not work out the bill. ${err.message || ''}`.trim());
      return;
    }
    setNotice('Worked out again with today\'s details.');
    router.refresh();
  }

  async function lock() {
    if (!confirm(`Lock ${monthLabel(month)} at ${formatPence(total)}? A locked month can never be changed or worked out again. Anything found later goes on an open month as an adjustment.`)) return;
    setBusy('lock'); setError(''); setNotice('');
    const { error: err, changed } = await lockMonth(supabase, month, fingerprint);
    setBusy('');
    if (err) {
      console.error(err);
      setError(`Not locked. ${err.message || ''}`.trim());
      router.refresh();
      return;
    }
    if (changed) {
      setNotice('Not locked: something has changed since this draft was worked out, so it has been worked out again. Check the figures and checks below, then lock.');
      router.refresh();
      return;
    }
    router.refresh();
  }

  const canLock = exists && blocking === 0 && unaccepted === 0;
  const why = !exists ? '' : blocking > 0
    ? `${blocking} problem${blocking === 1 ? '' : 's'} must be fixed first.`
    : unaccepted > 0 ? `${unaccepted} warning${unaccepted === 1 ? '' : 's'} need accepting first.` : '';

  return (
    <div>
      <div className="filter-row">
        <button className="btn btn-primary" type="button" onClick={workOut} disabled={!!busy}>
          {busy === 'work' ? 'Working out…' : exists ? 'Work out again' : 'Create draft bill'}
        </button>
        {exists && (
          <button className="btn" type="button" onClick={lock} disabled={!!busy || !canLock} title={why || undefined}>
            {busy === 'lock' ? 'Locking…' : `Lock ${monthLabel(month)}`}
          </button>
        )}
      </div>
      {why && <p className="hint">{why}</p>}
      {notice && <p className="hint" style={{ color: 'var(--caution)' }}>{notice}</p>}
      {error && <p className="error-text">{error}</p>}
    </div>
  );
}
