import { createClient } from '../../../../lib/supabaseServer';
import { ProjectForm } from '../../../../components/ProjectForm';
import { loadSectors } from '../../../../lib/sectors';
import { canEditRole, OWNER_ROLES } from '../../../../lib/roles';
import { CLOSED_STATUSES } from '../../../../lib/projectStatus';

export const dynamic = 'force-dynamic';

// New content job (migration 066). ?project=<id> or ?event=<id> starts it
// linked to that screens project or event, with its client chosen.
export default async function NewContentJobPage({ searchParams }) {
  const params = (await searchParams) || {};
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabase.from('profiles').select('full_name, email, role').eq('id', user.id).single();

  if (!canEditRole(profile?.role)) {
    return (
      <main>
        <div className="empty-state">You don&apos;t have permission to create content jobs.</div>
      </main>
    );
  }

  // Events from a fortnight ago onwards: content is made ahead, and one
  // that has just run may still need a job raised after the fact.
  const since = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);

  const [{ data: clients }, { data: owners }, { data: templates }, { data: templateTasks }, sectors, { data: projects }, { data: eventRows }, { data: venues }] = await Promise.all([
    supabase.from('clients').select('id, name').order('name', { ascending: true }),
    supabase.from('profiles').select('id, full_name, email').in('role', OWNER_ROLES).eq('active', true).order('full_name', { ascending: true }),
    supabase.from('project_templates').select('*').order('name', { ascending: true }),
    supabase.from('project_template_tasks').select('*').order('position', { ascending: true }),
    loadSectors(supabase),
    supabase.from('projects').select('id, title, reference, client_id')
      .eq('kind', 'screens').is('archived_at', null)
      .not('status', 'in', `(${CLOSED_STATUSES.join(',')})`)
      .order('created_at', { ascending: false }).limit(500),
    supabase.from('venue_events').select('id, title, event_date, end_date, event_venues!inner(client_id, name)')
      .neq('status', 'dismissed')
      .or(`event_date.gte.${since},end_date.gte.${since}`)
      .order('event_date', { ascending: true }).limit(500),
    supabase.from('menu_venues').select('id, name, client_id').is('archived_at', null).order('name', { ascending: true }),
  ]);

  const withTasks = (templates || []).map((t) => ({
    ...t,
    tasks: (templateTasks || []).filter((r) => r.template_id === t.id),
  }));
  const events = (eventRows || []).map((e) => ({
    id: e.id, title: e.title, event_date: e.event_date,
    client_id: e.event_venues?.client_id, venue: e.event_venues?.name,
  }));

  // Prefill from ?project= / ?event=, only if it's one this person can see.
  const initial = {};
  const fromProject = params.project && (projects || []).find((p) => p.id === params.project);
  const fromEvent = params.event && events.find((e) => e.id === params.event);
  if (fromProject) Object.assign(initial, { clientId: fromProject.client_id, parentProjectId: fromProject.id });
  if (fromEvent) Object.assign(initial, { clientId: fromEvent.client_id, eventId: fromEvent.id, contentType: 'Event artwork', title: fromEvent.title });

  return (
    <main className="project-main">
      <a className="back-link" href="/content-jobs">&larr; Back to Content Jobs</a>
      <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 18, margin: '14px 0' }}>New Content Job</h2>
      <div style={{ maxWidth: 920 }}>
        <ProjectForm
          kind="content"
          clients={clients || []}
          sectors={sectors}
          owners={owners || []}
          templates={withTasks}
          parentProjects={projects || []}
          events={events}
          menuVenues={venues || []}
          initial={initial}
          actorName={profile?.full_name || profile?.email || 'Unknown user'}
          userId={user.id}
        />
      </div>
    </main>
  );
}
