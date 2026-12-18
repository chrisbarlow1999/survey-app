import { createClient } from '../../../../lib/supabaseServer';
import { ProjectForm } from '../../../../components/ProjectForm';
import { loadSectors } from '../../../../lib/sectors';
import { canEditRole, OWNER_ROLES } from '../../../../lib/roles';
import { loadStageNames } from '../../../../lib/stageNames';

export const dynamic = 'force-dynamic';

// New general project (migration 069). A client is optional.
export default async function NewGeneralProjectPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabase.from('profiles').select('full_name, email, role').eq('id', user.id).single();

  if (!canEditRole(profile?.role)) {
    return (
      <main>
        <div className="empty-state">You don&apos;t have permission to create projects.</div>
      </main>
    );
  }

  const [{ data: clients }, { data: owners }, { data: templates }, { data: templateTasks }, sectors, stageNames] = await Promise.all([
    supabase.from('clients').select('id, name').order('name', { ascending: true }),
    supabase.from('profiles').select('id, full_name, email').in('role', OWNER_ROLES).eq('active', true).order('full_name', { ascending: true }),
    supabase.from('project_templates').select('*').order('name', { ascending: true }),
    supabase.from('project_template_tasks').select('*').order('position', { ascending: true }),
    loadSectors(supabase),
    loadStageNames(supabase, 'general'),
  ]);

  const withTasks = (templates || []).map((t) => ({
    ...t,
    tasks: (templateTasks || []).filter((r) => r.template_id === t.id),
  }));

  return (
    <main className="project-main">
      <a className="back-link" href="/general-projects">&larr; Back to Projects</a>
      <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 18, margin: '14px 0' }}>New Project</h2>
      <div style={{ maxWidth: 920 }}>
        <ProjectForm
          kind="general"
          stageNames={stageNames}
          clients={clients || []}
          sectors={sectors}
          owners={owners || []}
          templates={withTasks}
          actorName={profile?.full_name || profile?.email || 'Unknown user'}
          userId={user.id}
        />
      </div>
    </main>
  );
}
