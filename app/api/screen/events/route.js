import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { SCREEN_VENUES, SCREEN_EXCLUDE } from '../../../../lib/screenVenues';

// Feeds the office events screen (public/screen/events.html).
//
// The screen runs unattended in the signage software's overlay, so it can't
// sign in. Instead it carries a secret in its URL (?key=...) that must match
// SCREEN_KEY. Changing SCREEN_KEY switches every copy of the old link off.
//
// Two sources, merged:
//   1. Ticketmaster's Discovery API for each venue in lib/screenVenues.js
//      (TICKETMASTER_API_KEY, free from developer.ticketmaster.com)
//   2. events confirmed by hand on /events (needs SUPABASE_SERVICE_ROLE_KEY,
//      because the screen has no user for row-level security to apply to)
// Either can be missing; the screen shows whatever the other one has.
//
// Ticketmaster's free tier allows 5,000 calls a day and 5 a second. Results
// are kept for CACHE_MS per server instance, so a screen polling every few
// minutes costs one call per venue per CACHE_MS, not per poll.

export const dynamic = 'force-dynamic';

const CACHE_MS = 15 * 60 * 1000;
const DEFAULT_DAYS = 90;
const PER_VENUE = 50;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const CORS = {
  // The page can be hosted inside the signage software instead of on this
  // site. The key still has to match, and nothing here is personal data.
  'Access-Control-Allow-Origin': '*',
};

let cache = { key: '', at: 0, body: null };

function json(body, status = 200, extra = {}) {
  return NextResponse.json(body, { status, headers: { ...CORS, ...extra } });
}

function isoDay(d) {
  return d.toISOString().slice(0, 10);
}

function bestImage(images) {
  if (!Array.isArray(images)) return null;
  const https = images.filter((i) => typeof i?.url === 'string' && i.url.startsWith('https://'));
  // Widest 16:9 first — the screen shows it as a banner.
  const wide = https.filter((i) => i.ratio === '16_9').sort((a, b) => (b.width || 0) - (a.width || 0));
  return (wide[0] || https[0])?.url || null;
}

function excluded(name) {
  const n = String(name || '').toLowerCase();
  return SCREEN_EXCLUDE.some((word) => n.includes(word));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fromTicketmaster(apiKey, from, to) {
  const events = [];
  const problems = [];

  // One venue at a time with a short gap, to stay under 5 calls a second.
  for (const venue of SCREEN_VENUES) {
    const url = new URL('https://app.ticketmaster.com/discovery/v2/events.json');
    url.searchParams.set('apikey', apiKey);
    url.searchParams.set('venueId', venue.ticketmasterId);
    url.searchParams.set('startDateTime', `${from}T00:00:00Z`);
    url.searchParams.set('endDateTime', `${to}T23:59:59Z`);
    url.searchParams.set('size', String(PER_VENUE));
    url.searchParams.set('sort', 'date,asc');

    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) {
        problems.push(
          res.status === 401
            ? 'Ticketmaster rejected the API key.'
            : res.status === 429
              ? 'Ticketmaster rate limit reached.'
              : `${venue.name}: Ticketmaster returned ${res.status}.`
        );
        // A bad key or rate limit will fail every venue the same way.
        if (res.status === 401 || res.status === 429) break;
        continue;
      }
      const data = await res.json();
      for (const ev of data?._embedded?.events || []) {
        const date = ev?.dates?.start?.localDate;
        if (!ISO_DATE.test(date || '') || excluded(ev.name)) continue;
        const v = ev._embedded?.venues?.[0];
        const cls = ev.classifications?.[0];
        events.push({
          title: ev.name,
          date,
          time: (ev.dates.start.localTime || '').slice(0, 5) || null,
          endDate: null,
          venue: venue.name,
          town: v?.city?.name || null,
          type: cls?.genre?.name && cls.genre.name !== 'Undefined'
            ? cls.genre.name
            : cls?.segment?.name || null,
          image: bestImage(ev.images),
          source: 'ticketmaster',
        });
      }
    } catch (err) {
      console.error(err);
      problems.push(`${venue.name}: could not reach Ticketmaster.`);
    }
    await sleep(250);
  }
  return { events, problems };
}

async function fromConfirmed(from, to) {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) return { events: [], problems: [] };

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, serviceKey, {
    auth: { persistSession: false },
  });
  // Only confirmed events, and only the columns the screen shows. Notes,
  // sources and content status stay in the app.
  const { data, error } = await supabase
    .from('venue_events')
    .select('event_date, end_date, title, event_type, event_venues!inner(name, town)')
    .eq('status', 'confirmed')
    .gte('event_date', from)
    .lte('event_date', to)
    .order('event_date', { ascending: true });

  if (error) {
    console.error(error);
    return { events: [], problems: ['Could not read confirmed events from the app.'] };
  }
  return {
    events: (data || []).map((e) => ({
      title: e.title,
      date: e.event_date,
      time: null,
      endDate: e.end_date || null,
      venue: e.event_venues?.name || '',
      town: e.event_venues?.town || null,
      type: e.event_type || null,
      image: null,
      source: 'app',
    })),
    problems: [],
  };
}

