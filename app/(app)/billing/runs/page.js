import { createClient } from '../../../../lib/supabaseServer';
import { canManageBilling, canViewBilling } from '../../../../lib/roles';
import { formatPence } from '../../../../lib/cmsBilling';
import { formatDateTime } from '../../../../lib/formatDate';
import { monthLabel, dateToMonth } from '../../../../lib/billingRun';
import { todayUk } from '../../../../lib/billing';
import { NewRunForm } from '../../../../components/billing/NewRunForm';

export const dynamic = 'force-dynamic';

function nextMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

// Monthly bills (migration 077): every month drafted or locked, newest first,
// and where finance starts the next one.
export default async function BillingRunsPage() {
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
  const canManage = canManageBilling(role);

  const { data: runs, error } = await supabase.from('billing_runs')
    .select('id, month, status, total_pence, lines_pence, adjustments_pence, calculated_at, locked_at, locked_by_name')
    .order('month', { ascending: false });

  const list = (runs || []).map((r) => ({ ...r, monthKey: dateToMonth(r.month) }));
  const locked = list.filter((r) => r.status === 'locked').map((r) => r.monthKey);
  // Suggest the month after the latest locked one, or this month.
  const defaultMonth = locked.length ? nextMonth(locked[0]) : todayUk().slice(0, 7);

  return (
    <main>
      <div className="panel" style={{ padding: 16 }}>
        <h2>
          Monthly bills
          <a className="search-all" href="/billing">Billing list</a>
        </h2>
        <p className="hint">
          A draft bill works out one line per site from the billing list. Work it out again as often as you
          like; fix anything it flags, accept warnings with a note, then lock it. A locked month keeps its own
          copy of every figure and can never change. Amounts are in pounds, excluding VAT.
        </p>
        {canManage && (
          <NewRunForm
            defaultMonth={defaultMonth}
            existingMonths={list.map((r) => r.monthKey)}
            lockedMonths={locked}
          />
        )}
      </div>

      {error && (
        <div className="panel">
          <p className="error-text">
            Could not load the bills: {error.message}. If this mentions a missing column, migration 077 hasn&apos;t been run yet.
          </p>
        </div>
      )}

      {!error && (
        <div className="panel" style={{ padding: '12px 16px' }}>
          <h2 style={{ fontSize: 15 }}>Months<span className="panel-count">{list.length}</span></h2>
          {list.length === 0 ? (
            <div className="empty-state">No bills yet.{canManage ? ' Pick a month above to create the first draft.' : ''}</div>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Month</th>
                    <th>Status</th>
                    <th className="num">Site lines</th>
                    <th className="num">Adjustments</th>
                    <th className="num">Total (£, ex VAT)</th>
                    <th>Last worked out / locked</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((r) => (
                    <tr key={r.id}>
                      <td><a href={`/billing/runs/${r.monthKey}`}>{monthLabel(r.monthKey)}</a></td>
                      <td>
                        <span className={`status-pill status-${r.status === 'locked' ? 'done' : 'warn'}`}>
                          {r.status === 'locked' ? 'Locked' : 'Draft'}
                        </span>
                      </td>
                      <td className="num">{formatPence(r.lines_pence)}</td>
                      <td className="num">{formatPence(r.adjustments_pence)}</td>
                      <td className="num"><strong>{formatPence(r.total_pence)}</strong></td>
                      <td>
                        {r.status === 'locked'
                          ? `Locked by ${r.locked_by_name || 'someone'}, ${formatDateTime(r.locked_at)}`
                          : r.calculated_at ? formatDateTime(r.calculated_at) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
