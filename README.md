# ScreenFlow

Linney's system for digital screen jobs, from client request to install and
aftercare. (Formerly "Digital Screens"; the repository folder is still
`survey-app`.)

Surveys, installs, engineer visits and project management for digital signage at
Linney. It started as a survey form; the survey is now one step in a longer
run — see "Survey to Install" for the whole flow.

Three record types an engineer can submit without an account — a site survey, an
install confirmation, and a visit (callout/repair) — each with its own gated
dashboard and report. Those keep their own names: a site survey is still a site
survey, and the report a client receives still says so.

- `/` — public site survey form. No account needed, anyone with the link can submit.
  Screens are grouped into **areas**: an area is a place ("Bar wall") sharing one
  photo, screen size, orientation and mount type, and holding one or more screens
  that each have their own power/data answers and notes.
- `/dashboard` — site survey reports view. Requires a logged-in account.
  Paginated (25 per page), with search/client/date filters, sort options, an
  "Archived" toggle, and CSV export. The export fetches the whole filtered set
  rather than just the visible page.
- `/install` — public install-completion form (proof photos once a job's finished).
  Same area/screen grouping as the survey, with a proof photo per screen.
  No account needed, not linked to the original survey (different engineer
  companies often do the survey vs. the install).
- `/installations` — install confirmation reports view. Requires a logged-in
  account, same client-permission rules as `/dashboard`.
- `/visit` — public engineer visit form (callouts/repairs). No account needed.
  One or more issues, each with a photo of the problem, what was done to fix it,
  and a photo of the screen working, then the engineer signs it off themselves.
- `/visits` — engineer visit reports view. Requires a logged-in account, same
  client-permission rules as `/dashboard`.
- `/sites` — groups every survey, install confirmation and engineer visit by
  site name, so you can see everything that's happened at a location in one
  place. Purely a text match on the name (trimmed, lowercased) — there's no real
  database link between a survey and its later install, by design (see
  `/install` above).
- `/projects` — the project management side: every job as a project with a status,
  owner, due date, task list, notes and activity trail. Internal staff only.
  Create one manually, or let it arrive through a client request link.
- `/projects/board` — the same projects as a kanban board, one column per status.
  Drag a card to move it.
- `/projects/table` — the same projects as a sortable spreadsheet: screens,
  stage, install date, tasks. Click a heading to sort; tick rows to change
  stage, owner or install date on several at once.
- `/projects/schedule` — booked installs a quarter at a time, week by week,
  with screens and engineer-days per week. Engineer-days come from the linked
  surveys (days × engineers), so a project with no survey shows no resourcing.
- `/projects/screens` — what the pipeline needs by Samsung model. Built from
  surveys, not from the forecast screen count, because a size only exists once
  an engineer has been on site. Only the **latest** survey for each site counts:
  a re-survey replaces what came before it rather than adding to it, keyed on
  project + site so a rollout with a survey per venue keeps all of them. Where
  that's wrong — a site surveyed in phases rather than re-surveyed — the
  project page's *Surveyed screens* panel lets a PM overrule it per survey.
- `/cost-sheets` — quotes built from a survey. Quantities seed from the
  areas and screens; prices come from the catalogue and the client's rates.
  Shows cost, price and margin, all internal.
- `/quote/<token>` — the client-facing quote. No account needed; the client
  approves or asks for changes, choosing first and confirming after, like the
  survey approval. Never includes cost or margin.
- `/menus` — stadium outlet menus: what every outlet sells under each menu set
  (Premier League, UEFA), set up by importing the client's range sheet and the
  master schedule. See **Menus** below.
- `/companies` — which engineering firm attended, across surveys, installs and
  engineer visits, filterable by client and date. Share is a percentage of the
  records that name a company, and records made before the field existed are
  listed separately as "Not recorded" rather than dropped.
- `/search` — one box for everything: projects, sites, surveys, installs and
  engineer visits, matched on site name, reference or engineer. Each section
  links through to its own list, which is where filtering and paging live. The
  box lives at the top of the sidebar and only appears once you're signed in.
- `/home` — the landing page: what needs you today, plus headline figures.
- `/approve/<token>` — a client-facing approval page for one survey. No account
  needed; the client approves or asks for changes and it lands back on the report.
  It shows what the Client PDF shows — every screen's power and data/4G, the
  photo, the scale drawing — and never the engineer's details. The client picks
  Approve or Request changes *first*, as its own step: approving then shows a
  summary to confirm (flagging any screen with no power or data), and the
  comment box only exists on the change-request path, so change text can never
  be sent as an approval.
- `/request/<slug>` — a client's own public request form. No account needed. Creates
  a project against that client with status "New Request". Links are listed, shared
  and switched on under Admin → Request Links.
- `/track/<token>` — a client's private page for one project: stage, dates,
  tasks ticked for the client, RAMS, approvals waiting on them, and (when the
  date is within three weeks) a self survey per site. No account needed. See
  **Client tracking**.
- `/self-survey/<token>` — one site's guided self survey, and nothing else. Made
  to be forwarded to the site manager: it never reveals the tracking link,
  other sites, quotes or documents.
- `/admin/clients` — add/rename/delete clients, set each one's notification inbox.
- `/admin/request-links` — every client's request-form link in one place, with
  copy/preview buttons, an on/off switch, and how many requests each has brought in.
  In the sidebar under Setup. Staff see the clients they've been granted and can
  copy/preview links; only super admins see the on/off switch.
- `/templates` (was `/admin/templates`, which now redirects) — the starting
  state for a project: a task checklist plus a default description, priority,
  owner and files. Optionally auto-applied to projects raised through a client
  request link. Every internal account can see all templates; staff can add
  their own and edit those; only super admins edit anyone's and choose the
  auto-applied ones (migration 049).
- `/admin/hardware` — the screens and mounts the survey forms offer: add, edit,
  reorder, retire. New items get a cost-sheet price line automatically.
- `/admin/accounts` — create accounts, manage roles and client access, reset
  passwords, deactivate/reactivate.
- `/admin/activity` — a log of who did what across the admin pages.

All five admin pages require a super admin account; `/admin` itself just
redirects to `/admin/clients`.

The left-hand sidebar is grouped into collapsible sections — **Forms** (New
Survey / New Install / New Visit) and **Site Visits** (Surveys / Installations /
Engineer Visits / Site History) — with **Projects** as a single link above them
and an **Admin** section (Clients / Request Links / Templates / Accounts / Activity) for
super admins only. Whichever group holds the current page starts open.

Who sees what: anyone not logged in (engineers) only ever gets the Forms group —
there's no client-side hiding to work around, those are genuinely the only pages
that exist in the public route group (`app/(public)/`). A logged-in internal
account (User or Super Admin) gets Projects, Forms and Site Visits; a Client
Viewer gets Site Visits alone — no submission forms, and no Projects, since
those carry internal assignments and commentary. That check happens once,
server-side, in `app/(app)/layout.js`.

All three nav variants come from one definition in `lib/nav.js`, shared by both
layouts and by `AppShell`'s client-side session upgrade — they used to be three
hand-synced copies.

## 1. One-time Supabase setup

1. Open your Supabase project → **SQL Editor** → New query.
2. Paste in the contents of `supabase/schema.sql` and run it. This creates the `surveys`
   and `profiles` tables, the `survey-photos` storage bucket, and the access rules:
   anyone can submit a survey, only logged-in users can read them back.
3. Go to **Authentication → Users** and manually create just **your own** account
   (email + password) — this is the one bootstrap account you need by hand, since
   you have to be logged in as a super admin before `/admin` → Create Account can
   make any others. Every other account gets created from `/admin` once you're
   set up (see **Creating accounts** below) — there's no public sign-up page.
4. Also run `supabase/002_add_delete_policy.sql` in the SQL Editor — this enables the
   "Delete Survey" button in the dashboard.
5. Also run `supabase/003_add_address_column.sql` — this adds the Address field.
6. Also run `supabase/004_registration_and_permissions.sql` — this adds:
   - A database-level restriction so only @linney.com emails can ever become
     accounts (self-registration used to exist and relied on this — it's since
     been removed in favor of admin-created accounts, see below, but the
     restriction is still a useful safety net)
   - A `clients` table and per-account permission groups
7. **Add your clients**: Supabase → Table Editor → `clients` → insert a row per
   client (just a name — e.g. "Manchester United", "Everton FC").
8. **Make your own account a super admin** (do this once, right after running the
   migration): Supabase → Authentication → Users → copy your user's ID, then in the
   SQL Editor run:
   ```sql
   update profiles set role = 'super_admin' where id = 'paste-your-id-here';
   ```
9. **Grant a non-admin account access to a client**: Table Editor → `profile_clients`
   → insert a row with that account's `profile_id` (from the `profiles` table) and
   the `client_id` of the client they should see. An account with no rows here (and
   not a super admin) sees an empty dashboard.
10. *(No longer required — was for self-registration's confirmation email, which
    no longer exists. Harmless to leave as-is.)*
11. *(Same as above — only matters if you add a password-reset flow later.)*
12. Also run `supabase/005_admin_user_management.sql` — this adds the `/admin` page:
    it mirrors each account's email onto `profiles` (needed to show a readable user
    list), and lets super admins view/edit every account's role and client access
    from inside the app instead of Supabase's Table Editor. After running it, step
    9 above can be done from `/admin` instead of by hand.
