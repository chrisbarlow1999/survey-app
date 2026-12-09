'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../lib/supabaseClient';
import { SearchSelect } from './SearchSelect';
import {
  IMPORT_FIELDS, findHeaderRow, guessColumns, matchVenue, normaliseVenue, readRows, eventKey,
} from '../lib/eventImport';
import { cleanEventType } from '../lib/events';

// Imports a list of events a client has sent (Excel or CSV).
//
// The client's own dates are trusted more than the AI's, so imported events
// are saved as confirmed and go straight onto the office screen. That's why
// nothing is saved until the preview has been seen: every row shows how it
// was read, and rows that can't be read are listed with the reason.
//
// Columns are guessed from the headings and can be changed; venue names are
// matched to the watch list, and any that don't match are listed so each can
// be pointed at the right venue or left out.

const PREVIEW_LIMIT = 150;
const CHUNK = 200;

function columnLetter(i) {
  let s = '';
  let n = i + 1;
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

function shortDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function EventImport({ venues, venueOptions, todayIso }) {
  const supabase = createClient();
  const router = useRouter();

  const [loaded, setLoaded] = useState(null); // { filename, sheets }
  const [sheetIdx, setSheetIdx] = useState(0);
  const [headerRow, setHeaderRow] = useState(0);
  const [columns, setColumns] = useState({});
  const [venueMode, setVenueMode] = useState('column'); // 'column' | 'single'
  const [singleVenue, setSingleVenue] = useState('');
  const [overrides, setOverrides] = useState({}); // normalised venue text → venue id ('' = leave out)
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const sheet = loaded?.sheets[sheetIdx] || null;
  const rows = sheet?.rows || [];
  const headers = rows[headerRow] || [];

  function setUp(sheets, idx) {
    const grid = sheets[idx]?.rows || [];
    const h = findHeaderRow(grid, todayIso);
    const cols = guessColumns(grid[h] || []);
    setSheetIdx(idx);
    setHeaderRow(h);
    setColumns(cols);
    setVenueMode(cols.venue >= 0 ? 'column' : 'single');
    setOverrides({});
  }

  async function chooseFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setResult(null);
    setLoaded(null);
    setBusy('reading');
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/events/read-sheet', { method: 'POST', body: form });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error || 'Could not read that file.');
        return;
      }
      setLoaded(body);
      setUp(body.sheets, 0);
    } catch (err) {
      console.error(err);
      setError('Could not reach the server.');
    } finally {
      setBusy('');
    }
  }

  function changeHeaderRow(h) {
    setHeaderRow(h);
    const cols = guessColumns(rows[h] || []);
    setColumns(cols);
    setVenueMode(cols.venue >= 0 ? 'column' : 'single');
  }

  // Venue names in the file that don't match one watched venue on their own.
  const unmatched = useMemo(() => {
    if (venueMode !== 'column' || columns.venue == null || columns.venue < 0) return [];
    const seen = new Map();
    for (let i = headerRow + 1; i < rows.length; i += 1) {
      const text = String(rows[i]?.[columns.venue] ?? '').trim();
      const key = normaliseVenue(text);
      if (!key || seen.has(key)) continue;
      if (!matchVenue(text, venues)) seen.set(key, text);
    }
    return [...seen.entries()].map(([key, text]) => ({ key, text }));
  }, [rows, headerRow, columns.venue, venueMode, venues]);

  const parsed = useMemo(() => {
    if (!sheet) return [];
    const venueFor = (text) => {
      const key = normaliseVenue(text);
      if (key in overrides) return overrides[key];
      return matchVenue(text, venues)?.id || '';
    };
    return readRows({
      rows,
      headerRow,
      columns: venueMode === 'single' ? { ...columns, venue: -1 } : columns,
      venueFor,
      singleVenueId: singleVenue,
      todayIso,
    });
  }, [sheet, rows, headerRow, columns, venueMode, singleVenue, overrides, venues, todayIso]);

  const venueName = useMemo(() => new Map(venues.map((v) => [v.id, v.name])), [venues]);
  const ready = parsed.filter((r) => !r.problem);
  const problems = parsed.length - ready.length;
  const missingRequired = columns.date == null || columns.date < 0 || columns.title == null || columns.title < 0;

  async function runImport() {
    setError('');
    setResult(null);
    if (!ready.length) return;
    setBusy('saving');

    const { data: { user } } = await supabase.auth.getUser();
    const now = new Date().toISOString();
    const source = loaded.sheets.length > 1
      ? `Imported from ${loaded.filename} (${sheet.name})`
      : `Imported from ${loaded.filename}`;

    // The same event twice in one file counts once.
    const inFile = new Map();
    for (const r of ready) {
      const key = eventKey(r.venueId, r.start, r.title);
      if (!inFile.has(key)) inFile.set(key, r);
    }
    const unique = [...inFile.values()];

    // What's already saved for these venues and dates, so nothing is added
    // twice and AI drafts of the same event get confirmed instead.
    const venueIds = [...new Set(unique.map((r) => r.venueId))];
    const dates = unique.map((r) => r.start).sort();
    const { data: existing, error: readErr } = await supabase
      .from('venue_events')
      .select('id, venue_id, event_date, title, status')
      .in('venue_id', venueIds)
      .gte('event_date', dates[0])
      .lte('event_date', dates[dates.length - 1]);
    if (readErr) {
      console.error(readErr);
      setBusy('');
      setError('Could not check for events already on the list, so nothing was imported.');
      return;
    }
    const known = new Map((existing || []).map((x) => [eventKey(x.venue_id, x.event_date, x.title), x]));

    const toInsert = [];
    const toConfirm = [];
    let already = 0;
    for (const r of unique) {
      const match = known.get(eventKey(r.venueId, r.start, r.title));
      if (!match) {
        toInsert.push({
          venue_id: r.venueId,
          event_date: r.start,
          end_date: r.end || null,
          title: r.title,
          event_type: cleanEventType(r.type),
          notes: r.time ? `Starts ${r.time}` : null,
          status: 'confirmed',
          source: 'manual',
          source_note: source.slice(0, 500),
          created_by: user?.id || null,
          decided_by: user?.id || null,
          decided_at: now,
        });
      } else if (match.status === 'confirmed') {
        already += 1;
      } else {
        toConfirm.push(match.id);
      }
    }

    let added = 0;
    let failed = 0;
    for (let i = 0; i < toInsert.length; i += CHUNK) {
      const chunk = toInsert.slice(i, i + CHUNK);
      const { data, error: insErr } = await supabase.from('venue_events').insert(chunk).select('id');
      if (!insErr) {
        added += (data || []).length;
        continue;
      }
      // One clash (someone added the same event a moment ago) fails the whole
      // chunk, so fall back to one at a time for this chunk only.
      if (insErr.code !== '23505') console.error(insErr);
      for (const row of chunk) {
        const { error: oneErr } = await supabase.from('venue_events').insert(row);
        if (!oneErr) added += 1;
        else if (oneErr.code === '23505') already += 1;
        else failed += 1;
      }
    }

    let confirmed = 0;
    if (toConfirm.length) {
      const { data, error: updErr } = await supabase
        .from('venue_events')
        .update({ status: 'confirmed', decided_by: user?.id || null, decided_at: now })
        .in('id', toConfirm)
        .select('id');
      if (updErr) {
        console.error(updErr);
        failed += toConfirm.length;
      } else {
        confirmed = (data || []).length;
      }
    }

    setBusy('');
    setResult({ added, confirmed, already, failed, duplicatesInFile: ready.length - unique.length, skipped: problems });
    setLoaded(null);
    router.refresh();
  }

  return (
    <div>
      <p className="hint">
        Import a client&apos;s list of events from Excel (.xlsx) or CSV. Each row needs a date and an
        event name; a venue column is matched to the watch list. You&apos;ll see a preview first.
        Imported events are confirmed straight away, so they appear on the office screen.
      </p>

      <div className="actions-row" style={{ alignItems: 'center', gap: 12 }}>
        <label className="btn btn-primary" style={{ cursor: busy ? 'default' : 'pointer' }}>
          {busy === 'reading' ? 'Reading…' : loaded ? 'Choose a different file' : 'Choose a file'}
          <input type="file" accept=".xlsx,.csv,.txt" onChange={chooseFile} disabled={!!busy} style={{ display: 'none' }} />
        </label>
        {loaded && <span className="hint" style={{ margin: 0 }}>{loaded.filename}</span>}
      </div>

      {error && <p className="error-text">{error}</p>}

      {result && (
        <p className="hint" role="status">
          Added {result.added} event{result.added === 1 ? '' : 's'}
          {result.confirmed ? `, confirmed ${result.confirmed} that were already there as drafts` : ''}
          {result.already ? `, skipped ${result.already} already on the list` : ''}
          {result.duplicatesInFile ? `, ignored ${result.duplicatesInFile} listed twice in the file` : ''}
          {result.skipped ? `, left out ${result.skipped} that couldn't be imported` : ''}.
          {result.failed ? ` ${result.failed} could not be saved; try importing the file again.` : ''}
        </p>
      )}

      {sheet && (
        <>
          <div className="field-row">
            {loaded.sheets.length > 1 && (
              <div className="field">
                <label>Sheet</label>
                <select value={sheetIdx} onChange={(e) => setUp(loaded.sheets, Number(e.target.value))}>
                  {loaded.sheets.map((s, i) => <option key={s.name + i} value={i}>{s.name}</option>)}
                </select>
              </div>
            )}
            <div className="field">
              <label>Headings are in</label>
              <select value={headerRow} onChange={(e) => changeHeaderRow(Number(e.target.value))}>
                {rows.slice(0, 15).map((r, i) => (
                  <option key={i} value={i}>
                    Row {i + 1}{r.some((c) => c) ? `: ${r.filter(Boolean).slice(0, 3).join(', ').slice(0, 50)}` : ' (empty)'}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field-row">
            {IMPORT_FIELDS.map((f) => (
              <div className="field" key={f.key}>
                <label className={f.required ? 'req' : undefined}>{f.label}</label>
                <select
                  value={columns[f.key] ?? -1}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setColumns((c) => ({ ...c, [f.key]: v }));
                    if (f.key === 'venue') setVenueMode(v >= 0 ? 'column' : 'single');
                  }}
                >
                  <option value={-1}>{f.required ? 'Choose…' : 'Not in this file'}</option>
                  {headers.map((h, i) => (
                    <option key={i} value={i}>{h ? `${h} (${columnLetter(i)})` : `Column ${columnLetter(i)}`}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          {venueMode === 'single' && (
            <div className="field-row">
              <div className="field" style={{ flex: 2, minWidth: 260 }}>
                <label className="req">Every event in this file is at</label>
                <SearchSelect ariaLabel="Venue for every row" value={singleVenue} onChange={setSingleVenue} emptyLabel="Choose…" options={venueOptions} placeholder="Type the venue's name…" />
              </div>
            </div>
          )}

          {unmatched.length > 0 && (
            <div className="panel" style={{ padding: '12px 16px', margin: '8px 0' }}>
              <h2 style={{ fontSize: 15 }}>Venues not recognised <span className="panel-count">{unmatched.length}</span></h2>
              <p className="hint">
                These names in the file don&apos;t match a venue on the watch list. Pick the venue each one
                means, or leave it out. A venue that isn&apos;t watched yet needs adding on the{' '}
                <a href="/events/venues">watch list</a> first.
              </p>
              {unmatched.map((u) => (
                <div className="field-row" key={u.key} style={{ alignItems: 'center' }}>
                  <div className="field" style={{ flex: 1, minWidth: 180 }}><strong>{u.text}</strong></div>
                  <div className="field" style={{ flex: 2, minWidth: 240 }}>
                    <select value={overrides[u.key] ?? ''} onChange={(e) => setOverrides((o) => ({ ...o, [u.key]: e.target.value }))}>
                      <option value="">Leave these events out</option>
                      {venues.map((v) => <option key={v.id} value={v.id}>{v.name}{v.town ? `, ${v.town}` : ''}</option>)}
                    </select>
                  </div>
                </div>
              ))}
            </div>
          )}

          {missingRequired ? (
            <p className="error-text">Choose which column has the date and which has the event name.</p>
          ) : (
            <>
              <div className="actions-row" style={{ alignItems: 'center', gap: 12 }}>
                <button className="btn btn-primary" type="button" disabled={!!busy || !ready.length} onClick={runImport}>
                  {busy === 'saving' ? 'Importing…' : `Import ${ready.length} event${ready.length === 1 ? '' : 's'}`}
                </button>
                <span className="hint" style={{ margin: 0 }}>
                  {ready.length} ready
                  {problems ? ` · ${problems} can't be imported (see below)` : ''}
                </span>
              </div>

              <div className="table-scroll">
                <table className="data-table" style={{ minWidth: 0 }}>
                  <thead>
                    <tr><th>Row</th><th>Date</th><th>Event</th><th>Venue</th><th>Type</th><th>Status</th></tr>
                  </thead>
                  <tbody>
                    {parsed.slice(0, PREVIEW_LIMIT).map((r) => (
                      <tr key={r.line}>
                        <td className="table-muted">{r.line}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {r.start ? shortDate(r.start) : <span className="table-muted">—</span>}
                          {r.end ? <div className="table-sub">to {shortDate(r.end)}</div> : null}
                          {r.time ? <div className="table-sub">{r.time}</div> : null}
                        </td>
                        <td>{r.title || <span className="table-muted">—</span>}</td>
                        <td>{r.venueId ? venueName.get(r.venueId) : <span className="table-muted">{r.venueText || '—'}</span>}</td>
                        <td>{r.type}</td>
                        <td>
                          {r.problem
                            ? <span className="status-pill status-warn">{r.problem}</span>
                            : <span className="status-pill status-done">Ready</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {parsed.length > PREVIEW_LIMIT && (
                <p className="hint">Showing the first {PREVIEW_LIMIT} of {parsed.length} rows. Every row marked Ready is imported, shown here or not.</p>
              )}
              {sheet.truncated && (
                <p className="hint">This sheet is very long; only its first 2,000 rows were read.</p>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
