'use client';

import { useEffect, useRef, useState } from 'react';
import { installDays, formatInstallDays } from '../lib/installDays';
import { formatDate } from '../lib/formatDate';
import { buildMonthGrid, addMonths, startOfMonth, monthLabel, DAY_NAMES, todayIso } from '../lib/installCalendar';

// The install date control, used for a site's booking and for a project
// booked without sites (migration 054).
//
// One day: a plain date box, as before. Tick "Multi-day" and the box becomes a
// small calendar where each day the install runs is ticked. Days needn't be
// back to back: a Friday and the following Monday is a normal booking.
//
// `onSave(days)` gets every ticked day, sorted, and returns true once saved.
// An empty list means the booking is cleared.
export function InstallDaysField({ row, disabled, onSave, inputClassName, idPrefix }) {
  const saved = installDays(row);
  const [multiTicked, setMultiTicked] = useState(false);
  const multi = saved.length > 1 || multiTicked;
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState(() => new Set(saved));
  const [month, setMonth] = useState(() => startOfMonth(saved[0] || todayIso()));
  const wrapRef = useRef(null);

  // The single-day box keeps what's being typed locally. A date box fires a
  // change for every digit of the year (0002, 0020, 0202, 2026), so saving on
  // each one wrote nonsense dates and greyed the box out mid-typing. Now a
  // complete, sensible date saves after a short pause, or when the box loses
  // focus, and only if it differs from what's stored.
  const storedDate = row?.install_date || '';
  const [typed, setTyped] = useState(storedDate);
  const pendingRef = useRef(null);
  const timerRef = useRef(null);
  useEffect(() => { setTyped(storedDate); }, [storedDate]);
  useEffect(() => () => clearTimeout(timerRef.current), []);

  const sensible = (v) => v === '' || (/^\d{4}-\d{2}-\d{2}$/.test(v) && v >= '2000-01-01' && v <= '2100-12-31');

  // The timer fires after later renders, so it reads the latest props via refs.
  const latest = useRef({ onSave, storedDate });
  latest.current = { onSave, storedDate };

  function flushSave() {
    clearTimeout(timerRef.current);
    const v = pendingRef.current;
    pendingRef.current = null;
    if (v === null || !sensible(v) || v === latest.current.storedDate) return;
    latest.current.onSave(v ? [v] : []);
  }

  function scheduleSave(v) {
    pendingRef.current = v;
    clearTimeout(timerRef.current);
    if (sensible(v)) timerRef.current = setTimeout(flushSave, 800);
  }

  function openPicker() {
    setPicked(new Set(saved));
    setMonth(startOfMonth(saved[0] || todayIso()));
    setOpen(true);
  }

  // Escape or a click elsewhere closes without saving.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    const onDown = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  async function toggleMulti(checked) {
    if (checked) {
      setMultiTicked(true);
      openPicker();
      return;
    }
    // Back to one day: keep the first, drop the rest.
    setMultiTicked(false);
    setOpen(false);
    if (saved.length > 1) await onSave([saved[0]]);
  }

  function toggleDay(iso) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(iso)) next.delete(iso);
      else next.add(iso);
      return next;
    });
  }

  async function savePicked() {
    const ok = await onSave([...picked].sort());
    if (ok !== false) {
      setOpen(false);
      // One day ticked is just a single-day install again.
      if (picked.size <= 1) setMultiTicked(false);
    }
  }

  const grid = buildMonthGrid(month);
  const today = todayIso();
  const checkId = `${idPrefix || 'install'}-multi`;

  return (
    <div className="install-days" ref={wrapRef}>
      <div className="install-days-row">
        {multi ? (
          <button
            type="button"
            className={`install-days-summary ${inputClassName || ''}`}
            disabled={disabled}
            onClick={() => (open ? setOpen(false) : openPicker())}
            aria-expanded={open}
          >
            {saved.length ? formatInstallDays(row) : 'Pick the days…'}
          </button>
        ) : (
          <input
            className={inputClassName}
            type="date"
            min="2000-01-01"
            max="2100-12-31"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              scheduleSave(e.target.value);
            }}
            onBlur={() => flushSave()}
          />
        )}
        <label className="install-days-check" htmlFor={checkId}>
          <input
            id={checkId}
            type="checkbox"
            checked={multi}
            disabled={disabled}
            onChange={(e) => toggleMulti(e.target.checked)}
          />
          Multi-day
        </label>
      </div>

      {open && (
        <div className="install-days-pop" role="dialog" aria-label="Install days">
          <div className="install-days-nav">
            <button type="button" onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous month">&larr;</button>
            <span>{monthLabel(grid.monthStart)}</span>
            <button type="button" onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month">&rarr;</button>
          </div>
          <div className="install-days-grid">
            {DAY_NAMES.map((d) => <span className="install-days-dow" key={d}>{d.slice(0, 2)}</span>)}
            {grid.weeks.flat().map((cell) => {
              const on = picked.has(cell.iso);
              return (
                <button
                  type="button"
                  key={cell.iso}
                  className={`install-days-day${on ? ' on' : ''}${cell.inMonth ? '' : ' outside'}${cell.iso === today ? ' today' : ''}`}
                  aria-pressed={on}
                  onClick={() => toggleDay(cell.iso)}
                >
                  {Number(cell.iso.slice(8, 10))}
                </button>
              );
            })}
          </div>
          {/* Every ticked day, whichever month it's in. Without this, a day
              ticked in another month (often the original single date) counts
              but can't be seen. */}
          {picked.size > 0 && (
            <div className="install-days-chips">
              {[...picked].sort().map((iso) => (
                <button type="button" key={iso} className="install-days-chip" onClick={() => toggleDay(iso)} title="Remove this day">
                  {formatDate(iso)} <span aria-hidden="true">×</span>
                  <span className="visually-hidden">Remove</span>
                </button>
              ))}
            </div>
          )}
          <div className="install-days-foot">
            <span>
              {picked.size === 0 ? 'No days ticked' : `${picked.size} day${picked.size === 1 ? '' : 's'} ticked`}
            </span>
            <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
            <button type="button" className="btn btn-primary" disabled={disabled} onClick={savePicked}>Save days</button>
          </div>
          <p className="install-days-hint">Tick every day the install runs. The start and finish times apply to each day.</p>
        </div>
      )}
    </div>
  );
}
