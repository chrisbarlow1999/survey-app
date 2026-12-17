'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../lib/supabaseClient';
import { logAdminAction } from '../lib/logAdminAction';
import { formatDateTime } from '../lib/formatDate';

// The share-and-switch view of the client request forms. Admin → Clients is
// where a client's details get edited; this is where you come to find a link to
// send someone, see which forms are open, and check whether anything has
// actually come through them.
//
// kind 'content' (migration 068) lists the content request links instead:
// /request/<slug>/content, switched by content_intake_enabled. Same slug.
const KINDS = {
  projects: { suffix: '', field: 'intake_enabled', rpc: 'set_client_intake', migration: '060', noun: 'request form', raises: 'raise a project', on: 'enable_client_intake', off: 'disable_client_intake' },
  content: { suffix: '/content', field: 'content_intake_enabled', rpc: 'set_client_content_intake', migration: '068', noun: 'content request form', raises: 'request content', on: 'enable_client_content_intake', off: 'disable_client_content_intake' },
};

export function RequestLinkList({ rows, isSuperAdmin = false, kind = 'projects' }) {
  const k = KINDS[kind] || KINDS.projects;
  const supabase = createClient();
  const router = useRouter();
  const [copiedId, setCopiedId] = useState(null);
  const [busyId, setBusyId] = useState(null);

  // Read after mount, not during render. `typeof window` branching inside
  // render makes the server emit "/request/x" and the client "https://…
  // /request/x", which React reports as a hydration mismatch and then throws
  // the whole subtree away to re-render it. Starting empty means the first
  // client render matches the server, and the effect fills the origin in.
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(window.location.origin), []);

  function requestUrl(slug) {
    return `${origin}/request/${slug}${k.suffix}`;
  }

  async function copyLink(row) {
    try {
      await navigator.clipboard.writeText(requestUrl(row.slug));
      setCopiedId(row.id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Clipboard access can be blocked; the URL is on screen to copy by hand.
    }
  }

  async function toggle(row) {
    const turningOn = !row[k.field];
    if (turningOn && !confirm(`Open the ${k.noun} for ${row.name}? Anyone with the link will be able to ${k.raises} without an account.`)) return;

    setBusyId(row.id);
    // Through set_client_intake() (migration 060), which lets staff flip this
    // one switch for their own clients without being able to edit the client.
    const { error } = await supabase.rpc(k.rpc, { p_client: row.id, p_enabled: turningOn });
    setBusyId(null);
    if (error) {
      console.error(error);
      alert(`Could not change that ${k.noun}. If this keeps happening, migration ${k.migration} may not have been run.`);
      return;
    }
    logAdminAction(supabase, turningOn ? k.on : k.off, row.name);
    router.refresh();
  }

  if (rows.length === 0) {
    return (
      <div className="empty-state">
        {isSuperAdmin
          ? 'No clients yet — add one under Admin → Clients.'
          : 'You haven’t been given access to any clients yet — ask a super admin.'}
      </div>
    );
  }

  return (
    <div className="client-list">
      {rows.map((row) => (
        <div className="client-row" key={row.id}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <span className="client-row-name">{row.name}</span>
            <span className={`client-badge ${row[k.field] ? 'intake-badge' : 'archived-badge'}`} style={{ marginLeft: 8 }}>
              {row[k.field] ? 'Live' : 'Off'}
            </span>
            {row.slug ? (
              <div className={`intake-link${row[k.field] ? '' : ' off'}`} style={{ marginTop: 4 }}>
                {requestUrl(row.slug)}
              </div>
            ) : (
              <div className="intake-link off" style={{ marginTop: 4 }}>
                {isSuperAdmin ? 'No link yet — set one under Admin → Clients.' : 'No link yet — a super admin can set one up.'}
              </div>
            )}
            <div className="client-row-email" style={{ marginTop: 4 }}>
              {row.requestCount === 0
                ? 'No requests received'
                : `${row.requestCount} request${row.requestCount === 1 ? '' : 's'} received · last ${formatDateTime(row.lastRequestAt)}`}
            </div>
          </div>
          {row.slug && (
            <button className="btn btn-ghost" type="button" onClick={() => copyLink(row)}>
              {copiedId === row.id ? 'Copied' : 'Copy Link'}
            </button>
          )}
          {row.slug && (
            <a className="btn btn-ghost" href={`/request/${row.slug}${k.suffix}`} target="_blank" rel="noreferrer">Preview</a>
          )}
          {row.slug && (
            <button
              className="btn btn-ghost"
              type="button"
              onClick={() => toggle(row)}
              disabled={busyId === row.id}
              style={row[k.field] ? { borderColor: 'var(--warn)', color: 'var(--warn)' } : undefined}
            >
              {busyId === row.id ? '…' : row[k.field] ? 'Turn Off' : 'Turn On'}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
