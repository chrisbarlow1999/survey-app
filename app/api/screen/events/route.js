import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { calendarExtras, shortNames } from '../../../../lib/calendarExtras';
import { loadBankHolidays } from '../../../../lib/bankHolidays';
import { cleanEventType } from '../../../../lib/events';
import { INTERNAL_ROLES } from '../../../../lib/roles';

// Feeds the office events screen (public/screen/events.html).
//
// The screen is a display in the signage software's overlay: no one signs in
// and no one touches it. Instead the page carries a secret (?key=... or the
// SCREEN_KEY constant at the top of the HTML) that must match SCREEN_KEY here.
// Changing SCREEN_KEY in Vercel switches every old copy of the page off.
//
// It also returns the installs booked over the next 30 days (see
// upcomingInstalls below), which the screen shows as a calendar page, with
// bank holidays, special days and team birthdays marked on it.
//
// It returns only events someone has CONFIRMED on /events, with each one's
// content status (asked, received, ready...) so the office can see what's
// still to chase. The AI drafting
// runs from the /events page, not from here: the screen polls this every few
// minutes, and none of that touches the Claude API or costs anything.
//
// Reading needs SUPABASE_SERVICE_ROLE_KEY, because the screen has no user for
// row-level security to apply to. That is why the select below is limited to
// what the screen shows: notes and sources stay in the app.

export const dynamic = 'force-dynamic';

const DEFAULT_DAYS = 10;
const DEFAULT_INSTALL_DAYS = 30;

// Everything on the schedule in the next few days, from the same feed as the
// project schedule (schedule_entries, migrations 057 and 062): installs,
// go-live dates, surveys and schedule jobs, each with its `kind` so the screen
// can colour it (install blue, go-live green, survey pink). The list is still
// called `installs` so older copies of the page keep working. Cancelled work
// is left out. A multi-day job is listed on each of its days in range, so the
// screen can show "Day 2 of 3". Only what the screen shows is returned: no
// addresses, contacts or notes.
const SCREEN_KINDS = ['install', 'golive', 'survey', 'visit', 'maintenance', 'other'];

async function upcomingInstalls(supabase, from, days) {
  const to = isoDay(new Date(Date.now() + days * 86400000));
  const { data, error } = await supabase
    .from('schedule_entries')
    .select('entry_key, kind, title, site_location, status, site_status, client_id, start_date, extra_dates, last_date, start_time, end_time, team, engineer_ids, screen_count, archived_at')
    .in('kind', SCREEN_KINDS)
    .is('archived_at', null)
    .lte('start_date', to)
    .gte('last_date', from)
    .order('start_date', { ascending: true });
  if (error) throw error;

  const live = (data || []).filter((e) => e.status !== 'cancelled' && e.site_status !== 'cancelled');
  const clientIds = [...new Set(live.map((e) => e.client_id).filter(Boolean))];
  const engineerIds = [...new Set(live.flatMap((e) => e.engineer_ids || []))];
  let clientName = {};
  // Engineers named on a job, by first name (full name only where two share
  // a first name), for the screen's Today page: "Dan & Sam". Nothing else
  // about them is sent.
  let personName = {};
  await Promise.all([
    clientIds.length
      ? supabase.from('clients').select('id, name').in('id', clientIds).then(({ data: clients }) => {
        clientName = Object.fromEntries((clients || []).map((c) => [c.id, c.name]));
      })
      : null,
    engineerIds.length
      ? supabase.from('profiles').select('id, full_name, email').in('id', engineerIds).then(({ data: people }) => {
        const named = shortNames((people || []).map((p) => ({ id: p.id, name: (p.full_name || '').trim() || String(p.email || '').split('@')[0] })));
        personName = Object.fromEntries(named.map((p) => [p.id, p.name]));
      })
      : null,
  ]);

  const out = [];
  for (const e of live) {
    const allDays = [...new Set([e.start_date, ...(e.extra_dates || [])].filter(Boolean))].sort();
    const inRange = allDays.filter((d) => d >= from && d <= to);
    if (!inRange.length) continue;
    out.push({
      kind: e.kind || 'install',
      title: e.title || '',
      site: e.site_location || null,
      client: clientName[e.client_id] || null,
      // Named engineers with no firm picked are our own team (same rule as the schedule).
      team: e.team || ((e.engineer_ids || []).length ? 'Our team' : null),
      people: (e.engineer_ids || []).map((id) => personName[id]).filter(Boolean),
      days: allDays,
      startTime: e.start_time ? String(e.start_time).slice(0, 5) : null,
      endTime: e.end_time ? String(e.end_time).slice(0, 5) : null,
      screens: e.screen_count || null,
    });
  }
  return { installs: out, installDays: days };
}

