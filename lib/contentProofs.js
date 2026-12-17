// Content pieces sent to clients for approval (migration 067). Shared by the
// team's panel on a content job and the client's /proof/<token> page.

export const PIECE_STATUSES = {
  draft: { label: 'Not sent', tone: 'open' },
  awaiting: { label: 'With client', tone: 'active' },
  approved: { label: 'Approved', tone: 'done' },
  changes_requested: { label: 'Changes requested', tone: 'warn' },
};

export function pieceStatusLabel(status) {
  return PIECE_STATUSES[status]?.label || status || '—';
}

export function pieceStatusTone(status) {
  return PIECE_STATUSES[status]?.tone || 'open';
}

// How to show a file: as a picture, a video, a PDF in a frame, or just a link.
export function previewKind(mimeType, fileName) {
  const type = (mimeType || '').toLowerCase();
  const ext = (fileName || '').toLowerCase().split('.').pop();
  if (type.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) return 'image';
  if (type.startsWith('video/') || ['mp4', 'webm', 'mov', 'm4v'].includes(ext)) return 'video';
  if (type === 'application/pdf' || ext === 'pdf') return 'pdf';
  return 'file';
}

// "Winter menu board.png" → "Winter menu board": the piece's starting name.
export function nameFromFile(fileName) {
  const base = (fileName || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  return (base || 'Untitled').slice(0, 200);
}

export function storagePathFor(projectId, pieceId, version, fileName) {
  const safe = (fileName || 'file').replace(/[^\w.\-]/g, '_');
  return `content-proofs/${projectId}/${pieceId}/v${version}_${Date.now()}_${safe}`;
}