13. Also run `supabase/006_admin_client_management.sql` — this lets super admins
    add/rename/delete clients from `/admin` too, so step 7 above no longer needs
    Table Editor either.
14. Also run `supabase/007_edit_survey_policy.sql` — this adds an "Edit Survey"
    button on the report page, using the same client-permission rule as viewing
    and deleting. Engineers still have no accounts, so there's no self-service
    edit — corrections go through whichever PM has access to that survey.
15. Also run `supabase/008_survey_edit_history.sql` — this adds an "Edit History"
    list to the report (who edited the survey and when, on top of the engineer
    who originally submitted it).
16. Also run `supabase/009_client_notification_email.sql` — this adds a
    notification inbox field per client, settable from `/admin`. See
    **Email notifications** below to actually turn sending on — the column
    alone doesn't send anything.
17. Also run `supabase/010_installations.sql` — this creates the `installations`
    table and its own access rules (anyone can submit at `/install`, only
    accounts with access to that client can view/edit/delete at `/installations`).
    Reuses the same `survey-photos` storage bucket, so no storage changes needed.
18. Also run `supabase/011_installation_signature.sql` — this adds an optional
    "Site Sign-Off" to the install form: a typed name plus a drawn signature
    (finger/mouse), shown on the install report. Also reuses the `survey-photos`
    bucket (under a `signatures/` path prefix), no storage changes needed.
19. Also run `supabase/012_account_deactivation.sql` — adds an `active` flag
    to `profiles`, used by the Deactivate button in `/admin/accounts`.
20. Also run `supabase/013_client_viewer_role.sql` — adds a third role,
    `client_viewer`, for an external client's own contact to log in and see
    only their own client's data, read-only. Also tightens the edit/delete
    policies on `surveys`/`installations` so a client viewer with access can
    never update or delete, even though (like everyone with client access)
    they can view.
21. Also run `supabase/014_admin_action_log.sql` — creates the `admin_actions`
    table behind `/admin/activity` (who created accounts, changed roles, reset
    passwords, or edited clients).
22. Also run `supabase/015_archive.sql` — adds `archived_at` to `surveys` and
    `installations`, powering the Archive/Restore buttons (a soft delete: the
    record is hidden from the default list but recoverable, unlike Delete).
23. Also run `supabase/016_attachments.sql` — adds an `attachments` column to
    both tables for record-level files (floor plans, PDFs, spec sheets) that
    sit alongside the per-area photos. Reuses the `survey-photos` bucket
    under an `attachments/` prefix, so no storage changes needed.
24. Also run `supabase/017_engineer_visits.sql` — creates the `visits` table
    and its access rules (anyone can submit at `/visit`; only accounts with
    access to that client can view/edit/delete at `/visits`). Same
    `survey-photos` bucket, no storage changes. Unlike the other two types,
    engineer visits deliberately do **not** send a notification email.
25. Also run `supabase/018_projects.sql` — creates `projects`, `project_tasks`
    and `project_activity`, adds `slug`/`intake_enabled` to `clients`, and adds a
    nullable `project_id` to surveys, installations and visits. It also widens
    the `profiles` read policy so internal staff can see each other's names —
    without that, the project Owner dropdown is empty for everyone except a
    super admin.
26. Also run `supabase/019_client_slug_backfill.sql` — gives every client that
    existed before 018 a request-form URL. Without it their slug stays null, so
    their request link can't be switched on from the admin page. It does not
    switch any form on.
27. Also run `supabase/020_project_owner.sql` — adds `owner_id` to `projects`
    and drops `assignee_id` from `project_tasks`. That drop is destructive and
    intentional: it discards any per-task assignments already entered. The
    profiles read policy from 018 is still needed — it now feeds the project
    Owner dropdown.
28. Also run `supabase/021_project_notes.sql` — creates `project_notes`, the
    chat-style log on a project. Separate from `project_activity`: that one is
    written by the app, this one by people.
29. Also run `supabase/022_project_templates.sql` — creates `project_templates`
    and `project_template_tasks`, plus the trigger that copies a default
    template's tasks onto any project raised through a client request link.
30. Also run `supabase/023_richer_templates.sql` — lets a template carry a
    default description, priority, owner and files, not just tasks, and
    replaces the auto-apply trigger with one that copies them too.
