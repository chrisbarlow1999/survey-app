// Every row a query matches, a page at a time. Supabase returns at most 1,000
// rows per request, which a year of billing lines (or a long billing list)
// passes easily; a short read would quietly leave sites off a bill.
//
// makeQuery: () => a fresh query builder with select, filters and an order
// (the order keeps pages from overlapping), e.g.
//   fetchAll(() => supabase.from('billing_site_terms').select('*').order('id'))
// Returns { data, error } like a normal query.

const PAGE = 1000;

export async function fetchAll(makeQuery) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await makeQuery().range(from, from + PAGE - 1);
    if (error) return { data: rows, error };
    rows.push(...(data || []));
    if (!data || data.length < PAGE) return { data: rows, error: null };
  }
}
