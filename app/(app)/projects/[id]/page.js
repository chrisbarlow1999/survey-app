import { createClient } from '../../../../lib/supabaseServer';
import { ArchiveButton } from '../../../../components/ArchiveButton';
import { DeleteProjectButton } from '../../../../components/DeleteProjectButton';
import { DuplicateProjectButton } from '../../../../components/DuplicateProjectButton';
import { ProjectTaskList } from '../../../../components/ProjectTaskList';
import { formatDate, formatDateTime } from '../../../../lib/formatDate';
import { ProjectDetailsPanel } from '../../../../components/ProjectDetailsPanel';
import { ProjectNotes } from '../../../../components/ProjectNotes';
import { ProjectAttachments } from '../../../../components/ProjectAttachments';
import { parseReturnHref, backLabel, jobPath } from '../../../../lib/projectBackLink';
import { redirect } from 'next/navigation';
import { surveyInclusion, screenCountOf } from '../../../../lib/surveyScreens';
import { SurveyCountPanel } from '../../../../components/SurveyCountPanel';
import { ProjectClientPanel } from '../../../../components/ProjectClientPanel';
import { ProjectSitesPanel } from '../../../../components/ProjectSitesPanel';
import { loadSectors } from '../../../../lib/sectors';
import { CollapsibleSection, SectionControls } from '../../../../components/CollapsibleSection';
import { canEditRole, canViewBilling, OWNER_ROLES } from '../../../../lib/roles';
import { KIND_LABELS, formatTimeRange } from '../../../../lib/installCalendar';
import { ProjectSurveyChargeRow } from '../../../../components/ProjectSurveyChargeRow';
import { statusLabel, statusTone, projectKind } from '../../../../lib/projectStatus';
import { ContentProofsPanel } from '../../../../components/ContentProofsPanel';
import { GanttChart } from '../../../../components/GanttChart';
import { loadStageNames } from '../../../../lib/stageNames';
import { costSheetLabel, costSheetTone } from '../../../../lib/costSheetStatus';
import { formatGBP } from '../../../../lib/money';

export const dynamic = 'force-dynamic';

const BILLING_TONES = {
  added: 'done', updated: 'done', linked: 'done', unchanged: 'open',
  needs_review: 'warn', flagged: 'warn', skipped: 'open', error: 'no',
};
const BILLING_LABELS = {
  added: 'Added', updated: 'Updated', linked: 'Linked', unchanged: 'No change',
  needs_review: 'Needs review', flagged: 'Flagged', skipped: 'Not added', error: 'Problem',
};

