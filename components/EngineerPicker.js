'use client';

import { useEffect, useRef, useState } from 'react';
import { engineerNames } from '../lib/engineers';

// Choose which of our engineers are going. Usually two go together, so it's a
// tick list rather than a single choice: one job, several engineers, and it
// shows on each of their rows in the schedule.
//
// Closed, it's a button naming who's ticked; open, a short list of names.
// Changes are kept in the list until Done, then onChange(ids) is called once,
// so ticking two people writes one change rather than two.
export function EngineerPicker({ value = [], engineers, onChange, disabled, label = 'Engineers' }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState(value);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Offer active engineers, plus anyone already on the job who has since been
  // deactivated, so opening an old job never silently drops them.
  const offered = engineers.filter((e) => e.active || value.includes(e.id));
  if (offered.length === 0) return null;

  const summary = engineerNames(value, engineers);

  function toggle(id) {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  }

  function done() {
    setOpen(false);
    const same = picked.length === value.length && picked.every((id) => value.includes(id));
    if (!same) onChange(picked);
  }

  return (
    <div className="engineer-picker" ref={wrapRef}>
      <button
        type="button"
        className={`engineer-picker-button${summary ? ' has-value' : ''}`}
        disabled={disabled}
        onClick={() => { setPicked(value); setOpen((o) => !o); }}
        aria-expanded={open}
        title={label}
      >
        {summary || 'Pick engineers…'}
      </button>
      {open && (
        <div className="engineer-picker-pop" role="dialog" aria-label={label}>
          {offered.map((e) => (
            <label key={e.id} className="engineer-picker-row">
              <input type="checkbox" checked={picked.includes(e.id)} onChange={() => toggle(e.id)} />
              {e.name}{e.active ? '' : ' (inactive)'}
            </label>
          ))}
          <div className="engineer-picker-foot">
            <button type="button" className="btn btn-ghost" onClick={() => setPicked([])}>Clear</button>
            <button type="button" className="btn btn-primary" onClick={done}>Done</button>
          </div>
        </div>
      )}
    </div>
  );
}
