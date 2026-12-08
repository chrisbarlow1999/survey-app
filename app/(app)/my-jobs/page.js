import { createClient } from '../../../lib/supabaseServer';
import { formatDate } from '../../../lib/formatDate';
import { formatInstallDays } from '../../../lib/installDays';
import { formatTimeRange, addDays, todayIso } from '../../../lib/installCalendar';

export const dynamic = 'force-dynamic';

// An engineer's own jobs (migration 057): every install, survey and schedule
// job they're named on, from a week ago to three months ahead. Read through
// my_schedule(), which only ever returns jobs naming the signed-in engineer
// and only the details needed to do the job — never project notes or values.
const KIND_LABELS = { install: 'Install', survey: 'Survey', visit: 'Visit', maintenance: 'Maintenance', other: 'Job' };

function daysOf(job) {
  return [job.start_date, ...(job.extra_dates || [])].filter(Boolean).sort();
}

function mapsLink(address) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

function JobCard({ job, myName }) {
  const others = (job.engineers || []).filter((n) => n !== myName);
  const days = daysOf(job);
  return (
    <div className={`my-job${job.status === 'cancelled' ? ' cancelled' : ''}`}>
      <div className="my-job-head">
        <span className={`my-job-kind kind-${job.kind}`}>{KIND_LABELS[job.kind] || 'Job'}</span>
        <span className="my-job-time">{formatTimeRange(job.start_time, job.end_time)}</span>
        {days.length > 1 && <span className="my-job-days">{formatInstallDays({ install_date: days[0], install_extra_dates: days.slice(1) })}</span>}
        {job.status === 'cancelled' && <span className="status-pill status-warn">Cancelled</span>}
        {job.status === 'complete' && <span className="status-pill status-done">Done</span>}
      </div>
      <div className="my-job-title">{job.site_name || job.title}</div>
      {job.site_name && job.title && job.site_name !== job.title && <div className="my-job-sub">{job.title}</div>}
      {job.address && (
        <div className="my-job-line">
          <span style={{ whiteSpace: 'pre-wrap' }}>{job.address}</span>{' '}
          <a href={mapsLink(job.address)} target="_blank" rel="noreferrer">Open in Maps</a>
        </div>
      )}
      {job.contact && <div className="my-job-line">Contact: {job.contact}</div>}
      {others.length > 0 && <div className="my-job-line">With {others.join(', ')}</div>}
      {job.team && <div className="my-job-line my-job-muted">Team: {job.team}</div>}
      {job.notes && <div className="my-job-notes">{job.notes}</div>}
    </div>
  );
}

export default async function MyJobsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: me } = await supabase.from('profiles').select('full_name, email, role').eq('id', user.id).single();

  const today = todayIso();
  const from = addDays(today, -7);
  const to = addDays(today, 90);
  const { data: jobs, error } = await supabase.rpc('my_schedule', { p_from: from, p_to: to });

  if (me?.role !== 'engineer') {
    return (
      <main>
        <div className="panel">
          <h2>My jobs</h2>
          <p className="hint">This page is for engineer accounts. Jobs are planned on Projects → Install Schedule.</p>
        </div>
      </main>
    );
  }

  const myName = me.full_name || me.email;
  // One entry per day a job runs, so a two-day install is under both days.
  const byDay = new Map();
  for (const job of jobs || []) {
    for (const d of daysOf(job)) {
      if (d < from || d > to) continue;
      const list = byDay.get(d) || [];
      list.push(job);
      byDay.set(d, list);
    }
  }
  const days = [...byDay.keys()].sort();
  const upcoming = days.filter((d) => d >= today);
  const past = days.filter((d) => d < today).reverse();
  const dayName = (iso) => {
    const [y, m, d] = iso.split('-').map(Number);
    return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  };

  const dayBlock = (d) => (
    <div className="my-job-day" key={d}>
      <div className="my-job-date">
        {d === today ? 'Today' : d === addDays(today, 1) ? 'Tomorrow' : dayName(d)} <span>{formatDate(d)}</span>
      </div>
      {byDay.get(d).map((job) => <JobCard key={`${job.entry_key}-${d}`} job={job} myName={myName} />)}
    </div>
  );

  return (
    <main>
      <div className="panel">
        <h2>My jobs</h2>
        <p className="hint">Everything you&apos;re booked on for the next three months. Ask the PM if something looks wrong.</p>
        {error && <p className="error-text">Could not load your jobs. If this keeps happening, tell a super admin (migration 057 may not have been run).</p>}
        {!error && upcoming.length === 0 && <div className="empty-state">Nothing booked for you yet.</div>}
        {upcoming.map(dayBlock)}
      </div>
      {past.length > 0 && (
        <details className="panel collapsible-panel">
          <summary><h2>Last 7 days</h2></summary>
          <div className="collapsible-body">{past.map(dayBlock)}</div>
        </details>
      )}
    </main>
  );
}
