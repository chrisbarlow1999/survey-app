'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../lib/supabaseClient';
import { logProjectActivity } from '../lib/logProjectActivity';
import { formatDate, formatDateTime } from '../lib/formatDate';

// Charging for a survey by the project's or site's own Survey date
// (migration 065), the counterpart of SurveyChargePanel for survey records.
//
//   kind     'project' | 'site'
//   id       the project's or site's id
//   label    what to call it: the site name, or the project title
//   flag     { survey_date, chargeable_from } while flagged, else null
//   decided  { status, by, at, note } once someone has decided, else null
export function ProjectSurveyChargeRow({ kind, id, projectId, label, flag, decided, actorName }) {
  const supabase = createClient();
  const router = useRouter();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function decide(status) {
    setBusy(true);
    setError('');
    const cleanNote = note.trim().slice(0, 500) || null;
    const patch = status
      ? { survey_charge_status: status, survey_charge_decided_at: new Date().toISOString(), survey_charge_decided_by: actorName, survey_charge_note: cleanNote }
      : { survey_charge_status: null, survey_charge_decided_at: null, survey_charge_decided_by: null, survey_charge_note: null };
    const { error: updErr } = await supabase
      .from(kind === 'site' ? 'project_sites' : 'projects')
      .update(patch)
      .eq('id', id);
    if (updErr) {
      console.error(updErr);
      setError('Could not save that. Has migration 065 been run?');
      setBusy(false);
      return;
    }
    await logProjectActivity(supabase, {
      projectId,
      actorName,
      action: status === 'charged' ? 'Survey charged' : status === 'waived' ? 'Survey not charged' : 'Survey charge reopened',
      detail: [kind === 'site' ? label : 'Project survey', cleanNote].filter(Boolean).join(' — '),
    });
    setBusy(false);
    setNote('');
    router.refresh();
  }

  if (decided) {
    return (
      <div className="charge-panel decided no-print">
        <div>
          <strong>{label}: {decided.status === 'charged' ? 'survey charged.' : 'survey not charged.'}</strong>{' '}
          {decided.by ? `${decided.by}, ` : ''}{formatDateTime(decided.at)}
          {decided.note ? <div className="charge-note">{decided.note}</div> : null}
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
        <strong>{label}</strong>: surveyed {formatDate(flag.survey_date)} (the {kind === 'site' ? "site's" : "project's"} Survey
        date) and not gone ahead 16 weeks on, chargeable since {formatDate(flag.chargeable_from)}.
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
