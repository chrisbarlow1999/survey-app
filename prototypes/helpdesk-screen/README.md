# Helpdesk screen prototype (Halo sandbox only)

A local-only trial of an SSC helpdesk screen fed from Halo. It runs on this
laptop and talks to the **sandbox** only; it is not deployed with ScreenFlow
and refuses to start against a Halo address without "sandbox" in it.

## Files

- `serve.ps1`: a small PowerShell web server on `http://localhost:8090`. It
  logs into Halo with the sandbox API application, runs the two reports and
  serves their rows at `/data`. The Halo secret never reaches the browser.
- `helpdesk.html`: the screen. A summary page (big figures and a row per
  team) and pages of open tickets, overdue first.
- `start.cmd`: double-click to start the server and open the screen.
- The reports themselves: `scripts/halo/helpdesk-summary-by-team.sql` and
  `scripts/halo/helpdesk-open-tickets.sql`, saved as SQL reports in Halo.

## Setup

1. Save both reports in the Halo sandbox and note their IDs.
2. Create a read-only API application in Halo (Client ID and Secret,
   logging in as a test agent who can see the reports).
3. Add to `.env.local` at the root of the repo (never committed):

   ```
   HALO_URL=https://linneysandbox.haloitsm.com
   HALO_CLIENT_ID=...
   HALO_CLIENT_SECRET=...
   HALO_SUMMARY_REPORT_ID=...
   HALO_TICKETS_REPORT_ID=...
   ```

4. Double-click `start.cmd`. Close the window to stop it.

Without Halo set up, `http://localhost:8090/?demo=1` shows sample data.

The design is portrait (1080 x 1920), for SSC's portrait screens. On a
landscape window it shows as a scaled portrait screen in the middle, so the
preview matches the real thing; `?layout=auto` follows the window's shape
instead.

## Before this goes anywhere near live

This is a prototype for showing the idea. A real version needs approval to
read SSC's Halo data, a live API application set up by Halo's owners, and an
approved place to run the server part. It should not be run on the shared
screens or media players.
