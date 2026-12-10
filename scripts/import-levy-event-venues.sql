-- One-off: adds the Levy client venues to the Events watch list (/events).
-- Source: "Levy Unique Clients.xlsx" (29 clients), 10 Dec 2026.
--
-- Run in Supabase → SQL Editor. Three sections: run 1 to check, then 2, then 3.
--
-- Every venue goes under the Compass client (Levy is part of Compass). Each
-- gets a type, a town and a search hint: the hint goes straight into the AI
-- draft's prompt, so it says which events matter for the screens and which
-- official site to check dates against.
--
-- Safe to run more than once: a venue already on the list for Compass (same
-- name, any case) is left exactly as it is, so nothing you've edited by hand
-- is overwritten. New venues have never been searched, so the Events page's
-- "only new venues" AI run will pick them up on their own.
--
-- CHECK THESE FOUR — the spreadsheet only gives a short name, and these are
-- the most likely venue, not a certainty:
--   Aviva   → assumed Aviva Stadium, Dublin
--   BP Pulse → assumed bp pulse LIVE arena at the NEC, Birmingham
--   ICC     → assumed ICC Birmingham (NEC Group), not ICC Wales or ICC Belfast
--   UAB     → assumed Utilita Arena Birmingham (NEC Group)
-- If any is wrong, edit it on the Events page after importing.

-- ============================================================
-- 1. PREVIEW — which Compass client, and which venues are new
-- ============================================================
-- Should show exactly one client. If it shows none or several, stop and fix
-- the name match in sections 1 and 2 (e.g. 'Compass Group%').
select id, name from clients where name ilike 'compass%';

with incoming(name) as (values
  ('ACC Liverpool'), ('Aston Villa FC'), ('Aviva'), ('Birmingham City FC'), ('BP Pulse'),
  ('Burnley FC'), ('Cheltenham Racecourse'), ('Edgbaston'), ('EICC'), ('Epsom Downs'),
  ('ExCeL London'), ('Fairyhouse Racecourse'), ('Goodwood'), ('Haydock Park Racecourse'),
  ('Huddersfield FC'), ('ICC'), ('Kempton Park Racecourse'), ('Leicester Tigers'),
  ('National Theatre'), ('NEC'), ('Newbury'), ('Newmarket'), ('Northampton Saints'),
  ('Sandown Park Racecourse'), ('SEC'), ('Sheffield United FC'), ('UAB'), ('Watford FC'),
  ('Wolverhampton Wanderers')
)
select i.name,
       case when v.id is null then 'will be added' else 'already on the list — left alone' end as result
from incoming i
left join event_venues v
  on lower(v.name) = lower(i.name)
 and v.client_id = (select id from clients where name ilike 'compass%' limit 1)
order by i.name;

-- ============================================================
-- 2. THE IMPORT
-- ============================================================
do $$
declare
  compass uuid;
  n integer;
