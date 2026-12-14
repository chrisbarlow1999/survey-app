/*
  Halo report: helpdesk summary by team, for the helpdesk office screen.
  Name it "Screen - helpdesk summary" and keep the column names.

  One row per team with open work, plus "All teams" with the totals.
    open        = not closed, not deleted, not merged
    unassigned  = no agent, or Halo's placeholder agent "Unassigned"
    overdue     = open and past its fix-by time
    due soon    = open and due within the next hour
  Halo fills empty dates with 30/12/1899, so any date before 1900 is treated
  as no date (a ticket with no fix-by time is never "overdue").
  Only tickets that are open, or were opened or closed today, are counted.
  Halo stores times in UTC, so "today" is the UTC day: the same as UK time
  in winter, an hour out between midnight and 1am in summer.

  No "--" comments anywhere: Halo puts the report on one line, so a "--"
  comment would hide the rest of the query.
*/
select
  t.Team as [Team],
  sum(t.IsOpen) as [Open],
  sum(case when t.IsOpen = 1 and t.NoAgent = 1 then 1 else 0 end) as [Unassigned],
  sum(case when t.IsOpen = 1 and t.FixBy < getutcdate() then 1 else 0 end) as [Overdue],
  sum(case when t.IsOpen = 1 and t.FixBy >= getutcdate()
            and t.FixBy < dateadd(hour, 1, getutcdate()) then 1 else 0 end) as [Due within 1 hour],
  sum(case when t.Opened >= cast(getutcdate() as date) then 1 else 0 end) as [Opened today],
  sum(case when t.Closed >= cast(getutcdate() as date) then 1 else 0 end) as [Closed today],
  sum(case when t.Closed >= cast(getutcdate() as date) and t.SLAState = 'O' then 1 else 0 end) as [Closed today outside SLA]
from (
  select
    isnull(nullif(ltrim(rtrim(f.Sectio_)), ''), 'No team') as Team,
    case when f.DateCleared > '19000101' then 0 else 1 end as IsOpen,
    case when f.DateCleared > '19000101' then f.DateCleared end as Closed,
    case when f.DateOccured > '19000101' then f.DateOccured end as Opened,
    case when f.FixByDate > '19000101' then f.FixByDate end as FixBy,
    case when isnull(f.AssignedToInt, 0) = 0 or u.UName = 'Unassigned' then 1 else 0 end as NoAgent,
    f.SLAState
  from Faults f
  left join Uname u on u.UNum = f.AssignedToInt
  where isnull(f.FDeleted, 0) = 0
    and isnull(f.FMergedIntoFaultid, 0) = 0
) t
where t.IsOpen = 1
   or t.Closed >= cast(getutcdate() as date)
   or t.Opened >= cast(getutcdate() as date)
group by t.Team

union all

select
  'All teams',
  sum(t.IsOpen),
  sum(case when t.IsOpen = 1 and t.NoAgent = 1 then 1 else 0 end),
  sum(case when t.IsOpen = 1 and t.FixBy < getutcdate() then 1 else 0 end),
  sum(case when t.IsOpen = 1 and t.FixBy >= getutcdate()
            and t.FixBy < dateadd(hour, 1, getutcdate()) then 1 else 0 end),
  sum(case when t.Opened >= cast(getutcdate() as date) then 1 else 0 end),
  sum(case when t.Closed >= cast(getutcdate() as date) then 1 else 0 end),
  sum(case when t.Closed >= cast(getutcdate() as date) and t.SLAState = 'O' then 1 else 0 end)
from (
  select
    case when f.DateCleared > '19000101' then 0 else 1 end as IsOpen,
    case when f.DateCleared > '19000101' then f.DateCleared end as Closed,
    case when f.DateOccured > '19000101' then f.DateOccured end as Opened,
    case when f.FixByDate > '19000101' then f.FixByDate end as FixBy,
    case when isnull(f.AssignedToInt, 0) = 0 or u.UName = 'Unassigned' then 1 else 0 end as NoAgent,
    f.SLAState
  from Faults f
  left join Uname u on u.UNum = f.AssignedToInt
  where isnull(f.FDeleted, 0) = 0
    and isnull(f.FMergedIntoFaultid, 0) = 0
) t
where t.IsOpen = 1
   or t.Closed >= cast(getutcdate() as date)
   or t.Opened >= cast(getutcdate() as date)
