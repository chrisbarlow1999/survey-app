// Turning a client's spreadsheet of events into rows for venue_events.
//
// Pure functions, safe in the browser and on the server: the import screen
// (components/EventImport.js) runs them live as columns are chosen, so the
// preview always matches what will be saved.
//
// Clients write dates every way there is: real Excel dates, 12/12/2026,
// "Sat 12th December", "12-14 Dec 2026". Everything here assumes UK order
// (day before month) unless that's impossible, and a date with no year is
// taken as the next time that day comes round.

const MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};
const MONTH_RE = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i;

function pad(n) { return String(n).padStart(2, '0'); }

function isoOf(y, m, d) {
  if (!y || !m || !d || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  // Rejects 31/02 and the like rather than rolling into March.
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

function fullYear(y) {
  const n = Number(y);
  return n < 100 ? 2000 + n : n;
}

function dayNumber(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

// A date written without a year means the next one: in December, "3 Jan" is
// next January. Allows two months back so a recently-passed date in the list
// doesn't jump a whole year ahead.
function withoutYear(m, d, todayIso) {
  const thisYear = Number(todayIso.slice(0, 4));
  const guess = isoOf(thisYear, m, d);
  if (!guess) return isoOf(thisYear + 1, m, d);
  return dayNumber(guess) < dayNumber(todayIso) - 60 ? isoOf(thisYear + 1, m, d) : guess;
}

// One date, as YYYY-MM-DD, or null if it can't be read with confidence.
export function parseDate(raw, todayIso) {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;

  // 2026-12-12 (also what the server sends for real Excel dates)
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|[T\s])/);
  if (m) return isoOf(+m[1], +m[2], +m[3]);

  // 2026/12/12
  m = s.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})(?:$|\s)/);
  if (m) return isoOf(+m[1], +m[2], +m[3]);

  // An Excel serial number that arrived as plain text (46000 = Dec 2025).
  m = s.match(/^(\d{5})(?:\.\d+)?$/);
  if (m) {
    const n = Number(m[1]);
    if (n < 30000 || n > 80000) return null;
    const dt = new Date(Date.UTC(1899, 11, 30) + n * 86400000);
    return isoOf(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }

  // 12/12/2026, 12-12-26, 12.12.2026: day first, unless the middle number
  // can't be a month (12/25/2026), which only makes sense US-style.
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?:$|\s)/);
  if (m) {
    let d = +m[1]; let mo = +m[2];
    if (mo > 12 && d <= 12) { const t = d; d = mo; mo = t; }
    return isoOf(fullYear(m[3]), mo, d);
  }

  // 12/12 with no year
  m = s.match(/^(\d{1,2})[/.](\d{1,2})$/);
  if (m) return withoutYear(+m[2], +m[1], todayIso);

  // Words: "Sat 12th December 2026", "December 12, 2026", "12 Dec '26"
  const rest = s
    .replace(/\b\d{1,2}[:.]\d{2}\s*(am|pm)?/gi, ' ')   // times, so 19:30 isn't a day or year
    .replace(/\b\d{1,2}\s*(am|pm)\b/gi, ' ')
    .replace(/(\d+)(st|nd|rd|th)\b/gi, '$1');
  const mon = rest.match(MONTH_RE);
  if (mon) {
    const month = MONTHS[mon[1].slice(0, 3).toLowerCase()];
    const before = rest.slice(0, mon.index);
    const after = rest.slice(mon.index + mon[0].length);
    const year4 = rest.match(/\b(\d{4})\b/);
    const apostrophe = rest.match(/'(\d{2})\b/);
    let year = year4 ? Number(year4[1]) : apostrophe ? fullYear(apostrophe[1]) : null;

    const smallBefore = before.match(/\b\d{1,2}\b/g) || [];
    const smallAfter = (after.replace(/'\d{2}\b/, ' ').match(/\b\d{1,2}\b/g)) || [];
    let day;
    if (smallBefore.length) {
      // "Sat 12 December", "12 Dec 26": day before the month, maybe a year after.
      day = Number(smallBefore[smallBefore.length - 1]);
      if (!year && smallAfter.length) year = fullYear(smallAfter[0]);
    } else {
      // "December 12, 2026", "Dec 12 26"
      day = Number(smallAfter[0]);
      if (!year && smallAfter.length > 1) year = fullYear(smallAfter[1]);
    }
    if (!day) return null;
    return year ? isoOf(year, month, day) : withoutYear(month, day, todayIso);
  }

  return null;
}

// A date cell that might be a range: "12-14 Dec 2026", "12 Dec - 3 Jan",
// "12/12/2026 to 14/12/2026". Returns { start, end } (end null for one day).
export function parseDateRange(raw, todayIso) {
  if (raw == null) return { start: null, end: null };
  const s = String(raw).trim();
  const single = parseDate(s, todayIso);

  // "12-14 Dec 2026" / "12th – 14th December": a bare day, then a full date.
  let m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s*(?:-|–|—|to)\s*(\d{1,2}(?:st|nd|rd|th)?\s+.+)$/i);
  if (m && MONTH_RE.test(m[2])) {
    const end = parseDate(m[2], todayIso);
    if (end) {
      const [y, mo] = end.split('-').map(Number);
      let start = isoOf(y, mo, Number(m[1]));
      // "28-2 Mar": the start is in the month before.
      if (!start || start > end) start = mo === 1 ? isoOf(y - 1, 12, Number(m[1])) : isoOf(y, mo - 1, Number(m[1]));
      if (start && start <= end) return { start, end: start === end ? null : end };
    }
  }

  // Two full dates either side of a spaced dash or "to".
  const parts = s.split(/\s+(?:-|–|—|to|until)\s+/i);
  if (parts.length === 2) {
    const end = parseDate(parts[1], todayIso);
    let start = parseDate(parts[0], todayIso);
    // "28 Dec 2026 - 3 Jan" read as two separate guesses can land backwards;
    // a start with no year of its own then belongs to the year before the end.
    if (end && start && start > end && !/\d{4}/.test(parts[0])) {
      start = parseDate(`${parts[0]} ${Number(end.slice(0, 4)) - 1}`, todayIso);
    }
    if (start && end && start <= end) return { start, end: start === end ? null : end };
  }

  return { start: single, end: null };
}

// "19:30", "7.30pm", "3pm" → "19:30" / "15:00". Null if there's no time.
export function parseTime(raw) {
  if (raw == null) return null;
  const s = String(raw).trim().toLowerCase();
  let m = s.match(/\b(\d{1,2})[:.](\d{2})\s*(am|pm)?\b/);
  if (m) {
    let h = Number(m[1]);
    if (m[3] === 'pm' && h < 12) h += 12;
    if (m[3] === 'am' && h === 12) h = 0;
    return h < 24 && Number(m[2]) < 60 ? `${pad(h)}:${m[2]}` : null;
  }
  m = s.match(/\b(\d{1,2})\s*(am|pm)\b/);
  if (m) {
    let h = Number(m[1]);
    if (m[2] === 'pm' && h < 12) h += 12;
    if (m[2] === 'am' && h === 12) h = 0;
    return h < 24 ? `${pad(h)}:00` : null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Columns
// ---------------------------------------------------------------------------

export const IMPORT_FIELDS = [
  { key: 'date', label: 'Date', required: true },
  { key: 'endDate', label: 'End date' },
  { key: 'title', label: 'Event', required: true },
  { key: 'venue', label: 'Venue' },
  { key: 'type', label: 'Type' },
  { key: 'time', label: 'Time' },
];

const HEADER_HINTS = {
  endDate: /\b(end|finish|until|to date|last day)\b/,
  date: /\b(date|day|start|from|when)\b/,
  time: /\b(time|kick ?off|ko|doors|start time)\b/,
  venue: /\b(venue|stadium|ground|location|site|arena|where)\b/,
  type: /\b(type|category|kind|sport|competition|genre)\b/,
  title: /\b(event|title|name|fixture|match|game|description|opponent|opposition|artist|act|show|details)\b/,
};

// The header row is the first of the top 15 with at least two filled cells
// that mostly aren't dates: clients often put a title or logo row above it.
export function findHeaderRow(rows, todayIso) {
  const limit = Math.min(rows.length, 15);
  for (let i = 0; i < limit; i += 1) {
    const cells = (rows[i] || []).filter((c) => String(c ?? '').trim());
    if (cells.length >= 2 && cells.filter((c) => parseDate(c, todayIso)).length < cells.length / 2) return i;
  }
  return 0;
}

// Best guess at which column is which, from the header text. Each column is
// used once; -1 means "not in this sheet".
export function guessColumns(headers) {
  const used = new Set();
  const out = {};
  const norm = headers.map((h) => String(h ?? '').toLowerCase().replace(/[_\-]+/g, ' ').trim());
  // Order matters: "End date" must be claimed before "date" looks at it, and
  // "Start time" before "start" can claim it as the date.
  for (const key of ['endDate', 'time', 'date', 'venue', 'type', 'title']) {
    const idx = norm.findIndex((h, i) => !used.has(i) && h && HEADER_HINTS[key].test(h));
    out[key] = idx;
    if (idx >= 0) used.add(idx);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Venues
// ---------------------------------------------------------------------------

export function normaliseVenue(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(the|fc|afc)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// The watch-list venue a cell names, or null. Exact (ignoring case and
// punctuation) first; then one name containing the other, but only if that
// points at exactly one venue: "Wembley" finds "Wembley Stadium", while
// "Park" finding three venues finds none.
export function matchVenue(text, venues) {
  const t = normaliseVenue(text);
  if (!t) return null;
  const exact = venues.filter((v) => normaliseVenue(v.name) === t);
  if (exact.length === 1) return exact[0];
  if (t.length < 4) return null;
  const loose = venues.filter((v) => {
    const n = normaliseVenue(v.name);
    return n.length >= 4 && (n.includes(t) || t.includes(n));
  });
  return loose.length === 1 ? loose[0] : null;
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

function cell(row, idx) {
  if (idx == null || idx < 0) return '';
  return String(row[idx] ?? '').replace(/\s+/g, ' ').trim();
}

// Every data row, read with the chosen columns and venue rule. Each comes
// back with `problem` set if it can't be imported, so the preview can say why.
//
//   venueFor(text) → venue id, or '' for none; called only in column mode
//   singleVenueId  → used for every row when the sheet has no venue column
export function readRows({ rows, headerRow, columns, venueFor, singleVenueId, todayIso }) {
  const out = [];
  for (let i = headerRow + 1; i < rows.length; i += 1) {
    const row = rows[i] || [];
    if (!row.some((c) => String(c ?? '').trim())) continue;

    const title = cell(row, columns.title).slice(0, 200);
    const dateText = cell(row, columns.date);
    const range = parseDateRange(dateText, todayIso);
    let start = range.start;
    let end = range.end;
    if (columns.endDate >= 0) {
      const e = parseDate(cell(row, columns.endDate), todayIso);
      if (e) end = e;
    }
    if (end && start && end <= start) end = null;
    const venueText = cell(row, columns.venue);
    const venueId = columns.venue >= 0 ? venueFor(venueText) : singleVenueId;
    const time = parseTime(cell(row, columns.time)) || parseTime(dateText.match(/\d{1,2}[:.]\d{2}\s*(am|pm)?|\d{1,2}\s*(am|pm)/i)?.[0]);

    let problem = '';
    if (!title) problem = 'No event name';
    else if (!dateText) problem = 'No date';
    else if (!start) problem = `Can't read the date "${dateText}"`;
    else if (!venueId) problem = venueText ? `Venue "${venueText}" isn't on the watch list` : 'No venue';
    else if ((end || start) < todayIso) problem = 'Already happened';

    out.push({
      line: i + 1,
      title,
      start,
      end,
      venueId: venueId || '',
      venueText,
      type: cell(row, columns.type).slice(0, 80),
      time,
      problem,
    });
  }
  return out;
}

// Same venue, same day, same name (ignoring case) is the same event, which is
// also what the database's unique index says.
export function eventKey(venueId, date, title) {
  return `${venueId}|${date}|${String(title).trim().toLowerCase()}`;
}
