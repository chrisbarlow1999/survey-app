import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

// Serves one content file on a client's approval page (/proof/<token>).
//
// Same shape as /api/tracking-file. The bucket is private and the client has
// no account, so this validates the token through get_content_for_approval()
// (migration 067), checks the path is a version that function actually hands
// out (sent pieces only, never drafts), and only then signs it.
// ?download=1 asks the browser to save it rather than show it.
export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const token = searchParams.get('token');
  const path = searchParams.get('path');
  const download = searchParams.get('download') === '1';

  if (!token || !path) {
    return NextResponse.json({ error: 'Missing token or path' }, { status: 400 });
  }

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) {
    return NextResponse.json(
      { error: 'File sharing is not configured on this deployment.' },
      { status: 503 }
    );
  }

  const anon = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );

  const { data: job, error } = await anon.rpc('get_content_for_approval', { p_token: token });
  if (error || !job) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  let fileName = null;
  for (const piece of job.pieces || []) {
    const hit = (piece.versions || []).find((v) => v.path === path);
    if (hit) { fileName = hit.file_name; break; }
  }
  if (!fileName) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const service = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, serviceKey, {
    auth: { persistSession: false },
  });
  // An hour: long enough for a video to play through.
  const { data: signed, error: signErr } = await service.storage
    .from('survey-photos')
    .createSignedUrl(path, 60 * 60, download ? { download: fileName } : undefined);

  if (signErr || !signed?.signedUrl) {
    return NextResponse.json({ error: 'Could not load file' }, { status: 500 });
  }

  return NextResponse.redirect(signed.signedUrl);
}
