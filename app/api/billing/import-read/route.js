import { NextResponse } from 'next/server';
import { createClient } from '../../../../lib/supabaseServer';
import { canManageBilling } from '../../../../lib/roles';
import { readEventSheets } from '../../../../lib/eventSheet';

export const runtime = 'nodejs';

const MAX_BYTES = 5 * 1024 * 1024;

// Reads an import file (.xlsx or .csv) into a grid of text for the import
// screen. It only reads: the screen checks every row and finance confirms
// before anything is saved (through import_billing_sites, migration 078).
// Finance and super admins only.
export async function POST(request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });
  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
  if (!canManageBilling(profile?.role)) {
    return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
  }

  let file;
  try {
    file = (await request.formData()).get('file');
  } catch {
    return NextResponse.json({ error: 'Expected a file upload.' }, { status: 400 });
  }
  if (!file || typeof file.arrayBuffer !== 'function') {
    return NextResponse.json({ error: 'No file received.' }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: 'That file is over 5MB: check it\'s the right one.' }, { status: 413 });
  }
  const name = String(file.name || '').toLowerCase();
  if (name.endsWith('.xls')) {
    return NextResponse.json({ error: 'That\'s an old-style .xls file. Open it in Excel and use Save As → Excel Workbook (.xlsx), then import that.' }, { status: 415 });
  }
  if (!/\.(xlsx|csv)$/.test(name)) {
    return NextResponse.json({ error: 'Import the template as an Excel workbook (.xlsx) or a CSV file.' }, { status: 415 });
  }

  try {
    const sheets = await readEventSheets(Buffer.from(await file.arrayBuffer()), file.name);
    // The template's sheet is "Sites"; otherwise the first sheet.
    const sheet = sheets.find((s) => s.name.toLowerCase() === 'sites') || sheets[0];
    if (!sheet) return NextResponse.json({ error: 'That file has nothing in it to import.' }, { status: 422 });
    return NextResponse.json({ filename: file.name, sheet: sheet.name, rows: sheet.rows, truncated: sheet.truncated });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: `Could not read that file: ${e.message}` }, { status: 422 });
  }
}
