'use client';

import { useEffect, useState } from 'react';
import { THEMES, themeFor, readPreview, setPreview, PREVIEW_EVENT } from '../lib/seasonalThemes';

// Admin → Themes. Lists every seasonal theme with when it shows, and lets a
// super admin try any of them. A preview changes this browser tab only (it's
// kept in sessionStorage), carries across pages, and ends when the tab closes
// or "Back to automatic" is pressed. Nobody else sees it.
export function ThemePreviewPanel() {
  const [current, setCurrent] = useState(null);
  const [preview, setPreviewState] = useState(null);

  useEffect(() => {
    setCurrent(themeFor());
    setPreviewState(readPreview());
    const onChange = (e) => setPreviewState(e.detail || null);
    window.addEventListener(PREVIEW_EVENT, onChange);
    return () => window.removeEventListener(PREVIEW_EVENT, onChange);
  }, []);

  return (
    <div className="panel">
      <h2>Seasonal themes</h2>
      <p className="hint">
        The site changes its look through the year by itself: events first, then the season. Preview any
        theme below to see it across the site. Only this browser tab changes, and it goes back to normal
        when you close the tab or press Back to automatic.
      </p>

      {preview && (
        <div className="theme-preview-banner">
          <span>Previewing <strong>{THEMES[preview].name}</strong> in this tab.</span>
          <button type="button" className="btn btn-primary" onClick={() => setPreview(null)}>Back to automatic</button>
        </div>
      )}

      <div className="theme-list">
        {Object.entries(THEMES).map(([key, t]) => (
          <div className={`theme-row${preview === key ? ' previewing' : ''}`} key={key}>
            <div>
              <div className="site">
                {t.name}
                {current === key && <span className="client-badge">Showing now</span>}
              </div>
              <div className="meta">{t.when}</div>
            </div>
            <button
              type="button"
              className={`btn ${preview === key ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setPreview(preview === key ? null : key)}
            >
              {preview === key ? 'Stop preview' : 'Preview'}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
