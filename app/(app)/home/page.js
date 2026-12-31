import { redirect } from 'next/navigation';
import { fromRecords } from '../../../lib/recordSource';
import { createClient } from '../../../lib/supabaseServer';
import { formatDate, formatDateTime } from '../../../lib/formatDate';
import { PROJECT_STATUSES, statusLabel, statusTone, CLOSED_STATUSES } from '../../../lib/projectStatus';
import { loadStageNames, stageNamesFor } from '../../../lib/stageNames';
import { screenTotals, screensByStatus } from '../../../lib/screenCount';
import { valueTotals, valueByStatus, formatGBP, formatGBPShort } from '../../../lib/money';
import { CollapsibleSection, SectionControls } from '../../../components/CollapsibleSection';

export const dynamic = 'force-dynamic';

const HOME_SECTION_IDS = ['home-pipeline', 'home-tasks', 'home-charges', 'home-approvals', 'home-unassigned', 'home-quiet', 'home-latest'];

// Days without a logged activity before a project counts as having gone quiet.
const QUIET_DAYS = 14;
// No panel here is a full list — each one is a prompt to go and look.
const PANEL_LIMIT = 8;

// Whole days since a timestamp, for "waiting 6 days".
function daysSince(iso) {
  if (!iso) return null;
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
}

function daysAgo(n) {
  return new Date(Date.now() - n * 86400000).toISOString();
}

