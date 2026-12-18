-- 073: Suppliers, and supplier quote requests from a cost sheet
--
-- Run once in Supabase → SQL Editor, after 072, BEFORE deploying the app
-- changes that go with it.
--
-- Who we buy each price-list item from, so a cost sheet can be split into one
-- quote request per supplier (7 lines for Midwich, 3 for Allsee) instead of
-- typing them out.
--
--   • suppliers: name and contact details. Managed on Admin → Price List by
--     super admins, like the prices; read by all internal staff, who build
--     the requests.
--   • price_items.supplier_id: the usual supplier for an item.
--   • A cost sheet line can name its own supplier (supplier_id in the line's
--     jsonb), overriding the item's. Lines also remember the price-list item
--     they came from (price_item_id). Neither needs a column: lines are jsonb.
--   • The client approval page (get_cost_sheet_for_approval, last defined in
--     071) now strips supplier_id and price_item_id from the lines too, along
--     with the costs. Who we buy from is ours, like our margin.

create table if not exists suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  contact_name text check (contact_name is null or char_length(contact_name) <= 120),
  email text check (email is null or char_length(email) <= 254),
  phone text check (phone is null or char_length(phone) <= 40),
  notes text check (notes is null or char_length(notes) <= 2000),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create unique index if not exists suppliers_name_key on suppliers (lower(btrim(name)));

alter table suppliers enable row level security;

drop policy if exists "Internal staff can read suppliers" on suppliers;
create policy "Internal staff can read suppliers"
  on suppliers for select
  using (public.is_internal_staff());

-- Retired rather than deleted, so there's no delete policy.
drop policy if exists "Super admins can add suppliers" on suppliers;
create policy "Super admins can add suppliers"
  on suppliers for insert
  with check (public.is_super_admin());

drop policy if exists "Super admins can edit suppliers" on suppliers;
create policy "Super admins can edit suppliers"
  on suppliers for update
  using (public.is_super_admin())
  with check (public.is_super_admin());

alter table price_items add column if not exists supplier_id uuid references suppliers(id) on delete set null;
create index if not exists price_items_supplier_id_idx on price_items (supplier_id);

-- 071's version, with the two new line fields stripped as well.
create or replace function public.get_cost_sheet_for_approval(p_token uuid)
returns table (
  id uuid,
  reference text,
  title text,
  site_location text,
  client_name text,
  survey_date date,
  items jsonb,
  total_price numeric,
  terms text,
  approval_status text,
  approval_name text,
  approval_comment text,
  approval_decided_at timestamptz
)
language sql
security definer
stable
set search_path = public
as $$
  select
    cs.id,
    cs.reference,
    cs.title,
    coalesce(nullif(btrim(cs.site_location), ''), s.site_location),
    c.name,
    s.survey_date,
    coalesce((
      select jsonb_agg(e - 'unit_cost' - 'line_cost' - 'supplier_id' - 'price_item_id' order by ord)
      from jsonb_array_elements(cs.items) with ordinality as t(e, ord)
    ), '[]'::jsonb),
    cs.total_price,
    cs.terms,
    cs.approval_status,
    cs.approval_name,
    cs.approval_comment,
    cs.approval_decided_at
  from cost_sheets cs
  left join surveys s on s.id = cs.survey_id
  left join clients c on c.id = cs.client_id
  where cs.approval_token = p_token
    and cs.archived_at is null
    and cs.approval_status <> 'not_sent'
  limit 1;
$$;

grant execute on function public.get_cost_sheet_for_approval(uuid) to anon, authenticated;

notify pgrst, 'reload schema';
