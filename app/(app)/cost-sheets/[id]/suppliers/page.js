import { createClient } from '../../../../../lib/supabaseServer';
import { supplierRequests } from '../../../../../lib/suppliers';
import { SupplierRequestCard } from '../../../../../components/SupplierRequestCard';
import { PrintButton } from '../../../../../components/PrintButton';

export const dynamic = 'force-dynamic';

// A cost sheet split into one quote request per supplier (migration 073): the
// items and quantities only, no prices, ready to copy into an email.
export default async function SupplierRequestsPage({ params }) {
  const { id } = await params;
  const supabase = await createClient();

  const { data: sheet, error } = await supabase
    .from('cost_sheets')
    .select('id, title, reference, site_location, items, surveys(site_location)')
    .eq('id', id)
    .single();

  if (error || !sheet) {
    return (
      <main>
        <a className="back-link" href="/cost-sheets">&larr; Back to Cost Sheets</a>
        <div className="empty-state">Cost sheet not found, or you don&apos;t have access to it.</div>
      </main>
    );
  }

  const { data: { user } } = await supabase.auth.getUser();
  const [{ data: me }, { data: catalogue }, suppliersRes] = await Promise.all([
    supabase.from('profiles').select('full_name, email').eq('id', user.id).single(),
    // Retired items too: an older line may still point at one.
    supabase.from('price_items').select('id, name, match_key, supplier_id'),
    supabase.from('suppliers').select('id, name, contact_name, email').order('name', { ascending: true }),
  ]);

  const backHref = `/cost-sheets/${sheet.id}`;
  if (suppliersRes.error) {
    return (
      <main>
        <a className="back-link" href={backHref}>&larr; Back to the cost sheet</a>
        <div className="empty-state">
          Supplier requests need <code>supabase/073_suppliers.sql</code> run in the Supabase SQL Editor first.
        </div>
      </main>
    );
  }

  const { requests, unassigned } = supplierRequests(sheet.items || [], catalogue || [], suppliersRes.data || []);
  const sheetName = sheet.title || sheet.site_location || sheet.surveys?.site_location || 'Cost sheet';
  const senderName = me?.full_name || '';

  return (
    <main className="project-main">
      <a className="back-link no-print" href={backHref}>&larr; Back to the cost sheet</a>
      <div className="panel no-print">
        <h2>Supplier Requests</h2>
        <p className="hint">
          {sheetName}{sheet.reference ? ` (${sheet.reference})` : ''}, split by supplier: items and quantities only,
          no prices. Use <strong>Copy table</strong> and paste it into an email, or <strong>Email</strong> to open
          one already written. A line&apos;s supplier comes from the Price List unless it&apos;s been changed on the
          sheet. Save the sheet first if you&apos;ve just edited it.
        </p>
        {requests.length > 1 && <PrintButton label="Print all" />}
      </div>

      {requests.length === 0 && (
        <div className="empty-state">
          {(suppliersRes.data || []).length === 0 ? (
            <>
              No suppliers have been added yet. A super admin adds them in the <strong>Suppliers</strong> panel at
              the bottom of Admin → Price List, then picks each item&apos;s supplier in the price list&apos;s Supplier
              column. After that, this page splits the sheet up automatically.
            </>
          ) : (
            <>
              None of this sheet&apos;s lines have a supplier yet. Set suppliers on items in Admin → Price List, or
              pick one for each line in the Supplier column on the cost sheet.
            </>
          )}
        </div>
      )}

      {requests.map((r) => (
        <SupplierRequestCard
          key={r.supplier.id}
          supplier={r.supplier}
          rows={r.rows}
          sheetName={sheetName}
          reference={sheet.reference}
          senderName={senderName}
        />
      ))}

      {unassigned.length > 0 && (
        <div className="panel no-print">
          <h2>Not Included <span className="panel-count">{unassigned.length}</span></h2>
          <p className="hint">
            These lines have no supplier, so they aren&apos;t in any request. That&apos;s right for labour and
            delivery; for anything you order in, set its supplier on the Price List or on the cost sheet.
          </p>
          <ul className="supplier-unassigned">
            {unassigned.map((l, i) => <li key={i}>{l.description} <span className="muted">× {Number(l.qty) || 0}</span></li>)}
          </ul>
        </div>
      )}
    </main>
  );
}