// Ticketmaster often lists one show several times (general sale, resale,
// different ticket types). Same venue, same day, same name = one event.
// A hand-confirmed event wins over a Ticketmaster copy of it.
function merge(lists) {
  const seen = new Map();
  for (const ev of lists.flat()) {
    if (!ev.title) continue;
    const key = `${String(ev.venue).toLowerCase()}|${ev.date}|${String(ev.title).toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    const prev = seen.get(key);
    if (!prev) seen.set(key, ev);
    else if (ev.source === 'app' && prev.source !== 'app') seen.set(key, { ...ev, image: prev.image, time: prev.time });
    else {
      if (!prev.image && ev.image) prev.image = ev.image;
      if (!prev.time && ev.time) prev.time = ev.time;
    }
  }
  return [...seen.values()].sort((a, b) =>
    a.date.localeCompare(b.date) || (a.time || '99').localeCompare(b.time || '99') || a.venue.localeCompare(b.venue)
  );
}

function demoEvents() {
  const day = (n) => isoDay(new Date(Date.now() + n * 86400000));
  return [
    { title: 'Sample: Stadium concert', date: day(1), time: '19:00', venue: 'Wembley Stadium', town: 'London', type: 'Rock', source: 'demo' },
    { title: 'Sample: Cup final', date: day(3), time: '15:00', venue: 'Principality Stadium', town: 'Cardiff', type: 'Football', source: 'demo' },
    { title: 'Sample: Boxing night', date: day(6), time: '18:30', venue: 'Tottenham Hotspur Stadium', town: 'London', type: 'Boxing', source: 'demo' },
    { title: 'Sample: World tour', date: day(12), time: '18:00', venue: 'Etihad Stadium', town: 'Manchester', type: 'Pop', source: 'demo' },
    { title: 'Sample: Rugby international', date: day(20), time: '16:40', venue: 'Principality Stadium', town: 'Cardiff', type: 'Rugby', source: 'demo' },
    { title: 'Sample: Summer festival', date: day(34), endDate: day(36), time: null, venue: 'London Stadium', town: 'London', type: 'Festival', source: 'demo' },
  ].map((e) => ({ endDate: null, image: null, ...e }));
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);

  // Sample data needs no key, so the page can be tried in the overlay before
  // anything is set up. It reveals nothing.
  if (searchParams.get('demo') === '1') {
    return json({ demo: true, updatedAt: new Date().toISOString(), events: demoEvents(), problems: [] });
  }

  const screenKey = process.env.SCREEN_KEY;
  if (!screenKey) {
    return json({ error: 'The events screen is not set up on this deployment: SCREEN_KEY is not set.' }, 503);
  }
  if (searchParams.get('key') !== screenKey) {
    return json({ error: 'Wrong or missing screen key.' }, 401);
  }

  const tmKey = process.env.TICKETMASTER_API_KEY;

  // Venue lookup, for filling in lib/screenVenues.js.
  const find = (searchParams.get('find') || '').trim();
  if (find) {
    if (!tmKey) return json({ error: 'TICKETMASTER_API_KEY is not set.' }, 503);
    const url = new URL('https://app.ticketmaster.com/discovery/v2/venues.json');
    url.searchParams.set('apikey', tmKey);
    url.searchParams.set('keyword', find.slice(0, 80));
    url.searchParams.set('countryCode', 'GB');
    url.searchParams.set('size', '20');
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return json({ error: `Ticketmaster returned ${res.status}.` }, 502);
    const data = await res.json();
    return json({
      venues: (data?._embedded?.venues || []).map((v) => ({
        name: v.name,
        ticketmasterId: v.id,
        town: v.city?.name || null,
        postcode: v.postalCode || null,
        upcomingEvents: v.upcomingEvents?._total ?? null,
      })),
    });
  }

  const daysRaw = Number(searchParams.get('days'));
  const days = Number.isFinite(daysRaw) && daysRaw >= 7 && daysRaw <= 365 ? Math.round(daysRaw) : DEFAULT_DAYS;
  const from = isoDay(new Date());
  const to = isoDay(new Date(Date.now() + days * 86400000));

  const cacheKey = `${from}|${days}`;
  if (cache.body && cache.key === cacheKey && Date.now() - cache.at < CACHE_MS) {
    return json(cache.body);
  }

  const [tm, app] = await Promise.all([
    tmKey ? fromTicketmaster(tmKey, from, to) : Promise.resolve({ events: [], problems: ['TICKETMASTER_API_KEY is not set.'] }),
    fromConfirmed(from, to),
  ]);

  const body = {
    demo: false,
    updatedAt: new Date().toISOString(),
    from,
    to,
    events: merge([app.events, tm.events]),
    problems: [...tm.problems, ...app.problems],
  };

  // Don't hold on to a result that's empty because of a failure — the next
  // poll should try again rather than show nothing for 15 minutes.
  if (body.events.length || !body.problems.length) {
    cache = { key: cacheKey, at: Date.now(), body };
  }
  return json(body);
}
