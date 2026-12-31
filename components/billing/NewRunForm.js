'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../../lib/supabaseClient';
import { workOutDraft } from '../../lib/billingRunData';
import { isMonth, monthLabel } from '../../lib/billingRun';

// Pick a month and create its draft bill. lockedMonths can't be recreated.
export function NewRunForm({ defaultMonth, existingMonths, lockedMonths }) {
  const supabase = createClient();
  const router = useRouter();
  const [month, setMonth] = useState(defaultMonth);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function create(e) {
    e.preventDefault();
    if (!isMonth(month)) { setError('Choose a month.'); return; }
    if (lockedMonths.includes(month)) { setError(`${monthLabel(month)} is locked and can't be created again.`); return; }
    if (existingMonths.includes(month)) { router.push(`/billing/runs/${month}`); return; }
    setBusy(true); setError('');
    const { error: err } = await workOutDraft(supabase, month);
    setBusy(false);
    if (err) {
      console.error(err);
      setError(`Could not create the draft. ${err.message || ''}`.trim());
      return;
    }
    router.push(`/billing/runs/${month}`);
  }

  return (
    <form className="filter-row" onSubmit={create}>
      <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month" required />
      <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Working out…' : 'Create draft bill'}</button>
      {error && <span className="error-text">{error}</span>}
    </form>
  );
}
