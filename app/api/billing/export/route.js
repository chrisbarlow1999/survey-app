import { NextResponse } from 'next/server';
import { createClient } from '../../../../lib/supabaseServer';
import { canManageBilling } from '../../../../lib/roles';
import { fetchAll } from '../../../../lib/fetchAll';
import { isMonth, monthToDate } from '../../../../lib/billingRun';
import { buildExport, exportFilename, linesCsv } from '../../../../lib/billingExportRows';
import { buildRunWorkbook } from '../../../../lib/billingExport';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// A month's bill as Excel (four sheets) or a CSV of the site lines.
// GET /api/billing/export?month=2027-01&format=xlsx|csv
//
// Finance and super admins only, checked here and again by the database:
// every read goes through the signed-in user's own permissions.
export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const month = searchParams.get('month');
  const format = searchParams.get('format') === 'csv' ? 'csv' : 'xlsx';
  if (!isMonth(month)) {
    return NextResponse.json({ error: 'Give the month as YYYY-MM.' }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });
  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
  if (!canManageBilling(profile?.role)) {
    return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
  }

  const { data: run, error: runErr } = await supabase.from('billing_runs')
    .select('id, month, status, total_pence, locked_at, locked_by_name')
    .eq('month', monthToDate(month)).maybeSingle();
  if (runErr) return NextResponse.json({ error: runErr.message }, { status: 500 });
  if (!run) return NextResponse.json({ error: 'There\'s no bill for that month yet.' }, { status: 404 });

  const [linesRes, checksRes, adjRes] = await Promise.all([
    fetchAll(() => supabase.from('billing_run_lines').select('*').eq('run_id', run.id)
      .order('job_name', { ascending: true, nullsFirst: false }).order('site_name', { ascending: true }).order('id', { ascending: true })),
    supabase.from('billing_run_checks').select('*').eq('run_id', run.id),
    supabase.from('billing_adjustments')
      .select('id, billing_site_id, relates_to_month, amount_pence, reason, status, billing_sites(site_name)')
      .eq('apply_month', monthToDate(month)),
  ]);
  const err = linesRes.error || checksRes.error || adjRes.error;
  if (err) return NextResponse.json({ error: err.message }, { status: 500 });

  const exp = buildExport({
    month,
    run,
    lines: linesRes.data,
    checks: checksRes.data || [],
    adjustments: (adjRes.data || []).map((a) => ({ ...a, site_name: a.billing_sites?.site_name })),
  });
  const filename = exportFilename(month, exp.locked, format);
  const headers = {
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'no-store',
  };

  if (format === 'csv') {
    return new NextResponse(linesCsv(exp), { headers: { ...headers, 'Content-Type': 'text/csv; charset=utf-8' } });
  }
  const buffer = await buildRunWorkbook(exp);
  return new NextResponse(buffer, {
    headers: { ...headers, 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  });
}
