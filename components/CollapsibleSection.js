'use client';

import { useEffect, useState } from 'react';

// Minimise any section of the project page (or a box on the Home page, with
// ids prefixed "home-") down to its heading, to focus on one thing at a time. Wraps an existing panel without changing it: when
// folded, everything in the panel except its heading is hidden (see
// .collapsible-section in globals.css).
//
// What's folded is remembered on this browser and applies to every project,
// so someone who only ever works in Tasks keeps the rest folded away.
const STORAGE_KEY = 'project-folded-sections';
const EVENT = 'project-sections-change';

function readFolded() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch { return []; }
}

function writeFolded(list) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); } catch { /* this visit only */ }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: list }));
}

export function CollapsibleSection({ id, label, children }) {
  const [folded, setFolded] = useState(false);

  useEffect(() => {
    setFolded(readFolded().includes(id));
    const onChange = (e) => setFolded((e.detail || []).includes(id));
    window.addEventListener(EVENT, onChange);
    return () => window.removeEventListener(EVENT, onChange);
  }, [id]);

  function toggle() {
    const list = readFolded().filter((k) => k !== id);
    writeFolded(folded ? list : [...list, id]);
  }

  return (
    <div className={`collapsible-section${folded ? ' folded' : ''}`}>
      <button
        type="button"
        className="collapsible-section-toggle no-print"
        onClick={toggle}
        aria-expanded={!folded}
        title={folded ? `Expand ${label}` : `Minimise ${label}`}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d={folded ? 'M4 6l4 4 4-4' : 'M4 10l4-4 4 4'} /></svg>
        <span>{folded ? 'Expand' : 'Minimise'}</span>
      </button>
      {children}
    </div>
  );
}

// "Collapse all / Expand all" for the page. `ids` are the sections on it.
export function SectionControls({ ids }) {
  return (
    <div className="section-controls no-print">
      <button type="button" className="btn btn-ghost" onClick={() => writeFolded([...new Set([...readFolded(), ...ids])])}>Collapse all</button>
      <button type="button" className="btn btn-ghost" onClick={() => writeFolded(readFolded().filter((k) => !ids.includes(k)))}>Expand all</button>
    </div>
  );
}
