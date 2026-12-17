/*
  Demo projects: 5 for Starbucks, 5 for TUI.

  Run in the Supabase SQL Editor. Every project's reference starts DEMO-, so
  they're easy to find and remove (see the clean-up block at the bottom).

  - Uses the existing Starbucks and TUI clients (matched by name), and creates
    them if they don't exist.
  - Adds a couple of sectors per client if missing.
  - Each project gets every field filled: reference, site, address, brief,
    requester, status, priority, value (to the penny), screens, survey and
    install dates and firms, sector, owner, site access answers, plus 2 sites,
    tasks (some ticked off), notes and an activity trail.
  - Owners are spread across active Project Managers / Super Admins.
  - Dates are relative to today, so the board and schedule look current.
    Survey dates are kept inside 16 weeks (or the job has gone ahead) so none
    of these trips the "survey to charge for" flag.

  Safe to run twice? No: it would add a second set. Run the clean-up first.
*/

do $$
declare
  v_starbucks uuid;
  v_tui uuid;
  v_owners uuid[];
  v_owner uuid;
  v_owner_name text;
  v_client uuid;
  v_sector uuid;
  v_project uuid;
  p jsonb;
  s jsonb;
  t jsonb;
  n jsonb;
  i int := 0;
  j int;
begin
  -- Clients ----------------------------------------------------------------
  select id into v_starbucks from clients where name ilike 'starbucks%' order by name limit 1;
  if v_starbucks is null then
    insert into clients (name) values ('Starbucks') returning id into v_starbucks;
  end if;
  select id into v_tui from clients where name ilike 'tui%' order by name limit 1;
  if v_tui is null then
    insert into clients (name) values ('TUI') returning id into v_tui;
  end if;

  -- Sectors ----------------------------------------------------------------
  insert into client_sectors (client_id, name)
  select c, nm from (values
    (v_starbucks, 'High Street'), (v_starbucks, 'Drive Thru'),
    (v_tui, 'Retail Stores'), (v_tui, 'Airport')
  ) as x(c, nm)
  where not exists (
    select 1 from client_sectors cs where cs.client_id = x.c and lower(trim(cs.name)) = lower(x.nm)
  );

  -- Owners -----------------------------------------------------------------
  select array_agg(id order by full_name) into v_owners
  from profiles
  where role in ('project_manager', 'super_admin') and coalesce(active, true);
  if v_owners is null then
    raise exception 'No active Project Manager or Super Admin to own the demo projects.';
  end if;

  -- Projects ---------------------------------------------------------------
  for p in select * from jsonb_array_elements($json$[
  {
    "client": "starbucks", "sector": "High Street",
    "title": "Starbucks Leeds Briggate menu board refresh", "ref": "DEMO-SBX-001",
    "site": "Leeds Briggate", "address": "42 Briggate, Leeds LS1 6HD",
    "desc": "Replace the 4 static menu boards behind the bar with 55\" portrait digital screens, plus a 49\" landscape promo screen by the door. Content to follow the new winter menu.",
    "by": "Hannah Clarke", "email": "hannah.clarke@example.com",
    "status": "new", "priority": "normal", "value": 18450.00, "screens": 5,
    "due": 70, "survey": 9, "survey_co": "SCCI", "install": null, "install_co": null,
    "start": null, "end": null, "rams": false,
    "answers": {"budget": "Approx £18k", "content_required": "Yes", "content_details": "Winter menu boards and a seasonal promo loop", "induction_required": "No", "escort_required": "No", "clearance_required": "No", "access_hours": "Before 7am or after 6pm", "parking": "NCP Trinity, 5 min walk", "access_contact": "Store manager on 0113 000 0001", "site_secure": "Yes"},
    "sites": [
      {"name": "Leeds Briggate", "address": "42 Briggate, Leeds LS1 6HD", "cc": "SBX-1042", "unit": "Unit 42", "mgr": "Tom Fisher", "phone": "0113 000 0001", "mail": "leeds.briggate@example.com", "screens": 5, "hours": "Mon-Sat 6:30-19:00, Sun 8:00-17:00", "prefs": "Out of hours only", "status": "pending", "survey": 9, "install": null}
    ],
    "tasks": [
      {"t": "Acknowledge request with store", "done": true, "due": -2},
      {"t": "Book site survey", "done": true, "due": 0},
      {"t": "Survey site", "done": false, "due": 9},
      {"t": "Send quote", "done": false, "due": 16}
    ],
    "notes": ["Store would like it done before the January menu change.", "Survey booked with SCCI for next week."]
  },
  {
    "client": "starbucks", "sector": "Drive Thru",
    "title": "Starbucks M62 Drive Thru outdoor DMBs", "ref": "DEMO-SBX-002",
    "site": "Birch Services M62 Drive Thru", "address": "Birch Services, M62 Eastbound, Heywood OL10 2HQ",
    "desc": "Two outdoor high-brightness drive thru menu boards and one pre-sell screen. Groundworks by the landlord; we supply, install and commission.",
    "by": "Marcus Reid", "email": "marcus.reid@example.com",
    "status": "estimating", "priority": "high", "value": 32675.50, "screens": 3,
    "due": 56, "survey": -6, "survey_co": "EIT", "install": null, "install_co": null,
    "start": null, "end": null, "rams": true,
    "answers": {"budget": "£30-35k", "content_required": "Yes", "content_details": "Drive thru menu and pre-sell promos", "induction_required": "Yes", "escort_required": "No", "clearance_required": "No", "access_hours": "24 hours, lane closure needed", "parking": "Staff car park at rear", "access_contact": "Duty manager", "site_secure": "Yes"},
    "sites": [
      {"name": "Birch Services Drive Thru", "address": "Birch Services, M62 Eastbound, Heywood OL10 2HQ", "cc": "SBX-2210", "unit": "Pod 3", "mgr": "Priya Shah", "phone": "01706 000 002", "mail": "birch.dt@example.com", "screens": 3, "hours": "24 hours", "prefs": "Lane closure 23:00-05:00", "status": "surveyed", "survey": -6, "install": null}
    ],
    "tasks": [
      {"t": "Site survey", "done": true, "due": -6},
      {"t": "Check ducting with landlord", "done": false, "due": 5},
      {"t": "Build cost sheet", "done": false, "due": 7},
      {"t": "Send RAMS", "done": false, "due": 14}
    ],
    "notes": ["Survey done. Ducting to the second board is blocked, landlord checking.", "RAMS needed for the lane closure."]
  },
  {
    "client": "starbucks", "sector": "High Street",
    "title": "Starbucks Manchester Arndale screen upgrade", "ref": "DEMO-SBX-003",
    "site": "Manchester Arndale", "address": "Unit L32, Manchester Arndale, Manchester M4 3AQ",
    "desc": "Swap 6 end-of-life menu screens for new 55\" commercial displays and replace the media players. Reuse the existing brackets where possible.",
    "by": "Hannah Clarke", "email": "hannah.clarke@example.com",
    "status": "designs", "priority": "normal", "value": 21980.25, "screens": 6,
    "due": 42, "survey": -20, "survey_co": "Internal", "install": null, "install_co": null,
    "start": null, "end": null, "rams": false,
    "answers": {"budget": "Approved", "content_required": "Yes", "content_details": "Re-size current menu set for new screens", "content_needed_by": null, "induction_required": "Yes", "escort_required": "Yes", "clearance_required": "No", "access_hours": "Centre closes 20:00, contractors after 21:00", "parking": "Centre service yard, book 48h ahead", "access_contact": "Centre security desk", "site_secure": "Yes"},
    "sites": [
      {"name": "Manchester Arndale", "address": "Unit L32, Manchester Arndale, Manchester M4 3AQ", "cc": "SBX-1187", "unit": "L32", "mgr": "Ben Walsh", "phone": "0161 000 0003", "mail": "arndale@example.com", "screens": 6, "hours": "Mon-Sat 7:00-20:00", "prefs": "After 21:00", "status": "approved", "survey": -20, "install": null}
    ],
    "tasks": [
      {"t": "Survey", "done": true, "due": -20},
      {"t": "Quote approved", "done": true, "due": -8},
      {"t": "Artwork resized for new screens", "done": false, "due": 6},
      {"t": "Order screens and players", "done": false, "due": 10}
    ],
    "notes": ["Client approved the quote by email.", "Design team resizing the menu set this week."]
  },
  {
    "client": "starbucks", "sector": "Drive Thru",
    "title": "Starbucks Coventry Drive Thru new build", "ref": "DEMO-SBX-004",
    "site": "Coventry Ansty Park", "address": "Ansty Park, Coventry CV7 9JU",
    "desc": "New-build drive thru: 2 outdoor DMBs, 3 indoor menu screens and a pre-sell. Install booked around the shopfit programme.",
    "by": "Marcus Reid", "email": "marcus.reid@example.com",
    "status": "install_booked", "priority": "urgent", "value": 46210.73, "screens": 6,
    "due": 21, "survey": -45, "survey_co": "SCCI", "install": 12, "install_co": "SCCI",
    "start": "07:00", "end": "16:00", "rams": true,
    "answers": {"budget": "PO raised", "content_required": "Yes", "content_details": "Full menu set and launch promo", "induction_required": "Yes", "escort_required": "No", "clearance_required": "No", "access_hours": "07:00-17:00 (live build site)", "parking": "On site compound", "access_contact": "Site manager, shopfit contractor", "site_secure": "No"},
    "sites": [
      {"name": "Coventry Ansty Park", "address": "Ansty Park, Coventry CV7 9JU", "cc": "SBX-3301", "unit": "Plot 4", "mgr": "Sarah Okafor", "phone": "024 0000 0004", "mail": "ansty@example.com", "screens": 6, "hours": "Opening next month", "prefs": "Weekdays, before handover", "status": "install_booked", "survey": -45, "install": 12}
    ],
    "tasks": [
      {"t": "Survey", "done": true, "due": -45},
      {"t": "Quote approved", "done": true, "due": -30},
      {"t": "Hardware ordered", "done": true, "due": -14},
      {"t": "RAMS sent to shopfit contractor", "done": true, "due": -3},
      {"t": "Install and commission", "done": false, "due": 12},
      {"t": "Content loaded in CMS", "done": false, "due": 14}
    ],
    "notes": ["Hardware delivered to SCCI.", "Shopfitter confirmed power and data are ready for the install date."]
  },
  {
    "client": "starbucks", "sector": "High Street",
    "title": "Starbucks York Coney Street promo screen", "ref": "DEMO-SBX-005",
    "site": "York Coney Street", "address": "14 Coney Street, York YO1 9QL",
    "desc": "Single 75\" window-facing high-brightness promo screen. Installed; closing off billing and CMS setup.",
    "by": "Hannah Clarke", "email": "hannah.clarke@example.com",
    "status": "closing", "priority": "low", "value": 7395.40, "screens": 1,
    "due": -3, "survey": -60, "survey_co": "Internal", "install": -5, "install_co": "Internal",
    "start": "06:00", "end": "09:30", "rams": false,
    "answers": {"budget": "Approved", "content_required": "No", "induction_required": "No", "escort_required": "No", "clearance_required": "No", "access_hours": "Before opening", "parking": "Loading bay, 30 min max", "access_contact": "Store manager", "site_secure": "Yes"},
    "sites": [
      {"name": "York Coney Street", "address": "14 Coney Street, York YO1 9QL", "cc": "SBX-1310", "unit": "14", "mgr": "Liam Hart", "phone": "01904 000 005", "mail": "york.coney@example.com", "screens": 1, "hours": "Mon-Sun 7:00-18:00", "prefs": "Before 07:00", "status": "installed", "survey": -60, "install": -5}
    ],
    "tasks": [
      {"t": "Survey", "done": true, "due": -60},
      {"t": "Install", "done": true, "due": -5},
      {"t": "Add to OneBill", "done": false, "due": 2},
      {"t": "Set up in CMS", "done": true, "due": -4},
      {"t": "Close the job", "done": false, "due": 5}
    ],
    "notes": ["Installed and working. Store happy with brightness.", "Waiting on OneBill before closing."]
  },
  {
    "client": "tui", "sector": "Retail Stores",
    "title": "TUI Birmingham Bullring store window screens", "ref": "DEMO-TUI-001",
    "site": "Birmingham Bullring", "address": "Unit SU18, Bullring, Birmingham B5 4BU",
    "desc": "Two double-sided 55\" window screens showing late deals, replacing the printed posters.",
    "by": "Jess Morgan", "email": "jess.morgan@example.com",
    "status": "with_client", "priority": "normal", "value": 12840.60, "screens": 4,
    "due": 63, "survey": 14, "survey_co": "EIT", "install": null, "install_co": null,
    "start": null, "end": null, "rams": false,
    "answers": {"budget": "Around £13k", "content_required": "Yes", "content_details": "Late deals feed and brand loop", "induction_required": "Yes", "escort_required": "No", "clearance_required": "No", "access_hours": "Centre contractors window 21:00-06:00", "parking": "Bullring service yard", "access_contact": "Centre management office", "site_secure": "Yes"},
    "sites": [
      {"name": "Birmingham Bullring", "address": "Unit SU18, Bullring, Birmingham B5 4BU", "cc": "TUI-0418", "unit": "SU18", "mgr": "Aisha Begum", "phone": "0121 000 0006", "mail": "bullring@example.com", "screens": 4, "hours": "Mon-Sat 9:00-20:00, Sun 11:00-17:00", "prefs": "Overnight", "status": "pending", "survey": 14, "install": null}
    ],
    "tasks": [
      {"t": "Proposal sent", "done": true, "due": -4},
      {"t": "Client to confirm window sizes", "done": false, "due": 3},
      {"t": "Book survey", "done": false, "due": 7}
    ],
    "notes": ["Sent the proposal; waiting on the store to measure the windows."]
  },
  {
    "client": "tui", "sector": "Airport",
    "title": "TUI Manchester Airport T2 check-in screens", "ref": "DEMO-TUI-002",
    "site": "Manchester Airport Terminal 2", "address": "Terminal 2, Manchester Airport M90 1QX",
    "desc": "Eight ceiling-hung check-in screens above desks 201-208. Airside works, security-cleared engineers only.",
    "by": "Daniel Price", "email": "daniel.price@example.com",
    "status": "estimating", "priority": "high", "value": 58300.00, "screens": 8,
    "due": 84, "survey": -10, "survey_co": "SCCI", "install": null, "install_co": null,
    "start": null, "end": null, "rams": true,
    "answers": {"budget": "Capex approved to £60k", "content_required": "Yes", "content_details": "Check-in info and baggage messaging", "induction_required": "Yes", "escort_required": "Yes", "clearance_required": "Yes", "clearance_details": "Airside pass (ID card) for every engineer", "access_hours": "01:00-04:30", "parking": "Staff car park, shuttle to terminal", "access_contact": "TUI ground ops duty manager", "site_secure": "Yes"},
    "sites": [
      {"name": "Manchester T2 Check-in", "address": "Terminal 2, Manchester Airport M90 1QX", "cc": "TUI-AP-MAN", "unit": "Desks 201-208", "mgr": "Rob Ellis", "phone": "0161 000 0007", "mail": "man.ops@example.com", "screens": 8, "hours": "24 hours", "prefs": "01:00-04:30 only", "status": "surveyed", "survey": -10, "install": null}
    ],
    "tasks": [
      {"t": "Survey with airport estates", "done": true, "due": -10},
      {"t": "Apply for airside passes", "done": false, "due": 10},
      {"t": "Structural sign-off for ceiling fixings", "done": false, "due": 14},
      {"t": "Build cost sheet", "done": false, "due": 9}
    ],
    "notes": ["Airside passes take about 4 weeks, start the applications now.", "Estates need a structural calc for the ceiling fixings."]
  },
  {
    "client": "tui", "sector": "Retail Stores",
    "title": "TUI Glasgow Buchanan Street store refit", "ref": "DEMO-TUI-003",
    "site": "Glasgow Buchanan Street", "address": "120 Buchanan Street, Glasgow G1 2JW",
    "desc": "Store refit: video wall (2x2 55\") behind the consultation desks, plus 3 window screens.",
    "by": "Jess Morgan", "email": "jess.morgan@example.com",
    "status": "in_progress", "priority": "normal", "value": 27455.15, "screens": 7,
    "due": 35, "survey": -35, "survey_co": "Index", "install": null, "install_co": null,
    "start": null, "end": null, "rams": false,
    "answers": {"budget": "PO raised", "content_required": "Yes", "content_details": "Video wall destination loop", "induction_required": "No", "escort_required": "No", "clearance_required": "No", "access_hours": "Store closed for refit, 08:00-18:00", "parking": "Pay and display on Gordon St", "access_contact": "Refit project manager", "site_secure": "No"},
    "sites": [
      {"name": "Glasgow Buchanan Street", "address": "120 Buchanan Street, Glasgow G1 2JW", "cc": "TUI-0612", "unit": "120", "mgr": "Fiona Grant", "phone": "0141 000 0008", "mail": "glasgow@example.com", "screens": 7, "hours": "Closed for refit", "prefs": "Any time during refit", "status": "approved", "survey": -35, "install": null}
    ],
    "tasks": [
      {"t": "Survey", "done": true, "due": -35},
      {"t": "Quote approved", "done": true, "due": -21},
      {"t": "Order video wall and mounts", "done": true, "due": -7},
      {"t": "Book install with Index", "done": false, "due": 4},
      {"t": "Content for video wall", "done": false, "due": 20}
    ],
    "notes": ["Kit ordered, due in 10 days.", "Refit finishes in about 4 weeks; install to follow the decorators."]
  },
  {
    "client": "tui", "sector": "Retail Stores",
    "title": "TUI Cardiff and Bristol window screen rollout", "ref": "DEMO-TUI-004",
    "site": "Cardiff and Bristol", "address": "Queen Street, Cardiff CF10 2BH / Broadmead, Bristol BS1 3XE",
    "desc": "Two-store rollout of a 55\" double-sided window screen each. Same kit, one install trip.",
    "by": "Daniel Price", "email": "daniel.price@example.com",
    "status": "install_booked", "priority": "normal", "value": 9614.73, "screens": 2,
    "due": 18, "survey": -28, "survey_co": "EIT", "install": 8, "install_co": "EIT",
    "start": "08:00", "end": "12:00", "rams": false,
    "answers": {"budget": "Approved", "content_required": "No", "induction_required": "No", "escort_required": "No", "clearance_required": "No", "access_hours": "Before 09:30", "parking": "On-street loading", "access_contact": "Store managers", "site_secure": "Yes"},
    "sites": [
      {"name": "Cardiff Queen Street", "address": "Queen Street, Cardiff CF10 2BH", "cc": "TUI-0701", "unit": "88", "mgr": "Gareth Lewis", "phone": "029 0000 0009", "mail": "cardiff@example.com", "screens": 1, "hours": "Mon-Sat 9:30-17:30", "prefs": "Before opening", "status": "install_booked", "survey": -28, "install": 8},
      {"name": "Bristol Broadmead", "address": "Broadmead, Bristol BS1 3XE", "cc": "TUI-0702", "unit": "21", "mgr": "Chloe Turner", "phone": "0117 000 0010", "mail": "bristol@example.com", "screens": 1, "hours": "Mon-Sat 9:30-17:30", "prefs": "Before opening", "status": "install_booked", "survey": -27, "install": 9}
    ],
    "tasks": [
      {"t": "Survey both stores", "done": true, "due": -27},
      {"t": "Quote approved", "done": true, "due": -15},
      {"t": "Hardware ordered", "done": true, "due": -9},
      {"t": "Install Cardiff", "done": false, "due": 8},
      {"t": "Install Bristol", "done": false, "due": 9}
    ],
    "notes": ["EIT doing both stores on consecutive days.", "Stores told to clear the window display the night before."]
  },
  {
    "client": "tui", "sector": "Airport",
    "title": "TUI Gatwick North Terminal departures screens", "ref": "DEMO-TUI-005",
    "site": "Gatwick North Terminal", "address": "North Terminal, Gatwick Airport RH6 0PJ",
    "desc": "Four departures-area promo screens. Installed and live; job complete.",
    "by": "Daniel Price", "email": "daniel.price@example.com",
    "status": "complete", "priority": "normal", "value": 15120.90, "screens": 4,
    "due": -20, "survey": -95, "survey_co": "SCCI", "install": -25, "install_co": "SCCI",
    "start": "00:30", "end": "04:30", "rams": true,
    "answers": {"budget": "Approved", "content_required": "Yes", "content_details": "Holiday promo loop", "induction_required": "Yes", "escort_required": "Yes", "clearance_required": "Yes", "clearance_details": "Airside ID for each engineer", "access_hours": "00:30-04:30", "parking": "Staff car park", "access_contact": "TUI duty manager", "site_secure": "Yes"},
    "sites": [
      {"name": "Gatwick North Departures", "address": "North Terminal, Gatwick Airport RH6 0PJ", "cc": "TUI-AP-LGW", "unit": "Gates 101-104", "mgr": "Nadia Khan", "phone": "01293 000 011", "mail": "lgw.ops@example.com", "screens": 4, "hours": "24 hours", "prefs": "Overnight only", "status": "installed", "survey": -95, "install": -25}
    ],
    "tasks": [
      {"t": "Survey", "done": true, "due": -95},
      {"t": "Airside passes", "done": true, "due": -60},
      {"t": "Install", "done": true, "due": -25},
      {"t": "Add to OneBill", "done": true, "due": -22},
      {"t": "Close the job", "done": true, "due": -20}
    ],
    "notes": ["All four screens live.", "Billed and closed."]
  }
  ]$json$::jsonb)
  loop
    i := i + 1;
    v_owner := v_owners[1 + ((i - 1) % array_length(v_owners, 1))];
    select coalesce(nullif(trim(full_name), ''), email) into v_owner_name from profiles where id = v_owner;
    v_client := case when p->>'client' = 'starbucks' then v_starbucks else v_tui end;
    select id into v_sector from client_sectors
      where client_id = v_client and lower(trim(name)) = lower(p->>'sector') limit 1;

    insert into projects (
      client_id, sector_id, title, reference, site_location, address, description,
      requested_by, requester_email, status, priority, source, created_by, owner_id,
      due_date, survey_date, survey_company, install_date, install_company,
      install_start_time, install_end_time, screen_count, value_gbp,
      intake_answers, rams_required, closed_at, created_at
    ) values (
      v_client, v_sector, p->>'title', p->>'ref', p->>'site', p->>'address', p->>'desc',
      p->>'by', p->>'email', p->>'status', p->>'priority', 'manual', v_owner, v_owner,
      current_date + (p->>'due')::int,
      current_date + (p->>'survey')::int,
      p->>'survey_co',
      case when p->>'install' is null then null else current_date + (p->>'install')::int end,
      p->>'install_co',
      (p->>'start')::time, (p->>'end')::time,
      (p->>'screens')::int, (p->>'value')::numeric,
      p->'answers', (p->>'rams')::boolean,
      case when p->>'status' in ('complete', 'cancelled') then now() - interval '20 days' end,
      now() - make_interval(days => greatest(5, 10 - (p->>'survey')::int))
    ) returning id into v_project;

    -- Sites
    j := 0;
    for s in select * from jsonb_array_elements(p->'sites') loop
      insert into project_sites (
        project_id, position, site_name, address, cost_centre, unit_number,
        manager_name, manager_phone, manager_email, screen_count, opening_hours,
        install_preferences, status, survey_date, survey_company,
        install_date, install_company, install_start_time, install_end_time, rams_required
      ) values (
        v_project, j, s->>'name', s->>'address', s->>'cc', s->>'unit',
        s->>'mgr', s->>'phone', s->>'mail', (s->>'screens')::int, s->>'hours',
        s->>'prefs', s->>'status',
        current_date + (s->>'survey')::int, p->>'survey_co',
        case when s->>'install' is null then null else current_date + (s->>'install')::int end,
        case when s->>'install' is null then null else p->>'install_co' end,
        case when s->>'install' is null then null else (p->>'start')::time end,
        case when s->>'install' is null then null else (p->>'end')::time end,
        (p->>'rams')::boolean
      );
      j := j + 1;
    end loop;

    -- Tasks
    j := 0;
    for t in select * from jsonb_array_elements(p->'tasks') loop
      insert into project_tasks (project_id, title, due_date, position, completed_at, completed_by)
      values (
        v_project, t->>'t', current_date + (t->>'due')::int, j,
        case when (t->>'done')::boolean then now() - make_interval(days => greatest(0, -((t->>'due')::int))) end,
        case when (t->>'done')::boolean then v_owner_name end
      );
      j := j + 1;
    end loop;

    -- Notes
    j := 0;
    for n in select * from jsonb_array_elements(p->'notes') loop
      insert into project_notes (project_id, author_id, author_name, body, created_at)
      values (v_project, v_owner, v_owner_name, n #>> '{}', now() - make_interval(days => 3 - j));
      j := j + 1;
    end loop;

    -- Activity
    insert into project_activity (project_id, actor_name, action, detail, created_at) values
      (v_project, v_owner_name, 'Project created', p->>'title', now() - interval '10 days'),
      (v_project, v_owner_name, 'Status changed', 'New Enquiry → ' || (p->>'status'), now() - interval '2 days');
  end loop;

  raise notice 'Created % demo projects.', i;
end $$;

/*
  ---------------------------------------------------------------------------
  Clean-up: removes every demo project (sites, tasks, notes and activity go
  with them). Select just these lines and run them.

  delete from projects where reference like 'DEMO-%';
  ---------------------------------------------------------------------------
*/
