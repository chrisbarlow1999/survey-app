'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../lib/supabaseClient';
import { SearchSelect } from './SearchSelect';
import { EVENT_TYPES, cleanEventType } from '../lib/events';

// One event typed in by hand: a date a client mentioned on the phone, a
// fixture the AI missed. A person entered it, so it's confirmed straight away
// and shows on the office screen.
export function AddEventForm({ venueOptions, onDone }) {
  const supabase = createClient();
  const router = useRouter();
  const empty = { venue_id: '', date: '', end_date: '', title: '', type: '', time: '' };
  const [form, setForm] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function setField(k, v) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  async function save(e) {
    e.preventDefault();
    setError('');
    setMessage('');
    const title = form.title.replace(/\s+/g, ' ').trim();
    if (!form.venue_id || !form.date || !title) {
      setError('An event needs a venue, a date and a name.');
      return;
    }
    if (form.end_date && form.end_date < form.date) {
      setError('The end date is before the start date.');
      return;
    }

    setBusy(true);
    const { data: { user } } = await supabase.auth.getUser();
    const now = new Date().toISOString();
    const { error: insErr } = await supabase.from('venue_events').insert({
      venue_id: form.venue_id,
      event_date: form.date,
      end_date: form.end_date && form.end_date !== form.date ? form.end_date : null,
      title: title.slice(0, 200),
      event_type: cleanEventType(form.type),
      notes: form.time ? `Starts ${form.time}` : null,
      status: 'confirmed',
      source: 'manual',
      created_by: user?.id || null,
      decided_by: user?.id || null,
      decided_at: now,
    });

    if (insErr && insErr.code === '23505') {
      // Same venue, day and name already exists. If it's only an AI draft,
      // a person has now vouched for it, so confirm that one instead.
      const { data: existing } = await supabase
        .from('venue_events')
        .select('id, title, status')
        .eq('venue_id', form.venue_id)
        .eq('event_date', form.date);
      const match = (existing || []).find((x) => x.title.trim().toLowerCase() === title.toLowerCase());
      if (match && match.status !== 'confirmed') {
        const { error: updErr } = await supabase
          .from('venue_events')
          .update({ status: 'confirmed', decided_by: user?.id || null, decided_at: now })
          .eq('id', match.id);
        setBusy(false);
        if (updErr) {
          setError('That event was already there as a draft, but it could not be confirmed.');
          return;
        }
        setMessage('That event was already there as a draft, so it has been confirmed.');
        setForm({ ...empty, venue_id: form.venue_id });
        router.refresh();
        return;
      }
      setBusy(false);
      setError('That event is already on the list.');
      return;
    }

    setBusy(false);
    if (insErr) {
      console.error(insErr);
      setError('Could not add that event.');
      return;
    }
    setMessage(`Added "${title}".`);
    // Keep the venue: events are usually added a few at a time for one place.
    setForm({ ...empty, venue_id: form.venue_id });
    router.refresh();
    if (onDone) onDone();
  }

  if (!venueOptions.length) {
    return (
      <p className="hint">
        Add the venue to the <a href="/events/venues">watch list</a> first, then add its events here.
      </p>
    );
  }

  return (
    <form onSubmit={save}>
      <div className="field-row">
        <div className="field" style={{ flex: 2, minWidth: 240 }}>
          <label className="req">Venue</label>
          <SearchSelect ariaLabel="Venue" value={form.venue_id} onChange={(v) => setField('venue_id', v)} emptyLabel="Choose…" options={venueOptions} placeholder="Type the venue's name…" />
        </div>
        <div className="field">
          <label className="req">Date</label>
          <input type="date" value={form.date} onChange={(e) => setField('date', e.target.value)} />
        </div>
        <div className="field">
          <label>End date</label>
          <input type="date" value={form.end_date} min={form.date || undefined} onChange={(e) => setField('end_date', e.target.value)} />
        </div>
        <div className="field">
          <label>Time</label>
          <input type="time" value={form.time} onChange={(e) => setField('time', e.target.value)} />
        </div>
      </div>
      <div className="field-row">
        <div className="field" style={{ flex: 3, minWidth: 260 }}>
          <label className="req">Event</label>
          <input type="text" value={form.title} maxLength={200} onChange={(e) => setField('title', e.target.value)} placeholder="e.g. England v Wales" />
        </div>
        <div className="field">
          <label>Type</label>
          <input type="text" list="event-type-options" value={form.type} maxLength={80} onChange={(e) => setField('type', e.target.value)} placeholder="e.g. Rugby" />
          <datalist id="event-type-options">
            {EVENT_TYPES.map((t) => <option key={t} value={t} />)}
          </datalist>
        </div>
      </div>
      <div className="actions-row" style={{ marginBottom: 0, alignItems: 'center', gap: 12 }}>
        <button className="btn btn-primary" type="submit" disabled={busy}>
          {busy ? 'Adding…' : 'Add event'}
        </button>
        {message && <span className="hint" style={{ margin: 0 }}>{message}</span>}
      </div>
      {error && <p className="error-text">{error}</p>}
    </form>
  );
}
