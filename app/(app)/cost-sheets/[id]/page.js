import { createClient } from '../../../../lib/supabaseServer';
import { formatDate } from '../../../../lib/formatDate';
import { CostSheetEditor } from '../../../../components/CostSheetEditor';
import { ArchiveButton } from '../../../../components/ArchiveButton';
import { CostSheetApprovalPanel } from '../../../../components/CostSheetApprovalPanel';
import { DeleteCostSheetButton } from '../../../../components/DeleteCostSheetButton';
import { canEditRole } from '../../../../lib/roles';

export const dynamic = 'force-dynamic';

export default async function CostSheetPage({ params }) {
  const { id } = await params;
  const supabase = await createClient();

  const { data: sheet, error } = await supabase
    .from('cost_sheets')
    .select('*, clients(id, name), surveys(id, site_location, survey_date, locations, project_id)')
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
  const { data: myProfile } = await supabase
    .from('profiles').select('full_name, email, role').eq('id', user.id).single();
  const canEdit = canEditRole(myProfile?.role);

  // The catalogue, and this client's rates for it. Both are only used to add
  // new lines — a line already on the sheet keeps the price it was saved with,
  // so re-pricing the catalogue never silently rewrites a quote.
  // The install project it's for: linked directly (migration 072), or through
  // the survey it was built from. Looked up separately rather than embedded,
  // so this page still opens before 072 adds the column.
  const linkedProjectId = sheet.project_id || sheet.surveys?.project_id || null;
  const [{ data: catalogue }, { data: clientRates }, { data: linkedProject }, { data: clientProjects }, { data: suppliers }, { data: supplierCatalogue }] = await Promise.all([
    supabase.from('price_items').select('id, name, unit, default_cost, default_price, match_key')
      .eq('active', true).order('name', { ascending: true }),
    supabase.from('price_client_rates').select('price_item_id, cost, price').eq('client_id', sheet.client_id),
    linkedProjectId
      ? supabase.from('projects').select('id, title, reference').eq('id', linkedProjectId).maybeSingle()
      : { data: null },
    // For a sheet without a survey: the install projects it could be linked to.
    !sheet.survey_id && canEdit
      ? supabase.from('projects').select('id, title, reference').eq('client_id', sheet.client_id).eq('kind', 'screens').is('archived_at', null).order('created_at', { ascending: false })
      : { data: [] },
    // Suppliers (migration 073), and every price-list item's supplier, retired
    // ones included, for the Supplier column. Both error, and so leave the
    // column off, until 073 is run.
    supabase.from('suppliers').select('id, name').eq('active', true).order('name', { ascending: true }),
    supabase.from('price_items').select('id, name, match_key, supplier_id'),
  ]);

  return (
    <main className="project-main">
      <a className="back-link" href="/cost-sheets">&larr; Back to Cost Sheets</a>
      <div className="toolbar">
        {canEdit && (
          <ArchiveButton table="cost_sheets" recordId={sheet.id} archived={Boolean(sheet.archived_at)} />
        )}
        {/* Sheets started from scratch (migration 071) have no survey. */}
        {sheet.survey_id && <a className="btn btn-ghost" href={`/dashboard/${sheet.survey_id}`}>Open the survey</a>}
        {/* Always shown, so it can be found; the page explains what to set up
            when there are no suppliers yet. */}
        <a className="btn btn-ghost" href={`/cost-sheets/${sheet.id}/suppliers`} title="The items and quantities split by supplier, ready to send for quotes">Supplier Requests</a>
        {canEdit && <DeleteCostSheetButton sheetId={sheet.id} approvalStatus={sheet.approval_status} />}
      </div>

      {sheet.archived_at && (
        <div className="archived-banner">
          This cost sheet is archived — it&apos;s hidden from the main list, and its client link no
          longer opens. Use Restore to bring it back.
        </div>
      )}

      <div className="panel">
        <h2 style={{ fontSize: 20 }}>
          {sheet.title || sheet.site_location || sheet.surveys?.site_location || 'Cost sheet'}
          {sheet.clients?.name ? <span className="client-badge" style={{ marginLeft: 10, verticalAlign: 'middle' }}>{sheet.clients.name}</span> : null}
        </h2>
        <div className="kv-grid">
          <div className="kv"><div className="k">Site</div><div className="v">{sheet.site_location || sheet.surveys?.site_location || '—'}</div></div>
          <div className="kv"><div className="k">Install Project</div><div className="v">{linkedProject ? <a href={`/projects/${linkedProject.id}`}>{linkedProject.title}</a> : '—'}</div></div>
          {sheet.survey_id && <div className="kv"><div className="k">Survey Date</div><div className="v">{sheet.surveys?.survey_date ? formatDate(sheet.surveys.survey_date) : '—'}</div></div>}
          <div className="kv"><div className="k">Raised</div><div className="v">{formatDate(sheet.created_at)}</div></div>
          <div className="kv"><div className="k">Reference</div><div className="v">{sheet.reference || '—'}</div></div>
        </div>
      </div>

      <CostSheetApprovalPanel sheet={sheet} canEdit={canEdit} />

      <CostSheetEditor
        sheet={sheet}
        survey={sheet.surveys}
        catalogue={catalogue || []}
        clientRates={clientRates || []}
        projects={clientProjects || []}
        suppliers={suppliers || []}
        supplierCatalogue={supplierCatalogue || []}
        canEdit={canEdit}
      />
    </main>
  );
}
