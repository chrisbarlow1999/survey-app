# Content Jobs: plan

A content project management area in ScreenFlow, under **Content**, replacing
Screendragon as where the content team runs its work.

Status: **draft for discussion**, nothing built yet.

## Decisions so far

| Question | Decision |
|---|---|
| Build on the project system, or a separate area? | **Reuse projects.** A project is either a screens job or a content job. |
| How do clients approve proofs? | **A ScreenFlow link**, like the survey and quote approval links. The PM can forward it however they like (e.g. through the Halo ticket). |
| What does it replace? | **Screendragon.** Content Jobs becomes where content work is managed. |
| First version must include | Jobs board and tasks; deliverables and proofs; links to projects and events; a client request form. |

## What a content job is

A project with `kind = 'content'`. It gets everything projects already have:
the board, list and table views, filters, owner, priority, due date, value,
tasks and templates, notes, attachments, activity log, permissions by client,
and the client tracking link.

On top of that, a content job has:

- **Content type**: menu boards, promo loop, event artwork, animation, CMS
  update, other.
- **Links** (all optional): the screens project it's for, the event it's for,
  the menu venue it's for.
- **Deliverables**: each piece of artwork, with its own status and proofs.
- **Its own stages** (below).

### Stages

| Stage | Meaning |
|---|---|
| Brief received | Request in, not yet looked at |
| Quoting | Working out cost and time |
| Awaiting approval | Quote sent, waiting on the client |
| In design | Being made |
| Proofing | Proofs with the client |
| Approved | All deliverables signed off |
| Staged in CMS | Loaded and scheduled, not yet live |
| Live | On screen |
| Closed | Billed and done |
| On hold / Cancelled | As for projects |

Closed and Cancelled count as finished, as Complete and Cancelled do for
screens projects.

### Deliverables and proofs

A deliverable is one piece of artwork, e.g. *"Breakfast menu, 55″ portrait,
1080×1920, MP4"*:

- title, screen size, orientation, resolution, file format, due date, notes;
- status: To do → In design → Proof sent → Changes requested → Approved →
  In CMS;
- when the job is linked to a screens project, screen sizes and orientations
  can be picked from that project's surveys, so artwork matches the hardware.

A proof is one version of a deliverable (v1, v2, v3...):

- the file (image, PDF or video), who uploaded it, when, and a note;
- the client's decision: **Approved** or **Changes requested**, with their
  name, comment and time;
- every version is kept, so there's a record of what was signed off.

### Client approval link

Each content job gets a private link, as surveys and quotes do (`/approve/...`,
`/quote/...`). The client opens it with no login, sees the latest proof of
each deliverable, and approves or requests changes, with a comment.
Decisions are recorded on the proof and in the job's activity. When every
deliverable is approved, the PM is prompted to move the job to Approved.

### Links to projects and events

- **Screens project → content:** a screens project shows a *Content* panel
  listing its content jobs and whether they're approved / in the CMS. This is
  the "All workstreams ready?" check from the delivery workflow diagram
  (`docs/screenflow-delivery-workflow.png`).
- **Events → content:** on Events, a confirmed event gets a *Raise content
  job* button. The event's content status (asked / received / ready) then
  follows the job: In design = asked, Proofing = received, Approved or later =
  ready. That keeps the office screen's labels right with no double entry.
- **Menus:** a menu change request can link to a content job in the same way.

### Client request form

The existing request links (`/request/<slug>`) create screens projects. Add
a content version: either a choice at the top of the form ("Screens" /
"Content") or a separate link per client. The content form asks what's
needed, for which sites or screens, by when, and takes reference files. It
creates a content job at *Brief received* and applies the client's content
template if one is set to auto-apply.

## How it fits the existing code

### Database (one migration, 066)

- `projects.kind` text, `'screens'` (default) or `'content'`. Every existing
  project stays `'screens'`.
- `projects.content_type` text; `projects.parent_project_id` (the screens
  project a content job is for); `projects.event_id`; `projects.menu_venue_id`.
- `projects.proof_token` uuid, for the approval link.
- `project_templates.kind`, so content templates only offer themselves to
  content jobs (and vice versa).
- New tables `content_deliverables` and `content_proofs`, with permissions
  inherited from the parent project, as `project_sites` and `project_tasks` do.
- Approval link functions, following the survey approval ones:
  `get_content_for_approval(token)` and `submit_proof_decision(...)`.
