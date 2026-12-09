'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../lib/supabaseClient';

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS_IN = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

// Day and month pickers for a birthday. No year, on purpose.
export function BirthdayPicker({ month, day, onChange, disabled }) {
  const maxDay = month ? DAYS_IN[month - 1] : 31;
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <select
        aria-label="Birthday day"
        value={day || ''}
        disabled={disabled}
        onChange={(e) => onChange({ month, day: Number(e.target.value) || null })}
        style={{ width: 'auto', minWidth: 80 }}
      >
        <option value="">Day</option>
        {Array.from({ length: maxDay }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}</option>)}
      </select>
      <select
        aria-label="Birthday month"
        value={month || ''}
        disabled={disabled}
        onChange={(e) => {
          const m = Number(e.target.value) || null;
          // 31 March → April has no 31st: keep the day only if it still exists.
          onChange({ month: m, day: m && day && day > DAYS_IN[m - 1] ? null : day });
        }}
        style={{ width: 'auto', minWidth: 140 }}
      >
        <option value="">Month</option>
        {MONTHS.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}
      </select>
    </div>
  );
}

export function birthdayLabel(month, day) {
  return month && day ? `${day} ${MONTHS[month - 1]}` : '';
}

// The signed-in person's own birthday. Saved through set_my_birthday()
// (migration 059), which can change nothing else on the profile.
export function BirthdayForm({ initialMonth, initialDay }) {
  const router = useRouter();
  const [value, setValue] = useState({ month: initialMonth || null, day: initialDay || null });
  const [saved, setSaved] = useState({ month: initialMonth || null, day: initialDay || null });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const complete = value.month && value.day;
  const changed = value.month !== saved.month || value.day !== saved.day;

  async function save(next) {
    setBusy(true);
    setError('');
    setMessage('');
    const supabase = createClient();
    const { error: err } = await supabase.rpc('set_my_birthday', {
      p_month: next.month || null,
      p_day: next.day || null,
    });
    setBusy(false);
    if (err) {
      setError(/set_my_birthday/.test(err.message)
        ? 'Birthdays aren’t switched on yet: migration 059 needs running in Supabase.'
        : `Couldn’t save: ${err.message}`);
      return;
    }
    setSaved(next);
    setValue(next);
    setMessage(next.month ? `Saved. Your birthday is ${birthdayLabel(next.month, next.day)}.` : 'Removed.');
    router.refresh();
  }

  return (
    <div>
      <BirthdayPicker month={value.month} day={value.day} disabled={busy} onChange={(v) => { setValue(v); setMessage(''); }} />
      <div className="actions-row" style={{ justifyContent: 'flex-start', marginTop: 10 }}>
        <button type="button" className="btn btn-primary" disabled={busy || !complete || !changed} onClick={() => save(value)}>
          {busy ? 'Saving…' : 'Save birthday'}
        </button>
        {saved.month && (
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => save({ month: null, day: null })}>
            Remove
          </button>
        )}
      </div>
      {message && <p className="hint" style={{ marginTop: 8 }}>{message}</p>}
      {error && <p className="error-text" style={{ marginTop: 8 }}>{error}</p>}
    </div>
  );
}
