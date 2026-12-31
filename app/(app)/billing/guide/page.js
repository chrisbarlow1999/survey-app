import { createClient } from '../../../../lib/supabaseServer';
import { canViewBilling } from '../../../../lib/roles';

export const dynamic = 'force-dynamic';

// The one-page guide for finance (phase 6).
export default async function BillingGuidePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
  if (!canViewBilling(profile?.role)) {
    return (
      <main>
        <div className="panel"><div className="empty-state">CMS billing isn&apos;t available to your account.</div></div>
      </main>
    );
  }

  return (
    <main>
      <div className="panel" style={{ padding: '16px 20px', maxWidth: 860, lineHeight: 1.55 }}>
        <h2>CMS billing: how it works</h2>
        <p className="hint">All amounts are in pounds, excluding VAT.</p>

        <h3>1. Set up once (Billing Setup)</h3>
        <ul>
          <li><strong>Billing jobs</strong>: the jobs you bill under. Add the name and job reference.</li>
          <li><strong>Rate cards</strong>: the prices. Choose the type (per screen a month, per site a month, annual by screens, annual fixed) and enter the price from a date. A new price is a new dated row; the old one is kept, so past months never change.</li>
          <li><strong>Sectors</strong>: every sector starts with billing <em>off</em>. Switch on the ones you bill, and give each a default job and rate card.</li>
          <li><strong>Settings</strong>: when billing starts after a project completes (the month after, by default), the go-live date for automatic setup, and the percentage change that raises a warning.</li>
        </ul>

        <h3>2. Getting sites on the list</h3>
        <ul>
          <li><strong>Automatically.</strong> When a screens project in a switched-on sector is completed (from the go-live date, with &ldquo;CMS fee&rdquo; set to Applies), its sites are added with the sector&apos;s default job and rate card. Extra-screens and screens-removed projects update the existing record; replacement screens just link to it. Nothing is ever added twice.</li>
          <li><strong>Needs review.</strong> Anything missing or unclear (no rate card, a name very like an existing site) is added as Needs review, saying what&apos;s wrong. Open the site, fix it, and click Mark as reviewed.</li>
          <li><strong>By hand</strong>: Add a site on the Billing List.</li>
          <li><strong>Import</strong>: to load the sites you already bill, download the template from Import Sites, fill it in and check it. You&apos;ll see every row before anything is saved; rows with problems are left out, sites already on the list are refused, and imported sites start in Needs review.</li>
        </ul>

        <h3>3. Changing a site</h3>
        <ul>
          <li>Screens, rate, job or status change <strong>from a date</strong>, with a reason. The history is kept.</li>
          <li>To stop billing, <strong>end</strong> the site with an end date and reason. A site that has been billed can&apos;t be deleted.</li>
          <li>Seasonal sites: choose the months they pay in. Annual sites: choose the month the year is billed in.</li>
        </ul>

        <h3>4. Each month (Monthly Bills)</h3>
        <ol>
          <li><strong>Create the draft</strong> for the month. It works out one line per site. You can work it out again as often as you like.</li>
          <li><strong>Fix the problems</strong> marked &ldquo;Must fix&rdquo; (sites in Needs review, a missing job, rate or screen count), then click Work out again.</li>
          <li><strong>Check the warnings</strong> (a site at £0, a possible duplicate, a project that didn&apos;t make it onto the list, a big change) and accept each with a note if it&apos;s fine.</li>
          <li><strong>Read &ldquo;What changed&rdquo;</strong>: the change since last month, split into new and ended sites, days in the month, screens, rates, seasons, corrections and adjustments. The parts always add up.</li>
          <li><strong>Download</strong> the Excel (or the CSV of site lines). Until the month is locked, the file says DRAFT.</li>
          <li><strong>Lock the month.</strong> A locked month keeps its own copy of every figure and can never change. If anything moved since you last looked, it asks you to check again first.</li>
        </ol>

        <h3>5. Late changes and mistakes</h3>
        <p>
          Never change a locked month. If a project completes late, or you correct a site after its month was locked,
          the next draft suggests an <strong>adjustment</strong> for the difference, with the reason. Approve or reject it
          (the month can&apos;t be locked until you do). You can also add an adjustment by hand. Approved adjustments
          count in that month&apos;s total.
        </p>

        <h3>Who sees what</h3>
        <p>
          Finance and super admins manage everything here. Project managers can see the billing list and prices for
          their own clients, but can&apos;t change anything. Nobody else sees billing, and it never appears on
          engineer forms, client links or public pages. Every change is recorded in the site&apos;s history: who,
          when, before and after.
        </p>
      </div>
    </main>
  );
}