// What completing the project did to CMS billing (migration 076). Shown to
// finance, super admins and PMs; the latest outcome first.
function BillingResults({ results }) {
  return (
    <div className="panel" style={{ padding: '12px 16px' }}>
      <h2 style={{ fontSize: 15 }}>CMS billing</h2>
      {results.map((r) => (
        <div className="event-row" key={r.id}>
          <div className="event-main">
            <div className="site">
              {r.site_name || 'This project'}
              <span className={`status-pill status-${BILLING_TONES[r.outcome] || 'open'}`} style={{ marginLeft: 8 }}>
                {BILLING_LABELS[r.outcome] || r.outcome}
              </span>
            </div>
            <div className="meta">{r.message}</div>
            <div className="meta">
              {formatDateTime(r.created_at)}
              {r.billing_site_id && <> · <a href={`/billing/${r.billing_site_id}`}>Open billing record</a></>}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

const SECTION_IDS = ['details', 'content-jobs', 'survey-counts', 'cost-sheets', 'sites', 'site-visits', 'client', 'attachments', 'tasks', 'site-records', 'notes'];
// Content jobs (migration 066) have none of the site, survey or install sections.
const CONTENT_SECTION_IDS = ['details', 'links', 'content', 'attachments', 'tasks', 'notes'];
// General projects (migration 069): the Gantt chart instead.
const GENERAL_SECTION_IDS = ['details', 'gantt', 'attachments', 'tasks', 'notes'];
const LIST_PATHS = { screens: '/projects', content: '/content-jobs', general: '/general-projects' };

// routeKind: which address this was opened at. /projects/<id> is 'screens';
// /content-jobs/<id> (app/(app)/content-jobs/[id]/page.js) passes 'content'.
export default async function ProjectPage({ params, searchParams, routeKind = 'screens' }) {
  const { id } = await params;
  // Where to go back to. Rebuilt from an allowlist rather than followed as
  // given — see lib/projectBackLink.js.
  const rawBack = (await searchParams)?.back;
  let backHref = !rawBack ? (LIST_PATHS[routeKind] || '/projects') : parseReturnHref(rawBack);
  const supabase = await createClient();

  const { data: project, error } = await supabase
    .from('projects')
    .select('*, clients(id, name), owner:profiles!owner_id(id, full_name, email)')
    .eq('id', id)
    .single();

  if (error || !project) {
    return (
      <main>
        <a className="back-link" href={backHref}>&larr; {backLabel(backHref)}</a>
        <div className="empty-state">Project not found, or you don't have access to view it.</div>
      </main>
    );
  }

  const kind = projectKind(project);
  const isContent = kind === 'content';
  const isGeneral = kind === 'general';
  const isScreens = kind === 'screens';
  // Each kind has its own address, so the sidebar highlights the right
  // section. A link to the other one (home, search, an old bookmark) is sent
  // on, with its query string kept.
  if (routeKind !== kind) {
    const sp = new URLSearchParams();
    Object.entries((await searchParams) || {}).forEach(([k, v]) => { if (typeof v === 'string') sp.set(k, v); });
    const qs = sp.toString();
    redirect(`${jobPath(project.id, kind)}${qs ? `?${qs}` : ''}`);
  }
  // Opened directly, a content job goes back to the content list.
  if (!rawBack) backHref = LIST_PATHS[kind];

  const { data: { user } } = await supabase.auth.getUser();
  // Custom stage names (migration 070), general projects only.
  const stageNames = isGeneral ? await loadStageNames(supabase, kind) : undefined;
  const { data: myProfile } = await supabase.from('profiles').select('full_name, email, role').eq('id', user.id).single();
  const canEdit = canEditRole(myProfile?.role);
  const actorName = myProfile?.full_name || myProfile?.email || 'Unknown user';

  const [
    { data: tasks },
    { data: activity },
    { data: surveys, error: surveysError },
    { data: installations, error: installsError },
    { data: visits, error: visitsError },
    { data: notes },
    { data: clients },
    { data: owners },
    { data: siteRows, error: sitesError },
    sectors,
    { data: chargeFlagRows },
    { data: dateFlagRows },
  ] = await Promise.all([
    supabase
      .from('project_tasks')
      .select('*')
      .eq('project_id', id)
      .order('position', { ascending: true })
      // Template tasks can share a position; keep those in the order added.
      .order('created_at', { ascending: true }),
    supabase
      .from('project_activity')
      .select('*')
      .eq('project_id', id)
      .order('created_at', { ascending: false })
      .limit(50),
    // locations comes along so the project can show what was actually
    // surveyed next to the PM's forecast — the two drifting apart is the
    // thing worth noticing.
    // '*' rather than a column list so survey_kind (migration 043) comes
    // through when it exists without breaking this page before it does.
    supabase.from('surveys').select('*').eq('project_id', id).is('archived_at', null),
    supabase.from('installations').select('id, site_location, install_date').eq('project_id', id).is('archived_at', null),
    supabase.from('visits').select('id, site_location, visit_date').eq('project_id', id).is('archived_at', null),
    supabase.from('project_notes').select('*').eq('project_id', id).order('created_at', { ascending: true }),
    supabase.from('clients').select('id, name').order('name', { ascending: true }),
    supabase.from('profiles').select('id, full_name, email').in('role', OWNER_ROLES).eq('active', true).order('full_name', { ascending: true }),
    // Errors (rather than returning nothing) until migration 044 is run; the
    // Sites panel is simply left off in that case.
    supabase.from('project_sites').select('*').eq('project_id', id).order('position', { ascending: true }).order('created_at', { ascending: true }),
    loadSectors(supabase),
    // Surveys on this project now billable (migration 056). Errors, and so
    // shows nothing, until that migration has run.
    supabase.from('survey_charge_flags').select('survey_id, survey_date, chargeable_from, site_location, site_name').eq('project_id', id),
    // The same, by the project's or a site's own Survey date (migration 065).
    supabase.from('project_survey_charge_flags').select('kind, flag_id, project_site_id, site_name, survey_date, chargeable_from').eq('project_id', id),
  ]);
  // Cost sheets for an install project: built from one of its surveys, or
  // started from scratch and linked to it (migration 072). Before 072 there's
  // no project_id column, so it falls back to the survey route alone.
  let costSheets = [];
  if (isScreens) {
    const surveyIds = (surveys || []).map((s) => s.id);
    const cols = 'id, title, reference, site_location, total_cost, total_price, approval_status, created_at, survey_id, surveys(site_location)';
    let res = await supabase.from('cost_sheets').select(cols).is('archived_at', null)
      .or(surveyIds.length ? `project_id.eq.${id},survey_id.in.(${surveyIds.join(',')})` : `project_id.eq.${id}`)
      .order('created_at', { ascending: false });
    if (res.error && surveyIds.length) {
      res = await supabase.from('cost_sheets').select(cols).is('archived_at', null)
        .in('survey_id', surveyIds).order('created_at', { ascending: false });
    }
    costSheets = res.data || [];
  }
  // What completing it did to CMS billing (migration 076), for the people
  // who can see billing. Errors, and so shows nothing, before 076 is run.
  let billingResults = [];
  if (isScreens && canViewBilling(myProfile?.role)) {
    const { data } = await supabase.from('billing_project_results')
      .select('id, site_name, billing_site_id, outcome, message, created_at')
      .eq('project_id', id)
      .order('created_at', { ascending: false })
      .limit(10);
    billingResults = data || [];
  }

  const approvedSheets = costSheets.filter((s) => s.approval_status === 'approved');
  const approvedTotal = approvedSheets.reduce((n, s) => n + (Number(s.total_price) || 0), 0);

  const chargeFlags = canEdit && isScreens ? (chargeFlagRows || []) : [];
  const dateFlags = canEdit && isScreens ? (dateFlagRows || []) : [];

  // Content jobs (migration 066). A screens project lists the content jobs made
  // for it; a content job shows what it's for. Both error, and so show nothing,
  // until 066 has run.
  const [{ data: childJobs }, { data: parentProject }, { data: linkedEvent }, { data: linkedMenuVenue }] = await Promise.all([
    isContent
      ? { data: [] }
      : supabase.from('projects').select('id, title, reference, status, content_type, due_date').eq('parent_project_id', project.id).is('archived_at', null).order('created_at', { ascending: false }),
    isContent && project.parent_project_id
      ? supabase.from('projects').select('id, title, reference, status').eq('id', project.parent_project_id).maybeSingle()
      : { data: null },
    isContent && project.event_id
      ? supabase.from('venue_events').select('id, title, event_date, end_date, event_venues(name)').eq('id', project.event_id).maybeSingle()
      : { data: null },
    isContent && project.menu_venue_id
      ? supabase.from('menu_venues').select('id, name').eq('id', project.menu_venue_id).maybeSingle()
      : { data: null },
  ]);

  const sites = await Promise.all(
    (siteRows || []).map(async (s) => ({
      ...s,
      rams_files: await Promise.all(
        (s.rams_files || []).map(async (f) => {
          const { data } = await supabase.storage.from('survey-photos').createSignedUrl(f.path, 60 * 60);
          return { ...f, url: data?.signedUrl || null };
        })
      ),
    }))
  );
  const siteNameById = Object.fromEntries(sites.map((s) => [s.id, s.site_name]));

  // Charge decisions already made by Survey date (migration 065), shown with
  // Undo so a mistake can be put back. Absent until 065 has run.
  const decidedOf = (r) => (r?.survey_charge_status
    ? { status: r.survey_charge_status, by: r.survey_charge_decided_by, at: r.survey_charge_decided_at, note: r.survey_charge_note }
    : null);
  const decidedDateCharges = !canEdit ? [] : [
    ...(decidedOf(project) ? [{ kind: 'project', id: project.id, label: 'This project', decided: decidedOf(project) }] : []),
    ...sites.filter((s) => decidedOf(s)).map((s) => ({ kind: 'site', id: s.id, label: s.site_name || 'Site', decided: decidedOf(s) })),
  ];

  // Extra visits booked by hand on the schedule (schedule_jobs, migration 057):
  // a return survey, a snagging visit, maintenance. Linked to the project, or
  // to one of its sites, from the job editor.
  const siteIds = sites.map((s) => s.id);
  let jobQuery = supabase
    .from('schedule_jobs')
    .select('id, title, kind, job_date, extra_dates, start_time, end_time, team, engineer_ids, project_site_id, site_name, status');
  jobQuery = siteIds.length
    ? jobQuery.or(`project_id.eq.${project.id},project_site_id.in.(${siteIds.join(',')})`)
    : jobQuery.eq('project_id', project.id);
  const { data: jobRows, error: jobsError } = await jobQuery
    .order('job_date', { ascending: true, nullsFirst: false })
    .order('start_time', { ascending: true, nullsFirst: false });
  const siteJobs = jobRows || [];
  const engineerIds = [...new Set(siteJobs.flatMap((j) => j.engineer_ids || []))];
  const { data: engineerRows } = engineerIds.length
    ? await supabase.from('profiles').select('id, full_name, email').in('id', engineerIds)
    : { data: [] };
  const engineerName = Object.fromEntries((engineerRows || []).map((p) => [p.id, (p.full_name || '').trim() || p.email]));
  const jobSiteName = (j) => (j.project_site_id ? siteNameById[j.project_site_id] : null) || j.site_name || null;
  // "Site A ×3 · Site B ×1": which sites have needed going back to, at a glance.
  const jobsPerSite = new Map();
  for (const j of siteJobs) {
    if (j.status === 'cancelled') continue;
    const name = jobSiteName(j) || 'No site';
    jobsPerSite.set(name, (jobsPerSite.get(name) || 0) + 1);
  }
  const surveysBySite = {};
  for (const s of surveys || []) {
    if (s.project_site_id) (surveysBySite[s.project_site_id] ||= []).push(s);
  }

  // Content for client approval (migration 067). Errors, and so the panel is
  // left off, until that migration has run.
  let proofPieces = null;
  if (isContent) {
    const [{ data: pieceRows, error: piecesError }, { data: versionRows }] = await Promise.all([
      supabase.from('content_pieces').select('*').eq('project_id', project.id).order('position', { ascending: true }).order('created_at', { ascending: true }),
      supabase.from('content_piece_versions').select('*').eq('project_id', project.id).order('version', { ascending: false }),
    ]);
    if (!piecesError) {
      const versions = versionRows || [];
      const paths = [...new Set(versions.map((v) => v.path))];
      const { data: signedRows } = paths.length
        ? await supabase.storage.from('survey-photos').createSignedUrls(paths, 60 * 60)
        : { data: [] };
      const urlFor = Object.fromEntries((signedRows || []).filter((s) => s.signedUrl).map((s) => [s.path, s.signedUrl]));
      proofPieces = (pieceRows || []).map((pc) => ({
        ...pc,
        // Newest first; versions[0] is the current one.
        versions: versions
          .filter((v) => v.piece_id === pc.id && v.version <= pc.current_version)
          .map((v) => ({ ...v, url: urlFor[v.path] || null })),
      })).filter((pc) => pc.current_version > 0);
    }
  }

  const attachments = await Promise.all(
    (project.attachments || []).map(async (a) => {
      const { data } = await supabase.storage.from('survey-photos').createSignedUrl(a.path, 60 * 60);
      return { ...a, url: data?.signedUrl || null };
    })
  );

  const ramsFiles = await Promise.all(
    (project.rams_files || []).map(async (a) => {
      const { data } = await supabase.storage.from('survey-photos').createSignedUrl(a.path, 60 * 60);
      return { ...a, url: data?.signedUrl || null };
    })
  );

  // The same decision /projects/screens makes, from the same function. If the
  // two disagreed, a project would report one figure on its own page and a
  // different one in the pipeline view.
  const inclusion = surveyInclusion(surveys || []);
  const surveyedScreens = inclusion.kept.reduce((n, s) => n + screenCountOf(s), 0);

  // A sub-query that fails here returns { data: null } without throwing, so
  // Site Records would render "Nothing linked to this project yet" — the same
  // thing it shows when the link genuinely hasn't been made. That sends you
  // looking at the wrong problem. Say it failed instead.
  const linkedError = surveysError || installsError || visitsError;

  const linked = [
    ...(surveys || []).map((r) => ({
      ...r,
      kind: r.survey_kind === 'self' ? 'Self survey' : 'Survey',
      href: `/dashboard/${r.id}`,
      date: r.survey_date,
      siteName: r.project_site_id ? siteNameById[r.project_site_id] : null,
    })),
    ...(installations || []).map((r) => ({ ...r, kind: 'Install', href: `/installations/${r.id}`, date: r.install_date })),
    ...(visits || []).map((r) => ({ ...r, kind: 'Visit', href: `/visits/${r.id}`, date: r.visit_date })),
  ];

  return (
    <main className="project-main">
      <a className="back-link" href={backHref}>&larr; {backLabel(backHref)}</a>
      <div className="toolbar">
        {canEdit && (
          <DuplicateProjectButton project={project} tasks={tasks || []} actorName={actorName} />
        )}
        {canEdit && <ArchiveButton table="projects" recordId={project.id} archived={Boolean(project.archived_at)} />}
        {canEdit && (
          <DeleteProjectButton
            projectId={project.id}
            afterHref={LIST_PATHS[kind]}
            attachmentPaths={(project.attachments || []).map((a) => a.path).filter(Boolean)}
          />
        )}
      </div>

      {project.archived_at && (
        <div className="archived-banner">
          This {isContent ? 'content job' : 'project'} is archived — it's hidden from the main list. Use Restore to bring it back.
        </div>
      )}

      {/* Two columns: the project itself on the left, the running conversation
          pinned alongside it on the right. Projects are desk work, never done
          on a phone, so the width is worth using. */}
      <div className="project-layout">
        <div className="project-col-main">
      {/* Every section can be minimised to its heading (CollapsibleSection),
          to cut the clutter when focusing on one thing. */}
      <SectionControls ids={isContent ? CONTENT_SECTION_IDS : isGeneral ? GENERAL_SECTION_IDS : SECTION_IDS} />

      <CollapsibleSection id="details" label={isContent ? 'content job details' : 'project details'}>
        <ProjectDetailsPanel
          stageNames={stageNames}
          project={project}
          clients={clients || []}
          sectors={sectors}
          owners={owners || []}
          actorName={actorName}
          canEdit={canEdit}
          surveyedScreens={surveyedScreens}
          sites={sites}
        />
      </CollapsibleSection>

      {billingResults.length > 0 && <BillingResults results={billingResults} />}

      {isGeneral && (
        <CollapsibleSection id="gantt" label="gantt chart">
          <div className="panel">
            <h2>Gantt Chart</h2>
            <p className="hint">
              The project and its tasks against the calendar. Give tasks a start and a due date to draw a
              bar; a task with only a due date shows as a milestone.
            </p>
            <GanttChart
              rows={[
                {
                  id: project.id,
                  label: project.title,
                  sub: statusLabel(project.status, stageNames),
                  start: project.start_date,
                  end: project.due_date,
                  tone: statusTone(project.status),
                  level: 0,
                },
                ...[...(tasks || [])]
                  .sort((a, b) => String(a.start_date || a.due_date || '9999').localeCompare(String(b.start_date || b.due_date || '9999')) || (a.position ?? 0) - (b.position ?? 0))
                  .map((t) => ({
                    id: t.id,
                    label: t.title,
                    start: t.start_date,
                    end: t.due_date,
                    tone: t.completed_at ? 'done' : (t.due_date && t.due_date < new Date().toISOString().slice(0, 10) ? 'warn' : 'active'),
                    done: Boolean(t.completed_at),
                    level: 1,
                  })),
              ]}
              emptyText="Nothing to chart yet. Set the project's start and due dates, or give its tasks dates, below."
            />
            <div className="gantt-legend">
              <span><i style={{ background: 'var(--accent)' }} />Planned</span>
              <span><i style={{ background: 'var(--caution)' }} />Overdue</span>
              <span><i style={{ background: 'var(--success)' }} />Done</span>
              <span><i style={{ background: 'var(--danger)', width: 2 }} />Today</span>
            </div>
          </div>
        </CollapsibleSection>
      )}

      {isContent && (
        <CollapsibleSection id="links" label="linked to">
          <div className="panel">
            <h2>Linked To</h2>
            <p className="hint">What this content is for. Set when the job is created.</p>
            {!parentProject && !linkedEvent && !linkedMenuVenue && (
              <div className="empty-state">Not linked to a screens project, event or menu venue.</div>
            )}
            {parentProject && (
              <a className="sub-row" href={`/projects/${parentProject.id}`}>
                <div>
                  <div className="site">{parentProject.title}</div>
                  <div className="meta">{parentProject.reference ? `${parentProject.reference} · ` : ''}{statusLabel(parentProject.status)}</div>
                </div>
                <div className="count">Screens project</div>
              </a>
            )}
            {linkedEvent && (
              <a className="sub-row" href="/events">
                <div>
                  <div className="site">{linkedEvent.title}</div>
                  <div className="meta">
                    {formatDate(linkedEvent.event_date)}
                    {linkedEvent.end_date && linkedEvent.end_date !== linkedEvent.event_date ? ` to ${formatDate(linkedEvent.end_date)}` : ''}
                    {linkedEvent.event_venues?.name ? ` · ${linkedEvent.event_venues.name}` : ''}
                  </div>
                </div>
                <div className="count">Event</div>
              </a>
            )}
            {linkedMenuVenue && (
              <a className="sub-row" href={`/menus/${linkedMenuVenue.id}`}>
                <div><div className="site">{linkedMenuVenue.name}</div></div>
                <div className="count">Menu venue</div>
              </a>
            )}
          </div>
        </CollapsibleSection>
      )}

      {isContent && proofPieces && (
        <CollapsibleSection id="content" label="content for approval">
          <ContentProofsPanel
            project={project}
            pieces={proofPieces}
            actorName={actorName}
            userId={user.id}
            canEdit={canEdit}
          />
        </CollapsibleSection>
      )}

      {isScreens && (canEdit || (childJobs || []).length > 0) && (
        <CollapsibleSection id="content-jobs" label="content jobs">
          <div className="panel">
            <h2>
              Content Jobs
              {(childJobs || []).length > 0 && <span className="panel-count">{childJobs.length}</span>}
            </h2>
            <p className="hint">Content being made for this project&apos;s screens.</p>
            {(childJobs || []).map((c) => (
              <a className="sub-row" key={c.id} href={jobPath(c.id, 'content')}>
                <div>
                  <div className="site">{c.title}</div>
                  <div className="meta">
                    {[c.reference, c.content_type, c.due_date ? `Due live ${formatDate(c.due_date)}` : null].filter(Boolean).join(' · ') || 'Content job'}
                  </div>
                </div>
                <div className="count">
                  <span className={`status-pill status-${statusTone(c.status)}`}>{statusLabel(c.status)}</span>
                </div>
              </a>
            ))}
            {(childJobs || []).length === 0 && <div className="empty-state">No content jobs for this project yet.</div>}
            {canEdit && (
              <div className="toolbar" style={{ margin: '10px 0 0' }}>
                <a className="btn btn-ghost" href={`/content-jobs/new?project=${project.id}`}>+ New Content Job</a>
              </div>
            )}
          </div>
        </CollapsibleSection>
      )}

      {(chargeFlags.length > 0 || dateFlags.length > 0 || decidedDateCharges.length > 0) && (
        <div className="panel charge-flag-panel">
          <h2>Survey to charge for <span className="panel-count">{chargeFlags.length + dateFlags.length}</span></h2>
          {dateFlags.map((f) => (
            <ProjectSurveyChargeRow
              key={`${f.kind}-${f.flag_id}`}
              kind={f.kind}
              id={f.flag_id}
              projectId={project.id}
              label={f.kind === 'site' ? (f.site_name || 'Site') : 'This project'}
              flag={f}
              decided={null}
              actorName={actorName}
            />
          ))}
          {decidedDateCharges.map((d) => (
            <ProjectSurveyChargeRow
              key={`decided-${d.kind}-${d.id}`}
              kind={d.kind}
              id={d.id}
              projectId={project.id}
              label={d.label}
              flag={null}
              decided={d.decided}
              actorName={actorName}
            />
          ))}
          <p className="hint">
            Surveyed over 16 weeks ago and not gone ahead, so the survey can be billed. Open it to mark it
            charged, or not charging.
          </p>
          {chargeFlags.map((f) => (
            <a className="sub-row" key={f.survey_id} href={`/dashboard/${f.survey_id}`}>
              <div>
                <div className="site">{f.site_name || f.site_location || 'Untitled site'}</div>
                <div className="meta">Surveyed {formatDate(f.survey_date)} · chargeable since {formatDate(f.chargeable_from)}</div>
              </div>
              <div className="count">Charge</div>
            </a>
          ))}
        </div>
      )}

      {isScreens && (surveys || []).length > 0 && (
        <CollapsibleSection id="survey-counts" label="survey counts">
          <SurveyCountPanel
            projectId={project.id}
            entries={inclusion.entries}
            actorName={actorName}
            readOnly={!canEdit}
          />
        </CollapsibleSection>
      )}

      {isScreens && (
        <CollapsibleSection id="cost-sheets" label="cost sheets">
          <div className="panel">
            <h2>
              Cost Sheets
              {costSheets.length > 0 && <span className="panel-count">{costSheets.length}</span>}
            </h2>
            <p className="hint">
              Quotes for this project: built from one of its surveys (use Create cost sheet on the survey),
              or started from scratch here.
              {approvedSheets.length > 0 && <> Approved so far: <strong>{formatGBP(approvedTotal)}</strong>.</>}
            </p>
            {canEdit && (
              <div className="toolbar" style={{ margin: '0 0 10px' }}>
                <a className="btn btn-primary" href={`/cost-sheets/new?project=${project.id}`}>+ New Cost Sheet</a>
              </div>
            )}
            {costSheets.length === 0 ? (
              <div className="empty-state">No cost sheets for this project yet.</div>
            ) : (
              costSheets.map((s) => {
                const marginValue = (Number(s.total_price) || 0) - (Number(s.total_cost) || 0);
                return (
                  <a className="sub-row" key={s.id} href={`/cost-sheets/${s.id}`}>
                    <div>
                      <div className="site">{s.title || s.site_location || s.surveys?.site_location || 'Untitled sheet'}</div>
                      <div className="meta">
                        {s.reference ? `${s.reference} · ` : ''}
                        {s.survey_id ? `From the survey at ${s.surveys?.site_location || 'a site'}` : 'From scratch'}
                        {` · raised ${formatDate(s.created_at)}`}
                        {canEdit && Number(s.total_price) > 0 ? ` · margin ${formatGBP(marginValue)}` : ''}
                      </div>
                    </div>
                    <div className="count">
                      <span className={`status-pill status-${costSheetTone(s.approval_status)}`}>{costSheetLabel(s.approval_status)}</span>
                      <span className="schedule-screens">{formatGBP(s.total_price)}</span>
                    </div>
                  </a>
                );
              })
            )}
          </div>
        </CollapsibleSection>
      )}

      {isScreens && !sitesError && (
        <CollapsibleSection id="sites" label="sites">
          <ProjectSitesPanel
            project={project}
            sites={sites}
            surveysBySite={surveysBySite}
            actorName={actorName}
            readOnly={!canEdit}
          />
        </CollapsibleSection>
      )}

      {isScreens && <CollapsibleSection id="site-visits" label="additional site visits">
        <div className="panel">
          <h2>
            Additional Site Visits
            {siteJobs.length > 0 && <span className="panel-count">{siteJobs.length}</span>}
          </h2>
          <p className="hint">
            Extra jobs booked on the schedule for this project or its sites: return surveys, visits,
            maintenance. Add one from the schedule (+ New job) and pick this project. Click one to open it there.
          </p>
          {jobsError && (
            <p className="error-text">
              Could not load the schedule&apos;s jobs: {jobsError.message}. This section is empty because the
              query failed, not because none are booked.
            </p>
          )}
          {!jobsError && siteJobs.length === 0 && (
            <div className="empty-state">No additional visits booked for this project.</div>
          )}
          {jobsPerSite.size > 1 && (
            <p className="hint" style={{ marginTop: 0 }}>
              {[...jobsPerSite.entries()].map(([name, n]) => `${name} ×${n}`).join(' · ')}
            </p>
          )}
          {siteJobs.map((j) => {
            const extraDays = (j.extra_dates || []).length;
            const people = (j.engineer_ids || []).map((eid) => engineerName[eid]).filter(Boolean);
            const meta = [
              j.job_date
                ? `${formatDate(j.job_date)}${extraDays ? ` (+${extraDays} more day${extraDays === 1 ? '' : 's'})` : ''} · ${formatTimeRange(j.start_time, j.end_time)}`
                : 'Not dated yet',
              jobSiteName(j) ? `Site: ${jobSiteName(j)}` : null,
              j.team || null,
              people.length ? people.join(', ') : null,
            ].filter(Boolean).join(' · ');
            return (
              <a
                className="sub-row"
                key={j.id}
                href={`/projects/schedule?job=${j.id}`}
                style={j.status === 'cancelled' ? { opacity: 0.55 } : undefined}
              >
                <div>
                  <div className="site">
                    {j.title}
                    <span className={`cal-job-kind kind-${j.kind}`}>{KIND_LABELS[j.kind] || 'Job'}</span>
                  </div>
                  <div className="meta">{meta}</div>
                </div>
                <div className="count">
                  {j.status === 'complete' ? 'Done' : j.status === 'cancelled' ? 'Cancelled' : 'Planned'}
                </div>
              </a>
            );
          })}
        </div>
      </CollapsibleSection>}

      {isScreens && <CollapsibleSection id="client" label="client view">
        <ProjectClientPanel
          project={project}
          ramsFiles={ramsFiles}
          siteCount={sites.length}
          actorName={actorName}
          readOnly={!canEdit}
        />
      </CollapsibleSection>}

      <CollapsibleSection id="attachments" label="attachments">
        <ProjectAttachments
          projectId={project.id}
          attachments={attachments}
          existing={project.attachments || []}
          actorName={actorName}
          readOnly={!canEdit}
        />
      </CollapsibleSection>

      <CollapsibleSection id="tasks" label="tasks">
        <ProjectTaskList
          withStartDates={isGeneral}
          projectId={project.id}
          tasks={tasks || []}
          actorName={actorName}
          readOnly={!canEdit}
        />
      </CollapsibleSection>

      {isScreens && <CollapsibleSection id="site-records" label="site records">
      <div className="panel">
        <h2>Site Records</h2>
        <p className="hint">
          Surveys, installs and visits linked to this project. Link them from the record's own page —
          engineers submitting the public forms have no way to know which project a job belongs to.
        </p>
        {linkedError && (
          <p className="error-text">
            Could not load linked records: {linkedError.message}. This section is empty because the
            query failed, not because nothing is linked.
          </p>
        )}
        {!linkedError && linked.length === 0 && (
          <div className="empty-state">Nothing linked to this project yet.</div>
        )}
        {linked.map((r) => (
          <a className="sub-row" key={`${r.kind}-${r.id}`} href={r.href}>
            <div>
              <div className="site">{r.site_location || 'Untitled site'}</div>
              <div className="meta">
                {r.date ? formatDate(r.date) : '—'}
                {r.siteName ? ` · Site: ${r.siteName}` : ''}
              </div>
            </div>
            <div className="count">{r.kind}</div>
          </a>
        ))}
      </div>
      </CollapsibleSection>}

      {/* Collapsed by default — the trail matters when you're checking what
          happened, not every time you open a project. A native <details> keeps
          this page a server component: no client JS, and it's keyboard
          accessible for free. */}
      <details className="panel collapsible-panel">
        <summary>
          <h2>Activity</h2>
          {activity && activity.length > 0 && <span className="panel-count">{activity.length}</span>}
        </summary>
        <div className="collapsible-body">
          {(!activity || activity.length === 0) && <div className="empty-state">No activity recorded yet.</div>}
          {activity && activity.length > 0 && (
            <div className="activity-list">
              {activity.map((a) => (
                <div className="activity-row" key={a.id}>
                  <div className="activity-main">
                    <span className="activity-action">{a.action}</span>
                    {a.detail ? <span className="activity-detail"> — {a.detail}</span> : null}
                  </div>
                  <div className="activity-meta">{a.actor_name} · {formatDateTime(a.created_at)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </details>
        </div>

        <aside className="project-col-side">
          <CollapsibleSection id="notes" label="notes">
            <ProjectNotes
              projectId={project.id}
              notes={notes || []}
              currentUserId={user.id}
              isSuperAdmin={myProfile?.role === 'super_admin'}
              actorName={actorName}
              readOnly={!canEdit}
            />
          </CollapsibleSection>
        </aside>
      </div>
    </main>
  );
}
