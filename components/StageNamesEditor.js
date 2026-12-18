'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../lib/supabaseClient';
import { statusesFor } from '../lib/projectStatus';

// Rename a kind's stages (migration 070): the board columns, the status
// dropdowns, the pills. Projects store the stage's key, so a rename moves
// nothing and can be undone by clearing the box, which goes back to the
// built-in name.
export function StageNamesEditor({ kind = 'general', names = {} }) {
  const supabase = createClient();
  const router = useRouter();
  const stages = statusesFor(kind);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function start() {
    setDraft(Object.fromEntries(stages.map((s) => [s.key, names[s.key] || ''])));
    setError('');
    setOpen(true);
  }

  async function save(e) {
    e.preventDefault();
    setError('');
    const upserts = [];
    const resets = [];
    const seen = new Map();
    for (const s of stages) {
      const value = (draft[s.key] || '').trim();
      const shown = value || s.label;
      if (seen.has(shown.toLowerCase())) {
        setError(`Two stages would both be called "${shown}". Give each stage its own name.`);
        return;
      }
      seen.set(shown.toLowerCase(), s.key);
      if (value.length > 40) {
        setError(`"${value}" is too long. Keep names to 40 characters.`);
        return;
      }
      // Blank, or typed back to the built-in name: no custom name.
      if (!value || value === s.label) {
        if (names[s.key]) resets.push(s.key);
      } else if (value !== names[s.key]) {
        upserts.push({ kind, key: s.key, label: value, updated_at: new Date().toISOString() });
      }
    }
    if (!upserts.length && !resets.length) {
      setOpen(false);
      return;
    }
    setSaving(true);
    const { data: { user } } = await supabase.auth.getUser();
    const results = await Promise.all([
      upserts.length
        ? supabase.from('project_status_labels').upsert(upserts.map((u) => ({ ...u, updated_by: user?.id || null })), { onConflict: 'kind,key' })
        : { error: null },
      resets.length
        ? supabase.from('project_status_labels').delete().eq('kind', kind).in('key', resets)
        : { error: null },
    ]);
    setSaving(false);
    const failed = results.find((r) => r.error);
    if (failed) {
      console.error(failed.error);
      setError('Could not save the stage names. You may not have permission to change them.');
      return;
    }
    setOpen(false);
    router.refresh();
  }

  if (!open) {
    return (
      <button type="button" className="btn btn-ghost" onClick={start}>Rename stages</button>
    );
  }

  return (
    <form className="panel stage-names" onSubmit={save}>
      <h2>Rename Stages</h2>
      <p className="hint">
        Changes the names everywhere: the board columns, the status dropdowns and the project lists.
        Projects stay in the same stage. Clear a box to go back to the original name.
      </p>
      <div className="stage-names-grid">
        {stages.map((s) => (
          <label className="stage-names-row" key={s.key}>
            <span className={`board-col-dot tone-${s.tone}`} />
            <span className="stage-names-default">{s.label}</span>
            <input
              type="text"
              maxLength={40}
              value={draft[s.key] || ''}
              placeholder={s.label}
              onChange={(e) => setDraft((d) => ({ ...d, [s.key]: e.target.value }))}
              aria-label={`New name for ${s.label}`}
            />
          </label>
        ))}
      </div>
      {error && <p className="error-text">{error}</p>}
      <div className="stage-names-actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save Names'}</button>
        <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)} disabled={saving}>Cancel</button>
      </div>
    </form>
  );
}
