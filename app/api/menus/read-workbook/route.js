import { NextResponse } from 'next/server';
import { createClient } from '../../../../lib/supabaseServer';
import { readMenuWorkbook } from '../../../../lib/menuSheet';
import { EDITOR_ROLES } from '../../../../lib/roles';

export const runtime = 'nodejs';

const MAX_BYTES = 10 * 1024 * 1024;

// Turns an uploaded .xlsx into plain JSON for the import screen. It only reads;
// the browser writes the result through the normal client, so RLS still
// decides what lands in which venue. Internal staff only — the parse is cheap,
// but there's no reason to run arbitrary uploads for anyone else.
export async function POST(request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Not authenticated.' }, { status: 401 });
  }
  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
  // Internal staff only (an allow-list, so new roles aren't let in by default).
  if (!profile || !EDITOR_ROLES.includes(profile.role)) {
    return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
  }

  let file;
  let mappings = {};
  try {
    const form = await request.formData();
    file = form.get('file');
    // Sheet layouts to read with, as { [sheetName]: mapping } — a saved
    // profile, or whatever the import screen has been changed to. Anything not
    // named here is worked out from the sheet itself.
    const raw = form.get('mappings');
    if (typeof raw === 'string' && raw) mappings = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'Expected a file upload.' }, { status: 400 });
  }
  if (!mappings || typeof mappings !== 'object' || Array.isArray(mappings)) mappings = {};
  if (!file || typeof file.arrayBuffer !== 'function') {
    return NextResponse.json({ error: 'No file received.' }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: 'That file is over 10MB.' }, { status: 413 });
  }

  try {
    const result = await readMenuWorkbook(Buffer.from(await file.arrayBuffer()), mappings);
    if (!result.rangeSheets.length && !result.key) {
      return NextResponse.json({
        error: 'Nothing readable in that workbook. A range sheet needs products down the side, outlets across the top, and a tick (TRUE/FALSE, Yes/No or X) in every cell that sells. A master schedule needs a tab with a KIOSK column.',
      }, { status: 422 });
    }
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: `Could not read that workbook: ${e.message}` }, { status: 422 });
  }
}
