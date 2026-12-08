import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

// Feeds the office events screen (public/screen/events.html).
//
// The screen is a display in the signage software's overlay: no one signs in
// and no one touches it. Instead the page carries a secret (?key=... or the
// SCREEN_KEY constant at the top of the HTML) that must match SCREEN_KEY here.
// Changing SCREEN_KEY in Vercel switches every old copy of the page off.
//
// It returns only events someone has CONFIRMED on /events. The AI drafting
// runs from the /events page, not from here: the screen polls this every few
// minutes, and none of that touches the Claude API or costs anything.
//
// Reading needs SUPABASE_SERVICE_ROLE_KEY, because the screen has no user for
// row-level security to apply to. That is why the select below is limited to
// what the screen shows: notes, sources and content status stay in the app.

export const dynamic = 'force-dynamic';

const DEFAULT_DAYS = 90;

const HEADERS = {
  // The page may be a local file in the signage software rather than served
  // from this site, so any origin may read this. The key still has to match.
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'no-store',
};

function json(body, status = 200) {
  return NextResponse.json(body, { status, headers: HEADERS });
}

function isoDay(d) {
  return d.toISOString().slice(0, 10);
}

function demoEvents() {
  const day = (n) => isoDay(new Date(Date.now() + n * 86400000));
  return [
    { title: 'Sample: Stadium concert', date: day(0), venue: 'Wembley Stadium', town: 'London', type: 'Concert' },
    { title: 'Sample: Cup final', date: day(1), venue: 'Principality Stadium', town: 'Cardiff', type: 'Football' },
    { title: 'Sample: Boxing night', date: day(4), venue: 'Tottenham Hotspur Stadium', town: 'London', type: 'Boxing' },
    { title: 'Sample: World tour', date: day(9), venue: 'Etihad Stadium', town: 'Manchester', type: 'Concert' },
    { title: 'Sample: Rugby international', date: day(16), venue: 'Principality Stadium', town: 'Cardiff', type: 'Rugby' },
    { title: 'Sample: Summer festival', date: day(30), endDate: day(32), venue: 'London Stadium', town: 'London', type: 'Festival' },
    { title: 'Sample: Derby day', date: day(38), venue: 'Old Trafford', town: 'Manchester', type: 'Football' },
  ].map((e) => ({ endDate: null, client: null, ...e }));
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);

  // Sample data needs no key, so the page can be tried in the overlay before
  // anything is set up. It reveals nothing.
  if (searchParams.get('demo') === '1') {
    return json({ demo: true, updatedAt: new Date().toISOString(), days: DEFAULT_DAYS, events: demoEvents() });
  }

  const screenKey = process.env.SCREEN_KEY;
  if (!screenKey) {
    return json({ error: 'The events screen is not set up yet: SCREEN_KEY is not set in Vercel.' }, 503);
  }
  if (searchParams.get('key') !== screenKey) {
    return json({ error: 'Wrong or missing screen key.' }, 401);
  }

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) {
    return json({ error: 'SUPABASE_SERVICE_ROLE_KEY is not set, so events cannot be read.' }, 503);
  }

  const daysRaw = Number(searchParams.get('days'));
  const days = Number.isFinite(daysRaw) && daysRaw >= 7 && daysRaw <= 365 ? Math.round(daysRaw) : DEFAULT_DAYS;
  const from = isoDay(new Date());
  const to = isoDay(new Date(Date.now() + days * 86400000));

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, serviceKey, {
    auth: { persistSession: false },
  });

  // Looks two weeks back so a multi-day event that has already started still
  // shows as "On now"; anything that has finished is filtered out below.
  const since = isoDay(new Date(Date.now() - 14 * 86400000));
  const { data, error } = await supabase
    .from('venue_events')
    .select('event_date, end_date, title, event_type, event_venues!inner(name, town, clients(name))')
    .eq('status', 'confirmed')
    .gte('event_date', since)
    .lte('event_date', to)
    .order('event_date', { ascending: true });

  if (error) {
    console.error(error);
    return json({ error: 'Could not read events from the app.' }, 500);
  }

  const events = (data || [])
    .filter((e) => (e.end_date || e.event_date) >= from)
    .map((e) => ({
      title: e.title,
      date: e.event_date,
      endDate: e.end_date && e.end_date > e.event_date ? e.end_date : null,
      venue: e.event_venues?.name || '',
      town: e.event_venues?.town || null,
      client: e.event_venues?.clients?.name || null,
      type: e.event_type || null,
    }));

  return json({ demo: false, updatedAt: new Date().toISOString(), days, events });
}
