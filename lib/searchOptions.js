// Option lists for <SearchSelect>. Kept out of the component file so server
// pages can build them too (a client component's module can't be called from
// a server component).
export function clientOptions(clients) {
  return (clients || []).map((c) => ({ value: c.id, label: c.name }));
}