begin
  select count(*) into n from clients where name ilike 'compass%';
  if n <> 1 then
    raise exception 'Expected exactly one Compass client, found %. Check section 1.', n;
  end if;
  select id into compass from clients where name ilike 'compass%';

  insert into event_venues (client_id, name, kind, town, search_hint)
  select compass, v.name, v.kind, v.town, v.hint
  from (values
    -- ---------- Football ----------
    ('Aston Villa FC', 'Stadium', 'Birmingham',
     'Villa Park. Aston Villa men''s home fixtures (league, domestic cups and any European games). Check avfc.co.uk for dates and kick-off times; also note concerts or other non-football events at Villa Park.'),
    ('Birmingham City FC', 'Stadium', 'Birmingham',
     'St Andrew''s @ Knighthead Park. Birmingham City men''s home fixtures (league and cups). Check bcfc.com; women''s team games are often at a different ground, so only include them if they are at St Andrew''s.'),
    ('Burnley FC', 'Stadium', 'Burnley',
     'Turf Moor. Burnley men''s home fixtures (league and cups). Check burnleyfootballclub.com for dates; kick-off times move for TV, so prefer the club''s fixture list.'),
    ('Huddersfield FC', 'Stadium', 'Huddersfield',
     'Huddersfield Town''s home ground (the stadium they share with Huddersfield Giants rugby league). Include both Huddersfield Town home football fixtures and Huddersfield Giants home games. Check htafc.com and the Giants'' fixture list.'),
    ('Sheffield United FC', 'Stadium', 'Sheffield',
     'Bramall Lane. Sheffield United men''s home fixtures (league and cups). Check sufc.co.uk.'),
    ('Watford FC', 'Stadium', 'Watford',
     'Vicarage Road. Watford men''s home fixtures (league and cups). Check watfordfc.com.'),
    ('Wolverhampton Wanderers', 'Stadium', 'Wolverhampton',
     'Molineux. Wolves men''s home fixtures (league, domestic cups and any European games). Check wolves.co.uk; also note concerts at Molineux.'),

    -- ---------- Rugby and cricket ----------
    ('Leicester Tigers', 'Stadium', 'Leicester',
     'Welford Road (Mattioli Woods Welford Road). Leicester Tigers home fixtures: Premiership Rugby, European Champions Cup / Challenge Cup and Premiership Cup. Check leicestertigers.com.'),
    ('Northampton Saints', 'Stadium', 'Northampton',
     'Franklin''s Gardens. Northampton Saints home fixtures: Premiership Rugby, European cup games and Premiership Cup. Check northamptonsaints.co.uk.'),
    ('Edgbaston', 'Stadium', 'Birmingham',
     'Edgbaston cricket ground. England international matches (Tests, ODIs, T20s), Birmingham Bears / Warwickshire home games (County Championship, T20 Blast, One-Day Cup), The Hundred (Birmingham Phoenix) and Finals Day if hosted. Also concerts held at the ground. Check edgbaston.com. Cricket season runs roughly April to September.'),

    -- ---------- Racecourses ----------
    ('Cheltenham Racecourse', 'Racecourse', 'Cheltenham',
     'Jumps racing, October to April. Key meetings: The Festival (four days in March), The November Meeting, the December meeting and the April meeting. List each raceday; give multi-day meetings one entry with an end date. Check cheltenham.thejockeyclub.co.uk.'),
    ('Epsom Downs', 'Racecourse', 'Epsom',
     'Flat racing, roughly April to September. The Derby Festival (the Oaks and the Derby, early June) is the big one; also smaller racedays. Check epsom.thejockeyclub.co.uk.'),
    ('Fairyhouse Racecourse', 'Racecourse', 'Ratoath, Co. Meath, Ireland',
     'Irish racing, mainly jumps. The Easter Festival including the Irish Grand National (Easter Monday) is the main event; also the Winter Festival around late November / early December. Check fairyhouse.ie.'),
    ('Goodwood', 'Racecourse', 'Chichester',
     'The Goodwood Estate. Include racing at Goodwood Racecourse (Qatar Goodwood Festival / "Glorious Goodwood" in late July and early August, plus other racedays May to October) and the motorsport events: Festival of Speed (summer), Goodwood Revival (September) and Members'' Meeting (spring). Check goodwood.com.'),
    ('Haydock Park Racecourse', 'Racecourse', 'Newton-le-Willows, Merseyside',
     'Flat and jumps racing all year. Notable: Betfair Chase (November), the Grand National Trial (February) and the Sprint Cup (September). Also summer race-and-music evenings. Check haydock.thejockeyclub.co.uk.'),
    ('Kempton Park Racecourse', 'Racecourse', 'Sunbury-on-Thames',
     'Jumps racing in winter and all-weather flat racing all year, including evening meetings. The Christmas Festival with the King George VI Chase (26-27 December) is the big one. Check kempton.thejockeyclub.co.uk.'),
    ('Newbury', 'Racecourse', 'Newbury',
     'Newbury Racecourse: flat and jumps racing all year. Notable: the Lockinge (May), the big Gold Cup steeplechase meeting (late November / early December), summer racedays with concerts. Check newbury-racecourse.co.uk.'),
    ('Newmarket', 'Racecourse', 'Newmarket',
     'Two courses: the Rowley Mile (spring and autumn, including the 2,000 and 1,000 Guineas in early May and the autumn Future Champions / Cambridgeshire / Cesarewitch meetings) and the July Course (summer, including the July Festival and Friday-night race-and-music evenings). Check newmarket.thejockeyclub.co.uk.'),
    ('Sandown Park Racecourse', 'Racecourse', 'Esher',
     'Flat and jumps racing. Notable: the Tingle Creek (early December), the jumps season finale (late April), the Eclipse (early July) and summer race-and-music evenings. Check sandown.thejockeyclub.co.uk.'),

    -- ---------- Arenas ----------
    ('BP Pulse', 'Arena', 'Birmingham',
     'Assumed to be the bp pulse LIVE arena at the NEC (formerly Resorts World Arena). Concerts, comedy and sport events. Check bppulselive.co.uk or necgroup.co.uk for the event calendar.'),
    ('UAB', 'Arena', 'Birmingham',
     'Assumed to be Utilita Arena Birmingham (NEC Group), city centre. Concerts, comedy, family shows and sport. Check utilitaarenabham.co.uk or necgroup.co.uk.'),

    -- ---------- Conference and exhibition centres ----------
    ('NEC', 'Conference centre', 'Birmingham',
     'National Exhibition Centre. Large exhibitions and trade shows, often several running at once across multiple halls (e.g. Crufts in March, the Clothes Show / BBC Good Food Show / Spring and Autumn Fairs). List each public show or major exhibition with its dates. Check thenec.co.uk.'),
    ('ICC', 'Conference centre', 'Birmingham',
     'Assumed to be the ICC Birmingham (NEC Group), Broad Street. Conferences, conventions and graduation ceremonies. Check theicc.co.uk.'),
    ('ExCeL London', 'Conference centre', 'London',
     'ExCeL London, Royal Victoria Dock. Major exhibitions and conventions (e.g. the London Boat Show, MCM Comic Con, World Travel Market, the London Book Fair). List public-facing shows with their dates. Check excel.london.'),
    ('SEC', 'Conference centre', 'Glasgow',
     'Scottish Event Campus: the OVO Hydro arena, the SEC Armadillo and the SEC Centre exhibition halls. Include concerts at the OVO Hydro as well as exhibitions and conferences. Check sec.co.uk.'),
    ('EICC', 'Conference centre', 'Edinburgh',
     'Edinburgh International Conference Centre. Conferences and conventions; busy during the Edinburgh festivals in August. Check eicc.co.uk.'),
    ('ACC Liverpool', 'Conference centre', 'Liverpool',
     'ACC Liverpool campus on the waterfront: the M&S Bank Arena (concerts, comedy, sport), the Exhibition Centre Liverpool and the BT Convention Centre. Check accliverpool.com.'),
    ('Aviva', 'Stadium', 'Dublin, Ireland',
     'Assumed to be Aviva Stadium, Dublin. Ireland rugby internationals (Six Nations, autumn tests), Republic of Ireland football internationals, Leinster big games, cup finals and stadium concerts. Check avivastadium.ie.'),

    -- ---------- Other ----------
    ('National Theatre', 'Other', 'London',
     'The National Theatre on the South Bank. Only flag new productions'' first performances and press nights, and special events; ordinary nightly performances don''t need listing. Check nationaltheatre.org.uk.')
  ) as v(name, kind, town, hint)
  on conflict (client_id, lower(name)) do nothing;

  get diagnostics n = row_count;
  raise notice 'Added % new venue(s) to the Events watch list.', n;
end;
$$;

-- ============================================================
-- 3. CHECK
-- ============================================================
-- Should list all 29, under Compass, each with a type, town and hint.
select v.name, v.kind, v.town, left(v.search_hint, 60) as hint_starts, v.active
from event_venues v
join clients c on c.id = v.client_id
where c.name ilike 'compass%'
  and lower(v.name) in (
    'acc liverpool', 'aston villa fc', 'aviva', 'birmingham city fc', 'bp pulse', 'burnley fc',
    'cheltenham racecourse', 'edgbaston', 'eicc', 'epsom downs', 'excel london', 'fairyhouse racecourse',
    'goodwood', 'haydock park racecourse', 'huddersfield fc', 'icc', 'kempton park racecourse',
    'leicester tigers', 'national theatre', 'nec', 'newbury', 'newmarket', 'northampton saints',
    'sandown park racecourse', 'sec', 'sheffield united fc', 'uab', 'watford fc', 'wolverhampton wanderers'
  )
order by v.kind, v.name;