31. Also run `supabase/024_site_name_suggestions.sql` — adds a security-definer
    function backing the site-name autocomplete on the public forms. Engineers
    are anonymous and can't read the record tables, so this is the only way
    they can be offered existing site names.
32. Also run `supabase/025_project_activity_tracking.sql` — adds
    `projects.last_activity_at` and the trigger that maintains it, backing the
    "gone quiet" panel on /home.
33. Also run `supabase/026_intake_protection.sql` — rate limits the public
    request form per client and caps attachment count and field lengths.
34. Also run `supabase/027_survey_approval.sql` — adds the approval token and
    status to surveys, plus the two functions the public approval page uses.
35. Also run `supabase/028_site_summaries.sql` — moves /sites grouping and
    paging into Postgres so the page no longer loads every record to group
    them in memory.
36. Also run `supabase/029_project_screen_count.sql` — adds `screen_count` to
    projects so the pipeline can be reported in screens rather than only in
    job count. The column is nullable on purpose: null means nobody has
    estimated it yet, which the home page reports separately from zero.
37. Also run `supabase/030_project_install_date.sql` — adds `install_date` to
    projects: when engineers are booked, as distinct from `due_date`, which is
    the client's requested deadline. Also stops an anonymous request setting
    its own install date.
38. Also run `supabase/031_survey_counts_in_totals.sql` — adds
    `surveys.counts_in_totals`, a three-state override (null = use the
    latest-survey-per-site rule, true = always count, false = never count) so a
    PM can say whether two surveys of one site are a re-survey or a site done
    in phases. Also stops the public form setting it.
39. Also run `supabase/032_project_value.sql` — adds `projects.value_gbp`, the
    quoted job value, so the pipeline can be reported in money as well as in
    screens. Nullable on purpose: null means not quoted yet, reported
    separately from zero. Also stops the public request form setting it.
40. Also run `supabase/033_board_position.sql` — adds `projects.board_position`
    and `set_board_order()`, so cards can be ordered by hand within a board
    column. Null everywhere by default, which keeps the existing due-date
    order; the first manual move in a column writes a position for every card
    in it, so a column is either fully automatic or fully manual.
41. Also run `supabase/034_approval_full_details.sql` — redefines
    `get_survey_for_approval()` so the client approval page gets the same
    details as the Client PDF: adds site contact and attachments, and stops
    sending the engineer's name to anyone holding a link. Per-screen power,
    data/4G and notes needed no migration — they were already in `locations`,
    the page just never drew them. The page works before this runs too; it
    just shows no site contact or attachments until it does.
42. Also run `supabase/035_engineer_company.sql` — adds `engineer_company` to
    surveys, installations and visits, so `/companies` can report which
    engineering firm attended. The options (SCCI, EIT, Internal, Index, plus
    Other) live in `lib/engineerCompanies.js`, not in the database, so adding
    a firm needs no migration. Null on every pre-035 record; the report counts
    those as "Not recorded" rather than hiding them.
43. Also run `supabase/036_cost_sheets.sql` — adds the cost sheet subsystem:
    `price_items` (the catalogue), `price_client_rates` (per-client prices)
    and `cost_sheets` (a quote, its lines and its approval state), plus the
    two functions the public `/quote/<token>` page uses. It seeds the
    catalogue with your screen models and mount types but no prices. Cost
    sheets are internal only — `client_viewer` accounts are refused by RLS,
    and the client-facing function strips `unit_cost` out of every line in
    SQL so margin cannot leak through the page.

44. Also run `supabase/037_menus.sql` — adds the Menus section: venues,
    sections, products, outlets, menu sets and the ranges grid, plus three
    security-invoker functions for the bulk copies and the import. Internal
    staff with access to the venue's client only; `client_viewer` accounts
    get nothing yet. `/menus` shows a plain error until it's run.

45. Also run `supabase/038_menu_catalogue.sql` — adds each client's product
    catalogue (`menu_catalogue_products`, plus `menu_products.catalogue_id`),
    the two functions that move products between a catalogue and a venue, and
    `menu_copy_venue()` for starting a venue as a copy of another. Until it's
    run, `/menus/catalogue/...` errors and the catalogue buttons on a venue's
    Products tab stay hidden; the rest of Menus carries on as before.

46. Also run `supabase/039_menu_import_profiles.sql` — saved spreadsheet
    layouts per client, so a new client's sheet is set up on screen instead of
    in code. Until it's run, the import screen works the layout out from the
    sheet every time and the saved-layout controls do nothing.

47. Also run `supabase/040_menu_change_requests.sql` — change requests, their
    lines, and `menu_apply_change_request()`, which writes an approved request
    into the menu in one go and stamps `applied_at` so it can't happen twice.
    Internal staff only, like the rest of Menus; client accounts raising their
    own requests needs its own policies and isn't in here. The venue's Changes
    tab says so until it's run.
48. Also run `supabase/041_install_scheduling.sql` — adds `install_company`,
    `install_start_time` and `install_end_time` to projects, so the schedule
    can be a calendar with a row per engineering firm. The firm here is who
    is *booked*, set in advance by a PM — distinct from `engineer_company` on
    a submitted form, which is who actually attended. Times are optional:
    installs already booked with a date and no time show as all-day.
49. Also run `supabase/042_client_events.sql` — adds `event_venues` (the
    watch list), `venue_events` and `event_ai_runs`, behind `/events`. Every
    AI-drafted event lands as `suggested` and counts towards nothing until a
    person confirms it. The draft route also needs `ANTHROPIC_API_KEY` set;
    without it the page still works and events can be added by hand.
    Events can also be added one at a time, or imported from a client's
    Excel/CSV list (`components/EventImport.js`, read by
    `/api/events/read-sheet`). Both are saved as confirmed, since a person or
    the client is the source. No migration needed for either.

50. Also run `supabase/043_client_tracking.sql` — **before deploying the code
    that goes with it**, because the request form now sends columns this adds
    and will fail until it's run. Adds the client side of a project: the
    request form's site-access questions (`intake_answers`), RAMS
    (`rams_required`, `rams_files`), a private tracking link per project
    (`tracking_token`) with a snapshot of what the client submitted
    (`intake_submission`), a "show to client" flag on tasks and template
    tasks, and client self surveys (`surveys.survey_kind`,
    `submit_self_survey()`). See **Client tracking** below. RAMS and request
    files on the tracking page are served through `/api/tracking-file`, which
    needs `SUPABASE_SERVICE_ROLE_KEY` like the approval photos do.

51. Also run `supabase/044_project_sites.sql` — again **before deploying the
    matching code**: the request form now submits through
    `submit_intake_request()`, which this creates. Adds `project_sites` (one
    row per location of a project, with cost centre, unit number, manager,
    hours, install preferences, access answers, RAMS, its own stage and
    install date), `surveys.project_site_id`, and updates the tracking page
    and self-survey functions to know about sites. See **Multi-site projects**.

