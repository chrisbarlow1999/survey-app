import { createClient } from '../../../../lib/supabaseServer';
import { formatDate } from '../../../../lib/formatDate';
import { applyArchiveFilter } from '../../../../components/ArchiveFilter';
import { CLOSED_STATUSES, applyStatusFilter } from '../../../../lib/projectStatus';
import { ProjectViewTabs } from '../../../../components/ProjectViewTabs';
import { ProjectFilters } from '../../../../components/ProjectFilters';
import { InstallCalendar } from '../../../../components/InstallCalendar';
import { ScheduleJobEditor } from '../../../../components/ScheduleJobEditor';
import { projectHref } from '../../../../lib/projectBackLink';
import { screenTotals } from '../../../../lib/screenCount';
import { engineerHours } from '../../../../lib/surveyScreens';
import { buildMonthGrid, startOfWeek, addDays, startOfMonth, addMonths, monthLabel, todayIso, formatTimeRange, GO_LIVE_LANE, KIND_LABELS } from '../../../../lib/installCalendar';
import { InstallMap } from '../../../../components/InstallMap';
import { extractPostcode, geocodePostcodes, unplacedReason } from '../../../../lib/geocode';
import { formatInstallDays } from '../../../../lib/installDays';
import { loadSectors, projectClientLabel } from '../../../../lib/sectors';
import { loadEngineerCompanies, activeCompanyNames } from '../../../../lib/engineerCompanies';
import { loadEngineers, engineerNames, isInternalTeam } from '../../../../lib/engineers';
import { calendarExtras } from '../../../../lib/calendarExtras';
import { loadBankHolidays } from '../../../../lib/bankHolidays';
import { INTERNAL_ROLES, OWNER_ROLES, canEditRole } from '../../../../lib/roles';

export const dynamic = 'force-dynamic';

// The schedule. Everything the teams go out on (migration 057's
// schedule_entries): project installs, booked surveys — which can be a
// different team from the install — and jobs added straight onto the
// schedule that aren't part of a project at all (visits, callouts,
// maintenance, other teams' work), the things that used to live in Planner.
//
// Week to see who is out and when — a row per team, and for our own team a
// row per engineer, so who's free and who's double-booked is visible. Month
// to scan for busy days. Map to see where the work is.
//
// Every view reads the same data; only the date range differs, so the figures
// above always describe exactly what is on screen.
const CARRY = ['q', 'client', 'sector', 'status', 'owner', 'archived', 'view', 'start'];

