import { createClient } from '../../../../lib/supabaseServer';
import { RequestLinkList } from '../../../../components/RequestLinkList';
import { canEditRole } from '../../../../lib/roles';

export const dynamic = 'force-dynamic';

// Open to every internal account. Staff see the clients they've been granted
// and can copy, preview, and open or close their forms (set_client_intake(),
// migration 060). Setting up a client's link stays in Admin → Clients.
export default async function AdminRequestLinksPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const { data: myProfile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
  const role = myProfile?.role;

  if (!canEditRole(role)) {
    return (
      <main>
        <div className="empty-state">You don't have permission to view this page.</div>
      </main>
    );
  }
  const isSuperAdmin = role === 'super_admin';

  const [{ data: clients }, { data: intakeProjects }, { data: grants }] = await Promise.all([
    // content_intake_enabled is readable once migration 068 has run.
    supabase.from('clients').select('id, name, slug, intake_enabled, content_intake_enabled').order('name', { ascending: true }),
    // Counted in memory rather than with a grouped query: PostgREST has no
    // group-by, and the number of intake projects is small enough that pulling
    // two columns is cheaper than a view. Revisit if this ever gets slow.
    // kind and parent_project_id split them: screens requests, content
    // requests from the content link, and content jobs raised automatically
    // from a screens request (those have a parent and aren't counted twice).
    supabase.from('projects').select('client_id, created_at, kind, parent_project_id').eq('source', 'intake'),
    // A staff member's own client grants (readable once migration 049 has run).
    isSuperAdmin ? Promise.resolve({ data: null }) : supabase.from('profile_clients').select('client_id').eq('profile_id', user.id),
  ]);

  const allowed = grants ? new Set(grants.map((g) => g.client_id)) : null;
  const visible = (clients || []).filter((c) => !allowed || allowed.has(c.id));

  function tally(list) {
    const out = {};
    list.forEach((p) => {
      const s = out[p.client_id] || { count: 0, last: null };
      s.count += 1;
      if (!s.last || p.created_at > s.last) s.last = p.created_at;
      out[p.client_id] = s;
    });
    return out;
  }
  const all = intakeProjects || [];
  const stats = tally(all.filter((p) => (p.kind || 'screens') === 'screens'));
  const contentStats = tally(all.filter((p) => p.kind === 'content' && !p.parent_project_id));

  const rows = visible.map((c) => ({
    ...c,
    requestCount: stats[c.id]?.count || 0,
    lastRequestAt: stats[c.id]?.last || null,
  }));

  const contentRows = visible.map((c) => ({
    ...c,
    requestCount: contentStats[c.id]?.count || 0,
    lastRequestAt: contentStats[c.id]?.last || null,
  }));
  const contentLive = contentRows.filter((r) => r.content_intake_enabled).length;

  const liveCount = rows.filter((r) => r.intake_enabled).length;
  const openSummary = liveCount === 0 ? 'No forms are open at the moment.' : `${liveCount} of ${rows.length} are open.`;

  return (
    <main>
      <div className="panel" style={{ padding: '12px 16px' }}>
        <h2>Project Request Links</h2>
        <p className="hint">
          Every client's own request form. Send a client their link and they can raise a project
          without an account — it lands in Projects tagged as a Request. {openSummary}{' '}
          Turning one off closes the form immediately; the link is kept so you can reopen it later.
          If they say they need new content, a linked content job is raised too.
        </p>
        <RequestLinkList rows={rows} isSuperAdmin={isSuperAdmin} />
      </div>

      <div className="panel" style={{ padding: '12px 16px' }}>
        <h2>Content Request Links</h2>
        <p className="hint">
          A separate form for content on its own: menus, promotions, artwork or video for screens the
          client already has. Each request lands in Content Jobs at Brief Received, tagged as a Request.
          It&apos;s switched on and off separately from the project form.{' '}
          {contentLive === 0 ? 'No content forms are open at the moment.' : `${contentLive} of ${contentRows.length} are open.`}
        </p>
        <RequestLinkList rows={contentRows} isSuperAdmin={isSuperAdmin} kind="content" />
      </div>
    </main>
  );
}
