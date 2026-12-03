'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../lib/supabaseClient';
import { logProjectActivity } from '../lib/logProjectActivity';
import { formatDate, formatDateTime } from '../lib/formatDate';

// Charging for a survey that didn't go ahead (migration 056).
//
// Shown on a survey that's been flagged (surveyed 16+ weeks ago, not gone
// ahead) or that someone has already decided on. The PM marks it Charged or
// Not charging, with an optional note such as the OneBill reference or why
// it was waived; that clears the flag everywhere it shows. Undo puts it back.
export function SurveyChargePanel({ survey, flag, actorName }) {
  const supabase = createClient();
  const router = useRouter();
  const [note, setNote] = useState(survey.charge_note || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function decide(status) {
    setBusy(true);
    setError('');
    const patch = status
      ? { charge_status: status, charge_decided_at: new Date().toISOString(), charge_decided_by: actorName, charge_note: note.trim().slice(0, 500) || null }
      : { charge_status: null, charge_decided_at: null, charge_decided_by: null, charge_note: null };
    const { error: updErr } = await supabase.from('surveys').update(patch).eq('id', survey.id);
    if (updErr) {
      console.error(updErr);
      setError('Could not save that. Has migration 056 been run?');
      setBusy(false);
      return;
    }
    if (survey.project_id) {
      const site = survey.site_location || 'survey';
      await logProjectActivity(supabase, {
        projectId: survey.project_id,
        actorName,
        action: status === 'charged' ? 'Survey charged' : status === 'waived' ? 'Survey not charged' : 'Survey charge reopened',
        detail: [site, patch.charge_note].filter(Boolean).join(' — '),
      });
    }
    setBusy(false);
    router.refresh();
  }

  if (survey.charge_status) {
    return (
      <div className={`charge-panel decided no-print`}>
        <div>
          <strong>{survey.charge_status === 'charged' ? 'Survey charged.' : 'Survey not charged.'}</strong>{' '}
          {survey.charge_decided_by ? `${survey.charge_decided_by}, ` : ''}{formatDateTime(survey.charge_decided_at)}
          {survey.charge_note ? <div className="charge-note">{survey.charge_note}</div> : null}
        </div>
        <button type="button" className="btn btn-ghost" onClick={() => decide(null)} disabled={busy}>Undo</button>
        {error && <p className="error-text">{error}</p>}
      </div>
    );
  }

  if (!flag) return null;

  return (
    <div className="charge-panel no-print">
      <div>
        <strong>Charge for this survey.</strong> Surveyed {formatDate(survey.survey_date)} and not gone ahead
        16 weeks on (chargeable since {formatDate(flag.chargeable_from)}), so the survey can be billed.
      </div>
      <input
        type="text"
        value={note}
        maxLength={500}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Note (optional): OneBill ref, or why it isn't being charged"
      />
      <div className="charge-actions">
        <button type="button" className="btn btn-primary" onClick={() => decide('charged')} disabled={busy}>Mark charged</button>
        <button type="button" className="btn btn-ghost" onClick={() => decide('waived')} disabled={busy}>Not charging</button>
      </div>
      {error && <p className="error-text">{error}</p>}
    </div>
  );
}