export default async function ProjectSchedulePage({ searchParams }) {
  const params = (await searchParams) || {};
  const q = (params.q || '').trim();
  const clientId = params.client || '';
  const sectorId = params.sector || '';
  const status = params.status || '';
  const owner = params.owner || '';
  const archived = params.archived || '';
  // Week is the default: who is out where this week is the everyday question.
  const view = params.view === 'month' || params.view === 'map' ? params.view : 'week';

  const today = todayIso();
  // An unparseable ?start= falls back to today rather than throwing a date
  // error at someone who edited the URL.
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(params.start || '') ? params.start : today;

  // The range has to cover the whole grid, including the neighbouring-month
  // days a month view shows, or those cells would wrongly read as empty. The
  // map covers exactly one calendar month.
  const range = view === 'month'
    ? (() => { const g = buildMonthGrid(anchor); return { from: g.gridStart, to: g.gridEnd }; })()
    : view === 'map'
      ? { from: startOfMonth(anchor), to: addMonths(startOfMonth(anchor), 1) }
      : (() => { const s = startOfWeek(anchor); return { from: s, to: addDays(s, 7) }; })();

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: me } = await supabase.from('profiles').select('full_name, email, role').eq('id', user.id).single();
  // View-only accounts (migration 063) see the schedule but can't add or edit jobs.
  const canEdit = canEditRole(me?.role);
  const actorName = me?.full_name || me?.email || 'Unknown user';

  function applyFilters(query) {
    let out = applyArchiveFilter(query, archived);
    if (clientId) out = out.eq('client_id', clientId);
    if (sectorId) out = out.eq('sector_id', sectorId);
    out = applyStatusFilter(out, status);
    if (owner === 'none') out = out.is('owner_id', null);
    else if (owner) out = out.eq('owner_id', owner);
    if (q) {
      const safeQ = q.replace(/[",()]/g, '');
      out = out.or(
        `title.ilike."%${safeQ}%",reference.ilike."%${safeQ}%",site_location.ilike."%${safeQ}%"`
      );
    }
    return out;
  }

  const ENTRY_SELECT = 'entry_key, source, kind, job_id, project_id, site_id, title, reference, site_location, status, site_status, client_id, sector_id, owner_id, start_date, extra_dates, last_date, start_time, end_time, team, engineer_ids, screen_count, address';
  // The "date has passed" and "not yet booked" panels are about project
  // installs, so they keep reading install_jobs (046/054).
  const INSTALL_SELECT = 'job_key, project_id, site_id, title, reference, site_location, status, site_status, client_id, sector_id, owner_id, install_date, install_company, install_last_date';
  const closed = `(${CLOSED_STATUSES.join(',')})`;
  // A site that's installed or cancelled is done, whatever the project says.
  const siteDone = (j) => j.site_status === 'installed' || j.site_status === 'cancelled';

  const [{ data: booked, error }, { data: clients }, { data: owners }, { data: lateRows }, { data: unbookedRows }, sectors, companies, engineers, bankHolidays, birthdayRows] =
    await Promise.all([
      // Anything with a day inside the range: it starts before the range ends
      // and its last day is on or after the range starts.
      applyFilters(supabase.from('schedule_entries').select(ENTRY_SELECT))
        .lt('start_date', range.to)
        .gte('last_date', range.from)
        .order('start_date', { ascending: true }),
      supabase.from('clients').select('id, name').order('name', { ascending: true }),
      supabase.from('profiles').select('id, full_name, email').in('role', OWNER_ROLES).eq('active', true).order('full_name', { ascending: true }),
      // Booked for a date that's been and gone, on work that isn't finished.
      // Judged on the last day, so day 1 of a three-day install isn't late.
      applyFilters(supabase.from('install_jobs').select(INSTALL_SELECT))
        .lt('install_last_date', today)
        .not('status', 'in', closed)
        .order('install_date', { ascending: true }),
      // Open work with no install date yet. Counted per site on rollouts.
      applyFilters(supabase.from('install_jobs').select('job_key, site_status'))
        .is('install_date', null)
        .not('status', 'in', closed),
      loadSectors(supabase),
      loadEngineerCompanies(supabase),
      loadEngineers(supabase),
      // Marked on the calendar (lib/calendarExtras.js). Birthdays are the ones
      // people have added (migration 059); RLS already limits this to staff
      // and engineers. Before 059 it errors and is simply left off.
      loadBankHolidays(range.from, range.to),
      supabase.from('profiles').select('full_name, birth_month, birth_day')
        .in('role', [...INTERNAL_ROLES, 'engineer']).eq('active', true).not('birth_month', 'is', null),
    ]);
  const calendarMarks = calendarExtras({
    from: range.from,
    toExclusive: range.to,
    bankHolidays,
    people: (birthdayRows?.error ? [] : birthdayRows?.data || [])
      .filter((p) => (p.full_name || '').trim())
      .map((p) => ({ name: p.full_name.trim(), month: p.birth_month, day: p.birth_day })),
  });

  const firms = activeCompanyNames(companies);
  // Engineers named with no team picked are ours, so they go under our team.
  const internalTeam = firms.find(isInternalTeam) || 'Internal';

  // Client and sector names by id: the view carries the ids only.
  const clientName = Object.fromEntries((clients || []).map((c) => [c.id, c.name]));
  const sectorName = Object.fromEntries(sectors.map((s) => [s.id, s.name]));
  const withClient = (j) => ({
    ...j,
    clients: { id: j.client_id, name: clientName[j.client_id] },
    sector: j.sector_id ? { id: j.sector_id, name: sectorName[j.sector_id] } : null,
  });

  // The calendar's own field names (it was built for install bookings).
  const toRow = (e) => withClient({
    ...e,
    job_key: e.entry_key,
    install_date: e.start_date,
    install_extra_dates: e.extra_dates || [],
    install_last_date: e.last_date,
    // A go-live goes in its own row (lib/installCalendar.js), with the team
    // that installed it shown as information.
    install_company: e.kind === 'golive' ? GO_LIVE_LANE : e.team || ((e.engineer_ids || []).length ? internalTeam : null),
    install_team: e.kind === 'golive' ? e.team : null,
    install_start_time: e.start_time,
    install_end_time: e.end_time,
  });

  // A multi-day job whose days fall either side of the range passes the
  // query but has nothing on screen.
  const dayInRange = (j) => [j.install_date, ...(j.install_extra_dates || [])]
    .some((d) => d && d >= range.from && d < range.to);
  const rows = (booked || []).map(toRow).filter(dayInRange);
  const installs = rows.filter((r) => r.source === 'project' && r.kind === 'install');
  const late = (lateRows || []).filter((j) => !siteDone(j)).map(withClient);
  const unbooked = (unbookedRows || []).filter((j) => !siteDone(j)).length;

  // ---- Links ----
  // Keeps the view, the period and the filters, so closing the job editor
  // puts you back exactly where you were.
  function scheduleHref(patch = {}) {
    const sp = new URLSearchParams();
    CARRY.forEach((k) => { if (params[k]) sp.set(k, params[k]); });
    Object.entries(patch).forEach(([k, v]) => { if (v) sp.set(k, v); else sp.delete(k); });
    const qs = sp.toString();
    return qs ? `/projects/schedule?${qs}` : '/projects/schedule';
  }
  const entryHref = (row) => (row.source === 'job'
    ? scheduleHref({ job: row.job_id })
    : projectHref(row.project_id, '/projects/schedule', params));
  const newJobHref = ({ date, team, engineer } = {}) => scheduleHref({ new: '1', date, team, engineer });
  const closeHref = scheduleHref({ job: '', new: '', date: '', team: '', engineer: '' });

  // ---- The job editor, when one is open ----
  const editingId = canEdit ? params.job || null : null;
  const creating = canEdit && params.new === '1';
  let editingJob = null;
  let projectChoices = [];
  if (editingId || creating) {
    const [{ data: jobRow }, { data: projectRows }] = await Promise.all([
      editingId ? supabase.from('schedule_jobs').select('*').eq('id', editingId).maybeSingle() : Promise.resolve({ data: null }),
      supabase.from('projects').select('id, title, reference, site_location, client_id').eq('kind', 'screens').is('archived_at', null).not('status', 'in', closed).order('created_at', { ascending: false }).limit(500),
    ]);
    editingJob = jobRow || null;
    projectChoices = projectRows || [];
  }

  // Resourcing comes from the surveys — a project carries a forecast screen
  // count, never a crew estimate. Installs only.
  const ids = [...new Set(installs.map((r) => r.project_id))];
  const crewSurveys = [];
  if (ids.length) {
    const { data: surveys } = await supabase
      .from('surveys')
      .select('id, project_id, project_site_id, engineer_hours, engineer_count')
      .in('project_id', ids)
      .is('archived_at', null);
    const seen = new Set();
    for (const job of installs) {
      for (const s of surveys || []) {
        const belongs = job.site_id ? s.project_site_id === job.site_id : s.project_id === job.project_id;
        if (belongs && !seen.has(s.id)) {
          seen.add(s.id);
          crewSurveys.push(s);
        }
      }
    }
  }

  // ---- Map view: where each job is ----
  // Each entry carries its address (the site's, the project's, or the job's
  // own); only the postcode or Eircode in it is used (lib/geocode.js).
  const mapPoints = [];
  const unplaced = [];
  let regionCounts = [];
  let geocodeFailed = false;
  if (view === 'map' && rows.length) {
    const withPostcode = rows.map((r) => ({ row: r, postcode: extractPostcode(r.address) }));
    const { places, failed } = await geocodePostcodes(withPostcode.map((x) => x.postcode));
    geocodeFailed = failed;

    const regions = new Map();
    for (const { row, postcode } of withPostcode) {
      const place = postcode ? places.get(postcode) : null;
      if (!place) {
        unplaced.push({ row, reason: unplacedReason(row.address, postcode) });
        continue;
      }
      regions.set(place.region, (regions.get(place.region) || 0) + 1);
      const kindLabel = row.kind === 'install' ? '' : `${KIND_LABELS[row.kind] || 'Job'}: `;
      mapPoints.push({
        key: row.job_key,
        lat: place.lat,
        lng: place.lng,
        title: `${kindLabel}${row.title}`,
        site: row.site_location || '',
        client: projectClientLabel(row) || '',
        days: formatInstallDays(row) || '',
        // "09:00–17:00"; left off for an all-day booking.
        time: row.install_start_time ? formatTimeRange(row.install_start_time, row.install_end_time) : '',
        firm: [row.install_company, engineerNames(row.engineer_ids, engineers)].filter(Boolean).join(': '),
        href: entryHref(row),
      });
    }
    regionCounts = [...regions].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }

  function mapNavHref(start) {
    return scheduleHref({ view: 'map', start });
  }

  const viewScreens = screenTotals(installs);
  const viewCrew = engineerHours(crewSurveys);
  const unassigned = rows.filter((r) => r.kind !== 'golive' && !(r.install_company || '').trim()).length;
  const surveysInView = rows.filter((r) => r.kind === 'survey').length;
  const goLivesInView = rows.filter((r) => r.kind === 'golive').length;
  const otherJobs = rows.filter((r) => r.source === 'job').length;

  function toggleHref(nextView) {
    // Keep the reader roughly where they were when switching views.
    return scheduleHref({ view: nextView, start: nextView === 'week' ? startOfWeek(anchor) : startOfMonth(anchor), job: '', new: '' });
  }

  return (
    <main className="project-main">
      <ProjectViewTabs current="schedule" params={params} />

      <div className="stats-strip">
        <div className="stat-tile">
          <div className="stat-value">{rows.length - goLivesInView}</div>
          <div className="stat-label">Jobs In View</div>
          <div className="stat-note">{installs.length} install{installs.length === 1 ? '' : 's'} · {surveysInView} survey{surveysInView === 1 ? '' : 's'} · {otherJobs} other · {goLivesInView} go-live{goLivesInView === 1 ? '' : 's'}</div>
        </div>
        <div className="stat-tile">
          <div className="stat-value">{viewScreens.total}</div>
          <div className="stat-label">Screens In View</div>
          {viewScreens.unestimated > 0 && (
            <div className="stat-note">{viewScreens.unestimated} not estimated</div>
          )}
        </div>
        <div className="stat-tile">
          <div className="stat-value">{viewCrew.total}</div>
          <div className="stat-label">Engineer-Hours In View</div>
          {/* Hours × engineers, from the linked surveys. A survey missing either
              number is left out rather than assumed to be one person. */}
          {viewCrew.incomplete > 0 && (
            <div className="stat-note">
              {viewCrew.incomplete} survey{viewCrew.incomplete === 1 ? '' : 's'} without an estimate
            </div>
          )}
        </div>
        <div className={`stat-tile${unassigned > 0 ? ' stat-tile-alert' : ''}`}>
          <div className="stat-value">{unassigned}</div>
          <div className="stat-label">No Team Booked</div>
          <div className="stat-note">Dated, but nobody assigned</div>
        </div>
        <div className="stat-tile">
          <div className="stat-value">{unbooked || 0}</div>
          <div className="stat-label">Open, Not Yet Booked</div>
          <div className="stat-note">Installs, counted per site</div>
        </div>
      </div>

      <ProjectFilters params={params} clients={clients} sectors={sectors} owners={owners} basePath="/projects/schedule" showSort={false} />

      <div className="schedule-toolbar">
        <div className="view-tabs">
          <a className={view === 'week' ? 'on' : ''} href={toggleHref('week')}>Week</a>
          <a className={view === 'month' ? 'on' : ''} href={toggleHref('month')}>Month</a>
          <a className={view === 'map' ? 'on' : ''} href={toggleHref('map')}>Map</a>
        </div>
        {canEdit && <a className="btn btn-primary" href={newJobHref({ date: view === 'week' && anchor >= today ? anchor : '' })}>+ New job</a>}
      </div>

      {(late || []).length > 0 && (
        <div className="panel">
          <h2>Install date has passed <span className="panel-count">{late.length}</span></h2>
          <p className="hint">
            Booked for a date that&apos;s been and gone, on work not marked complete. Either the job
            moved and the date didn&apos;t, or it&apos;s finished and nobody said so.
          </p>
          {late.map((p) => (
            <a className="sub-row" key={p.job_key} href={projectHref(p.project_id, '/projects/schedule', params)}>
              <div>
                <div className="site">
                  {p.title}
                  {p.clients?.name ? <span className="client-badge">{projectClientLabel(p)}</span> : null}
                </div>
                <div className="meta">
                  {p.site_location || 'No site set'} · {p.install_company || 'No firm booked'}
                </div>
              </div>
              <div className="count home-overdue">{formatDate(p.install_last_date || p.install_date)}</div>
            </a>
          ))}
        </div>
      )}

      {error && (
        <div className="panel">
          <p className="error-text">Could not load the schedule: {error.message}</p>
          <p className="hint">If this mentions schedule_entries, migration 057 needs running in Supabase.</p>
        </div>
      )}

      {!error && view === 'map' && (
        <div className="panel" style={{ padding: '12px 16px' }}>
          <div className="schedule-nav">
            <a className="btn btn-ghost" href={mapNavHref(addMonths(startOfMonth(anchor), -1))}>&larr; Earlier</a>
            <div className="schedule-range">
              {monthLabel(startOfMonth(anchor))}
              <a className="schedule-today" href={mapNavHref(startOfMonth(today))}>Back to today</a>
            </div>
            <a className="btn btn-ghost" href={mapNavHref(addMonths(startOfMonth(anchor), 1))}>Later &rarr;</a>
          </div>

          <div className="install-map-layout">
            <InstallMap points={mapPoints} />
            <div className="install-map-side">
              <h3>Jobs by area</h3>
              {rows.length === 0 && <p className="hint">Nothing booked this month.</p>}
              {regionCounts.length > 0 && (
                <ul className="install-map-regions">
                  {regionCounts.map((r) => (
                    <li key={r.name}>
                      <span>{r.name}</span>
                      <span className="install-map-bar" style={{ width: `${Math.max(8, (r.count / regionCounts[0].count) * 100)}%` }} />
                      <strong>{r.count}</strong>
                    </li>
                  ))}
                </ul>
              )}
              {geocodeFailed && (
                <p className="error-text">The UK postcode lookup couldn&apos;t be reached, so some UK jobs may be missing from the map. Try again shortly.</p>
              )}
              {unplaced.length > 0 && (
                <details className="install-map-unplaced">
                  <summary>{unplaced.length} job{unplaced.length === 1 ? '' : 's'} not on the map</summary>
                  <p className="hint">Add a full UK postcode or Irish Eircode to the address to place it.</p>
                  {unplaced.map(({ row, reason }) => (
                    <a className="sub-row" key={row.job_key} href={entryHref(row)}>
                      <div>
                        <div className="site">{row.title}</div>
                        <div className="meta">{row.site_location || 'No site set'} · {reason}</div>
                      </div>
                    </a>
                  ))}
                </details>
              )}
            </div>
          </div>
        </div>
      )}

      {!error && view !== 'map' && (
        <InstallCalendar
          projects={rows}
          view={view}
          anchor={anchor}
          basePath="/projects/schedule"
          params={params}
          today={today}
          firms={firms}
          engineers={engineers}
          entryHref={entryHref}
          newJobHref={newJobHref}
          extras={calendarMarks}
        />
      )}

      {(creating || editingJob) && (
        <ScheduleJobEditor
          key={editingJob?.id || 'new'}
          job={editingJob}
          defaults={{ date: params.date || '', team: params.team ?? '', engineer: params.engineer || '' }}
          clients={clients || []}
          firms={firms}
          engineers={engineers}
          projects={projectChoices}
          closeHref={closeHref}
          userId={user.id}
          actorName={actorName}
        />
      )}
      {editingId && !editingJob && (
        <div className="panel"><p className="error-text">That job couldn&apos;t be found. It may have been deleted.</p></div>
      )}
    </main>
  );
}