52. Also run `supabase/045_self_survey_links.sql` — gives every site (and
    every project without sites) its own `self_survey_token`, behind
    `/self-survey/<token>`: a link that opens that one site's self survey and
    nothing else, so it can be forwarded to a site manager. Old
    `/track/<token>/self-survey` links redirect to it.

53. Also run `supabase/046_site_install_booking.sql` — install bookings per
    site (date, firm, start, finish), the `install_jobs` view the schedule now
    reads, and a trigger keeping a site-based project's own install fields in
    step with its next booked site. Existing project bookings are copied onto
    their sites. See **Multi-site projects**.

54. Also run `supabase/047_client_sectors.sql` — sectors within a client
    (`client_sectors`, plus `projects.sector_id`), so Compass can be split into
    Eurest, Levy, Chartwells and the rest. Super admins add them under
    Admin → Clients; projects pick one on the project page or the New Project
    form, and every project view can filter by it. A trigger keeps a project's
    sector to its own client's (changing client clears it), and the request
    form can't set one. **Required** — the project pages error until it's run.

55. Also run `supabase/048_hardware.sql` — the screens and mounts the survey
    forms offer move into `hardware_items`, managed under Admin → Hardware
    (add, edit, reorder, retire). Seeded with exactly the list in
    `lib/screenSizes.js`, using the same keys, so existing surveys and cost
    sheets resolve unchanged. Adding an item also adds its `price_items` line.
    Optional to run before deploying — until it's run, everything falls back to
    `lib/screenSizes.js`.

56. Also run `supabase/049_staff_templates.sql` — lets staff (role `user`)
    create project templates and edit/delete the ones they created, scoped
    only to clients they have access to. Auto-applied templates stay super-admin
    only. Adds `project_templates.created_by` (existing templates have none, so
    only super admins can edit them) and lets each account read its own
    `profile_clients` rows. Until it's run, staff see templates read-only.

57. Also run `supabase/050_engineer_companies.sql` — the engineering firms
    move into `engineer_companies`, managed by super admins under Setup →
    Engineer Companies (add, reorder, retire, rename). Used by the survey,
    install and visit forms, the project/site install-team dropdowns, the
    projects table's bulk "Set install firm" and the install calendar's rows.
    Records still store the firm's name; `rename_engineer_company()` renames it
    on every survey, install, visit and booking at once. Seeded with SCCI, EIT,
    Internal, Index, B&B, ThinkPM and Airwave. Optional before deploying —
    until it's run, everything falls back to `lib/engineerCompanies.js`.

58. Also run `supabase/051_engineer_hours.sql` — **before deploying the code**
    (the survey form writes `engineer_hours`, so submitting a survey fails
    until it exists). Survey resourcing moves from engineer days to engineer
    hours per engineer; existing estimates are converted at 7.5 hours/day, and
    a trigger converts anything still written in days. The schedule shows
    Engineer-Hours In View. (The "Engineer hour" price item this adds was
    later superseded: cost sheets now price installation from the survey's
    hours using the internal cost sheet's own lines — first hour, hours
    thereafter, day rate, all for a 2-engineer crew — matched on the price-list
    keys install_first_hour / install_extra_hour / install_day, and always add
    a blank Delivery line (key delivery). See installationLines in
    lib/costSheet.js.)

59. Also run `supabase/052_request_answers.sql` — before deploying the
    request-form change. The client request form gets a "Delivery, Budget &
    Content" section: budget, whether the delivery address differs from the
    install address (then the address, a contact name and phone), and whether
    new content is needed (then what, and by when). Answers are saved in
    `projects.intake_answers` and shown on the project's Client View panel and
    the client's tracking page; the project header gets "Content requested" /
    "Separate delivery address" tags. The questions are `REQUEST_QUESTIONS` in
    `lib/intakeQuestions.js`. The migration only replaces
    `submit_intake_request()` so it saves them — no new columns.

60. Also run `supabase/053_user_preferences.sql` — per-account settings
    (`user_preferences`, own row only). First use: the **Columns** button on
    Projects → Table, where each person ticks and orders the columns they see
    (list in `lib/projectColumns.js` — never rename a column id, saved choices
    use it). Until it's run, the table shows its default columns and the
    button is disabled.

No migration is needed for the areas change — `locations` is a jsonb column and
the shape inside it changed. Rows written before it will render with no screens
and no markers, so **delete existing surveys and install confirmations** rather
than trying to read them.

## Menus

For venues with dozens of outlets — stadiums above all — where the same menu
board is reused across every outlet that sells the same things. Today that's
two spreadsheets checked against each other by hand: the client's
"Products by area" sheet (products down the side, outlets across, a checkbox
per cell) and Linney's master schedule (a KEY tab of kiosk → store code →
screens → schedule, then a tab per schedule).

A **venue** holds one product list, its outlets, and one or more **menu sets**
— named menus that run on different days, like Premier League and UEFA. The
**Ranges** tab is the client's sheet as a live grid, the same way round; each
tick saves as it's clicked. Filter the outlets and use a row's *all shown* /
*none* to change a product across a stand at once; click an outlet's name to
make it identical to another outlet. A new menu set can start as a copy of an
existing one, and any two sets can be compared, which lists every outlet whose
range differs.

**Groups** works out which outlets could share a schedule: identical ticks under
that set *and* the same screens (a schedule plays to a fixed set of screens, so
4 landscape and 4 landscape + 1 portrait can't share). It sets that against the
schedule each outlet is on today and flags two kinds of disagreement — one range
spread over several schedules, and one schedule covering several ranges (someone
is showing the wrong menu). It proposes; nothing is renamed in MyScreens.
"W DIRECTIONAL" schedules carry location-specific wayfinding, so a split
involving one of those is usually deliberate.

**Import** runs in three steps with a running account of what would change
beside them — *Spreadsheet*, *Layout*, *Where it goes* — and writes nothing
until Apply. It previews every change: new products and outlets, price changes,
and, on a re-import, exactly which outlets gained or lost which products.
Products and outlets missing from a sheet are left alone, not archived.
Duplicate rows are merged with a warning, which names both prices when they
differ. Parsing happens server-side (`/api/menus/read-workbook`, exceljs); the
writes go through the browser client, so RLS decides what lands where.

**No client's layout is hard-coded.** A range sheet is found by its *shape* —
a block of ticks with labels up the side and outlet names across the top — so
TRUE/FALSE, Yes/No, Y/N and X all read as ticks, and the tab can be called
anything. From that block the reader works out which row holds the outlet names
(the one with the most *different* values, not the fullest — a screen-count row
is just as full), which column holds the product name (most distinct values),
the price (reads as money), the detail line (its own column, or the line under
each product), the sections (their own column, or headings between the
products), and what the rows between the names and the first product mean.
*Layout* shows that guess against the sheet itself and lets it be corrected,
then **Save layout** stores it against the client (`menu_import_profiles`) so
the next import is one click. A layout deliberately doesn't record which columns
are outlets — those are found again every time, so a client adding a kiosk
doesn't need the layout editing. The master schedule is found by a tab with a
KIOSK column, and its store code, screens and schedule columns by their
headings.

**How identity works.** A product is its section + name + detail line, so
"Coke Zero, 500ml" and "Coke Zero, 500ml Draught" are two products, and a
renamed product imports as a new one (the old one shows as "not on this sheet").
An outlet is its name. The master schedule names kiosks differently
("EK12 -AWAY (EK12)"), so it's matched on the exact name, then without the
bracketed alias, then on the leading code — and skipped, with a warning, when the
code is ambiguous ("NK81" vs "NK81 Betfred").

**Onboarding the next venue.** A client's **product catalogue**
(`/menus/catalogue/<client>`, linked from `/menus`) is everything they sell
across their sites. A venue's Products tab takes copies from it (*Add from
catalogue*) and seeds it from what it already has (*Send to catalogue*), so the
first venue set up by hand pays for the next one. A copy is a copy: the venue
keeps its own price and its own ticks, and editing a catalogue line later
changes nothing that has already left it — `catalogue_id` records only where a
product came from. A new venue can also start as a **copy of an existing
venue**, taking its sections, products and menu sets, and optionally its outlets
and their ranges. Store codes and schedules are never copied: they belong to the
site they came from.

