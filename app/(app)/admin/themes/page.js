import { createClient } from '../../../../lib/supabaseServer';
import { ThemePreviewPanel } from '../../../../components/ThemePreviewPanel';

export const dynamic = 'force-dynamic';

// Super admins only, like the rest of Admin. Previewing changes nothing for
// anyone else — see components/ThemePreviewPanel.js.
export default async function AdminThemesPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: myProfile } = await supabase.from('profiles').select('role').eq('id', user.id).single();

  if (myProfile?.role !== 'super_admin') {
    return (
      <main>
        <div className="empty-state">You don't have permission to view this page.</div>
      </main>
    );
  }

  return (
    <main>
      <ThemePreviewPanel />
    </main>
  );
}
