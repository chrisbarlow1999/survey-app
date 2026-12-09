import { computedBankHolidays } from './calendarExtras';

// England and Wales bank holidays from GOV.UK's public feed, which includes
// one-off holidays (a coronation, a state funeral) that can't be worked out.
// The feed only covers a couple of years either side of now, so any year it
// doesn't cover, or any failure to reach it, falls back to the worked-out
// dates in lib/calendarExtras.js. A calendar never breaks over this.
//
// Kept in memory for a day: the list changes a few times a decade.

const FEED = 'https://www.gov.uk/bank-holidays.json';
const DAY_MS = 24 * 60 * 60 * 1000;
let cache = null; // { at, byYear: Map<year, [{ date, title, kind }]> }

async function fetchFeed() {
  if (cache && Date.now() - cache.at < DAY_MS) return cache.byYear;
  try {
    const res = await fetch(FEED, { cache: 'no-store', signal: AbortSignal.timeout(4000) });
    if (!res.ok) throw new Error(`GOV.UK returned ${res.status}`);
    const body = await res.json();
    const events = body?.['england-and-wales']?.events || [];
    const byYear = new Map();
    for (const e of events) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(e?.date || '') || !e.title) continue;
      const year = Number(e.date.slice(0, 4));
      const title = e.notes && /substitute/i.test(e.notes) ? `${e.title} (substitute day)` : e.title;
      if (!byYear.has(year)) byYear.set(year, []);
      byYear.get(year).push({ date: e.date, title: title.replace(/'/g, '’'), kind: 'bank' });
    }
    cache = { at: Date.now(), byYear };
    return byYear;
  } catch (err) {
    console.error('Bank holiday feed unavailable, using worked-out dates', err?.message || err);
    // Try again in an hour rather than on every request.
    cache = { at: Date.now() - DAY_MS + 60 * 60 * 1000, byYear: cache?.byYear || new Map() };
    return cache.byYear;
  }
}

// Bank holidays from `from` up to (not including) `toExclusive`.
export async function loadBankHolidays(from, toExclusive) {
  const byYear = await fetchFeed();
  const out = [];
  for (let y = Number(from.slice(0, 4)); y <= Number(toExclusive.slice(0, 4)); y += 1) {
    out.push(...(byYear.get(y) || computedBankHolidays(y)));
  }
  return out.filter((b) => b.date >= from && b.date < toExclusive);
}
