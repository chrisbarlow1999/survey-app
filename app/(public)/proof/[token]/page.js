'use client';

import { use, useCallback, useEffect, useState } from 'react';
import { createClient } from '../../../../lib/supabaseClient';
import { formatDate, formatDateTime } from '../../../../lib/formatDate';
import { pieceStatusTone } from '../../../../lib/contentProofs';
import { ProofPreview } from '../../../../components/ProofPreview';

// Every file goes through the token-checked route, which confirms the path is
// one this link shares before signing it.
function fileUrl(token, path, download = false) {
  return `/api/proof-file?token=${encodeURIComponent(token)}&path=${encodeURIComponent(path)}${download ? '&download=1' : ''}`;
}

// What the client calls each state. "With client" is the team's word.
const CLIENT_LABELS = {
  awaiting: 'Waiting for you',
  approved: 'Approved',
  changes_requested: 'Changes requested',
};

// The client's content approval page (migration 067). No account, no login:
// whoever holds the link sees the content sent on this one job, and approves
// each piece or says what needs changing. Pieces the team hasn't sent are
// never included by get_content_for_approval().
export default function ProofPage({ params }) {
  const { token } = use(params);
  const supabase = createClient();

  const [job, setJob] = useState(null);
  const [lookupDone, setLookupDone] = useState(false);
  const [name, setName] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [changingId, setChangingId] = useState(null);
  const [notes, setNotes] = useState({});
  const [errors, setErrors] = useState({});
  const [nameError, setNameError] = useState('');
  const [reopened, setReopened] = useState({});

  const load = useCallback(async () => {
    const { data } = await supabase.rpc('get_content_for_approval', { p_token: token });
    setJob(data || null);
    setLookupDone(true);
  }, [token]);

  useEffect(() => { load(); }, [load]);
  // Remembered on this device, so it isn't typed for every piece or visit.
  useEffect(() => {
    try { setName(localStorage.getItem('proof-approver-name') || ''); } catch { /* none */ }
  }, []);

  function rememberName(v) {
    setName(v);
    setNameError('');
    try { localStorage.setItem('proof-approver-name', v); } catch { /* this visit only */ }
  }

  async function decide(piece, decision) {
    setErrors((e) => ({ ...e, [piece.id]: '' }));
    if (!name.trim()) {
      setNameError('Please enter your name first, so the team knows who responded.');
      document.getElementById('proof-name')?.focus();
      return false;
    }
    const note = (notes[piece.id] || '').trim();
    if (decision === 'changes_requested' && !note) {
      setErrors((e) => ({ ...e, [piece.id]: 'Please say what needs changing.' }));
      return false;
    }
    setBusyId(piece.id);
    const { data, error } = await supabase.rpc('submit_proof_decision', {
      p_token: token,
      p_piece_id: piece.id,
      p_decision: decision,
      p_name: name,
      p_note: decision === 'approved' ? '' : note,
    });
    setBusyId(null);
    if (error || data === false) {
      console.error(error);
      setErrors((e) => ({ ...e, [piece.id]: 'Something went wrong recording that. Please try again.' }));
      return false;
    }
    setChangingId(null);
    setReopened((r) => ({ ...r, [piece.id]: false }));
    setNotes((n) => ({ ...n, [piece.id]: '' }));
    await load();
    return true;
  }

  async function approveAll(waiting) {
    if (!name.trim()) {
      setNameError('Please enter your name first, so the team knows who responded.');
      document.getElementById('proof-name')?.focus();
      return;
    }
    if (!confirm(`Approve all ${waiting.length} piece${waiting.length === 1 ? '' : 's'} still waiting for you?`)) return;
    for (const piece of waiting) {
      // One at a time, so a failure is reported against the piece it hit.
      // eslint-disable-next-line no-await-in-loop
      const ok = await decide(piece, 'approved');
      if (!ok) break;
    }
  }

  if (!lookupDone) {
    return <main><div className="panel"><p className="hint">Loading…</p></div></main>;
  }

  // An unknown, withdrawn or replaced link all look the same.
  if (!job) {
    return (
      <main>
        <div className="panel">
          <h2>This link isn&apos;t active</h2>
          <p className="hint">
            It may have been withdrawn or replaced. Please get in touch with your Linney contact
            for an up-to-date link.
          </p>
        </div>
      </main>
    );
  }

  const pieces = job.pieces || [];
  const waiting = pieces.filter((p) => p.status === 'awaiting');
  const approved = pieces.filter((p) => p.status === 'approved').length;
  const changes = pieces.filter((p) => p.status === 'changes_requested').length;

  return (
    <main>
      <div className="panel">
        <h2 style={{ fontSize: 20 }}>
          {job.title}
          {job.client_name ? <span className="client-badge" style={{ marginLeft: 10, verticalAlign: 'middle' }}>{job.client_name}</span> : null}
        </h2>
        <p className="hint">
          Please look through each piece of content below and approve it, or tell us what needs
          changing. You can answer each one separately, and come back to this link at any time.
        </p>
        <div className="kv-grid">
          {job.reference && <div className="kv"><div className="k">Reference</div><div className="v">{job.reference}</div></div>}
          {job.content_type && <div className="kv"><div className="k">Content</div><div className="v">{job.content_type}</div></div>}
          {job.due_date && <div className="kv"><div className="k">Due Live</div><div className="v">{formatDate(job.due_date)}</div></div>}
          <div className="kv">
            <div className="k">Progress</div>
            <div className="v">
              {approved} of {pieces.length} approved
              {changes > 0 ? ` · ${changes} with changes requested` : ''}
            </div>
          </div>
        </div>
        <div className="field-row" style={{ alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: '1 1 260px' }}>
            <label className="req" htmlFor="proof-name">Your Name</label>
            <input id="proof-name" type="text" value={name} onChange={(e) => rememberName(e.target.value)} maxLength={200} />
          </div>
          {waiting.length > 1 && (
            <button className="btn btn-ghost" type="button" onClick={() => approveAll(waiting)} disabled={Boolean(busyId)}>
              Approve all {waiting.length} waiting
            </button>
          )}
        </div>
        {nameError && <p className="error-text">{nameError}</p>}
      </div>

      {waiting.length === 0 && pieces.length > 0 && (
        <div className={`panel ${changes === 0 ? 'success-panel' : ''}`}>
          <h2>{changes === 0 ? 'Everything is approved' : 'Thanks, we have your feedback'}</h2>
          <p className="hint" style={{ margin: 0 }}>
            {changes === 0
              ? 'Thank you. The team has been told and will get it ready to go live.'
              : 'The team will make the changes and send new versions to this same link.'}
          </p>
        </div>
      )}

      <div className="proof-client-list">
        {pieces.map((piece) => {
          const current = (piece.versions || [])[0];
          const decided = piece.status !== 'awaiting';
          const showDecide = !decided || reopened[piece.id];
          const busy = busyId === piece.id;
          return (
            <div className={`proof-card proof-${piece.status}`} key={piece.id}>
              <ProofPreview
                url={current ? fileUrl(token, current.path) : null}
                downloadUrl={current ? fileUrl(token, current.path, true) : null}
                fileName={current?.file_name}
                mimeType={current?.mime_type}
                sizeBytes={current?.size_bytes}
              />
              <div className="proof-card-body">
                <div className="proof-card-head">
                  <div className="proof-name">{piece.name}</div>
                  <span className={`status-pill status-${pieceStatusTone(piece.status)}`}>{CLIENT_LABELS[piece.status] || piece.status}</span>
                </div>
                <div className="meta">
                  Version {piece.current_version}
                  {current?.created_at ? ` · ${formatDateTime(current.created_at)}` : ''}
                </div>
                {current?.note && (
                  <div className="proof-feedback">
                    <div className="proof-feedback-head">What&apos;s changed</div>
                    <div className="proof-feedback-note">{current.note}</div>
                  </div>
                )}

                {decided && (
                  <div className={`proof-feedback${piece.status === 'changes_requested' ? ' changes' : ''}`}>
                    <div className="proof-feedback-head">
                      {piece.status === 'approved' ? 'Approved' : 'Changes requested'} by {piece.decided_name} · {formatDateTime(piece.decided_at)}
                    </div>
                    {piece.decided_note && <div className="proof-feedback-note">{piece.decided_note}</div>}
                    {!reopened[piece.id] && (
                      <button type="button" className="link-button" style={{ padding: 0, marginTop: 6 }} onClick={() => setReopened((r) => ({ ...r, [piece.id]: true }))}>
                        Change my answer
                      </button>
                    )}
                  </div>
                )}

                {showDecide && changingId !== piece.id && (
                  <div className="proof-decide">
                    <button className="btn btn-primary" type="button" disabled={busy} onClick={() => decide(piece, 'approved')}>
                      {busy ? 'Sending…' : 'Approve'}
                    </button>
                    <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => { setChangingId(piece.id); setErrors((e) => ({ ...e, [piece.id]: '' })); }}>
                      Request changes
                    </button>
                  </div>
                )}
                {showDecide && changingId === piece.id && (
                  <div className="proof-decide">
                    <textarea
                      autoFocus
                      placeholder="What needs changing? e.g. the price of the flat white should be £3.45"
                      value={notes[piece.id] || ''}
                      onChange={(e) => setNotes((n) => ({ ...n, [piece.id]: e.target.value }))}
                      maxLength={4000}
                      aria-label={`What needs changing on ${piece.name}`}
                    />
                    <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => setChangingId(null)}>Back</button>
                    <button className="btn btn-primary" type="button" disabled={busy} onClick={() => decide(piece, 'changes_requested')}>
                      {busy ? 'Sending…' : 'Send change request'}
                    </button>
                  </div>
                )}
                {errors[piece.id] && <p className="error-text" style={{ margin: 0 }}>{errors[piece.id]}</p>}

                {(piece.versions || []).length > 1 && (
                  <details className="proof-history">
                    <summary className="link-button" style={{ padding: 0 }}>Earlier versions ({piece.versions.length - 1})</summary>
                    <ul>
                      {piece.versions.slice(1).map((v) => (
                        <li key={v.version}>
                          <a href={fileUrl(token, v.path)} target="_blank" rel="noreferrer">Version {v.version}</a>
                          {` · ${formatDateTime(v.created_at)}`}
                          {v.note ? ` · ${v.note}` : ''}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </main>
  );
}
