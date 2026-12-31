import { redirect } from 'next/navigation';
import { createClient } from '../../../../lib/supabaseServer';
import { canManageBilling } from '../../../../lib/roles';
import { loadRateCards } from '../../../../lib/billing';
import { BillingSetup } from '../../../../components/billing/BillingSetup';

export const dynamic = 'force-dynamic';

// Billing setup (migration 075): jobs, rate cards, which sectors are billed,
// and the settings. Finance and super admins only; the database refuses
// anyone else's changes whatever this page shows.
export default async function BillingSetupPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
  if (!canManageBilling(profile?.role)) redirect('/billing');

  const [settingsRes, jobsRes, rate, sectorsRes, clientsRes, sectorSettingsRes] = await Promise.all([
    supabase.from('billing_settings').select('*').eq('id', true).maybeSingle(),
    supabase.from('billing_jobs').select('id, name, reference, active').order('name', { ascending: true }),
    loadRateCards(supabase),
    supabase.from('client_sectors').select('id, name, client_id').order('name', { ascending: true }),
    supabase.from('clients').select('id, name').order('name', { ascending: true }),
    supabase.from('billing_sector_settings').select('*'),
  ]);

  const error = settingsRes.error || jobsRes.error || rate.error || sectorsRes.error || sectorSettingsRes.error;

  return (
    <main>
      <a className="back-link" href="/billing">&larr; Back to the billing list</a>
      <div className="panel">
        <h2>CMS billing setup</h2>
        <p className="hint">
          Everything finance bills against. Prices are dated: changing one adds a new price from a date
          and never changes a month already billed. Nothing is billed for a sector until its switch is on.
        </p>
      </div>

      {error && (
        <div className="panel">
          <p className="error-text">
            Could not load billing setup: {error.message}. If this says a table doesn&apos;t exist,
            migration 075 hasn&apos;t been run yet.
          </p>
        </div>
      )}

      {!error && (
        <BillingSetup
          settings={settingsRes.data}
          jobs={jobsRes.data || []}
          rateCards={rate.cards}
          sectors={sectorsRes.data || []}
          clients={clientsRes.data || []}
          sectorSettings={sectorSettingsRes.data || []}
        />
      )}
    </main>
  );
}
