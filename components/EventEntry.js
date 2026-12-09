'use client';

import { useState } from 'react';
import { AddEventForm } from './AddEventForm';
import { EventImport } from './EventImport';

// The two ways a person puts events in themselves, next to the AI draft:
// one at a time, or a whole list a client has sent. Both are confirmed on
// entry, because a person (or the client) is the source rather than a guess.
export function EventEntry({ venues, todayIso }) {
  const [open, setOpen] = useState(null); // null | 'add' | 'import'

  const venueOptions = venues.map((v) => ({
    value: v.id,
    label: v.name,
    hint: [v.town, v.client_name].filter(Boolean).join(' · ') || undefined,
    keywords: [v.town, v.client_name].filter(Boolean).join(' '),
  }));

  function toggle(which) {
    setOpen((o) => (o === which ? null : which));
  }

  return (
    <div>
      <div className="actions-row" style={{ marginBottom: open ? 12 : 0, gap: 8 }}>
        <button className={`btn ${open === 'add' ? 'btn-primary' : 'btn-ghost'}`} type="button" onClick={() => toggle('add')}>
          Add an event
        </button>
        <button className={`btn ${open === 'import' ? 'btn-primary' : 'btn-ghost'}`} type="button" onClick={() => toggle('import')}>
          Import a client&apos;s list
        </button>
      </div>
      {open === 'add' && <AddEventForm venueOptions={venueOptions} />}
      {open === 'import' && <EventImport venues={venues} venueOptions={venueOptions} todayIso={todayIso} />}
    </div>
  );
}
