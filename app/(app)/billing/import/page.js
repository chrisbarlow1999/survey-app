import { redirect } from 'next/navigation';
import { createClient } from '../../../../lib/supabaseServer';
import { canManageBilling } from '../../../../lib/roles';
import { fetchAll } from '../../../../lib/fetchAll';
import { BillingImport } from '../../../../components/billing/BillingImport';

export const dynamic = 'force-dynamic';

// Import existing sites onto the billing list (phase 5). Finance and super
// admins only.
export default async function BillingImportPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
  if (!canManageBilling(profile?.role)) redirect('/billing');

  const [clients, sectors, jobs, cards, sites] = await Promise.all([
    fetchAll(() => supabase.from('clients').select('id, name').order('name', { ascending: true }).order('id', { ascending: true })),
    fetchAll(() => supabase.from('client_sectors').select('id, name, client_id').order('id', { ascending: true })),
    supabase.from('billing_jobs').select('id, name').order('name', { ascending: true }),
    supabase.from('rate_cards').select('id, name').order('name', { ascending: true }),
    fetchAll(() => supabase.from('billing_sites').select('id, client_id, site_name').order('id', { ascending: true })),
  ]);
  const error = clients.error || sectors.error || jobs.error || cards.error || sites.error;

  return (
    <main>
      <a className="back-link" href="/billing">&larr; Billing list</a>
      <div className="panel" style={{ padding: 16 }}>
        <h2>Import sites</h2>
        <p className="hint">
          For loading the sites you already bill. Fill in the template (one row per site), then check it here:
          every row is checked and shown before anything is saved. Rows with problems are left out, sites
          already on the list are refused, and imported sites start in Needs review.
        </p>
        <p><a className="btn" href="/api/billing/import-template">Download the blank template</a></p>
        {error ? (
          <p className="error-text">Could not load what the import checks against: {error.message}</p>
        ) : (
          <BillingImport
            reference={{
              clients: clients.data,
              sectors: sectors.data,
              jobs: jobs.data || [],
              rateCards: cards.data || [],
              existingSites: sites.data,
            }}
          />
        )}
      </div>
    </main>
  );
}
