-- One-off tidy: any kind of match becomes plain "Matchday".
--
-- "Women's Matchday", "Men's match day", "WSL match" and so on were saved
-- before the app started tidying event types (cleanEventType in
-- lib/events.js, which uses the same rule: a word starting with "match").
-- The office screen and the /events page already show these as "Matchday";
-- this just makes the saved data match.
--
-- Safe to run more than once. Run it in the Supabase SQL editor.

-- See what will change first:
select event_type, count(*)
from venue_events
where event_type ~* '\mmatch' and event_type <> 'Matchday'
group by event_type
order by count(*) desc;

-- Then change them:
update venue_events
set event_type = 'Matchday'
where event_type ~* '\mmatch' and event_type <> 'Matchday';
