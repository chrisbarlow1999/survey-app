import { createClient } from '../../../../lib/supabaseServer';
import { ArchiveButton } from '../../../../components/ArchiveButton';
import { DeleteProjectButton } from '../../../../components/DeleteProjectButton';
import { DuplicateProjectButton } from '../../../../components/DuplicateProjectButton';
import { ProjectTaskList } from '../../../../components/ProjectTaskList';
import { formatDate, formatDateTime } from '../../../../lib/formatDate';
import { ProjectDetailsPanel } from '../../../../components/ProjectDetailsPanel';
import { ProjectNotes } from '../../../../components/ProjectNotes';
import { ProjectAttachments } from '../../../../components/ProjectAttachments';
import { parseReturnHref, backLabel } from '../../../../lib/projectBackLink';
import { surveyInclusion, screenCountOf } from '../../../../lib/surveyScreens';
import { SurveyCountPanel } from '../../../../components/SurveyCountPanel';
import { ProjectClientPanel } from '../../../../components/ProjectClientPanel';
import { ProjectSitesPanel } from '../../../../components/ProjectSitesPanel';
import { loadSectors } from '../../../../lib/sectors';
import { CollapsibleSection, SectionControls } from '../../../../components/CollapsibleSection';
import { canEditRole, OWNER_ROLES } from '../../../../lib/roles';

export const dynamic = 'force-dynamic';

const SECTION_IDS = ['details', 'survey-counts', 'sites', 'client', 'attachments', 'tasks', 'site-records', 'notes'];

export default async function ProjectPage({ params, searchParams }) {
  const { id } = await params;
  // Where to go back to. Rebuilt from an allowlist rather than followed as
  // given — see lib/projectBackLink.js.
  const backHref = parseReturnHref((await searchParams)?.back);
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

  const { data: { user } } = await supabase.auth.getUser();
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
  ]);
  const chargeFlags = canEdit ? (chargeFlagRows || []) : [];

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
  const surveysBySite = {};
  for (const s of surveys || []) {
    if (s.project_site_id) (surveysBySite[s.project_site_id] ||= []).push(s);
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
            attachmentPaths={(project.attachments || []).map((a) => a.path).filter(Boolean)}
          />
        )}
      </div>

      {project.archived_at && (
        <div className="archived-banner">
          This project is archived — it's hidden from the main list. Use Restore to bring it back.
        </div>
      )}

      {/* Two columns: the project itself on the left, the running conversation
          pinned alongside it on the right. Projects are desk work, never done
          on a phone, so the width is worth using. */}
      <div className="project-layout">
        <div className="project-col-main">
      {/* Every section can be minimised to its heading (CollapsibleSection),
          to cut the clutter when focusing on one thing. */}
      <SectionControls ids={SECTION_IDS} />

      <CollapsibleSection id="details" label="project details">
        <ProjectDetailsPanel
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

      {chargeFlags.length > 0 && (
        <div className="panel charge-flag-panel">
          <h2>Survey to charge for <span className="panel-count">{chargeFlags.length}</span></h2>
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

      {(surveys || []).length > 0 && (
        <CollapsibleSection id="survey-counts" label="survey counts">
          <SurveyCountPanel
            projectId={project.id}
            entries={inclusion.entries}
            actorName={actorName}
            readOnly={!canEdit}
          />
        </CollapsibleSection>
      )}

      {!sitesError && (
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

      <CollapsibleSection id="client" label="client view">
        <ProjectClientPanel
          project={project}
          ramsFiles={ramsFiles}
          siteCount={sites.length}
          actorName={actorName}
          readOnly={!canEdit}
        />
      </CollapsibleSection>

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
          projectId={project.id}
          tasks={tasks || []}
          actorName={actorName}
          readOnly={!canEdit}
        />
      </CollapsibleSection>

      <CollapsibleSection id="site-records" label="site records">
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
      </CollapsibleSection>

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