- Content request: `submit_content_request(...)`, following
  `submit_intake_request`.
- Proof files in storage under `content/<project>/<deliverable>/v<n>.<ext>`.

### App

- `lib/contentStatus.js`: content stages, alongside `lib/projectStatus.js`.
  Status labels, colours and "is it finished?" look at the project's kind.
- Content → **Content Jobs** in the sidebar, with board / list / table views
  (the existing project views, showing content jobs only).
- **The screens views must ignore content jobs.** About 20 places read
  `projects` today: the board, list, table, schedule, screen pipeline, home
  tiles, stats, search, CSV export and survey-charge flags. Each gets a
  `kind = 'screens'` filter, through one shared helper so none is missed.
- Project page: for content jobs, the Sites, Survey counts and install fields
  are hidden; Deliverables and the approval link appear instead.

## Build order

The first version has all four parts, built in this order so each step is
usable on its own:

1. **Foundation:** `kind`, content stages, Content Jobs board / list / table,
   content templates, links to screens projects and events, screens views
   filtered. *The team can start running jobs here.*
2. **Deliverables and proofs:** the deliverables list, proof uploads and
   versions, internal sign-off.
3. **Client approval link:** proofs approved or changed by the client.
4. **Events and readiness:** *Raise content job* from events, content status
   following the job, the Content panel on screens projects.
5. **Client request form:** content requests through request links.

### Step 1 as built (migration 066)

- Content Jobs sits under Content in the sidebar: `/content-jobs` (List) and
  `/content-jobs/board` (Board). No Table view yet; the list covers it.
- The Closed stage is keyed `finished`, because `closed` is already the list
  filter's Closed group. Its label is still "Closed".
- Links (screens project, event, menu venue) are set when the job is created
  and shown on the job. A screens project lists its content jobs with
  *+ New Content Job*. Changing a link after creation comes with step 4.
- The client tracking link and the Client View panel are hidden on content
  jobs until question 6 below is answered.
- The other open questions use defaults until answered: the Project Manager
  role, a fresh start with no Screendragon import, value and no cost sheets,
  the existing storage bucket, no time tracking.

### Steps 2 and 3 as built (migration 067)

- A content job has **pieces** (`content_pieces`), each with **versions**
  (`content_piece_versions`). Dropping files on the job's "Content for
  Approval" panel makes one piece per file, as a draft.
- *Send to client* shares every draft on the job's link, `/proof/<token>`,
  and moves a job that hasn't reached Proofing yet into Proofing.
- The client approves each piece or requests changes with a note. There's
  also *Approve all waiting*. Each answer goes in the job's activity. When
  every piece is approved, a job in Proofing moves to Approved.
- A new version makes the piece a draft again, so it leaves the client's
  page until it's sent. An approval always belongs to the version seen.
- *New link* replaces the token, and the old link stops working.
- Files go in the existing `survey-photos` bucket under `content-proofs/`.
  The client gets them through `/api/proof-file`, which checks the token.
- Not built yet: internal sign-off before sending, and email alerts.

### Step 5 as built (migration 068)

- A screens request that answers "Do you require new content? Yes" raises
  a linked content job too, through the `content_job_from_request` trigger.
  Its brief is their content answers, and its due date is their "needed by".
- Each client has a separate content request link, `/request/<slug>/content`,
  switched by `clients.content_intake_enabled`. It's managed under
  Admin → Request Links → Content Request Links.
- Both kinds land at Brief Received as Requests, with no owner, and pick up
  the client's auto-applied content template.

## Still to decide

1. **Who's on the content team in ScreenFlow?** Do they use the Project
   Manager role, or do we need a *Designer* role (can work on content jobs,
   can't edit screens projects)?
2. **Moving off Screendragon:** bring in-flight jobs across (an import from a
   Screendragon export), or start fresh and let old jobs finish there?
3. **Quotes:** do content jobs use cost sheets as screens jobs do, or just a
   value and an approval?
4. **Files:** typical proof sizes, especially video. Supabase storage has a
   per-file limit that large animations may hit; previews may need to be
   compressed copies.
5. **Time tracking:** does the team need hours logged against jobs (for
   billing or workload), or is that out of scope?
6. **Content-only clients:** some clients may only ever buy content. Should
   they still see a tracking link, and what should it show?
