import { createClient } from '../../../../lib/supabaseServer';
import { PriceListPanel } from '../../../../components/PriceListPanel';
import { SuppliersPanel } from '../../../../components/SuppliersPanel';

export const dynamic = 'force-dynamic';

// Admin → Price List: the cost-sheet catalogue (price_items, migration 036)
// and each client's own prices for it (price_client_rates). Super admins only,
// matching the RLS in 036: a price list everyone can edit is one nobody owns.
export default async function AdminPriceListPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: myProfile } = await supabase.from('profiles').select('role').eq('id', user.id).single();

  if (myProfile?.role !== 'super_admin') {
    return (
      <main>
        <div className="empty-state">You don&apos;t have permission to view this page.</div>
      </main>
    );
  }

  const [{ data: items, error }, { data: clients }, { data: rates }, suppliersRes] = await Promise.all([
    // '*' so supplier_id (migration 073) comes through once it exists.
    supabase.from('price_items').select('*').order('name', { ascending: true }),
    supabase.from('clients').select('id, name').order('name', { ascending: true }),
    supabase.from('price_client_rates').select('id, price_item_id, client_id, cost, price'),
    supabase.from('suppliers').select('id, name, contact_name, email, phone, notes, active').order('name', { ascending: true }),
  ]);
  const suppliersReady = !suppliersRes.error;

  return (
    <main>
      <div className="panel" style={{ padding: '12px 16px' }}>
        <h2>Price List</h2>
        <p className="hint">
          The standard cost and sell price for everything that goes on a cost sheet. A new sheet built from a
          survey, and &ldquo;Add from catalogue&rdquo; on any sheet, use these prices. Changing a price here
          doesn&apos;t change sheets already made: each sheet keeps the prices it was built with. Pick a
          client to give them their own prices where they differ; anything left blank uses the standard price.
        </p>
        {error ? (
          <div className="empty-state">
            Could not load the price list: {error.message}. It&apos;s created by
            <code> supabase/036_cost_sheets.sql</code>.
          </div>
        ) : (
          <PriceListPanel initialItems={items || []} clients={clients || []} initialRates={rates || []} suppliers={suppliersReady ? suppliersRes.data || [] : null} />
        )}
      </div>

      <div className="panel" style={{ padding: '12px 16px' }}>
        <h2>Suppliers</h2>
        <p className="hint">
          Who you buy from. Give each price-list item its supplier above, and a cost sheet&apos;s Supplier
          Requests button splits the sheet into one quote request per supplier, addressed to the email here.
        </p>
        {suppliersReady ? (
          <SuppliersPanel initialSuppliers={suppliersRes.data || []} />
        ) : (
          <div className="empty-state">Run <code>supabase/073_suppliers.sql</code> in the Supabase SQL Editor to add suppliers.</div>
        )}
      </div>
    </main>
  );
}
