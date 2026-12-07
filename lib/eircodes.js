// Eircode routing keys → where they are, for the schedule's map view.
//
// An Eircode is a routing key (the first three characters: a postal district
// or a town's area, e.g. D02 = Dublin 2, T12 = Cork, H91 = Galway) and a
// unique part for the exact building. Exact building positions are licensed
// data with no free lookup, but the routing key alone places an install on its
// town or Dublin district, which is plenty for a heat map. Nothing is sent
// anywhere: this table is the whole lookup.
//
// Positions are the centre of each key's main town or district, to a couple of
// kilometres. [lat, lng, area, county]
export const ROUTING_KEYS = {
  // Dublin postal districts
  D01: [53.352, -6.26, 'Dublin 1', 'Dublin'],
  D02: [53.338, -6.252, 'Dublin 2', 'Dublin'],
  D03: [53.364, -6.22, 'Dublin 3', 'Dublin'],
  D04: [53.33, -6.226, 'Dublin 4', 'Dublin'],
  D05: [53.383, -6.18, 'Dublin 5', 'Dublin'],
  D06: [53.322, -6.262, 'Dublin 6', 'Dublin'],
  D6W: [53.312, -6.293, 'Dublin 6W', 'Dublin'],
  D07: [53.355, -6.285, 'Dublin 7', 'Dublin'],
  D08: [53.338, -6.29, 'Dublin 8', 'Dublin'],
  D09: [53.38, -6.245, 'Dublin 9', 'Dublin'],
  D10: [53.34, -6.345, 'Dublin 10', 'Dublin'],
  D11: [53.39, -6.29, 'Dublin 11', 'Dublin'],
  D12: [53.32, -6.32, 'Dublin 12', 'Dublin'],
  D13: [53.392, -6.14, 'Dublin 13', 'Dublin'],
  D14: [53.296, -6.255, 'Dublin 14', 'Dublin'],
  D15: [53.385, -6.38, 'Dublin 15', 'Dublin'],
  D16: [53.28, -6.27, 'Dublin 16', 'Dublin'],
  D17: [53.398, -6.205, 'Dublin 17', 'Dublin'],
  D18: [53.255, -6.18, 'Dublin 18', 'Dublin'],
  D20: [53.35, -6.37, 'Dublin 20', 'Dublin'],
  D22: [53.32, -6.395, 'Dublin 22', 'Dublin'],
  D24: [53.287, -6.37, 'Dublin 24', 'Dublin'],

  A41: [53.52, -6.27, 'Ballyboughal', 'Dublin'],
  A42: [53.567, -6.385, 'Garristown', 'Dublin'],
  A45: [53.52, -6.31, 'Oldtown', 'Dublin'],
  A63: [53.144, -6.072, 'Greystones', 'Wicklow'],
  A67: [52.98, -6.045, 'Wicklow', 'Wicklow'],
  A75: [54.12, -6.74, 'Castleblayney', 'Monaghan'],
  A81: [53.977, -6.718, 'Carrickmacross', 'Monaghan'],
  A82: [53.727, -6.879, 'Kells', 'Meath'],
  A83: [53.416, -6.832, 'Enfield', 'Meath'],
  A84: [53.511, -6.398, 'Ashbourne', 'Meath'],
  A85: [53.419, -6.474, 'Dunboyne', 'Meath'],
  A86: [53.512, -6.54, 'Dunshaughlin', 'Meath'],
  A91: [54.0, -6.405, 'Dundalk', 'Louth'],
  A92: [53.718, -6.348, 'Drogheda', 'Louth'],
  A94: [53.301, -6.178, 'Blackrock', 'Dublin'],
  A96: [53.281, -6.125, 'Glenageary', 'Dublin'],
  A98: [53.203, -6.11, 'Bray', 'Wicklow'],
  C15: [53.653, -6.681, 'Navan', 'Meath'],

  E21: [52.375, -7.925, 'Cahir', 'Tipperary'],
  E25: [52.516, -7.885, 'Cashel', 'Tipperary'],
  E32: [52.349, -7.413, 'Carrick-on-Suir', 'Tipperary'],
  E34: [52.474, -8.155, 'Tipperary', 'Tipperary'],
  E41: [52.681, -7.809, 'Thurles', 'Tipperary'],
  E45: [52.862, -8.196, 'Nenagh', 'Tipperary'],
  E53: [52.951, -7.801, 'Roscrea', 'Tipperary'],
  E91: [52.355, -7.704, 'Clonmel', 'Tipperary'],

  F12: [53.721, -8.99, 'Claremorris', 'Mayo'],
  F23: [53.856, -9.298, 'Castlebar', 'Mayo'],
  F26: [54.115, -9.155, 'Ballina', 'Mayo'],
  F28: [53.8, -9.522, 'Westport', 'Mayo'],
  F31: [53.633, -9.229, 'Ballinrobe', 'Mayo'],
  F35: [53.762, -8.764, 'Ballyhaunis', 'Mayo'],
  F42: [53.973, -8.299, 'Boyle', 'Roscommon'],
  F45: [53.769, -8.491, 'Castlerea', 'Roscommon'],
  F52: [53.944, -8.95, 'Swinford', 'Mayo'],
  F56: [54.09, -8.517, 'Ballymote', 'Sligo'],
  F91: [54.27, -8.47, 'Sligo', 'Sligo'],
  F92: [54.95, -7.734, 'Letterkenny', 'Donegal'],
  F93: [54.835, -7.48, 'Lifford', 'Donegal'],
  F94: [54.654, -8.11, 'Donegal', 'Donegal'],

  H12: [53.99, -7.36, 'Cavan', 'Cavan'],
  H14: [54.1, -7.448, 'Belturbet', 'Cavan'],
  H16: [54.074, -7.081, 'Cootehill', 'Cavan'],
  H18: [54.249, -6.968, 'Monaghan', 'Monaghan'],
  H23: [54.18, -7.23, 'Clones', 'Monaghan'],
  H53: [53.328, -8.22, 'Ballinasloe', 'Galway'],
  H54: [53.515, -8.851, 'Tuam', 'Galway'],
  H62: [53.197, -8.567, 'Loughrea', 'Galway'],
  H65: [53.297, -8.744, 'Athenry', 'Galway'],
  H71: [53.489, -10.019, 'Clifden', 'Galway'],
  H91: [53.274, -9.049, 'Galway', 'Galway'],

  K32: [53.612, -6.182, 'Balbriggan', 'Dublin'],
  K34: [53.582, -6.108, 'Skerries', 'Dublin'],
  K36: [53.451, -6.155, 'Malahide', 'Dublin'],
  K45: [53.526, -6.168, 'Lusk', 'Dublin'],
  K56: [53.522, -6.093, 'Rush', 'Dublin'],
  K67: [53.46, -6.218, 'Swords', 'Dublin'],
  K78: [53.357, -6.449, 'Lucan', 'Dublin'],

  N37: [53.423, -7.94, 'Athlone', 'Westmeath'],
  N39: [53.727, -7.799, 'Longford', 'Longford'],
  N41: [53.947, -8.09, 'Carrick-on-Shannon', 'Leitrim'],
  N91: [53.526, -7.338, 'Mullingar', 'Westmeath'],

  P12: [51.904, -8.957, 'Macroom', 'Cork'],
  P14: [51.84, -8.83, 'Crookstown', 'Cork'],
  P17: [51.706, -8.522, 'Kinsale', 'Cork'],
  P24: [51.851, -8.297, 'Cobh', 'Cork'],
  P25: [51.916, -8.175, 'Midleton', 'Cork'],
  P31: [51.888, -8.593, 'Ballincollig', 'Cork'],
  P32: [51.736, -8.95, 'Ballineen', 'Cork'],
  P36: [51.954, -7.85, 'Youghal', 'Cork'],
  P43: [51.811, -8.399, 'Carrigaline', 'Cork'],
  P47: [51.72, -9.112, 'Dunmanway', 'Cork'],
  P51: [52.131, -8.645, 'Mallow', 'Cork'],
  P56: [52.355, -8.684, 'Charleville', 'Cork'],
  P61: [52.138, -8.276, 'Fermoy', 'Cork'],
  P67: [52.266, -8.268, 'Mitchelstown', 'Cork'],
  P72: [51.746, -8.742, 'Bandon', 'Cork'],
  P75: [51.68, -9.452, 'Bantry', 'Cork'],
  P81: [51.55, -9.263, 'Skibbereen', 'Cork'],
  P85: [51.623, -8.87, 'Clonakilty', 'Cork'],

  R14: [52.991, -6.987, 'Athy', 'Kildare'],
  R21: [52.7, -6.961, 'Bagenalstown', 'Carlow'],
  R32: [53.034, -7.3, 'Portlaoise', 'Laois'],
  R35: [53.274, -7.488, 'Tullamore', 'Offaly'],
  R42: [53.091, -7.913, 'Birr', 'Offaly'],
  R45: [53.345, -7.049, 'Edenderry', 'Offaly'],
  R51: [53.157, -6.912, 'Kildare', 'Kildare'],
  R56: [53.14, -6.8, 'Curragh', 'Kildare'],
  R93: [52.836, -6.934, 'Carlow', 'Carlow'],
  R95: [52.654, -7.244, 'Kilkenny', 'Kilkenny'],

  T12: [51.885, -8.47, 'Cork city (south)', 'Cork'],
  T23: [51.915, -8.475, 'Cork city (north)', 'Cork'],
  T34: [51.913, -8.264, 'Carrigtwohill', 'Cork'],
  T45: [51.925, -8.395, 'Glanmire', 'Cork'],
  T56: [52.011, -8.343, 'Watergrasshill', 'Cork'],

  V14: [52.703, -8.864, 'Shannon', 'Clare'],
  V15: [52.64, -9.483, 'Kilrush', 'Clare'],
  V23: [51.948, -10.222, 'Cahersiveen', 'Kerry'],
  V31: [52.446, -9.485, 'Listowel', 'Kerry'],
  V35: [52.4, -8.578, 'Kilmallock', 'Limerick'],
  V42: [52.449, -9.061, 'Newcastle West', 'Limerick'],
  V92: [52.271, -9.7, 'Tralee', 'Kerry'],
  V93: [52.059, -9.505, 'Killarney', 'Kerry'],
  V94: [52.664, -8.623, 'Limerick', 'Limerick'],
  V95: [52.844, -8.986, 'Ennis', 'Clare'],

  W12: [53.181, -6.797, 'Newbridge', 'Kildare'],
  W23: [53.34, -6.539, 'Celbridge', 'Kildare'],
  W34: [53.141, -7.065, 'Monasterevin', 'Kildare'],
  W91: [53.216, -6.666, 'Naas', 'Kildare'],

  X35: [52.088, -7.625, 'Dungarvan', 'Waterford'],
  X42: [52.204, -7.42, 'Kilmacthomas', 'Waterford'],
  X91: [52.259, -7.11, 'Waterford', 'Waterford'],

  Y14: [52.798, -6.16, 'Arklow', 'Wicklow'],
  Y21: [52.501, -6.558, 'Enniscorthy', 'Wexford'],
  Y25: [52.675, -6.293, 'Gorey', 'Wexford'],
  Y34: [52.396, -6.937, 'New Ross', 'Wexford'],
  Y35: [52.336, -6.463, 'Wexford', 'Wexford'],
};

