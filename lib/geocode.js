// Postcode → position, for the schedule's map view.
//
// Addresses are free text, so the one reliable handle on a place is its UK
// postcode. Those are looked up on postcodes.io: free, no key, open data from
// the ONS. Only the postcodes are sent — never a name, address or client.
//
// Looked up per page view rather than stored. A month's installs is at most a
// few hundred postcodes, which is one or two requests.

// Full postcodes only ("SE1 0AA", "m1 1ae", "EH12NG"). An outward code on its
// own ("SE1") is too easily confused with a unit or room number to trust.
const POSTCODE = /\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/;

export function extractPostcode(text) {
  const m = POSTCODE.exec(String(text || '').toUpperCase());
  return m ? `${m[1]} ${m[2]}` : null;
}

// { places: Map(postcode → { lat, lng, region }), failed }
// `failed` is true when the service couldn't be reached at all, so the page
// can say so rather than reporting every install as having no postcode.
export async function geocodePostcodes(postcodes) {
  const unique = [...new Set((postcodes || []).filter(Boolean))];
  const places = new Map();
  if (!unique.length) return { places, failed: false };
  try {
    for (let i = 0; i < unique.length; i += 100) {
      const res = await fetch('https://api.postcodes.io/postcodes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postcodes: unique.slice(i, i + 100) }),
        signal: AbortSignal.timeout(8000),
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`postcodes.io ${res.status}`);
      const body = await res.json();
      for (const item of body.result || []) {
        const r = item.result;
        if (!r || r.latitude == null || r.longitude == null) continue;
        places.set(item.query, {
          lat: r.latitude,
          lng: r.longitude,
          // English regions ("London", "North West"); Scotland, Wales and
          // Northern Ireland come back as a country instead.
          region: r.region || r.country || 'Unknown',
        });
      }
    }
    return { places, failed: false };
  } catch (err) {
    console.error('Postcode lookup failed', err);
    return { places, failed: true };
  }
}
