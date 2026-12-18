// Which supplier a cost sheet line is ordered from (migration 073), and the
// per-supplier quote requests built from that.
//
// A line's own supplier_id wins; NO_SUPPLIER on a line means "don't request
// this one" (we have it in stock, it's labour). Otherwise the line's supplier
// comes from the price-list item it came from: by price_item_id on lines added
// since 073, or for older lines by their survey link (match_key) or, failing
// that, by an exact name match.
export const NO_SUPPLIER = 'none';

export function catalogueIndex(catalogue = []) {
  const byId = new Map();
  const byKey = new Map();
  const byName = new Map();
  for (const item of catalogue) {
    byId.set(item.id, item);
    if (item.match_key) byKey.set(item.match_key, item);
    if (item.name) byName.set(item.name.trim().toLowerCase(), item);
  }
  return { byId, byKey, byName };
}

export function catalogueItemFor(line, index) {
  return (line.price_item_id && index.byId.get(line.price_item_id))
    || (line.match_key && index.byKey.get(line.match_key))
    || index.byName.get(String(line.description || '').trim().toLowerCase())
    || null;
}

// The supplier id from the price list, ignoring any override on the line.
export function defaultSupplierId(line, index) {
  return catalogueItemFor(line, index)?.supplier_id || null;
}

// The supplier this line is requested from, or null for none.
export function lineSupplierId(line, index) {
  if (line.supplier_id === NO_SUPPLIER) return null;
  return line.supplier_id || defaultSupplierId(line, index);
}

// Splits a sheet's lines into one request per supplier, in supplier-name
// order. The same item on two lines (two areas, say) is one row with the
// quantities added. Lines with no quantity are left out; lines with no
// supplier come back in `unassigned`, so they can be pointed out.
export function supplierRequests(items = [], catalogue = [], suppliers = []) {
  const index = catalogueIndex(catalogue);
  const byId = new Map(suppliers.map((s) => [s.id, s]));
  const groups = new Map();
  const unassigned = [];

  for (const line of items) {
    const qty = Number(line.qty) || 0;
    if (qty <= 0 || !String(line.description || '').trim()) continue;
    const supplierId = lineSupplierId(line, index);
    const supplier = supplierId ? byId.get(supplierId) : null;
    if (!supplier) {
      if (line.supplier_id !== NO_SUPPLIER) unassigned.push(line);
      continue;
    }
    if (!groups.has(supplier.id)) groups.set(supplier.id, { supplier, rows: [] });
    const rows = groups.get(supplier.id).rows;
    const description = String(line.description).trim();
    const unit = String(line.unit || 'each').trim();
    const same = rows.find((r) => r.description.toLowerCase() === description.toLowerCase() && r.unit === unit);
    if (same) same.qty += qty;
    else rows.push({ description, unit, qty });
  }

  return {
    requests: [...groups.values()].sort((a, b) => a.supplier.name.localeCompare(b.supplier.name)),
    unassigned,
  };
}

export function qtyText(qty, unit) {
  const n = Math.round(qty * 100) / 100;
  if (!unit || unit === 'each') return String(n);
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}
