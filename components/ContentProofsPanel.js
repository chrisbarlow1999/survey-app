'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../lib/supabaseClient';
import { logProjectActivity } from '../lib/logProjectActivity';
import { formatDateTime } from '../lib/formatDate';
import { statusLabel } from '../lib/projectStatus';
import {
  pieceStatusLabel, pieceStatusTone, nameFromFile, storagePathFor,
} from '../lib/contentProofs';
import { ProofPreview } from './ProofPreview';

// Stages before Proofing: sending content to the client moves the job on.
const BEFORE_PROOFING = ['brief', 'quoting', 'awaiting_approval', 'in_design'];

// The content on a content job, for the client to approve (migration 067).
//
// Drop files in and each becomes a piece, as a draft the client can't see.
// "Send to client" shares every draft on the job's approval link. The client
// approves each piece or asks for changes there; their answer shows here.
// Uploading a new version of a piece makes it a draft again, so an approval
// always belongs to the version the client looked at.
export function ContentProofsPanel({ project, pieces, actorName, userId, canEdit }) {
  const supabase = createClient();
  const router = useRouter();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState('');
  const [openHistory, setOpenHistory] = useState(null);
  const [versionNotes, setVersionNotes] = useState({});
  const fileInput = useRef(null);

  useEffect(() => { setOrigin(window.location.origin); }, []);

  const drafts = pieces.filter((p) => p.status === 'draft' && p.current_version > 0);
  const sent = pieces.filter((p) => p.status !== 'draft');
  const counts = {
    approved: pieces.filter((p) => p.status === 'approved').length,
    changes: pieces.filter((p) => p.status === 'changes_requested').length,
    awaiting: pieces.filter((p) => p.status === 'awaiting').length,
  };
  const link = project.proof_token && origin ? `${origin}/proof/${project.proof_token}` : '';

  async function uploadVersion(piece, file, version, note) {
    const path = storagePathFor(project.id, piece.id, version, file.name);
    const { error: upErr } = await supabase.storage
      .from('survey-photos')
      .upload(path, file, { contentType: file.type || 'application/octet-stream' });
    if (upErr) throw upErr;
    const { error: verErr } = await supabase.from('content_piece_versions').insert({
      piece_id: piece.id,
      project_id: project.id,
      version,
      path,
      file_name: file.name,
      mime_type: file.type || null,
      size_bytes: file.size,
      note: note || null,
      uploaded_by: userId,
      uploaded_by_name: actorName,
    });
    if (verErr) throw verErr;
    const { error: pieceErr } = await supabase
      .from('content_pieces')
      .update({ current_version: version, status: 'draft' })
      .eq('id', piece.id);
    if (pieceErr) throw pieceErr;
  }

  async function addFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length || !canEdit) return;
    setError('');
    setBusy(`Uploading ${files.length} file${files.length === 1 ? '' : 's'}…`);
    let position = pieces.reduce((n, p) => Math.max(n, p.position || 0), 0);
    const failed = [];
    for (const file of files) {
      position += 1;
      const { data: piece, error: insErr } = await supabase
        .from('content_pieces')
        .insert({ project_id: project.id, name: nameFromFile(file.name), position, created_by: userId })
        .select('id')
        .single();
      if (insErr) {
        console.error(insErr);
        failed.push(file.name);
        continue;
      }
      try {
        await uploadVersion(piece, file, 1, '');
      } catch (err) {
        console.error(err);
        // Don't leave an empty piece behind for a file that never arrived.
        await supabase.from('content_pieces').delete().eq('id', piece.id);
        failed.push(`${file.name}${err?.message ? ` (${err.message})` : ''}`);
      }
    }
    const added = files.length - failed.length;
    if (added > 0) {
      await logProjectActivity(supabase, {
        projectId: project.id,
        actorName,
        action: 'Content uploaded',
        detail: `${added} new piece${added === 1 ? '' : 's'}`,
      });
    }
    setBusy('');
    if (failed.length) setError(`Could not upload: ${failed.join(', ')}`);
    if (fileInput.current) fileInput.current.value = '';
    router.refresh();
  }

  async function newVersion(piece, file) {
    if (!file) return;
    setError('');
    setBusy(`Uploading a new version of ${piece.name}…`);
    try {
      const version = (piece.current_version || 0) + 1;
      await uploadVersion(piece, file, version, versionNotes[piece.id] || '');
      await logProjectActivity(supabase, {
        projectId: project.id, actorName, action: 'New content version', detail: `${piece.name} v${version}`,
      });
      setVersionNotes((n) => ({ ...n, [piece.id]: '' }));
    } catch (err) {
      console.error(err);
      setError(`Could not upload the new version${err?.message ? `: ${err.message}` : '.'}`);
    }
    setBusy('');
    router.refresh();
  }

  async function rename(piece, name) {
    const next = name.trim().slice(0, 200);
    if (!next || next === piece.name) return;
    const { error: updErr } = await supabase.from('content_pieces').update({ name: next }).eq('id', piece.id);
    if (updErr) {
      console.error(updErr);
      setError('Could not rename that piece.');
      return;
    }
    router.refresh();
  }

  async function remove(piece) {
    const warning = piece.status === 'draft'
      ? `Delete "${piece.name}"?`
      : `Delete "${piece.name}"? The client has seen it, and it will disappear from their link.`;
    if (!confirm(warning)) return;
    setBusy('Deleting…');
    const { error: delErr } = await supabase.from('content_pieces').delete().eq('id', piece.id);
    setBusy('');
    if (delErr) {
      console.error(delErr);
      setError('Could not delete that piece.');
      return;
    }
    await logProjectActivity(supabase, { projectId: project.id, actorName, action: 'Content deleted', detail: piece.name });
    router.refresh();
  }

  async function sendDrafts() {
    if (!drafts.length) return;
    setError('');
    setBusy('Sending…');
    const { error: updErr } = await supabase
      .from('content_pieces')
      .update({ status: 'awaiting', sent_at: new Date().toISOString() })
      .in('id', drafts.map((d) => d.id));
    if (updErr) {
      console.error(updErr);
      setError('Could not send those to the client.');
      setBusy('');
      return;
    }
    await logProjectActivity(supabase, {
      projectId: project.id,
      actorName,
      action: 'Content sent for approval',
      detail: drafts.map((d) => `${d.name} v${d.current_version}`).join(', ').slice(0, 500),
    });
    // The job is now with the client.
    if (BEFORE_PROOFING.includes(project.status)) {
      const { error: stErr } = await supabase.from('projects').update({ status: 'proofing' }).eq('id', project.id);
      if (!stErr) {
        await logProjectActivity(supabase, {
          projectId: project.id, actorName, action: 'Status changed', detail: `${statusLabel(project.status)} → ${statusLabel('proofing')}`,
        });
      }
    }
    setBusy('');
    router.refresh();
  }

  async function copyLink() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copy this link:', link);
    }
  }

  async function resetLink() {
    if (!confirm('Make a new approval link? The old one stops working straight away, so anyone you sent it to will need the new one.')) return;
    const { error: updErr } = await supabase
      .from('projects')
      .update({ proof_token: crypto.randomUUID() })
      .eq('id', project.id);
    if (updErr) {
      console.error(updErr);
      setError('Could not make a new link.');
      return;
    }
    await logProjectActivity(supabase, { projectId: project.id, actorName, action: 'Approval link replaced', detail: 'The old link no longer works' });
    router.refresh();
  }

  return (
    <div className="panel">
      <h2>
        Content for Approval
        {pieces.length > 0 && <span className="panel-count">{pieces.length}</span>}
      </h2>
      <p className="hint">
        Upload the content here, then send it to the client. They see every piece on one private link
        and approve each one, or tell you what to change.
      </p>

      {pieces.length > 0 && (
        <div className="proof-summary">
          {counts.approved > 0 && <span className="status-pill status-done">{counts.approved} approved</span>}
          {counts.changes > 0 && <span className="status-pill status-warn">{counts.changes} changes requested</span>}
          {counts.awaiting > 0 && <span className="status-pill status-active">{counts.awaiting} with client</span>}
          {drafts.length > 0 && <span className="status-pill status-open">{drafts.length} not sent</span>}
        </div>
      )}

      {canEdit && (
        <label
          className={`proof-drop${dragOver ? ' over' : ''}${busy ? ' busy' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); setDragOver(false); if (!busy) addFiles(e.dataTransfer.files); }}
        >
          <input
            ref={fileInput}
            type="file"
            multiple
            accept="image/*,video/*,application/pdf"
            disabled={Boolean(busy)}
            onChange={(e) => addFiles(e.target.files)}
          />
          <span className="proof-drop-title">{busy || 'Drop content here, or click to choose files'}</span>
          <span className="proof-drop-hint">Images, videos or PDFs. Each file becomes a piece the client approves on its own.</span>
        </label>
      )}

      {error && <p className="error-text">{error}</p>}

      {canEdit && (drafts.length > 0 || sent.length > 0) && (
        <div className="proof-share">
          {drafts.length > 0 && (
            <button className="btn btn-primary" type="button" onClick={sendDrafts} disabled={Boolean(busy)}>
              Send {drafts.length} to client
            </button>
          )}
          {sent.length > 0 && link && (
            <>
              <input className="proof-link" readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Client approval link" />
              <button className="btn btn-ghost" type="button" onClick={copyLink}>{copied ? 'Copied' : 'Copy link'}</button>
              <a className="btn btn-ghost" href={link} target="_blank" rel="noreferrer">Open as client</a>
              <button className="btn btn-ghost" type="button" onClick={resetLink} title="Stop the current link working and make a new one">New link</button>
            </>
          )}
        </div>
      )}
      {sent.length === 0 && drafts.length > 0 && (
        <p className="hint" style={{ marginTop: 6 }}>Nothing is visible to the client until you send it. The link appears once you have.</p>
      )}

      {pieces.length === 0 && !canEdit && <div className="empty-state">No content uploaded yet.</div>}

      <div className="proof-grid">
        {pieces.map((piece) => {
          const current = piece.versions[0];
          const decisionIsCurrent = piece.decided_version === piece.current_version;
          const older = piece.versions.slice(1);
          return (
            <div className={`proof-card proof-${piece.status}`} key={piece.id}>
              <ProofPreview
                url={current?.url}
                downloadUrl={current?.downloadUrl}
                fileName={current?.file_name}
                mimeType={current?.mime_type}
                sizeBytes={current?.size_bytes}
              />
              <div className="proof-card-body">
                <div className="proof-card-head">
                  {canEdit ? (
                    <input
                      className="proof-name proof-name-input"
                      defaultValue={piece.name}
                      key={piece.name}
                      onBlur={(e) => rename(piece, e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                      aria-label="Piece name"
                    />
                  ) : (
                    <div className="proof-name">{piece.name}</div>
                  )}
                  <span className={`status-pill status-${pieceStatusTone(piece.status)}`}>{pieceStatusLabel(piece.status)}</span>
                </div>
                <div className="meta">
                  Version {piece.current_version}
                  {current?.uploaded_by_name ? ` · ${current.uploaded_by_name}` : ''}
                  {current?.created_at ? ` · ${formatDateTime(current.created_at)}` : ''}
                </div>

                {/* The client's answer. After a new version it's still shown, as
                    the last feedback, marked as being about the earlier one. */}
                {piece.decided_at && (piece.decided_note || decisionIsCurrent) && (
                  <div className={`proof-feedback${piece.status === 'changes_requested' && decisionIsCurrent ? ' changes' : ''}`}>
                    <div className="proof-feedback-head">
                      {decisionIsCurrent
                        ? (piece.status === 'approved' ? 'Approved' : 'Changes requested')
                        : `Feedback on version ${piece.decided_version}`}
                      {' by '}{piece.decided_name} · {formatDateTime(piece.decided_at)}
                    </div>
                    {piece.decided_note && <div className="proof-feedback-note">{piece.decided_note}</div>}
                  </div>
                )}

                {canEdit && (
                  <div className="proof-actions">
                    <input
                      type="text"
                      placeholder="What changed? (shown to the client)"
                      value={versionNotes[piece.id] || ''}
                      onChange={(e) => setVersionNotes((n) => ({ ...n, [piece.id]: e.target.value }))}
                      maxLength={2000}
                    />
                    <label className={`btn btn-ghost proof-version-btn${busy ? ' disabled' : ''}`}>
                      <input
                        type="file"
                        accept="image/*,video/*,application/pdf"
                        disabled={Boolean(busy)}
                        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; newVersion(piece, f); }}
                      />
                      Upload version {piece.current_version + 1}
                    </label>
                    <button className="btn btn-danger" type="button" onClick={() => remove(piece)} disabled={Boolean(busy)}>Delete</button>
                  </div>
                )}

                {older.length > 0 && (
                  <div className="proof-history">
                    <button type="button" className="link-button" onClick={() => setOpenHistory(openHistory === piece.id ? null : piece.id)}>
                      {openHistory === piece.id ? 'Hide' : 'Show'} earlier versions ({older.length})
                    </button>
                    {openHistory === piece.id && (
                      <ul>
                        {older.map((v) => (
                          <li key={v.version}>
                            <a href={v.url || '#'} target="_blank" rel="noreferrer">Version {v.version}</a>
                            {` · ${v.file_name} · ${formatDateTime(v.created_at)}`}
                            {v.note ? ` · ${v.note}` : ''}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
