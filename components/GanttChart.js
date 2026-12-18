// A Gantt chart (migration 069): one row per item, a bar from its start date
// to its due date, a diamond for a milestone (a due date and no start), and a
// line for today. Plain HTML and CSS, no client JavaScript, so it renders on
// the server and prints.
//
// rows: [{
//   id, label, href?,         what the row is, and where clicking it goes
//   sub?,                     a second line under the label (owner, status)
//   start?, end?,             'YYYY-MM-DD'. Either one alone is fine.
//   tone?,                    'open' | 'active' | 'warn' | 'done': the bar colour
//   level?,                   0 for a project, 1 for a task under it (indented)
//   done?,                    struck through and faded
// }]
//
// The scale follows the span: days for a short project, weeks for a few
// months, months for anything longer, so a year-long programme still fits.

const DAY = 86400000;

function toDay(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return null;
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY;
}

function fromDay(n) {
  return new Date(n * DAY);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function shortDate(n) {
  const d = fromDay(n);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

export function GanttChart({ rows, emptyText = 'Nothing to chart yet. Add start and due dates to see bars here.', today: todayIso }) {
  const now = new Date();
  const today = todayIso ? toDay(todayIso) : Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY;

  const items = rows.map((r) => {
    const s = toDay(r.start);
    const e = toDay(r.end);
    const milestone = s == null && e != null;
    const start = s ?? e;
    const end = e ?? s;
    return { ...r, s: start, e: end != null && start != null && end < start ? start : end, milestone, dated: start != null };
  });
  const dated = items.filter((i) => i.dated);
  if (!dated.length) {
    return <div className="empty-state">{emptyText}</div>;
  }

  let min = Math.min(...dated.map((i) => i.s), today);
  let max = Math.max(...dated.map((i) => i.e), today);
  const span = max - min + 1;
  const scale = span <= 50 ? 'day' : span <= 220 ? 'week' : 'month';
  const dayWidth = scale === 'day' ? 30 : scale === 'week' ? 9 : 3.2;

  // Pad to whole units, so the header starts and ends on a boundary.
  if (scale === 'day') { min -= 2; max += 2; }
  if (scale === 'week') {
    min -= ((fromDay(min).getUTCDay() + 6) % 7) + 7; // back to a Monday, plus a week
    max += 13 - ((fromDay(max).getUTCDay() + 6) % 7);
  }
  if (scale === 'month') {
    const a = fromDay(min);
    min = Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), 1) / DAY;
    const b = fromDay(max);
    max = Date.UTC(b.getUTCFullYear(), b.getUTCMonth() + 2, 0) / DAY;
  }
  const days = max - min + 1;
  const width = Math.round(days * dayWidth);
  const x = (n) => (n - min) * dayWidth;

  // Header: months on top; days or week-start dates underneath.
  const months = [];
  for (let n = min; n <= max;) {
    const d = fromDay(n);
    const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / DAY;
    const end = Math.min(next, max + 1);
    months.push({ key: n, left: x(n), width: (end - n) * dayWidth, label: `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` });
    n = end;
  }
  const ticks = [];
  if (scale === 'day') {
    for (let n = min; n <= max; n += 1) {
      const dow = fromDay(n).getUTCDay();
      ticks.push({ key: n, left: x(n), width: dayWidth, label: String(fromDay(n).getUTCDate()), weekend: dow === 0 || dow === 6 });
    }
  } else if (scale === 'week') {
    for (let n = min; n <= max; n += 7) ticks.push({ key: n, left: x(n), width: 7 * dayWidth, label: shortDate(n) });
  }

  return (
    <div className="gantt">
      <div className="gantt-labels">
        <div className={`gantt-head${scale === 'month' ? ' single' : ''}`} />
        {items.map((r) => (
          <div className={`gantt-label level-${r.level || 0}${r.done ? ' done' : ''}`} key={r.id}>
            {r.href ? <a href={r.href}>{r.label}</a> : <span>{r.label}</span>}
            {r.sub && <span className="gantt-sub">{r.sub}</span>}
          </div>
        ))}
      </div>
      <div className="gantt-scroll">
        <div className="gantt-canvas" style={{ width }}>
          <div className={`gantt-head${scale === 'month' ? ' single' : ''}`}>
            <div className="gantt-months">
              {months.map((m) => (
                <div className="gantt-month" key={m.key} style={{ left: m.left, width: m.width }}>{m.width > 34 ? m.label : ''}</div>
              ))}
            </div>
            {ticks.length > 0 && (
              <div className="gantt-ticks">
                {ticks.map((t) => (
                  <div className={`gantt-tick${t.weekend ? ' weekend' : ''}`} key={t.key} style={{ left: t.left, width: t.width }}>{t.label}</div>
                ))}
              </div>
            )}
          </div>
          <div className="gantt-body">
            {/* Gridlines: weekends shaded on the day scale, a line per week or month otherwise. */}
            {scale === 'day' && ticks.filter((t) => t.weekend).map((t) => (
              <div className="gantt-weekend" key={t.key} style={{ left: t.left, width: t.width }} />
            ))}
            {(scale === 'month' ? months : ticks).map((t) => (
              <div className="gantt-gridline" key={`g${t.key}`} style={{ left: t.left }} />
            ))}
            {today >= min && today <= max && (
              <div className="gantt-today" style={{ left: x(today) + dayWidth / 2 }} title="Today" />
            )}
            {items.map((r) => {
              const title = `${r.label}: ${r.milestone ? `due ${shortDate(r.e)}` : r.dated ? `${shortDate(r.s)} – ${shortDate(r.e)}` : 'no dates'}`;
              return (
                <div className={`gantt-row level-${r.level || 0}`} key={r.id}>
                  {r.dated && r.milestone && (
                    <div className={`gantt-milestone tone-${r.tone || 'active'}${r.done ? ' done' : ''}`} style={{ left: x(r.e) + dayWidth / 2 }} title={title} />
                  )}
                  {r.dated && !r.milestone && (
                    <div
                      className={`gantt-bar tone-${r.tone || 'active'}${r.done ? ' done' : ''}${r.level ? ' task' : ''}`}
                      style={{ left: x(r.s), width: Math.max((r.e - r.s + 1) * dayWidth, 4) }}
                      title={title}
                    >
                      {(r.e - r.s + 1) * dayWidth > 70 ? <span>{shortDate(r.s)} – {shortDate(r.e)}</span> : null}
                    </div>
                  )}
                  {!r.dated && <span className="gantt-nodates">No dates</span>}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