// Bank holidays, special days and team birthdays for the install calendar
// (lib/calendarExtras.js). Birthdays are opt-in (each person adds their own,
// migration 059), and the screen gets first names and the date only.
// Client viewers' accounts are never included.
async function calendarExtrasFor(supabase, from, days) {
  const toExclusive = isoDay(new Date(Date.parse(from) + days * 86400000));
  const [bankHolidays, { data: people, error }] = await Promise.all([
    loadBankHolidays(from, toExclusive),
    supabase
      .from('profiles')
      .select('full_name, birth_month, birth_day')
      .in('role', [...INTERNAL_ROLES, 'engineer'])
      .eq('active', true)
      .not('birth_month', 'is', null),
  ]);
  // Before migration 059 the columns don't exist: show the holidays anyway.
  if (error) console.error('Birthdays unavailable', error.message);
  const named = shortNames((error ? [] : people || [])
    .filter((p) => (p.full_name || '').trim())
    .map((p) => ({ name: p.full_name, month: p.birth_month, day: p.birth_day })));
  return calendarExtras({ from, toExclusive, people: named, bankHolidays })
    .map(({ date, kind, title }) => ({ date, kind, title }));
}

// Current weather for the office, shown beside the clock on every page.
// Open-Meteo's free forecast API: no key, no account, and nothing about us is
// sent beyond the fixed location. Fetched here rather than by the screen so
// the screen still only talks to this app. Kept for 15 minutes, so the many
// screen refreshes make at most four calls an hour. If it can't be reached the
// screen simply shows no weather.
const WEATHER_PLACE = { name: 'Mansfield', latitude: 53.1472, longitude: -1.1985 };
const WEATHER_TTL_MS = 15 * 60 * 1000;
let weatherCache = null; // { at, value }

async function currentWeather() {
  if (weatherCache && Date.now() - weatherCache.at < WEATHER_TTL_MS) return weatherCache.value;
  try {
    const url = 'https://api.open-meteo.com/v1/forecast'
      + `?latitude=${WEATHER_PLACE.latitude}&longitude=${WEATHER_PLACE.longitude}`
      + '&current=temperature_2m,weather_code,is_day&timezone=Europe%2FLondon';
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(4000) });
    if (!res.ok) throw new Error(`Open-Meteo returned ${res.status}`);
    const body = await res.json();
    const c = body?.current;
    if (!c || !Number.isFinite(c.temperature_2m)) throw new Error('No current weather in the reply');
    const value = {
      place: WEATHER_PLACE.name,
      temp: Math.round(c.temperature_2m),
      code: Number.isFinite(c.weather_code) ? c.weather_code : null,
      isDay: c.is_day !== 0,
      at: new Date().toISOString(),
    };
    weatherCache = { at: Date.now(), value };
    return value;
  } catch (err) {
    console.error('Weather unavailable', err?.message || err);
    // Try again in five minutes rather than on every request; keep showing
    // the last reading meanwhile (the screen hides it once it's too old).
    weatherCache = { at: Date.now() - WEATHER_TTL_MS + 5 * 60 * 1000, value: weatherCache?.value || null };
    return weatherCache.value;
  }
}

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
    .select('event_date, end_date, title, event_type, content_status, event_venues!inner(name, town, clients(name))')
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
      type: cleanEventType(e.event_type),
      // Where the artwork has got to (not_asked / asked / received / ready,
      // migration 042), shown as a coloured label on the screen.
      content: e.content_status || 'not_asked',
    }));

  // Installs are a second page on the screen. If they can't be read, the
  // events still show and the page says installs are unavailable.
  //
  // ?installs=0 is for screens that show events only (another department's,
  // say): the schedule, team birthdays and holidays aren't read or sent at
  // all, rather than sent and hidden.
  const eventsOnly = searchParams.get('installs') === '0';
  const idRaw = Number(searchParams.get('installDays'));
  const installDays = Number.isFinite(idRaw) && idRaw >= 1 && idRaw <= 60 ? Math.round(idRaw) : DEFAULT_INSTALL_DAYS;
  let installs = eventsOnly ? [] : null;
  if (!eventsOnly) {
    try {
      ({ installs } = await upcomingInstalls(supabase, from, installDays));
    } catch (err) {
      console.error(err);
    }
  }

  let extras = [];
  let weather = null;
  try {
    [extras, weather] = await Promise.all([
      eventsOnly ? [] : calendarExtrasFor(supabase, from, installDays).catch((err) => { console.error(err); return []; }),
      currentWeather(),
    ]);
  } catch (err) {
    console.error(err);
  }

  return json({ demo: false, updatedAt: new Date().toISOString(), days, events, installDays, installs, extras, weather });
}
