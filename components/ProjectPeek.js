'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// A project opened in a pop-up over the board, so checking several in a row
// doesn't mean leaving the board each time.
//
// It shows the real project page in a frame, so everything on it works as
// usual (editing, tasks, sites, notes). Inside a frame the page drops the
// sidebar and back link (see the "embedded" script in app/layout.js). Closing
// calls onClose, which refreshes the board so any change shows on the cards.
//
//   items   [{ id, title, href }] in board order, for Previous / Next
//   index   which one is open
export function ProjectPeek({ items, index, onIndex, onClose }) {
  const item = items[index];
  const [loading, setLoading] = useState(true);
  const closeRef = useRef(null);

  useEffect(() => { setLoading(true); }, [item?.href]);

  // Escape closes; arrow keys step through, unless you're typing in a field.
  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') onClose();
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
      if (typing) return;
      if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
      if (e.key === 'ArrowRight' && index < items.length - 1) onIndex(index + 1);
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [index, items.length, onClose, onIndex]);

  // The page behind shouldn't scroll while the pop-up is open.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => { document.body.style.overflow = prev; };
  }, []);

  if (!item) return null;

  // Drawn straight into <body> rather than inside the board. The page sits in
  // its own layer (.shell in globals.css), and anything inside it, however
  // high its z-index, stays under the seasonal decorations above that layer,
  // like the sidebar lights. From <body>, the pop-up covers them; only the
  // falling snow stays on top, deliberately.
  return createPortal(
    <div className="peek-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="peek" role="dialog" aria-modal="true" aria-label={item.title}>
        <div className="peek-head">
          <div className="peek-nav">
            <button type="button" className="btn btn-ghost" onClick={() => onIndex(index - 1)} disabled={index === 0} title="Previous project (←)">
              &larr;
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => onIndex(index + 1)} disabled={index === items.length - 1} title="Next project (→)">
              &rarr;
            </button>
            <span className="peek-count">{index + 1} of {items.length}</span>
          </div>
          <div className="peek-title">{item.title}</div>
          <div className="peek-actions">
            <a className="btn btn-ghost" href={item.href}>Open full page</a>
            <button type="button" className="btn btn-primary" onClick={onClose} ref={closeRef}>Close</button>
          </div>
        </div>
        <div className="peek-body">
          {loading && <div className="peek-loading">Loading…</div>}
          <iframe
            key={item.href}
            src={item.href}
            title={item.title}
            onLoad={(e) => {
              setLoading(false);
              // Escape pressed inside the project closes the pop-up too. Same
              // site, so the frame's window can be listened to directly.
              try {
                e.currentTarget.contentWindow.addEventListener('keydown', (ev) => {
                  if (ev.key === 'Escape') onClose();
                });
              } catch { /* not reachable: Close button still works */ }
            }}
          />
        </div>
      </div>
    </div>,
    document.body
  );
}