// A full Eircode ("D02 X285", "t12ab34", "D6W 1234"), or failing that an old
// "Dublin 2" style district in the address. Returns the routing key, or null.
const EIRCODE = /\b(D6W|[AC-FHKNPRTV-Y]\d{2})\s?([0-9AC-FHKNPRTV-Y]{4})\b/;
const DUBLIN_DISTRICT = /\bDUBLIN\s*(6W|\d{1,2})\b/;

export function eircodeRoutingKey(text) {
  const upper = String(text || '').toUpperCase();
  const m = EIRCODE.exec(upper);
  if (m && ROUTING_KEYS[m[1]]) return m[1];
  const d = DUBLIN_DISTRICT.exec(upper);
  if (d) {
    const key = d[1] === '6W' ? 'D6W' : `D${d[1].padStart(2, '0')}`;
    if (ROUTING_KEYS[key]) return key;
  }
  return null;
}

// Something that looks like an Eircode but whose routing key isn't in the
// table, so the map can say why it couldn't place it.
export function looksLikeEircode(text) {
  return EIRCODE.test(String(text || '').toUpperCase());
}

export function placeForRoutingKey(key) {
  const row = ROUTING_KEYS[key];
  if (!row) return null;
  const [lat, lng, area, county] = row;
  return { lat, lng, area, region: county === 'Dublin' ? 'Co. Dublin' : `Co. ${county}` };
}
