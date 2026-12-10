import { formatDate } from '../lib/formatDate';
import { projectClientLabel } from '../lib/sectors';
import { engineerNames, isInternalTeam } from '../lib/engineers';
import {
  UNASSIGNED,
  GO_LIVE_LANE,
  KIND_LABELS,
  DAY_NAMES,
  lanesFor,
  bucketByDayAndCompany,
  countsForDay,
  formatTimeRange,
  weekDays,
  buildMonthGrid,
  monthLabel,
  addDays,
  addMonths,
  startOfWeek,
  startOfMonth,
} from '../lib/installCalendar';
import { extrasByDate } from '../lib/calendarExtras';

// Bank holidays, special days and birthdays (lib/calendarExtras.js), as small
// labels under a day's date. A bank holiday is worth seeing before booking
// work on it; birthdays and special days are for the team.
function DayMarks({ marks }) {
  if (!marks?.length) return null;
  return (
    <span className="cal-marks">
      {marks.map((m) => (
        <span className={`cal-mark mark-${m.kind}`} key={`${m.kind}-${m.title}`} title={m.kind === 'bank' ? `Bank holiday: ${m.title}` : m.title}>
          {m.kind === 'birthday' ? '🎂 ' : ''}{m.title}
        </span>
      ))}
    </span>
  );
}

// The schedule: who is going where, and when.
//
// Two views of the same entries (installs, booked surveys and schedule jobs —
// the schedule_entries view, migration 057). Month answers "which days are
// stacked"; week answers "who is out that day, and could they take another
// job while they're there". A row per team; our own team splits into a row per
// engineer, so who's free and who's double-booked is visible.
//
// A server component — every control is a link, so the view, the week you're
// looking at and the filters all live in the URL and can be shared.
//
//   entryHref(row)    where a job block links to: the project, or the job editor
//   newJobHref(opts)  link for adding a job on a given day / team / engineer
//   engineers         [{ id, name, active }] for the per-engineer rows

// Every block carries a tag saying what kind of work it is, coloured the same
// way as on the office screen: install blue, go-live green, survey pink.
const KIND_TAGS = KIND_LABELS;

// Lane colours are assigned by position in the lane list, so a team keeps the
// same colour across both views and across weeks. The go-live row is always
// green, to match its tag.
function laneClass(name, index) {
  if (name === GO_LIVE_LANE) return 'lane-golive';
  return name === UNASSIGNED ? 'lane-none' : `lane-${index % 5}`;
}