**Screens.** Landscape/portrait counts come from the master schedule and drive
grouping. The client's count is kept alongside and highlighted on the Outlets
tab where it disagrees — on the Man United sheets, 45 outlets did.

**Changes** is a request from the ask to the screens, in three steps with a
running account beside them: the fixture (which menu set, and the date it has
to be on screen), the outlets, then prices and what goes on or off at those
outlets. The panel does the check that takes hours today — outlets sharing a
schedule show the same content, so a change landing on some of them and not the
others is raised *while it's being typed*, with two ways out: change all of
them, or note that the schedule needs splitting. Saving it produces the brief
the studio reads (every ask in words, the outlets and their store codes, the
schedules to reload) and a status: Received → In design → Ready to load → Live.
**Apply to the menu** is a separate, once-only action (`menu_apply_change_request`,
stamped with `applied_at`): until it's pressed the ranges keep saying what the
screens actually say, which is the point of holding the ask apart from the menu.

**Not built yet:** the asset library (which stock codes show which products), so
a brief lists products rather than showing the tariff artwork; client logins, so
requests are raised by Linney on the client's behalf for now; fixtures as
records with dated changes; and the per-fixture upload checklist. The schedule
tabs of the master schedule (translite × pre/during/post match playlists) aren't
imported yet.

## Client PDF vs Internal PDF

Each report has two export buttons, both producing a PDF via the browser's
print dialog:

- **Client PDF** — the version to send to a client for approval. Hides
  internal-only fields: the engineer name and phone number, "Engineer Days (est.)",
  "Engineers Required", and the free-text "Additional Information" block
  (which tends to collect internal commentary not meant for clients).
- **Internal PDF** — everything, unchanged.

Page 1 of both is the cover sheet: report type, site and client, then the full
summary (engineer, phone, date, site contact, address, resourcing, additional
info, attachments, sign-off). Each area then gets its own page.

The switch works by flagging the document with a `client-print` class for the
duration of the print dialog; the print stylesheet hides anything marked
`internal-only` while that flag is set. To make a field client-hidden, add
`className="... internal-only"` to it — nothing else needs changing.

Note: the per-screen **Notes** field (wall construction, extra support
needed) *is* included in the Client PDF, on the basis that it's technical
detail a client needs when approving an install. Mark it `internal-only` too
if that's not what you want.

Attachments (floor plans etc.) are added by PMs from the Edit screen, not by
engineers on the public form — engineers don't have those documents.

## Creating accounts

There's no self-registration — every account is created by a super admin from
`/admin/accounts`: set a name, email, role, and (depending on role) which
clients they can see, all in one step. Three roles:
- **User** — internal staff, sees/edits whichever clients they're granted
  (multi-select checkboxes).
- **Super Admin** — sees and can edit everything, plus the Admin section.
- **Client Viewer** — for an external client's own contact. Scoped to exactly
  one client (a single dropdown, not checkboxes), and strictly read-only —
  no Edit/Delete buttons in the UI, and the database itself refuses any
  update/delete from that role even if someone tried to bypass the UI.

