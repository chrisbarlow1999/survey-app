'use client';

import { useEffect, useRef, useState } from 'react';

// The schedule's map view: installs over a map of the UK, as a heatmap with a
// pin per place.
//
// Leaflet and its heat plugin are loaded from unpkg when the view opens rather
// than installed as packages: the map is one view on one page, and this keeps
// it out of everything else's bundle. Tiles are OpenStreetMap's.
const LEAFLET_CSS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
const LEAFLET_JS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
const HEAT_JS = 'https://unpkg.com/leaflet.heat@0.2.0/dist/leaflet-heat.js';

// The UK, Shetland to the Scillies, so the first view is always the whole
// country however the installs happen to be spread.
// The UK and Ireland together: Shetland to the Scillies, and west far enough
// for Kerry and Connemara.
const UK_BOUNDS = [[49.8, -10.7], [60.9, 1.9]];

function loadCss(href) {
  if (document.querySelector(`link[href="${href}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  document.head.appendChild(link);
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    let s = document.querySelector(`script[src="${src}"]`);
    if (s && s.dataset.loaded) return resolve();
    if (!s) {
      s = document.createElement('script');
      s.src = src;
      s.async = false; // the heat plugin needs Leaflet in place first
      document.head.appendChild(s);
    }
    s.addEventListener('load', () => { s.dataset.loaded = '1'; resolve(); });
    s.addEventListener('error', () => reject(new Error(`Could not load ${src}`)));
  });
}

// A pin's popup, built as DOM so names and addresses are never parsed as HTML.
function popupFor(jobs) {
  const root = document.createElement('div');
  root.className = 'install-map-popup';
  for (const j of jobs) {
    const a = document.createElement('a');
    a.href = j.href;
    const title = document.createElement('strong');
    title.textContent = j.title;
    const meta = document.createElement('span');
    meta.textContent = [j.site, j.client, j.days, j.time, j.firm || 'No firm booked'].filter(Boolean).join(' · ');
    a.append(title, meta);
    root.appendChild(a);
  }
  return root;
}

// What shows when you hover over a pin: each install's site, install date(s)
// and team, so the schedule can be read off the map without clicking. A pin
// covering many installs lists the first few and counts the rest. Built as
// DOM, like the popup, so nothing typed into a record is parsed as HTML.
const TOOLTIP_LIMIT = 5;

function tooltipFor(jobs) {
  const root = document.createElement('div');
  root.className = 'install-map-tooltip';
  for (const j of jobs.slice(0, TOOLTIP_LIMIT)) {
    const row = document.createElement('div');
    row.className = 'install-map-tooltip-row';
    const name = document.createElement('strong');
    name.textContent = j.site || j.title;
    const when = document.createElement('span');
    when.textContent = `Install: ${j.days || 'not booked'}${j.time ? ` · ${j.time}` : ''}`;
    const team = document.createElement('span');
    team.textContent = `Team: ${j.firm || 'No firm booked'}`;
    row.append(name, when, team);
    root.appendChild(row);
  }
  if (jobs.length > TOOLTIP_LIMIT) {
    const more = document.createElement('div');
    more.className = 'install-map-tooltip-more';
    more.textContent = `and ${jobs.length - TOOLTIP_LIMIT} more — click to see them all`;
    root.appendChild(more);
  }
  return root;
}

export function InstallMap({ points }) {
  const elRef = useRef(null);
  const mapRef = useRef(null);
  const layersRef = useRef([]);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [showPins, setShowPins] = useState(true);

  // Load Leaflet once and make the map.
  useEffect(() => {
    let cancelled = false;
    loadCss(LEAFLET_CSS);
    loadScript(LEAFLET_JS)
      .then(() => loadScript(HEAT_JS))
      .then(() => {
        if (cancelled || !elRef.current || mapRef.current) return;
        const L = window.L;
        const map = L.map(elRef.current, { scrollWheelZoom: false, zoomSnap: 0.5 });
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 18,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        }).addTo(map);
        map.fitBounds(UK_BOUNDS);
        mapRef.current = map;
        setReady(true);
      })
      .catch((err) => {
        console.error(err);
        if (!cancelled) setLoadError('The map could not be loaded. Check the connection and refresh.');
      });
    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  // Redraw the heat and pins whenever the installs shown change.
  useEffect(() => {
    const map = mapRef.current;
    const L = typeof window !== 'undefined' ? window.L : null;
    if (!ready || !map || !L) return;
    layersRef.current.forEach((layer) => map.removeLayer(layer));
    layersRef.current = [];

    if (points.length && L.heatLayer) {
      const heat = L.heatLayer(points.map((p) => [p.lat, p.lng, 1]), {
        radius: 32,
        blur: 24,
        maxZoom: 9,
        minOpacity: 0.35,
        gradient: { 0.2: '#2C5FF6', 0.45: '#22c55e', 0.7: '#facc15', 1: '#ef4444' },
      }).addTo(map);
      layersRef.current.push(heat);
    }

    if (showPins) {
      // One pin per place, listing every install there.
      const byPlace = new Map();
      for (const p of points) {
        const key = `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
        const list = byPlace.get(key) || [];
        list.push(p);
        byPlace.set(key, list);
      }
      for (const jobs of byPlace.values()) {
        const pin = L.circleMarker([jobs[0].lat, jobs[0].lng], {
          radius: jobs.length > 1 ? 7 : 5,
          color: '#ffffff',
          weight: 1.5,
          fillColor: '#111827',
          fillOpacity: 0.85,
        }).bindPopup(popupFor(jobs), { maxWidth: 280 });
        pin.bindTooltip(tooltipFor(jobs), { direction: 'top', offset: [0, -6], opacity: 1 });
        pin.addTo(map);
        layersRef.current.push(pin);
      }
    }
  }, [ready, points, showPins]);

  return (
    <div className="install-map-wrap">
      <div className="install-map-tools">
        <label className="install-days-check">
          <input type="checkbox" checked={showPins} onChange={(e) => setShowPins(e.target.checked)} />
          Show pins
        </label>
        <button type="button" className="btn btn-ghost" onClick={() => mapRef.current?.fitBounds(UK_BOUNDS)} disabled={!ready}>
          UK &amp; Ireland
        </button>
      </div>
      {loadError ? (
        <div className="install-map install-map-empty"><p className="error-text">{loadError}</p></div>
      ) : (
        <div className="install-map" ref={elRef} aria-label="Map of installs" />
      )}
    </div>
  );
}
