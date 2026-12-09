-- 059: birthdays on accounts, for the schedule calendar and the office screen.
--
-- Day and month only. The year isn't asked for or kept, so nobody's age is
-- stored anywhere. Both columns are set together or both left empty.
--
-- Who can set it:
--   * each person, for their own account, through set_my_birthday() below.
--     Profiles have no "update your own row" policy on purpose (it would let
--     someone change their own role), so this function changes the birthday
--     columns and nothing else.
--   * super admins, for anyone, through the existing "Super admins can update
--     profiles" policy (Admin > Accounts).
--
-- Who can see it: the same people who can already see the profile (internal
-- staff see internal staff and engineers; client viewers see only
-- themselves), plus the office screen's API, which only ever returns first
-- names and the date.
--
-- Safe to run more than once.

alter table profiles add column if not exists birth_month smallint;
alter table profiles add column if not exists birth_day smallint;

alter table profiles drop constraint if exists profiles_birthday_valid;
alter table profiles add constraint profiles_birthday_valid check (
  (birth_month is null and birth_day is null)
  or (
    birth_month between 1 and 12
    and birth_day between 1
      and case when birth_month = 2 then 29
               when birth_month in (4, 6, 9, 11) then 30
               else 31 end
  )
);

create or replace function public.set_my_birthday(p_month integer, p_day integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  -- Both empty clears it; the check constraint rejects anything invalid.
  update profiles
  set birth_month = case when p_month is null or p_day is null then null else p_month end,
      birth_day = case when p_month is null or p_day is null then null else p_day end
  where id = auth.uid();
end;
$$;

revoke all on function public.set_my_birthday(integer, integer) from public;
grant execute on function public.set_my_birthday(integer, integer) to authenticated;
