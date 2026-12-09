'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';

// Asks the model to go and look, then drops what it finds in as drafts.
//
// Deliberately not automatic and not on a schedule: each run costs money and
// searches the web, so it happens when someone asks for it, and only after a
// pop-up that says so and says when it was last done. The cost grows with the
// number of venues, so the pop-up offers "only new venues" (never searched
// before) whenever there are some.
//
// The result is a count, never a claim that the list is now complete — the
// model is told to return nothing for a venue it couldn't verify, so a quiet
// week and a failed search look the same from here and both need a human eye.

const RECENT_DAYS = 7;

function ago(iso) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return mins <= 1 ? 'just now' : `${mins} minutes ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  const weeks = Math.round(days / 7);
  if (days < 60) return `${weeks} weeks ago`;
  return `on ${new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

export function SuggestEventsButton({ from, to, venueCount, newVenues = null, lastRun = null }) {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [asking, setAsking] = useState(false);
  const [scope, setScope] = useState('all');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => { setMounted(true); }, []);

  const newCount = Array.isArray(newVenues) ? newVenues.length : null;
  const recent = lastRun && (Date.now() - new Date(lastRun.at).getTime()) < RECENT_DAYS * 86400000;

  function open() {
    setError('');
    // Cheapest sensible choice first: only the venues never searched, if any.
    setScope(newCount ? 'new' : 'all');
    setAsking(true);
  }

  useEffect(() => {
    if (!asking) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setAsking(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [asking]);

  async function run() {
    setAsking(false);
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const res = await fetch('/api/events/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to, scope }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error || 'The draft run failed.');
        return;
      }
      setResult(body);
      router.refresh();
    } catch (err) {
      console.error(err);
      setError('Could not reach the server.');
    } finally {
      setBusy(false);
    }
  }

  const searching = scope === 'new' ? newCount : venueCount;

  const dialog = asking && mounted && createPortal(
    <div className="peek-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setAsking(false); }}>
      <div className="job-modal" style={{ width: 'min(560px, 100%)' }} role="dialog" aria-modal="true" aria-label="Draft events with AI">
        <div className="job-modal-head">
          <h2>Draft events with AI?</h2>
          <button type="button" className="btn btn-ghost" onClick={() => setAsking(false)}>Close</button>
        </div>
        <div className="job-modal-body">
          <p className="ai-cost-warning">
            <strong>Each run costs money.</strong> It&apos;s paid from the Anthropic account, and the more
            venues it searches, the more it costs. Only run it when you need fresh events.
          </p>

          {lastRun ? (
            <p className={recent ? 'ai-recent-warning' : 'hint'}>
              {recent && <strong>This was used {ago(lastRun.at)}. Are you sure? </strong>}
              {recent ? 'That run' : `Last run ${ago(lastRun.at)}`}
              {lastRun.by ? ` (by ${lastRun.by})` : ''}
              {lastRun.ok
                ? ` searched ${plural(lastRun.venues, 'venue')} and added ${plural(lastRun.added, 'draft')}.`
                : ' failed.'}
              {recent && lastRun.ok ? ' Fixture lists rarely change that quickly, and those drafts are already on this page.' : ''}
            </p>
          ) : (
            <p className="hint">It hasn&apos;t been run before.</p>
          )}

          <fieldset className="ai-scope">
            <legend>Which venues should it search?</legend>
            {newCount !== null && (
              <label className={newCount ? '' : 'disabled'}>
                <input
                  type="radio"
                  name="ai-scope"
                  value="new"
                  checked={scope === 'new'}
                  disabled={!newCount}
                  onChange={() => setScope('new')}
                />
                <span>
                  <strong>Only new venues ({newCount})</strong>
                  <span className="hint">
                    {newCount
                      ? `Never searched before: ${newVenues.slice(0, 6).join(', ')}${newCount > 6 ? ` and ${newCount - 6} more` : ''}. Cheapest option.`
                      : 'None: every watched venue has been searched already.'}
                  </span>
                </span>
              </label>
            )}
            <label>
              <input type="radio" name="ai-scope" value="all" checked={scope === 'all'} onChange={() => setScope('all')} />
              <span>
                <strong>All watched venues ({venueCount})</strong>
                <span className="hint">A full refresh. Events you already have are not added twice.</span>
              </span>
            </label>
          </fieldset>
        </div>
        <div className="job-modal-foot">
          <button type="button" className="btn btn-primary" onClick={run} disabled={!searching}>
            Yes, search {plural(searching || 0, 'venue')}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setAsking(false)}>Cancel</button>
        </div>
      </div>
    </div>,
    document.body
  );

  return (
    <div className="suggest-bar">
      <div>
        <button className="btn btn-primary" type="button" disabled={busy || venueCount === 0} onClick={open}>
          {busy ? 'Searching…' : 'Draft events with AI'}
        </button>
        <span className="hint" style={{ marginLeft: 10 }}>
          {venueCount === 0
            ? 'Add some venues to the watch list first.'
            : `Searches the web for what's on at your watched venues. Everything it finds arrives as a draft for you to check. Costs money each time.`}
          {lastRun && venueCount > 0 ? ` Last run ${ago(lastRun.at)}.` : ''}
          {newCount ? ` ${plural(newCount, 'venue')} not searched yet.` : ''}
        </span>
      </div>

      {busy && (
        <p className="hint">This takes a minute or two. It searches each venue in turn.</p>
      )}

      {result && (
        <p className="hint">
          Found {result.returned} across {plural(result.venues, 'venue')};
          added {plural(result.inserted, 'draft')}
          {result.skipped > 0 ? `, skipped ${result.skipped} already known or outside the range` : ''}.
          {result.inserted > 0 ? ' Check each one before acting on it.' : ''}
        </p>
      )}

      {error && <p className="error-text">{error}</p>}
      {dialog}
    </div>
  );
}