The same page also has, per account: **Reset Password** (generates a new
one-time password, for when someone's locked out) and **Deactivate**
(blocks sign-in immediately via Supabase Auth's own ban mechanism, without
deleting their account or history — Reactivate undoes it). All three of
these require `SUPABASE_SERVICE_ROLE_KEY` (Supabase → Project Settings →
API Keys → the **service_role** secret — not the publishable one) set in
your environment, since they're privileged operations the publishable key
can't do. This is the same variable used by email notifications below, so
if you've already set that up, all of this works with no extra step.

Every account creation, password reset, deactivation, role change, and
client grant/revoke — plus client add/rename/delete — is logged to
`/admin/activity`, so if more than one person has super admin, there's a
record of who did what.

On both creation and reset, a one-time random password is shown once on
screen — pass it to the person directly (Slack, in person, etc.), since it's
never emailed and never shown again. This deliberately avoids depending on
email delivery at all for something as important as getting someone logged
in, given the built-in Supabase email sender has proven unreliable in testing.

## Email notifications (optional)

When a survey or install confirmation comes in, the app can email the
submitting client's team — e.g. Starbucks surveys go to the Starbucks team's
shared inbox, TUI installs go to TUI's. This needs its own email-sending
service — Supabase's built-in email is Auth-only (signups, password resets)
and can't send arbitrary notifications.

1. Create a free account at [resend.com](https://resend.com) and generate an API key.
2. In `.env.local` (and later, Vercel's Environment Variables), set:
   - `RESEND_API_KEY` — the key from step 1.
   - `SUPABASE_SERVICE_ROLE_KEY` — Supabase → Project Settings → API Keys →
     the **service_role** secret (not the publishable one). This must stay
     server-only — never prefix it with `NEXT_PUBLIC_`.
   - `NOTIFY_FROM_EMAIL` — leave as `onboarding@resend.dev` for testing, or
     switch to your own address once you verify a sending domain in Resend.
   - `NEXT_PUBLIC_APP_URL` — your live URL, so notification emails can link
     straight to the report (e.g. `https://your-app.vercel.app`).
3. In `/admin` → Clients, set a notification inbox for each client you want
   notified.

Until both `RESEND_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are set, submissions
work exactly as before — notifications just silently don't send.

## 2. Local setup

```bash
npm install
cp .env.local.example .env.local
```

Edit `.env.local` and fill in your two real values (from Supabase → Project Settings → API Keys):

```
NEXT_PUBLIC_SUPABASE_URL=https://mjncbkvdzissgxeidczk.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_Z-PKratfaMYrz3Mf3m3IwA_V10jIyka
```

Then run it locally:

```bash
npm run dev
```

Visit `http://localhost:3000` for the survey form, and `http://localhost:3000/login`
to sign in to the dashboard with one of the accounts you created in step 1.3.

## 3. Deploy to Vercel

1. Push this folder to a GitHub repo.
2. In Vercel, "Import Project" from that repo.
3. Add the same two environment variables from `.env.local` in Vercel's project settings
   (Settings → Environment Variables).
4. Deploy. Every push to the repo's main branch will redeploy automatically.

## How the access model works

- The `surveys` table allows **anyone to insert** (submit) a row, but only
  **authenticated users to select** (read) rows — enforced in Postgres itself via
  Row Level Security, not just hidden in the app. Same rule on the photo storage bucket.
- This means even if someone finds the dashboard URL without logging in, the database
  itself refuses to hand back any survey data — `middleware.js` also redirects them
  to `/login` before the page loads.

## Projects

The project management side, replacing what Microsoft Planner was doing.

A **project** is one piece of work for one client — a rollout, a refit, a
single screen. It carries a status, priority, due date, description,
attachments, a task list and an activity trail. Statuses are defined in
`lib/projectStatus.js` rather than a database check constraint, so the workflow
can be reshaped without a migration while it beds in.

**Two ways a project starts:**

1. **Manually**, from `/projects/new`, by whoever picks the work up.
2. **Through a client request link.** Each client gets a slug (`/request/compass`)
   which you switch on under Admin → Clients. Anyone with the link can raise a
   request without an account; it lands as a project against that client with
   status "New Request" and a **Request** badge so you can tell it apart from
   one your team raised. Turning the toggle off closes the form without losing
   the link, and that's enforced in Postgres, not just the UI — an anonymous
   insert is only accepted for a client with intake switched on.

**Ownership** sits on the project, not the task. One internal person owns a
project and is answerable for it; a new project defaults to whoever created it.
The list can be filtered by owner, including "Unassigned" to find work nobody has
picked up. Handing a project over is written to the activity feed like a status
change is.

**Tasks** are a flat checklist under the project — title, optional due date,
done or not. They have no owner of their own: per-task assignees were tried first
and made no sense, since the engineers have no accounts and every task ended up
owned by the same PM anyway. Overdue tasks show their date in red, and completing
one records who did it and when.

**Linking site records.** Surveys, installs and visits each have a nullable
`project_id`, set from a picker on the record's own page. It's a PM action after
the fact because engineers filling in the public forms have no idea which
project a job belongs to. Only projects for the same client are offered.
This is unrelated to Site History, which is still a plain text match on site
name and still doesn't link a survey to its install.

**Client visibility.** `client_viewer` accounts can't see projects at all —
every policy in migration 018 requires `is_internal_staff()`. Projects carry
internal commentary and internal assignments, so a client-facing view is a
separate decision to make deliberately rather than inherit.

**Not built yet:** no email when a task is assigned or falls due (that needs the
Resend domain verification, same blocker as the survey notifications), no board
/ drag-and-drop view, no CSV export of projects, and no spam protection on the
public request form.

### Project views

Two views over the same data, switchable from the tabs at the top; filters carry
across when you switch.

- **List** — paginated, sortable, searchable, with the archive filter and the
  stats strip. The view for finding one specific project.
- **Board** — a column per status, cards showing client, site, task progress,
  note count, due date and owner initials. Drag a card into another column to
  move the project; that writes the same activity line as changing the status on
  the detail page, so the trail doesn't depend on which screen you used.

The board isn't paginated — a board showing the first 25 cards is worse than no
board — but it is capped at 300 with a banner telling you to filter if you hit
it. There's no manual card ordering inside a column; cards sort by due date then
newest.

The statuses are the board's columns, defined in `lib/projectStatus.js`. **One
constraint:** the anonymous intake policy in migration 018 pins client-raised
projects to the status keyed `new`, so keep a status with that key or client
request forms start failing. A project saved with a status that's since been
removed from the list still appears in List view and raises a banner on the
board rather than silently vanishing.

### Editing a project

The detail page edits in place, Planner-style: click a field, change it, it
saves. No Edit button for day-to-day changes. Selects (status, owner, client,
priority, due date) save on change; text fields commit on Enter or blur and
abandon on Escape. Saves are optimistic and roll back if the write is refused.

Changes worth reading later — status, owner, client, priority, due date — write a
line to Activity. Retyping an address doesn't.

There is no Edit screen at all any more — attachments are added and removed on
the project page too. `/projects/new` is the only form left, and it only creates.

### Notes vs Activity

Two different logs, deliberately kept apart:

- **Notes** — written by people. The running commentary that never fits a field:
  dates being chased, what the client said on the phone, why something is on
  hold. Enter posts, Shift+Enter makes a new line. You can edit and delete your
  own; a super admin can delete anyone's, which is the escape hatch for someone
  leaving mid-thread.
- **Activity** — written by the app. The automatic audit trail of status moves,
  owner changes, tasks and record links. Collapsed by default.

Notes deliberately don't write to Activity, or every message would appear twice.

### Project templates

A template is a named checklist — "order hardware", "arrange survey", "book
install" — managed under **Admin → Templates**. A template can apply to all
clients or be scoped to one; a client-scoped template beats the all-clients one.

Templates land on a project two ways:

- **Automatically**, when a client raises a request through their link. Mark a
  template "auto-apply to requests" and every incoming request for that scope
  starts with those tasks on it. This is done by a database trigger, not app
  code — the person submitting a request is anonymous and the task insert policy
  requires internal staff, so they can't write their own tasks. The trigger runs
  as definer and does it for them.
- **Manually**, from a dropdown on the New Project form.

The trigger only fires for `source = 'intake'`, so a PM who picks a template in
the form doesn't get the checklist twice. Deleting a template leaves projects
already created from it untouched.

A template carries more than a checklist: a default description, priority, owner
and files. Anything the request or the create form already supplies wins — a
template description is only used when the requester left theirs blank. Each
template task can also carry a "due in N days" offset, turned into a real due
date when the template is applied.

**Template files are shared, not duplicated.** A Postgres trigger can't copy an
object in storage, so a project made from a template points at the template's
file by path. That's why deleting a template — or removing a file from one —
deliberately leaves the file in the bucket: a live project may still reference
it. The cost is the odd orphaned object; the alternative is an attachment that
silently 404s on a client's project.

## Getting a survey in cleanly

Three things protect the quality of what engineers submit from a phone, on site.

**Unfinished forms are kept.** Every public form saves what's been typed to the
browser as you go, and offers to restore it if you come back. It covers the
survey, install, visit and client request forms, each under its own key (the
request form is keyed per client, so a Compass draft never appears on the
Starbucks link). A draft is dropped after seven days, and cleared on a
successful submit.

**Photos are deliberately NOT in the draft.** A `File` can't be serialised and
the `blob:` previews die with the page, so only typed content survives a reload
— the restore banner says so explicitly, because someone who restores a draft
and doesn't notice their photos are gone has submitted a useless survey. Putting
the images in IndexedDB would fix it and is the obvious next step.

**Photos are shrunk before upload.** `lib/compressImage.js` downscales to
1600px on the long edge at JPEG quality 0.8 before anything is sent, which takes
a typical phone photo from 4–8MB to a few hundred KB with no visible loss at the
sizes the app ever displays them. It skips anything it can't safely re-encode —
HEIC, GIF, SVG, and files already under 400KB — and returns the original
untouched if compression fails or doesn't actually save space. It never throws:
a compression problem must not stop someone filing a survey.

**Site names autocomplete.** Site History matches on the site name as plain
text, so a retyped name silently forks a site's history. Once a client is
chosen, the Site Name field suggests sites that client already has on record.
It's still free text — a genuinely new site is typeable — and it degrades to a
plain input if the lookup fails.

## Home

`/home` is the landing page for anyone logged in — the first item in the sidebar.
It answers "what needs me today" rather than listing everything:

- **Figures**: open projects, how many you own, how many are past their due date,
  your overdue tasks, and how much came in from site this month.
- **Your tasks** — open tasks on projects you own, due within a week.
- **Unassigned requests** — client requests nobody has picked up.
- **Gone quiet** — open projects with nothing logged in 14 days. Backed by
  `projects.last_activity_at`, maintained by a trigger (migration 025) so this
  stays a single indexed query rather than a scan of the activity log. Notes
  deliberately don't count as activity: talking about a job isn't progressing it.
- **Latest from site** — the most recent surveys, installs and visits.

Every panel is capped and links through to the full list; none of them is meant
to be exhaustive.

## Client approval

A survey can be opened for client approval. That gives it an unguessable token
and a link at `/approve/<token>` where the client — with no account — sees the
client-facing version of that one survey and either approves it or asks for
changes with a comment. The response lands back on the survey report.

Nothing is emailed. Opening the link marks the survey "Awaiting client" and
shows you the URL to send however you normally would; that's where email would
hook in once it's unblocked.

**How it stays safe.** `get_survey_for_approval()` is the whole public surface
and never selects the internal columns — the engineer's phone, the resourcing
estimates, the internal notes, the edit history. The Client PDF hides those with
CSS; a public endpoint shouldn't be sending them at all.
`submit_survey_approval()` can only write the approval columns, so a token is
never a route to editing a survey. Withdrawing a link sets the status back and
the page stops resolving.

**Photos need `SUPABASE_SERVICE_ROLE_KEY`.** The bucket is private and an
anonymous approver can't sign a URL, so `/api/approval-photo` does it for them —
validating the token and checking the requested path actually belongs to that
survey before signing, so a token can't be used to read the rest of the bucket.
Without the key that route returns 503 and the photos simply don't appear; the
rest of the page still works. The key is a copy-paste from Supabase → Settings →
API, unlike the email blocker which needs DNS.

## Client tracking

What a client gets after raising a request, and what the team sees of it.

**Branching questions.** The request form asks whether the site is secure or
restricted access; a Yes opens follow-ups (induction, escort, ID/clearance —
which opens its own follow-up — access hours, parking, who to ask for). The
questions are data in `lib/intakeQuestions.js`: add or reword one there and the
form, the project page and the tracking page all pick it up. Answers to
questions that end up hidden (Yes, then changed to No) aren't saved. Never
reuse a question's `key` for a different question — old answers are shown
against whatever wording the key has now.

**RAMS.** The form asks whether RAMS are needed. Yes flags the project's
**Client View** panel with "RAMS needed" until a file is uploaded there; No
leaves the upload optional. RAMS files are kept apart from Attachments because
the client can download them from their tracking page, and Attachments can't
be seen by the client.

**The thank-you page and tracking link.** Submitting a request shows a private
link (`/track/<token>`) to bookmark or copy. Nothing is emailed yet — that waits
on the same Resend domain verification as the other notifications. Every
project has a link, including manual ones: copy it from the Client View panel.
The page shows the stage (in client wording, from `lib/clientTracking.js`), key
dates, progress from tasks ticked **Client sees**, anything waiting on them
(self survey, survey approvals, quotes), RAMS, and what they submitted.

It never shows notes, activity, owner, priority, value, the booked firm, or
tasks marked **Internal** (the default — nothing existing became visible when
043 ran). "What you sent us" comes from a snapshot taken as the request
arrived, not the live description and attachments, which PMs edit and templates
add internal files to. Requests from before 043 show text fields only, with no
files. Template tasks can be ticked **Client sees** under Admin → Templates;
the tick is copied onto projects made from the template.

**Self survey.** When the Needed By date is within three weeks of the request,
the thank-you page and tracking page offer a guided self survey: per screen
location, a wide photo, wall type plus a close-up, measurements, the nearest
socket, connectivity, obstructions and screen count. Each step has an example
and tips (`lib/selfSurveyGuide.js`). The examples are line drawings for now —
put real photos in `public/self-survey/` and set `exampleImage` on a step.
The result is an ordinary survey (`survey_kind = 'self'`, engineer company
"Client self survey"), already linked to the project, so it appears in Site
Records, quotes and the screens pipeline, and is flagged on the report. Model,
mount type and resourcing are left blank for a PM to fill in via Edit Survey.
The three-week rule is checked in the browser and again in
`project_self_survey_eligible()`; to change the window, change both.

**Sending it to the site manager.** Whoever holds the tracking link is often
not the person who can survey the site. Each site therefore has its own
self-survey link (`/self-survey/<token>`, migration 045). On the tracking page,
each pending self survey offers **Start it myself** or **Send to site
manager**, which shows that site's link to copy and an **Email** button that
opens the viewer's own mail app with a ready-written message to the manager
(nothing is sent by the app). The same link is on each site in the project
page's Sites panel, for PMs to send directly. The link page shows the project
title, client and that site's name and address, pre-fills the manager's name
and phone, and has no way back to the tracker.

## Multi-site projects

A rollout is one project with several **sites** — Saputo is the project; Leeds,
Bristol and Glasgow are its sites, each with its own address, cost centre, unit
number, site manager, opening hours, preferred install times, access answers
and RAMS.

**On the request form** the client says whether it's for more than one site. A
single-site request shows one site block; a rollout shows one per site with
**+ Add another site** (up to 50) and **Copy access & hours from site 1** for
the details that are usually shared. The whole request — project and every site
— is created in one call (`submit_intake_request()`), so it either all lands or
none of it does. `projects.site_location` is filled with the site names so the
board, table, search and Site History keep working without knowing about sites.

**On the project page** the **Sites** panel lists each site with its own stage
(`lib/siteStatus.js`: Awaiting survey → Surveyed → Approved → Install booked →
Installed, plus On hold / Cancelled) and install date, changed in place and
written to Activity. Open a site for its details, access answers, RAMS uploads
and the surveys linked to it. Sites can be added, edited and removed on any
project; adding the first site to an older single-site project starts from the
project's own name, address and access answers. Tasks, notes, owner and the
overall project status stay at project level.

**Surveys** can be assigned to a site from the survey's own page (the project
picker shows a site list once the project has sites). Self surveys started from
a site on the tracking page are assigned to that site automatically.

**On the tracking page** the client sees each site with its stage (in client
wording), install date, details, access answers, RAMS to download, and a
self-survey button per site when the date is within three weeks.

**Install bookings are per site** (migration 046). Each site card has its own
date, firm, start and finish, always visible under the site's name; times
unlock once there's a date. On a project with sites, the install fields at the
top of the project page become a read-only summary — how many sites are booked,
the next install and the date range — because the project's own
`install_date`/firm/times are now maintained by the database from its next
open site (or its last one, once all are done). That keeps the table, board and
home page reading a sensible date without knowing about sites. Editing those
project-level fields directly on a site-based project is refused by a trigger,
and the table's bulk install controls skip such projects with a note.

**The schedule** reads the `install_jobs` view: one job per booked site, plus
one per project without sites, so a rollout's installs appear on their own
days, in their own firm's lane, with their own times, each labelled with the
site name. Engineer-days for a site job come from the surveys assigned to that
site. "Install date has passed" and "Open, not yet booked" count per site.

**Not built yet:** the board and table don't show a site count, and Duplicate
deliberately doesn't copy sites — like site name and address, they're what
makes the copy a different job.

## Request form abuse protection

Three layers, in increasing order of how much they're worth:

1. A **honeypot** field, hidden off-screen and out of the tab order.
2. A **minimum time on page** — anything submitted within 3 seconds is treated
   as a bot. Both of these show the normal success screen rather than an error,
   since telling a bot why it failed only helps it.
3. A **rate limit and size caps in Postgres** (migration 026) — at most 10
   intake projects per client per hour, at most 10 attachments, and length caps
   on the title and description.

Only the third is real protection: the first two live in the browser and a
script posting straight to PostgREST skips them. This stops casual abuse and
runaway scripts, not a determined attacker — that would need a CAPTCHA or an
edge rate limiter in front of the API.

## Office events screen

A display-only page for the HTML overlay in the signage software, showing the
events coming up at the client venues. Nothing to touch: it updates itself and
pages through the list on its own. Built the way the system architect
described: an HTML page whose JavaScript polls an API.

- **Page:** `public/screen/events.html`, served at `/screen/events.html`
- **API:** `app/api/screen/events/route.js`, at `/api/screen/events`

It rotates between two pages:

1. **Events**: those **confirmed** on `/events` for the next 10 days
   (`DAYS_AHEAD`). The weekly AI draft and the checking happen there; the
   screen just reads the result every 10 minutes, so it never calls Claude
   and costs nothing to run.
2. **Installs**: a one-page calendar of the next 30 days (`INSTALL_DAYS`),
   from the same feed as the project schedule (`schedule_entries`): project
   installs and schedule jobs marked as installs, cancelled work left out.
   Each install is coloured by installer team, with a key underneath; a busy
   day shows "+N more". Bank holidays, special days and team birthdays are
   marked on it too (see below). Turn it off with `SHOW_INSTALLS: false`.

**Alternative design:** `public/screen/events-alt.html` is the same page in
a different style ("timetable": warm charcoal, serif type, ruled lines, an
orange accent). Only its styles differ, so any change to how the page
works must be made in both files. Try it with `events-alt.html?demo=1`.

**Remote control:** fast forward / rewind (also skip and Page Down/Up)
change to the next / previous page from anywhere, even while picking days.
On the events page, left/right do the same. On the install calendar, any button starts picking days:
the arrows move a highlight (up/down by a week), OK opens everything on that
day (including installs that didn't fit in the box), Back closes it and then
stops picking; left off the first day or right off the last leaves the
calendar. After `REMOTE_HOLD_SECONDS` (default 60) with no presses the screen
goes back to rotating. The remote's keys arrive as arrow keys, Enter and a
Back key (Escape, Backspace, or Samsung/LG's own codes). This only works if
the signage player passes key presses through to the HTML overlay.

**If a remote button does nothing:** open the page with `?keytest=1` added
to its address. A box at the top lists every button press: its key name,
code and number, and what the page does with it. If a press shows "not
used", put its name (in quotes) or number into `NEXT_PAGE_KEYS` or
`PREV_PAGE_KEYS` at the top of the file. If nothing appears at all, the
signage player is keeping that button and not passing it to the page.

**Bank holidays, special days and birthdays** appear on this calendar and on
the app's Schedule (week and month views). Bank holidays come from GOV.UK's
England and Wales list, or are worked out if that can't be reached. Special
days (Christmas Eve, Valentine's, Mother's Day, Halloween and so on) are
listed in `lib/calendarExtras.js`; edit that list to add or remove one.
Birthdays need migration 059: each person adds their own under **My account**
(sidebar), or a super admin sets it in Admin > Accounts. Day and month only;
the office screen shows first names.

To look after the panel, the two pages use different layouts, the title and
clock move round four positions (top or bottom, clock left or right) at every
slide change, the whole picture drifts a few pixels every 90 seconds, and between `QUIET_HOURS`
(default 19:00–07:00) the screen goes dark apart from a small moving note.
Set `QUIET_HOURS: ""` to keep it on all the time.

Anyone holding the screen key can read both lists, so the installs page means
the key now reveals client names, project titles and site names as well as
events. Change `SCREEN_KEY` in Vercel if a copy of the file goes astray.

### Setting it up

1. In Vercel's Environment Variables set `SCREEN_KEY` to any long random
   string, then redeploy. The page has to send it to get events; change it to
   switch old copies of the page off. (`SUPABASE_SERVICE_ROLE_KEY` must also
   be set; it already is for approval photos.)
2. Either:
   - **Load it from the app:** point the overlay at
     `https://<your-app>/screen/events.html?key=<SCREEN_KEY>`, or
   - **Load it as a file:** open `public/screen/events.html`, fill in
     `APP_URL` and `SCREEN_KEY` in the settings block at the top, and give
     that file to the scheduling team.

Try it with no setup at all: `/screen/events.html?demo=1` (sample data).

The settings block also has the title, how many days ahead to show, how often
to refresh and how long each page stays up. Each can be given in the address
instead (`&title=`, `&days=`, `&refresh=`, `&page=`, `&api=`), and the
address wins.

If the screen loses its connection it keeps showing the last list it had, and
says at the bottom when that was from.
