import { createClient } from '../../../../lib/supabaseServer';
import { NewCostSheetForm } from '../../../../components/NewCostSheetForm';
import { canEditRole } from '../../../../lib/roles';

export const dynamic = 'force-dynamic';

// A blank cost sheet, not built from a survey (migration 071). Lines are added
// on the sheet itself, from the price list or by hand.
export default async function NewCostSheetPage({ searchParams }) {
  const params = (await searchParams) || {};
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single();

  if (!canEditRole(profile?.role)) {
    return (
      <main>
        <a className="back-link" href="/cost-sheets">&larr; Back to Cost Sheets</a>
        <div className="empty-state">You don&apos;t have permission to create cost sheets.</div>
      </main>
    );
  }

  // Install projects it can be for (migration 072). Started from a project's
  // page (?project=), that project and its client are filled in.
  const [{ data: clients }, { data: projects }] = await Promise.all([
    supabase.from('clients').select('id, name').order('name', { ascending: true }),
    supabase.from('projects').select('id, title, reference, client_id, site_location')
      .eq('kind', 'screens').is('archived_at', null).order('created_at', { ascending: false }).limit(1000),
  ]);
  const fromProject = params.project ? (projects || []).find((p) => p.id === params.project) : null;

  return (
    <main className="project-main">
      {fromProject
        ? <a className="back-link" href={`/projects/${fromProject.id}`}>&larr; Back to {fromProject.title}</a>
        : <a className="back-link" href="/cost-sheets">&larr; Back to Cost Sheets</a>}
      <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 18, margin: '14px 0' }}>New Cost Sheet</h2>
      <div style={{ maxWidth: 720 }}>
        <NewCostSheetForm
          clients={clients || []}
          projects={projects || []}
          userId={user.id}
          initialClientId={fromProject?.client_id || params.client || ''}
          initialProject={fromProject}
        />
      </div>
    </main>
  );
}