function navHref(basePath, params, patch) {
  const sp = new URLSearchParams();
  ['q', 'client', 'sector', 'status', 'owner', 'archived'].forEach((k) => {
    if (params?.[k]) sp.set(k, params[k]);
  });
  Object.entries(patch).forEach(([k, v]) => {
    if (v) sp.set(k, v);
  });
  const qs = sp.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

// Two jobs for one engineer on one day clash if their times overlap, or if
// either has no time (so could be any time of day).
function clashes(jobs) {
  for (let i = 0; i < jobs.length; i++) {
    for (let k = i + 1; k < jobs.length; k++) {
      const a = jobs[i];
      const b = jobs[k];
      if (!a.install_start_time || !b.install_start_time) return true;
      const aEnd = a.install_end_time || '23:59';
      const bEnd = b.install_end_time || '23:59';
      if (a.install_start_time < bEnd && b.install_start_time < aEnd) return true;
    }
  }
  return false;
}

function JobBlock({ job, laneCls, entryHref, engineers, forEngineer }) {
  const time = formatTimeRange(job.install_start_time, job.install_end_time);
  const tag = KIND_TAGS[job.kind];
  const ids = job.engineer_ids || [];
  // On an engineer's own row, name who they're with; on a team row, name
  // everyone going.
  const people = forEngineer
    ? engineerNames(ids.filter((id) => id !== forEngineer), engineers)
    : engineerNames(ids, engineers);
  return (
    <a className={`cal-job ${laneCls}${job.site_id ? ' site-job' : ''}${job.status === 'cancelled' ? ' cancelled' : ''}`} href={entryHref(job)}>
      <span className="cal-job-time">
        {time}
        {tag && <span className={`cal-job-kind kind-${job.kind}`}>{tag}</span>}
      </span>
      {job.installDayCount > 1 && (
        <span className="cal-job-day">Day {job.installDay} of {job.installDayCount}</span>
      )}
      <span className="cal-job-title">{job.title}</span>
      {/* Site and client are the point of the whole view: this is what lets
          you see that SCCI is already in Nottingham that day. */}
      <span className="cal-job-meta">
        {[job.site_location, projectClientLabel(job)].filter(Boolean).join(' · ') || 'No site set'}
      </span>
      {people && <span className="cal-job-meta">{forEngineer ? `With ${people}` : people}</span>}
      {job.kind === 'golive' && job.install_team && (
        <span className="cal-job-meta">Installed by {job.install_team}</span>
      )}
      {job.screen_count != null && (job.kind === 'install' || job.kind === 'golive') && (
        <span className="cal-job-meta">{job.screen_count} screen{job.screen_count === 1 ? '' : 's'}</span>
      )}
    </a>
  );
}

export function InstallCalendar({ projects, view, anchor, basePath, params, today, firms, engineers = [], entryHref, newJobHref, extras = [] }) {
  const rows = projects || [];
  const marksOn = extrasByDate(extras);
  const isBankHoliday = (d) => (marksOn.get(d) || []).some((m) => m.kind === 'bank');
  const byDay = bucketByDayAndCompany(rows);
  const lanes = lanesFor(rows, firms);

  // ---------------- month ----------------
  if (view === 'month') {
    const grid = buildMonthGrid(anchor);
    const prev = addMonths(grid.monthStart, -1);
    const next = addMonths(grid.monthStart, 1);

    return (
      <div className="panel" style={{ padding: '12px 16px' }}>
        <div className="schedule-nav">
          <a className="btn btn-ghost" href={navHref(basePath, params, { view: 'month', start: prev })}>&larr; Earlier</a>
          <div className="schedule-range">
            {monthLabel(grid.monthStart)}
            <a className="schedule-today" href={navHref(basePath, params, { view: 'month', start: startOfMonth(today) })}>
              Back to today
            </a>
          </div>
          <a className="btn btn-ghost" href={navHref(basePath, params, { view: 'month', start: next })}>Later &rarr;</a>
        </div>

        <div className="cal-month">
          {DAY_NAMES.map((d) => <div className="cal-month-dayname" key={d}>{d}</div>)}
          {grid.weeks.flat().map((cell) => {
            const { total, byCompany } = countsForDay(byDay, cell.iso);
            const isToday = cell.iso === today;
            return (
              <a
                className={`cal-month-cell${cell.inMonth ? '' : ' outside'}${isToday ? ' today' : ''}${total > 0 ? ' has-jobs' : ''}${isBankHoliday(cell.iso) ? ' bank-holiday' : ''}`}
                key={cell.iso}
                // Clicking a day opens the week it sits in, which is where the
                // times and site names are.
                href={navHref(basePath, params, { view: 'week', start: startOfWeek(cell.iso) })}
              >
                <span className="cal-month-date">
                  {Number(cell.iso.slice(8, 10))}
                  {total > 0 && <span className="cal-month-total">{total}</span>}
                </span>
                <DayMarks marks={marksOn.get(cell.iso)} />
                {byCompany.map((c) => {
                  const idx = lanes.indexOf(c.name);
                  return (
                    <span className={`cal-chip ${laneClass(c.name, idx)}`} key={c.name}>
                      {c.name === UNASSIGNED ? 'Unassigned' : c.name === GO_LIVE_LANE ? 'Go-live' : c.name} {c.count}
                    </span>
                  );
                })}
              </a>
            );
          })}
        </div>
      </div>
    );
  }

  // ---------------- week ----------------
  const weekStart = startOfWeek(anchor);
  const days = weekDays(weekStart);
  const prev = addDays(weekStart, -7);
  const next = addDays(weekStart, 7);
  const activeEngineers = engineers.filter((e) => e.active);
  const laneJobs = (name, d) => byDay.get(d)?.get(name) || [];

  // Only draw a team that has work this week — an empty grid of every firm is
  // noise — except our own team when we have named engineers: their rows are
  // how you see who's free.
  const activeLanes = lanes.filter((name) =>
    days.some((d) => laneJobs(name, d).length > 0) || (isInternalTeam(name) && activeEngineers.length > 0)
  );

  // The rows under one team: the team itself, or for our own team one row per
  // engineer, plus a row for jobs nobody has been named on yet.
  function rowsFor(name) {
    if (!isInternalTeam(name) || activeEngineers.length === 0) {
      return [{ key: name, label: name === UNASSIGNED ? 'Unassigned' : name, jobsOn: (d) => laneJobs(name, d) }];
    }
    const named = engineers.filter((e) => e.active || days.some((d) => laneJobs(name, d).some((j) => (j.engineer_ids || []).includes(e.id))));
    const out = named.map((e) => ({
      key: `${name}:${e.id}`,
      label: e.name,
      team: name,
      engineerId: e.id,
      jobsOn: (d) => laneJobs(name, d).filter((j) => (j.engineer_ids || []).includes(e.id)),
    }));
    if (days.some((d) => laneJobs(name, d).some((j) => !(j.engineer_ids || []).length))) {
      out.push({ key: `${name}:none`, label: `${name} · nobody named`, team: name, jobsOn: (d) => laneJobs(name, d).filter((j) => !(j.engineer_ids || []).length) });
    }
    return out;
  }

  return (
    <div className="panel" style={{ padding: '12px 16px' }}>
      <div className="schedule-nav">
        <a className="btn btn-ghost" href={navHref(basePath, params, { view: 'week', start: prev })}>&larr; Earlier</a>
        <div className="schedule-range">
          Week of {formatDate(weekStart)}
          <a className="schedule-today" href={navHref(basePath, params, { view: 'week', start: startOfWeek(today) })}>
            Back to today
          </a>
        </div>
        <a className="btn btn-ghost" href={navHref(basePath, params, { view: 'week', start: next })}>Later &rarr;</a>
      </div>

      <div className="cal-scroll">
        <div className="cal-week">
          <div className="cal-corner" />
          {days.map((d, i) => {
            const { total } = countsForDay(byDay, d);
            return (
              <div className={`cal-week-head${d === today ? ' today' : ''}${isBankHoliday(d) ? ' bank-holiday' : ''}`} key={d}>
                <span className="cal-week-dayname">{DAY_NAMES[i]}</span>
                <span className="cal-week-date">{formatDate(d).slice(0, 5)}</span>
                <DayMarks marks={marksOn.get(d)} />
                {/* The busy-day signal, across every team. */}
                {total > 0 && <span className="cal-week-count">{total} job{total === 1 ? '' : 's'}</span>}
              </div>
            );
          })}

          {activeLanes.length === 0 && (
            <div className="cal-empty-week">Nothing booked this week.</div>
          )}

          {activeLanes.flatMap((name) => {
            const idx = lanes.indexOf(name);
            const cls = laneClass(name, idx);
            return rowsFor(name).map((row) => {
              const weekTotal = days.reduce((n, d) => n + row.jobsOn(d).length, 0);
              return (
                <div className="cal-lane-row" key={row.key}>
                  <div className={`cal-lane-head ${cls}${row.engineerId ? ' engineer' : ''}`}>
                    <span className="cal-lane-name">{row.label}</span>
                    <span className="cal-lane-count">
                      {row.engineerId ? `${row.team} · ` : ''}{weekTotal ? `${weekTotal} this week` : 'Free this week'}
                    </span>
                  </div>
                  {days.map((d) => {
                    const jobs = row.jobsOn(d);
                    const clash = row.engineerId && jobs.length > 1 && clashes(jobs);
                    return (
                      <div className={`cal-cell${jobs.length > 1 ? ' multi' : ''}${clash ? ' clash' : ''}`} key={`${row.key}-${d}`}>
                        {/* For an engineer, two jobs whose times overlap is a
                            mistake to fix. For a firm, two jobs on one day is
                            the opening the whole view exists for: they're
                            already out, so a nearby site may fit around them. */}
                        {clash && <span className="cal-cell-flag clash">Double-booked</span>}
                        {!clash && jobs.length > 1 && (
                          <span className="cal-cell-flag">{jobs.length} jobs{row.engineerId ? '' : ' — already out'}</span>
                        )}
                        {jobs.map((p) => (
                          <JobBlock
                            key={`${p.job_key}-${p.installDay || 1}`}
                            job={p}
                            laneCls={cls}
                            entryHref={entryHref}
                            engineers={engineers}
                            forEngineer={row.engineerId}
                          />
                        ))}
                        {newJobHref && name !== GO_LIVE_LANE && (
                          <a
                            className="cal-cell-add"
                            href={newJobHref({ date: d, team: name === UNASSIGNED ? '' : name, engineer: row.engineerId })}
                            title={`Add a job on ${formatDate(d)}${row.engineerId ? ` for ${row.label}` : ''}`}
                            aria-label="Add a job"
                          >
                            +
                          </a>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            });
          })}
        </div>
      </div>
    </div>
  );
}
