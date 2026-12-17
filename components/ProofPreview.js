import { previewKind } from '../lib/contentProofs';
import { formatBytes } from '../lib/formatBytes';

// One content file, shown the way it will be seen: a picture, a playable
// video, a PDF in a frame, or (for anything else) a download link.
export function ProofPreview({ url, downloadUrl, fileName, mimeType, sizeBytes }) {
  const kind = previewKind(mimeType, fileName);
  if (!url) {
    return <div className="proof-preview proof-preview-missing">Preview unavailable</div>;
  }
  return (
    <div className="proof-preview">
      {kind === 'image' && (
        <a href={url} target="_blank" rel="noreferrer" title="Open full size">
          <img src={url} alt={fileName} />
        </a>
      )}
      {kind === 'video' && (
        // preload="metadata": the first frame and length, not the whole file.
        <video src={url} controls preload="metadata" playsInline />
      )}
      {kind === 'pdf' && <iframe src={url} title={fileName} />}
      {kind === 'file' && (
        <a className="proof-preview-file" href={downloadUrl || url} target="_blank" rel="noreferrer">
          {fileName}
        </a>
      )}
      <div className="proof-preview-meta">
        <span>{fileName}{sizeBytes ? ` · ${formatBytes(sizeBytes)}` : ''}</span>
        {downloadUrl && <a href={downloadUrl}>Download</a>}
      </div>
    </div>
  );
}
