'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../lib/supabaseClient';

// Permanently deletes a cost sheet. Its lines live on the row itself (036), so
// there's nothing else to clear up; the survey it was built from is untouched.
// A sheet the client has seen gets a stronger warning, because its approval
// link stops working and the record of their answer goes with it.
export function DeleteCostSheetButton({ sheetId, approvalStatus }) {
  const supabase = createClient();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function handleDelete() {
    const sent = approvalStatus && approvalStatus !== 'not_sent';
    const message = sent
      ? 'This cost sheet has been sent to the client. Deleting it breaks their link and loses the record of their answer. Permanently delete it anyway? Use Archive instead to keep the record.'
      : 'Permanently delete this cost sheet? This cannot be undone — use Archive instead if you just want it out of the way.';
    if (!confirm(message)) return;

    setBusy(true);
    const { data, error } = await supabase.from('cost_sheets').delete().eq('id', sheetId).select('id');
    // A delete that RLS refuses returns no error, just no rows.
    if (error || !data || data.length === 0) {
      if (error) console.error(error);
      alert('Could not delete this cost sheet. You may not have access to it.');
      setBusy(false);
      return;
    }
    router.push('/cost-sheets');
    router.refresh();
  }

  return (
    <button type="button" className="btn btn-danger" onClick={handleDelete} disabled={busy}>
      {busy ? 'Deleting…' : 'Delete'}
    </button>
  );
}
