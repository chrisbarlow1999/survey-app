import { createClient } from '../../../../../lib/supabaseServer';
import { canManageBilling, canViewBilling } from '../../../../../lib/roles';
import { formatPence, previousMonth, CHANGE_BUCKETS, RATE_TYPES } from '../../../../../lib/cmsBilling';
import { formatDateTime } from '../../../../../lib/formatDate';
import { normalizeSiteName } from '../../../../../lib/siteName';
import { fetchAll } from '../../../../../lib/fetchAll';
import {
  isMonth, monthLabel, monthToDate, summariseByJob, runFingerprint,
} from '../../../../../lib/billingRun';
import { RunActions } from '../../../../../components/billing/RunActions';
import { RunChecks } from '../../../../../components/billing/RunChecks';
import { RunAdjustments } from '../../../../../components/billing/RunAdjustments';

export const dynamic = 'force-dynamic';

const signed = (p) => (Number(p) > 0 ? `+${formatPence(p)}` : formatPence(p));

// The parts of "what changed" shown as columns, in order.
const BUCKET_KEYS = Object.keys(CHANGE_BUCKETS);

function changeTitle(changes) {
  const b = changes?.buckets || {};
  return BUCKET_KEYS.filter((k) => b[k]).map((k) => `${CHANGE_BUCKETS[k]}: ${signed(b[k])}`).join('\n') || 'No change';
}