export default async function HomePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  // Custom stage names for general projects (migration 070).
  const stageNames = await loadStageNames(supabase, 'general');
  const { data: profile } = await supabase
    .from('profiles').select('full_name, email, role').eq('id', user.id).single();

  // Engineers (migration 057) have no projects or records to summarise; their
  // landing page is their own jobs.
  if (profile?.role === 'engineer') redirect('/my-jobs');
  // Finance (migration 075) works in billing only.
  if (profile?.role === 'finance') redirect('/billing');

  const firstName = (profile?.full_name || '').split(' ')[0] || null;
  // Client viewers have no projects at all, so their home is just the records
  // they're allowed to see.
  const isClientViewer = profile?.role === 'client_viewer';
  const none = Promise.resolve({ data: [] });

  const today = new Date().toISOString().slice(0, 10);
  const weekEnd = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();
  const closed = `(${CLOSED_STATUSES.join(',')})`;

  const [
    { data: openProjects },
    { data: myTasks },
    { data: unassigned },
    { data: quiet },
    { data: approvals },
    { data: sheetApprovals },
    { data: recentSurveys },
    { data: recentInstalls },
    { data: recentVisits },
    { count: surveysThisMonth },
    { count: installsThisMonth },
    { count: visitsThisMonth },
  ] = await Promise.all([
    isClientViewer ? none : supabase
      .from('projects').select('id, status, due_date, owner_id, screen_count, value_gbp').eq('kind', 'screens')
      .is('archived_at', null).not('status', 'in', closed),
    isClientViewer ? none : supabase
      .from('project_tasks')
      .select('id, title, due_date, project_id, projects!inner(id, title, owner_id, archived_at)')
      .is('completed_at', null)
      .not('due_date', 'is', null)
      .lte('due_date', weekEnd)
      .eq('projects.owner_id', user.id)
      .is('projects.archived_at', null)
      .order('due_date', { ascending: true })
      .limit(PANEL_LIMIT),
    isClientViewer ? none : supabase
      .from('projects').select('id, title, created_at, clients(name)')
      .eq('source', 'intake').is('owner_id', null).is('archived_at', null)
      .order('created_at', { ascending: false }).limit(PANEL_LIMIT),
    isClientViewer ? none : supabase
      .from('projects').select('id, title, status, last_activity_at, kind, clients(name)')
      .is('archived_at', null).not('status', 'in', closed)
      .lt('last_activity_at', daysAgo(QUIET_DAYS))
      .order('last_activity_at', { ascending: true }).limit(PANEL_LIMIT),
    // Surveys out with a client: still waiting, or come back wanting changes.
    // Nothing else in the app tells you a client has responded — email is not
    // wired up — so without this a change request can sit unseen indefinitely.
    isClientViewer ? none : supabase
      .from('surveys')
      .select('id, site_location, approval_status, approval_sent_at, approval_decided_at, approval_name, clients(name)')
      .is('archived_at', null)
      .in('approval_status', ['awaiting', 'changes_requested'])
      .order('approval_sent_at', { ascending: true, nullsFirst: true })
      .limit(PANEL_LIMIT),
    // Quotes sit in the same panel as surveys: from a chasing point of view
    // they are the same job — something is out with a client and hasn't come
    // back. RLS keeps cost sheets away from client_viewer accounts entirely.
    isClientViewer ? none : supabase
      .from('cost_sheets')
      .select('id, title, total_price, approval_status, approval_sent_at, approval_decided_at, approval_name, clients(name), surveys(site_location)')
      .is('archived_at', null)
      .in('approval_status', ['awaiting', 'changes_requested'])
      .order('approval_sent_at', { ascending: true, nullsFirst: true })
      .limit(PANEL_LIMIT),
    fromRecords(supabase, 'surveys', profile?.role).select('id, site_location, submitted_at, clients(name)')
      .is('archived_at', null).order('submitted_at', { ascending: false }).limit(5),
    fromRecords(supabase, 'installations', profile?.role).select('id, site_location, submitted_at, clients(name)')
      .is('archived_at', null).order('submitted_at', { ascending: false }).limit(5),
    fromRecords(supabase, 'visits', profile?.role).select('id, site_location, submitted_at, clients(name)')
      .is('archived_at', null).order('submitted_at', { ascending: false }).limit(5),
    // Counted properly rather than derived from the capped list below — that
    // would have quietly under-reported the moment more than eight records
    // came in during a month, which is exactly the kind of wrong figure that
    // stops people trusting a dashboard. head:true fetches no rows.
    fromRecords(supabase, 'surveys', profile?.role).select('id', { count: 'exact', head: true })
      .is('archived_at', null).gte('submitted_at', monthStart),
    fromRecords(supabase, 'installations', profile?.role).select('id', { count: 'exact', head: true })
      .is('archived_at', null).gte('submitted_at', monthStart),
    fromRecords(supabase, 'visits', profile?.role).select('id', { count: 'exact', head: true })
      .is('archived_at', null).gte('submitted_at', monthStart),
  ]);

  // Surveys now billable because they haven't gone ahead in 16 weeks
  // (migration 056), flagged to the project's owner. Ones on no project, or a
  // project nobody owns, have no PM, so they go to super admins. Errors, and
  // so shows nothing, until the migration has run.
  let chargeFlags = [];
  if (!isClientViewer) {
    let q = supabase
      .from('survey_charge_flags')
      .select('survey_id, survey_date, chargeable_from, site_location, site_name, project_title, project_id')
      .order('survey_date', { ascending: true })
      .limit(PANEL_LIMIT);
    q = profile?.role === 'super_admin'
      ? q.or(`owner_id.eq.${user.id},owner_id.is.null`)
      : q.eq('owner_id', user.id);
    // Also projects and sites flagged by their own Survey date (migration 065),
    // which are dealt with on the project page rather than a survey.
    let dq = supabase
      .from('project_survey_charge_flags')
      .select('kind, flag_id, survey_date, chargeable_from, site_name, project_title, project_id')
      .order('survey_date', { ascending: true })
      .limit(PANEL_LIMIT);
    dq = profile?.role === 'super_admin'
      ? dq.or(`owner_id.eq.${user.id},owner_id.is.null`)
      : dq.eq('owner_id', user.id);
    const [{ data }, { data: dateFlags }] = await Promise.all([q, dq]);
    chargeFlags = [
      ...(data || []).map((f) => ({ ...f, key: `survey-${f.survey_id}`, href: `/dashboard/${f.survey_id}` })),
      ...(dateFlags || []).map((f) => ({
        ...f,
        key: `${f.kind}-${f.flag_id}`,
        href: `/projects/${f.project_id}`,
        site_name: f.kind === 'site' ? f.site_name : null,
        site_location: f.kind === 'project' ? 'Project survey date' : null,
      })),
    ].sort((a, b) => String(a.survey_date).localeCompare(String(b.survey_date))).slice(0, PANEL_LIMIT);
  }

  const projects = openProjects || [];
  // No "past due date" count: the go-live date is a target, not a deadline
  // (most projects pass it), so it isn't flagged anywhere.
  const mine = projects.filter((p) => p.owner_id === user.id).length;
  // Screens across open projects — the figure management asked for. Closed and
  // cancelled work is already excluded by the query above, so this is what's
  // still coming rather than what has ever been sold.
  const screens = screenTotals(projects);
  const stages = screensByStatus(projects, PROJECT_STATUSES);
  const value = valueTotals(projects);
  // Keyed by status so the two lists can be read together without a second
  // pass — same projects, same order, one row each.
  const valueStages = Object.fromEntries(valueByStatus(projects, PROJECT_STATUSES).map((v) => [v.key, v]));

  const tasks = myTasks || [];
  const overdueTasks = tasks.filter((t) => t.due_date < today);

  const recent = [
    ...(recentSurveys || []).map((r) => ({ ...r, kind: 'Survey', href: `/dashboard/${r.id}` })),
    ...(recentInstalls || []).map((r) => ({ ...r, kind: 'Install', href: `/installations/${r.id}` })),
    ...(recentVisits || []).map((r) => ({ ...r, kind: 'Visit', href: `/visits/${r.id}` })),
  ]
    .sort((a, b) => (b.submitted_at || '').localeCompare(a.submitted_at || ''))
    .slice(0, 8);

  const thisMonth = (surveysThisMonth || 0) + (installsThisMonth || 0) + (visitsThisMonth || 0);

  // Changes requested first — that one needs a person to do something. Then
  // longest-waiting, because those are the ones to chase.
  const approvalRows = [
    ...(approvals || []).map((r) => ({ ...r, kind: 'Survey', href: `/dashboard/${r.id}`, label: r.site_location })),
    ...(sheetApprovals || []).map((r) => ({
      ...r,
      kind: 'Quote',
      href: `/cost-sheets/${r.id}`,
      label: r.title || r.surveys?.site_location,
    })),
  ].sort((a, b) => {
    const rank = (r) => (r.approval_status === 'changes_requested' ? 0 : 1);
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    return (a.approval_sent_at || '').localeCompare(b.approval_sent_at || '');
  });

  return (
    <main className="project-main">
      <h1 className="home-greeting">{firstName ? `Hello, ${firstName}` : 'Hello'}</h1>
      <p className="home-sub">Here&apos;s what needs you today.</p>

      <div className="stats-strip">
        <div className="stat-tile">
          <div className="stat-value">{projects.length}</div>
          <div className="stat-label">Open Projects</div>
        </div>
        <div className="stat-tile">
          <div className="stat-value">{mine}</div>
          <div className="stat-label">Owned By You</div>
        </div>
        <div className={`stat-tile${overdueTasks.length ? ' stat-tile-alert' : ''}`}>
          <div className="stat-value">{overdueTasks.length}</div>
          <div className="stat-label">Your Overdue Tasks</div>
        </div>
        {!isClientViewer && (
          <div className="stat-tile">
            <div className="stat-value">{screens.total}</div>
            <div className="stat-label">Screens In Pipeline</div>
            {/* Shown rather than folded into the total: a projected figure that
                silently treats "nobody has estimated this" as zero is the kind
                of wrong number that stops a dashboard being trusted. */}
            {screens.unestimated > 0 && (
              <div className="stat-note">{screens.unestimated} project{screens.unestimated === 1 ? '' : 's'} not estimated</div>
            )}
          </div>
        )}
        {!isClientViewer && (
          <div className="stat-tile">
            {/* A dash, not £0, when nothing has been quoted — £0 reads as a
                priced-up pipeline worth nothing. */}
            <div className="stat-value">{value.quoted > 0 ? formatGBPShort(value.total) : '—'}</div>
            <div className="stat-label">Pipeline Value</div>
            {value.unquoted > 0 && (
              <div className="stat-note">{value.unquoted} project{value.unquoted === 1 ? '' : 's'} not quoted</div>
            )}
          </div>
        )}
        <div className="stat-tile">
          <div className="stat-value">{thisMonth}</div>
          <div className="stat-label">Submitted This Month</div>
        </div>
      </div>

      {/* Every box can be minimised to its heading, remembered on this browser. */}
      <SectionControls ids={HOME_SECTION_IDS} />

      <div className="home-grid">
        {!isClientViewer && (
          <CollapsibleSection id="home-pipeline" label="pipeline by stage">
          <div className="panel">
            <h2>Pipeline by stage</h2>
            <p className="hint">
              Open projects by where they&apos;ve got to, with the forecast screens and quoted value in
              each. Pick a stage to see what&apos;s in it.
            </p>
            {stages.length === 0 && <div className="empty-state">No open projects.</div>}
            {stages.map((s) => (
              <a className="sub-row" key={s.key} href={`/projects?status=${s.key}`}>
                <div>
                  <div className="site">
                    <span className={`status-pill status-${s.tone}`}>{s.label}</span>
                  </div>
                  <div className="meta">
                    {s.projects} project{s.projects === 1 ? '' : 's'} · {s.screens} screen{s.screens === 1 ? '' : 's'}
                    {s.unestimated > 0 ? ` · ${s.unestimated} not estimated` : ''}
                  </div>
                </div>
                <div className="count">
                  {valueStages[s.key]?.quoted > 0 ? formatGBP(valueStages[s.key].value) : '—'}
                  {valueStages[s.key]?.unquoted > 0 && (
                    <span className="schedule-screens">{valueStages[s.key].unquoted} not quoted</span>
                  )}
                </div>
              </a>
            ))}
          </div>
          </CollapsibleSection>
        )}

        {!isClientViewer && (
          <CollapsibleSection id="home-tasks" label="your tasks">
          <div className="panel">
            <h2>Your tasks {tasks.length > 0 && <span className="panel-count">{tasks.length}</span>}</h2>
            <p className="hint">Open tasks on projects you own, due within the next week.</p>
            {tasks.length === 0 && <div className="empty-state">Nothing due on your projects.</div>}
            {tasks.map((t) => {
              const overdue = t.due_date < today;
              return (
                <a className="sub-row" key={t.id} href={`/projects/${t.project_id}`}>
                  <div>
                    <div className="site">{t.title}</div>
                    <div className="meta">{t.projects?.title}</div>
                  </div>
                  <div className={`count${overdue ? ' home-overdue' : ''}`}>
                    {overdue ? 'Overdue ' : 'Due '}{formatDate(t.due_date)}
                  </div>
                </a>
              );
            })}
          </div>
          </CollapsibleSection>
        )}

        {!isClientViewer && chargeFlags.length > 0 && (
          <CollapsibleSection id="home-charges" label="surveys to charge for">
          <div className="panel charge-flag-panel">
            <h2>Surveys to charge for <span className="panel-count">{chargeFlags.length}</span></h2>
            <p className="hint">
              Surveyed over 16 weeks ago and not gone ahead, so the survey can be billed. Open one to mark
              it charged, or not charging. Counted from the survey itself, or from the Survey date on a
              project or site.
            </p>
            {chargeFlags.map((f) => (
              <a className="sub-row" key={f.key} href={f.href}>
                <div>
                  <div className="site">{f.site_name || f.site_location || 'Untitled site'}</div>
                  <div className="meta">{f.project_title || 'Not linked to a project'} · surveyed {formatDate(f.survey_date)}</div>
                </div>
                <div className="count home-overdue">Since {formatDate(f.chargeable_from)}</div>
              </a>
            ))}
          </div>
          </CollapsibleSection>
        )}

        {!isClientViewer && (
          <CollapsibleSection id="home-approvals" label="client approvals">
          <div className="panel">
            <h2>
              Client approvals
              {approvalRows.length > 0 && <span className="panel-count">{approvalRows.length}</span>}
            </h2>
            <p className="hint">Surveys sent to a client — still waiting, or back asking for changes.</p>
            {approvalRows.length === 0 && (
              <div className="empty-state">Nothing out with a client.</div>
            )}
            {approvalRows.map((s) => {
              const waiting = daysSince(s.approval_sent_at);
              const needsAction = s.approval_status === 'changes_requested';
              return (
                <a className="sub-row" key={`${s.kind}-${s.id}`} href={s.href}>
                  <div>
                    <div className="site">
                      {s.label || 'Untitled'}
                      <span className="client-badge">{s.kind}</span>
                      {s.clients?.name ? <span className="client-badge">{s.clients.name}</span> : null}
                    </div>
                    <div className="meta">
                      {needsAction
                        ? `Changes requested${s.approval_name ? ` by ${s.approval_name}` : ''}${s.approval_decided_at ? ` · ${formatDate(s.approval_decided_at)}` : ''}`
                        : `Sent ${s.approval_sent_at ? formatDate(s.approval_sent_at) : '—'}${waiting != null ? ` · waiting ${waiting} day${waiting === 1 ? '' : 's'}` : ''}`}
                    </div>
                  </div>
                  <div className="count">
                    <span className={`status-pill status-${needsAction ? 'warn' : 'active'}`}>
                      {needsAction ? 'Needs action' : 'Awaiting client'}
                    </span>
                  </div>
                </a>
              );
            })}
          </div>
          </CollapsibleSection>
        )}

        {!isClientViewer && (
          <CollapsibleSection id="home-unassigned" label="unassigned requests">
          <div className="panel">
            <h2>
              Unassigned requests
              {(unassigned || []).length > 0 && <span className="panel-count">{unassigned.length}</span>}
            </h2>
            <p className="hint">Client requests nobody has picked up yet.</p>
            {(!unassigned || unassigned.length === 0) && (
              <div className="empty-state">Every request has an owner.</div>
            )}
            {(unassigned || []).map((p) => (
              <a className="sub-row" key={p.id} href={`/projects/${p.id}`}>
                <div>
                  <div className="site">
                    {p.title}
                    {p.clients?.name ? <span className="client-badge">{p.clients.name}</span> : null}
                  </div>
                  <div className="meta">Raised {formatDateTime(p.created_at)}</div>
                </div>
                <div className="count">Unassigned</div>
              </a>
            ))}
          </div>
          </CollapsibleSection>
        )}

        {!isClientViewer && (
          <CollapsibleSection id="home-quiet" label="gone quiet">
          <div className="panel">
            <h2>
              Gone quiet
              {(quiet || []).length > 0 && <span className="panel-count">{quiet.length}</span>}
            </h2>
            <p className="hint">Open projects with nothing logged in {QUIET_DAYS} days.</p>
            {(!quiet || quiet.length === 0) && (
              <div className="empty-state">Everything open has moved recently.</div>
            )}
            {(quiet || []).map((p) => (
              <a className="sub-row" key={p.id} href={`/projects/${p.id}`}>
                <div>
                  <div className="site">
                    {p.title}
                    {p.clients?.name ? <span className="client-badge">{p.clients.name}</span> : null}
                  </div>
                  <div className="meta">Last moved {formatDate(p.last_activity_at)}</div>
                </div>
                <div className="count">
                  <span className={`status-pill status-${statusTone(p.status)}`}>{statusLabel(p.status, stageNamesFor(p, stageNames))}</span>
                </div>
              </a>
            ))}
          </div>
          </CollapsibleSection>
        )}

        <CollapsibleSection id="home-latest" label="latest from site">
        <div className="panel">
          <h2>Latest from site</h2>
          <p className="hint">The most recent surveys, installs and visits submitted.</p>
          {recent.length === 0 && <div className="empty-state">Nothing submitted yet.</div>}
          {recent.map((r) => (
            <a className="sub-row" key={`${r.kind}-${r.id}`} href={r.href}>
              <div>
                <div className="site">
                  {r.site_location || 'Untitled site'}
                  {r.clients?.name ? <span className="client-badge">{r.clients.name}</span> : null}
                </div>
                <div className="meta">{formatDateTime(r.submitted_at)}</div>
              </div>
              <div className="count">{r.kind}</div>
            </a>
          ))}
        </div>
        </CollapsibleSection>
      </div>
    </main>
  );
}
