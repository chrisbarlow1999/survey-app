'use client';

import { useEffect, useRef, useState } from 'react';

// A date box that saves itself, without saving half-typed dates.
//
// A date input fires a change for every digit of the year (0002, 0020, 0202,
// 2026), so saving on change writes nonsense and logs it. This keeps what's
// typed locally and calls onSave once the date is complete and sensible, after
// a short pause or when the box loses focus, and only if it's actually
// different from `value`. Clearing the box saves null.
const sensible = (v) => v === '' || (/^\d{4}-\d{2}-\d{2}$/.test(v) && v >= '2000-01-01' && v <= '2100-12-31');

export function DateSaveInput({ value, onSave, className, id, title, disabled, ariaLabel }) {
  const stored = value || '';
  const [typed, setTyped] = useState(stored);
  const pendingRef = useRef(null);
  const timerRef = useRef(null);
  const latest = useRef({ onSave, stored });
  latest.current = { onSave, stored };

  useEffect(() => { setTyped(stored); }, [stored]);
  useEffect(() => () => clearTimeout(timerRef.current), []);

  function flush() {
    clearTimeout(timerRef.current);
    const v = pendingRef.current;
    pendingRef.current = null;
    if (v === null || !sensible(v) || v === latest.current.stored) return;
    latest.current.onSave(v || null);
  }

  return (
    <input
      id={id}
      className={className}
      type="date"
      min="2000-01-01"
      max="2100-12-31"
      value={typed}
      title={title}
      aria-label={ariaLabel}
      disabled={disabled}
      onChange={(e) => {
        const v = e.target.value;
        setTyped(v);
        pendingRef.current = v;
        clearTimeout(timerRef.current);
        if (sensible(v)) timerRef.current = setTimeout(flush, 800);
      }}
      onBlur={flush}
    />
  );
}