// One month's bill (migration 077): totals, checks, adjustments, the
// summary by job, what changed since last month, and every site line.
export default async function BillingRunPage({ params, searchParams }) {
  const { month } = await params;
  const q = ((await searchParams)?.q || '').trim();

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
  const role = profile?.role;

  if (!canViewBilling(role)) {
    return (
      <main>
        <div className="panel"><div className="empty-state">CMS billing isn&apos;t available to your account.</div></div>
      </main>
    );
  }
  if (!isMonth(month)) {
    return (
      <main>
        <a className="back-link" href="/billing/runs">&larr; Monthly bills</a>
        <div className="panel"><div className="empty-state">That isn&apos;t a month.</div></div>
      </main>
    );
  }
  const canManage = canManageBilling(role);
  const label = monthLabel(month);
  const prev = previousMonth(month);

  const [{ data: run, error }, { data: prevRun }] = await Promise.all([
    supabase.from('billing_runs')
      .select('id, month, status, total_pence, lines_pence, adjustments_pence, calculated_at, locked_at, locked_by_name')
      .eq('month', monthToDate(month)).maybeSingle(),
    supabase.from('billing_runs').select('status, total_pence').eq('month', monthToDate(prev)).maybeSingle(),
  ]);

  const locked = run?.status === 'locked';

  const [linesRes, checksRes, adjRes, sitesRes] = await Promise.all([
    run
      ? fetchAll(() => supabase.from('billing_run_lines').select('*').eq('run_id', run.id)
        .order('job_name', { ascending: true, nullsFirst: false }).order('site_name', { ascending: true }).order('id', { ascending: true }))
      : { data: [] },
    run
      ? supabase.from('billing_run_checks').select('*').eq('run_id', run.id)
      : { data: [] },
    supabase.from('billing_adjustments')
      .select('id, billing_site_id, apply_month, relates_to_month, amount_pence, reason, status, decided_at, decided_by_name, suggested_at, billing_sites(site_name)')
      .eq('apply_month', monthToDate(month))
      .order('suggested_at', { ascending: true }),
    canManage && !locked
      ? fetchAll(() => supabase.from('billing_sites').select('id, site_name, clients(name)').order('site_name', { ascending: true }).order('id', { ascending: true }))
      : { data: [] },
  ]);

  const lines = linesRes.data || [];
  const checks = checksRes.data || [];
  const adjustments = (adjRes.data || []).map((a) => ({ ...a, site_name: a.billing_sites?.site_name }));
  const approved = adjustments.filter((a) => a.status === 'approved');
  const byJob = summariseByJob(lines, approved);
  const blocking = checks.filter((c) => c.severity === 'block').length;
  const unaccepted = checks.filter((c) => c.severity === 'warn' && !c.accepted_at).length;
  const linesTotal = lines.reduce((n, l) => n + Number(l.amount_pence || 0), 0);
  const adjTotal = approved.reduce((n, a) => n + Number(a.amount_pence || 0), 0);
  const total = locked ? Number(run.total_pence) : linesTotal + adjTotal;
  const lastMonthTotal = byJob.reduce((n, j) => n + j.lastMonth, 0);

  const needle = normalizeSiteName(q);
  const shownLines = needle
    ? lines.filter((l) => normalizeSiteName(`${l.site_name} ${l.client_name || ''} ${l.job_name || ''} ${l.sector_name || ''} ${l.cost_centre || ''}`).includes(needle))
    : lines;

  const jobTotals = byJob.reduce((t, j) => {
    t.sites += j.sites; t.screens += j.screens; t.thisMonth += j.thisMonth; t.lastMonth += j.lastMonth; t.change += j.change;
    for (const k of BUCKET_KEYS) t.buckets[k] = (t.buckets[k] || 0) + j.buckets[k];
    return t;
  }, { sites: 0, screens: 0, thisMonth: 0, lastMonth: 0, change: 0, buckets: {} });

  return (
    <main>
      <a className="back-link" href="/billing/runs">&larr; Monthly bills</a>

      <div className="panel" style={{ padding: 16 }}>
        <h2>
          Bill for {label}
          {run && (
            <span className={`status-pill status-${locked ? 'done' : 'warn'}`} style={{ marginLeft: 10 }}>
              {locked ? 'Locked' : 'DRAFT'}
            </span>
          )}
        </h2>
        {error && <p className="error-text">Could not load this month: {error.message}</p>}
        {!run && !error && (
          <p className="hint">There&apos;s no bill for {label} yet.{canManage ? ' Create the draft to work it out from the billing list.' : ''}</p>
        )}
        {run && locked && (
          <p className="hint">
            Locked by {run.locked_by_name || 'someone'} on {formatDateTime(run.locked_at)}. These figures are final and can&apos;t
            change. Anything found later goes on an open month as an adjustment.
          </p>
        )}
        {run && !locked && (
          <p className="hint">
            DRAFT: not final until it&apos;s locked. Last worked out {run.calculated_at ? formatDateTime(run.calculated_at) : '—'}.
            Changes to sites, rates or settings since then show once it&apos;s worked out again. Amounts are in pounds, excluding VAT.
          </p>
        )}
        {canManage && run && (
          <div className="filter-row">
            <a className="btn" href={`/api/billing/export?month=${month}&format=xlsx`}>
              Download Excel{locked ? '' : ' (DRAFT)'}
            </a>
            <a className="btn btn-ghost" href={`/api/billing/export?month=${month}&format=csv`}>
              Site lines as CSV{locked ? '' : ' (DRAFT)'}
            </a>
          </div>
        )}
        {canManage && !locked && (
          <RunActions
            month={month}
            exists={!!run}
            fingerprint={runFingerprint(lines, checks)}
            blocking={blocking}
            unaccepted={unaccepted}
            total={total}
          />
        )}
      </div>

      {run && (
        <div className="stats-strip">
          <div className="stat-tile">
            <div className="stat-value">{formatPence(linesTotal)}</div>
            <div className="stat-label">Site Lines</div>
            <div className="stat-note">{lines.filter((l) => Number(l.amount_pence)).length} sites charged</div>
          </div>
          <div className="stat-tile">
            <div className="stat-value">{formatPence(adjTotal)}</div>
            <div className="stat-label">Adjustments</div>
            <div className="stat-note">{approved.length} approved</div>
          </div>
          <div className="stat-tile">
            <div className="stat-value">{formatPence(total)}</div>
            <div className="stat-label">{label} Total</div>
            <div className="stat-note">{signed(total - lastMonthTotal)} on last month</div>
          </div>
          <div className={`stat-tile${!locked && (blocking || unaccepted) ? ' stat-tile-alert' : ''}`}>
            <div className="stat-value">{blocking} / {unaccepted}</div>
            <div className="stat-label">Problems / Warnings</div>
            <div className="stat-note">{locked ? 'All dealt with when locked' : 'To fix / to accept'}</div>
          </div>
        </div>
      )}

      {run && (
        <div className="panel" style={{ padding: '12px 16px' }}>
          <h2 style={{ fontSize: 15 }}>Checks<span className="panel-count">{checks.length}</span></h2>
          <p className="hint">
            &ldquo;Must fix&rdquo; problems stop the month being locked: fix them on the site or in setup, then work the bill out
            again. Warnings can be accepted with a note.
          </p>
          <RunChecks checks={checks} canManage={canManage} locked={locked} />
        </div>
      )}

      {(run || adjustments.length > 0) && (
        <div className="panel" style={{ padding: '12px 16px' }}>
          <h2 style={{ fontSize: 15 }}>Adjustments<span className="panel-count">{adjustments.length}</span></h2>
          <p className="hint">
            Corrections to locked months are suggested here automatically when a locked month now works out
            differently, for example a project completed late. Approved ones count in this month&apos;s total.
          </p>
          <RunAdjustments
            month={month}
            adjustments={adjustments}
            sites={(sitesRes.data || []).map((s) => ({ id: s.id, site_name: s.site_name, client_name: s.clients?.name }))}
            canManage={canManage}
            locked={locked}
          />
        </div>
      )}

      {run && lines.length > 0 && (
        <div className="panel" style={{ padding: '12px 16px' }}>
          <h2 style={{ fontSize: 15 }}>Summary by billing job</h2>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Billing job</th>
                  <th className="num">Sites</th>
                  <th className="num">Screens</th>
                  <th className="num">{label} (£)</th>
                  <th className="num">{monthLabel(prev)} (£)</th>
                  <th className="num">Change (£)</th>
                </tr>
              </thead>
              <tbody>
                {byJob.map((j) => (
                  <tr key={j.job_id || 'none'}>
                    <td>{j.job_name}{j.job_reference && <span className="meta"> · {j.job_reference}</span>}</td>
                    <td className="num">{j.sites}</td>
                    <td className="num">{j.screens}</td>
                    <td className="num">{formatPence(j.thisMonth)}</td>
                    <td className="num">{formatPence(j.lastMonth)}</td>
                    <td className="num">{signed(j.change)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td className="num">{jobTotals.sites}</td>
                  <td className="num">{jobTotals.screens}</td>
                  <td className="num"><strong>{formatPence(jobTotals.thisMonth)}</strong></td>
                  <td className="num">{formatPence(jobTotals.lastMonth)}</td>
                  <td className="num">{signed(jobTotals.change)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {run && lines.length > 0 && (
        <div className="panel" style={{ padding: '12px 16px' }}>
          <h2 style={{ fontSize: 15 }}>What changed since {monthLabel(prev)}</h2>
          <p className="hint">
            The change for each job, split into its causes. Days in the month are counted first, then screens,
            then rates, so the parts always add up to the total change.
            {prevRun?.status === 'locked' ? ` ${monthLabel(prev)} is compared as it was locked.` : ''}
          </p>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Billing job</th>
                  {BUCKET_KEYS.map((k) => <th className="num" key={k}>{CHANGE_BUCKETS[k]}</th>)}
                  <th className="num">Total change</th>
                </tr>
              </thead>
              <tbody>
                {byJob.map((j) => (
                  <tr key={j.job_id || 'none'}>
                    <td>{j.job_name}</td>
                    {BUCKET_KEYS.map((k) => <td className="num" key={k}>{j.buckets[k] ? signed(j.buckets[k]) : '—'}</td>)}
                    <td className="num"><strong>{signed(j.change)}</strong></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  {BUCKET_KEYS.map((k) => <td className="num" key={k}>{jobTotals.buckets[k] ? signed(jobTotals.buckets[k]) : '—'}</td>)}
                  <td className="num"><strong>{signed(jobTotals.change)}</strong></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {run && (
        <div className="panel" style={{ padding: '12px 16px' }}>
          <h2 style={{ fontSize: 15 }}>Site lines<span className="panel-count">{shownLines.length}</span></h2>
          <form className="filter-row" method="get">
            <input type="search" name="q" defaultValue={q} placeholder="Search site, client, job, cost centre…" aria-label="Search lines" />
            <button className="btn btn-primary" type="submit">Search</button>
            {q && <a className="btn btn-ghost" href={`/billing/runs/${month}`}>Clear</a>}
          </form>
          {shownLines.length === 0 ? (
            <div className="empty-state">{lines.length ? 'No lines match that search.' : 'No sites to bill this month.'}</div>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Site</th>
                    <th>Job</th>
                    <th>Sector</th>
                    <th>Cost centre / PO</th>
                    <th className="num">Screens</th>
                    <th>Rate</th>
                    <th className="num">Days</th>
                    <th className="num">Amount (£)</th>
                    <th className="num">Change (£)</th>
                    <th>How it was worked out</th>
                  </tr>
                </thead>
                <tbody>
                  {shownLines.map((l) => (
                    <tr key={l.id}>
                      <td style={{ whiteSpace: 'normal', minWidth: 180 }}>
                        <a href={`/billing/${l.billing_site_id}`}>{l.site_name}</a>
                        {l.client_name && <div className="meta">{l.client_name}</div>}
                      </td>
                      <td>{l.job_name || '—'}</td>
                      <td>{l.sector_name || '—'}</td>
                      <td>{l.cost_centre || '—'}</td>
                      <td className="num">{l.billable_screens ?? '—'}</td>
                      <td>
                        {l.rate_label || '—'}
                        {l.rate_type && <div className="meta">{l.rate_type === 'custom' ? 'Custom amount' : RATE_TYPES[l.rate_type]?.label}</div>}
                      </td>
                      <td className="num">{l.days_charged == null ? '—' : `${l.days_charged}/${l.days_in_month}`}</td>
                      <td className="num">{formatPence(l.amount_pence)}</td>
                      <td className="num" title={changeTitle(l.changes)}>{l.changes?.total ? signed(l.changes.total) : '—'}</td>
                      <td style={{ whiteSpace: 'normal', minWidth: 220 }} className="meta">{l.note || '—'}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={7}>{q ? `Total for the ${shownLines.length} lines showing` : 'Total of the site lines'}</td>
                    <td className="num"><strong>{formatPence(shownLines.reduce((n, l) => n + Number(l.amount_pence || 0), 0))}</strong></td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
