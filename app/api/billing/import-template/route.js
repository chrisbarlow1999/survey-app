import { NextResponse } from 'next/server';
import { createClient } from '../../../../lib/supabaseServer';
import { canManageBilling } from '../../../../lib/roles';
import { buildImportTemplate } from '../../../../lib/billingExport';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// The blank import template: headings and guidance, no example rows.
// Finance and super admins only.
export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });
  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
  if (!canManageBilling(profile?.role)) {
    return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
  }
  const buffer = await buildImportTemplate();
  return new NextResponse(buffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="CMS billing import template.xlsx"',
      'Cache-Control': 'no-store',
    },
  });
}
