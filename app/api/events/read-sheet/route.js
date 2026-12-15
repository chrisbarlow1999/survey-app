import { NextResponse } from 'next/server';
import { createClient } from '../../../../lib/supabaseServer';
import { readEventSheets } from '../../../../lib/eventSheet';
import { EDITOR_ROLES } from '../../../../lib/roles';

export const runtime = 'nodejs';

const MAX_BYTES = 5 * 1024 * 1024;

// Turns a client's events spreadsheet into plain text grids for the import
// screen on /events. It only reads: the browser saves the events through the
// normal client, so row-level security still decides what gets written.
// Internal staff only, the same as the menu import.
export async function POST(request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });
  }
  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
  // Internal staff only (an allow-list, so new roles aren't let in by default).
  if (!profile || !EDITOR_ROLES.includes(profile.role)) {
    return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
  }

  let file;
  try {
    const form = await request.formData();
    file = form.get('file');
  } catch {
    return NextResponse.json({ error: 'Expected a file upload.' }, { status: 400 });
  }
  if (!file || typeof file.arrayBuffer !== 'function') {
    return NextResponse.json({ error: 'No file received.' }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: 'That file is over 5MB. An events list should be far smaller; check it is the right file.' }, { status: 413 });
  }

  const name = String(file.name || '').toLowerCase();
  if (name.endsWith('.xls')) {
    return NextResponse.json({ error: 'That is an old-style .xls file. Open it in Excel and use Save As → Excel Workbook (.xlsx) or CSV, then import that.' }, { status: 415 });
  }
  if (!/\.(xlsx|csv|txt)$/.test(name)) {
    return NextResponse.json({ error: 'Import an Excel workbook (.xlsx) or a CSV file.' }, { status: 415 });
  }

  try {
    const sheets = await readEventSheets(Buffer.from(await file.arrayBuffer()), file.name);
    if (!sheets.length) {
      return NextResponse.json({ error: 'That file has nothing in it to import.' }, { status: 422 });
    }
    return NextResponse.json({ filename: file.name, sheets });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: `Could not read that file: ${e.message}` }, { status: 422 });
  }
}
