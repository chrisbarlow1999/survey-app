// Address → position, for the schedule's map view.
//
// Addresses are free text, so the one reliable handle on a place is its
// postcode:
//
//   UK (including Northern Ireland's BT postcodes): looked up on postcodes.io,
//   free, no key, open data from the ONS. Only the postcodes are sent — never a
//   name, address or client.
//
//   Republic of Ireland: an Eircode's routing key (D02, T12, H91…), or an old
//   "Dublin 2" style district, placed from the table in lib/eircodes.js. Exact
//   Eircode positions are licensed data with no free lookup; the routing key
//   puts an install on its town or Dublin district, which is what a heat map
//   needs. Nothing is sent anywhere for these.
//
// Looked up per page view rather than stored. A month's installs is at most a
// few hundred postcodes, which is one or two requests.
import { eircodeRoutingKey, looksLikeEircode, placeForRoutingKey } from './eircodes';

// Full UK postcodes only ("SE1 0AA", "m1 1ae", "EH12NG"). An outward code on
// its own ("SE1") is too easily confused with a unit or room number to trust.
const UK_POSTCODE = /\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/;

// Irish keys are written "IE:D02" so they can't be mistaken for, or sent to
// the lookup as, a UK postcode.
const IE_PREFIX = 'IE:';

// The key to look an address up by, or null if it has no usable postcode.
// Irish first: an Eircode is never a valid UK postcode, but a UK pattern can
// turn up inside an Irish address line.
export function extractPostcode(text) {
  const key = eircodeRoutingKey(text);
  if (key) return `${IE_PREFIX}${key}`;
  const m = UK_POSTCODE.exec(String(text || '').toUpperCase());
  return m ? `${m[1]} ${m[2]}` : null;
}

// Why an address couldn't be placed, for the list under the map.
export function unplacedReason(text, postcode) {
  if (postcode) return `${postcode.replace(IE_PREFIX, 'Eircode area ')} not recognised`;
  if (looksLikeEircode(text)) return 'Eircode area not recognised';
  return 'No postcode or Eircode in the address';
}

// { places: Map(key → { lat, lng, region }), failed }
// `failed` is true when the UK lookup couldn't be reached at all, so the page
// can say so rather than reporting every install as having no postcode. Irish
// places never depend on it.
export async function geocodePostcodes(postcodes) {
  const unique = [...new Set((postcodes || []).filter(Boolean))];
  const places = new Map();

  const uk = [];
  for (const code of unique) {
    if (code.startsWith(IE_PREFIX)) {
      const place = placeForRoutingKey(code.slice(IE_PREFIX.length));
      if (place) places.set(code, place);
    } else {
      uk.push(code);
    }
  }
  if (!uk.length) return { places, failed: false };

  try {
    for (let i = 0; i < uk.length; i += 100) {
      const res = await fetch('https://api.postcodes.io/postcodes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postcodes: uk.slice(i, i + 100) }),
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
