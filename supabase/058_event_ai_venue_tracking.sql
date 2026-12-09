-- 058: remember when each watched venue was last searched by the AI draft.
--
-- Each AI draft costs money, and the cost grows with the number of venues.
-- Before this, every run searched the whole watch list, so adding one venue
-- meant paying to search all of them again. With a per-venue timestamp the
-- /events page can offer "only the new venues" and warn when the last run
-- was recent.
--
-- Safe to run more than once.

alter table event_venues add column if not exists ai_searched_at timestamptz;

-- Runs before this migration searched the whole watch list, so any venue that
-- was on the list at the last successful run has been searched already.
-- Without this, every existing venue would look "new" and the first
-- "only new venues" run would search them all again.
update event_venues v
set ai_searched_at = r.last_ok
from (select max(ran_at) as last_ok from event_ai_runs where ok) r
where v.ai_searched_at is null
  and v.active
  and r.last_ok is not null
  and v.created_at <= r.last_ok;

-- Which kind of run it was: 'all' (the whole watch list) or 'new' (only
-- venues never searched before). Older rows stay null.
alter table event_ai_runs add column if not exists scope text;
