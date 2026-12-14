/*
  Halo report: open tickets most in need of attention, for the helpdesk
  office screen. Name it "Screen - open tickets" and keep the column names.

  The 25 open tickets nearest to (or furthest past) their fix-by time, then
  the oldest. No end-user names, phone numbers, notes or emails.
  Halo fills empty dates with 30/12/1899, so any date before 1900 is treated
  as no date: a ticket with no fix-by time shows "No SLA", not "Overdue".
  Tickets with Halo's placeholder agent "Unassigned" show as Unassigned.
  Times are UTC, as Halo stores them; the screen converts to UK time.
  Priorities are defined per SLA, so Policy is matched on both.

  No "--" comments anywhere: Halo puts the report on one line, so a "--"
  comment would hide the rest of the query.
*/
select top 25
  f.Faultid as [Ticket],
  left(f.Symptom, 120) as [Summary],
  a.AAreaDesc as [Client],
  isnull(nullif(ltrim(rtrim(f.Sectio_)), ''), 'No team') as [Team],
  case when isnull(f.AssignedToInt, 0) = 0 or u.UName = 'Unassigned' then null else u.UName end as [Agent],
  s.TStatusDesc as [Status],
  p.PDesc as [Priority],
  case when f.DateOccured > '19000101' then f.DateOccured end as [Opened],
  case when f.FixByDate > '19000101' then f.FixByDate end as [Fix by],
  case
    when f.FixByDate is null or f.FixByDate <= '19000101' then 'No SLA'
    when f.FixByDate < getutcdate() then 'Overdue'
    when f.FixByDate < dateadd(hour, 1, getutcdate()) then 'Due soon'
    else 'On track'
  end as [SLA]
from Faults f
left join TStatus s on s.TStatus = f.Status
left join Uname u on u.UNum = f.AssignedToInt
left join Area a on a.AArea = f.Areaint
left join Policy p on p.PPolicy = f.Seriousness and p.PSLAID = f.SLAID
where (f.DateCleared is null or f.DateCleared <= '19000101')
  and isnull(f.FDeleted, 0) = 0
  and isnull(f.FMergedIntoFaultid, 0) = 0
order by
  case when f.FixByDate > '19000101' then 0 else 1 end,
  case when f.FixByDate > '19000101' then f.FixByDate end,
  f.DateOccured
