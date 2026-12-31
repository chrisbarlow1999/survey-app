'use client';

import { useCallback, useEffect, useState } from 'react';
import { ProjectPeek } from './ProjectPeek';
import { useRouter } from 'next/navigation';
import { createClient } from '../lib/supabaseClient';
import { logProjectActivity } from '../lib/logProjectActivity';
import { formatDate } from '../lib/formatDate';
import { lastInstallDay } from '../lib/installDays';
import { statusesFor, statusLabel, isClosed, completionRefusal } from '../lib/projectStatus';
import { screenTotals } from '../lib/screenCount';
import { projectHref } from '../lib/projectBackLink';
import { projectClientLabel } from '../lib/sectors';

// Kanban board, one column per status. Drag a card to a new column to move the
// project — the same thing as changing its status on the detail page, and it
// writes the same activity line, so the trail doesn't depend on which screen
// you happened to use.
//
// Cards keep their column's order from the server (due date, then newest); there's
// no manual ordering within a column. Planner has that, but it's the part of a
// board people fiddle with rather than use.
// kind: 'screens' (default) or 'content' (migration 066), for its own columns.
// stageNames: custom stage names (migration 070), general projects only.
export function ProjectBoard({ projects, actorName, canEdit, params, closedWindowDays, kind = 'screens', basePath = '/projects/board', stageNames }) {
  const STATUSES = statusesFor(kind, stageNames);
  const supabase = createClient();
  const router = useRouter();
  const [dragId, setDragId] = useState(null);
  const [overStatus, setOverStatus] = useState(null);
  const [savingId, setSavingId] = useState(null);
  const [error, setError] = useState('');
  // The project open in the pop-up (ProjectPeek), as an index into peekItems.
  const [peekIndex, setPeekIndex] = useState(null);
  const closePeek = useCallback(() => {
    setPeekIndex(null);
    // Whatever was changed in the pop-up shows on the cards.
    router.refresh();
  }, [router]);
  // Archive columns the person has opened (see the render below).
  const [openArchives, setOpenArchives] = useState([]);
  useEffect(() => {
    try { setOpenArchives(JSON.parse(localStorage.getItem('board-open-archives') || '[]')); } catch { /* none */ }
  }, []);
  function toggleArchive(key) {
    setOpenArchives((prev) => {
      const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key];
      try { localStorage.setItem('board-open-archives', JSON.stringify(next)); } catch { /* this visit only */ }
      return next;
    });
  }
  // Holds the order a click just produced, so a card moves the instant you
  // press the arrow instead of after the server round trip. Cleared as soon as
  // fresh props arrive, which is the real order taking over again.
  const [localOrder, setLocalOrder] = useState(null);
  useEffect(() => { setLocalOrder(null); }, [projects]);

  const columns = STATUSES.map((s) => {
    let cards = projects.filter((p) => p.status === s.key);
    const pending = localOrder && localOrder.status === s.key ? localOrder.ids : null;
    if (pending) {
      const byId = new Map(cards.map((c) => [c.id, c]));
      cards = pending.map((id) => byId.get(id)).filter(Boolean);
    }
    // Screens per column is the management read on the board: which stage is
    // carrying the hardware, not just which stage is carrying the most jobs.
    const { total, unestimated } = screenTotals(cards);
    return { ...s, cards, screens: total, unestimated };
  });

  // Every card you can see, in board order (left to right, top to bottom), so
  // Previous / Next in the pop-up walk the board the way you read it.
  const peekItems = columns
    .filter((col) => !(isClosed(col.key) && !openArchives.includes(col.key)))
    .flatMap((col) => col.cards)
    .map((p) => ({ id: p.id, title: p.title, href: projectHref(p.id, basePath, params) }));

  // A project saved with a status no longer in the list would otherwise vanish
  // from the board entirely — surface it rather than lose it.
  const known = new Set(STATUSES.map((s) => s.key));
  const orphans = projects.filter((p) => !known.has(p.status));

  // Up/down rather than drag-to-reorder. The existing drag drops onto a
  // column, and turning every card into its own drop target is a lot of
  // fiddly hit-testing for something two buttons do unambiguously — and these
  // work with a keyboard, which a drag never has.
  async function nudge(column, index, delta) {
    if (!canEdit) return;
    const target = index + delta;
    if (target < 0 || target >= column.cards.length) return;

    const ids = column.cards.map((c) => c.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];

    setLocalOrder({ status: column.key, ids });
    setSavingId(column.cards[index].id);
    setError('');

    // The whole column is renumbered, not just the two that swapped: a column
    // where some cards have a position and some don't would order half by hand
    // and half by due date, which is impossible to reason about.
    const { data, error: rpcErr } = await supabase.rpc('set_board_order', { p_ids: ids });
    setSavingId(null);

    if (rpcErr) {
      console.error(rpcErr);
      setError('Could not save that order.');
      setLocalOrder(null);
      return;
    }
    // The function returns how many rows it actually updated. RLS refuses
    // silently, so a zero here is the difference between "saved" and "looked
    // like it saved until you reloaded".
    if (Number(data) < ids.length) {
      setError('Some of those projects could not be reordered — you may not have edit access to them.');
      setLocalOrder(null);
      return;
    }
    router.refresh();
  }

  async function moveTo(project, status) {
    if (!canEdit || project.status === status) return;
    setSavingId(project.id);
    setError('');
    const { error: updErr } = await supabase.from('projects').update({ status }).eq('id', project.id);
    if (updErr) {
      console.error(updErr);
      setError(completionRefusal(updErr) || 'Could not move that project.');
      setSavingId(null);
      return;
    }
    await logProjectActivity(supabase, {
      projectId: project.id,
      actorName,
      action: 'Status changed',
      detail: `${statusLabel(project.status, stageNames)} → ${statusLabel(status, stageNames)}`,
    });
    setSavingId(null);
    router.refresh();
  }

  function onDrop(e, status) {
    e.preventDefault();
    setOverStatus(null);
    const project = projects.find((p) => p.id === dragId);
    setDragId(null);
    if (project) moveTo(project, status);
  }

  function renderCard(p, index, column) {
    const done = p.taskDone;
    const total = p.taskTotal;
    // The booked install wins over the client's requested deadline: it's the
    // harder commitment, and showing both dates makes the card unreadable.
    const keyDate = p.install_date || p.due_date;
    // Only a booked install can be late, and only after its last day (migration
    // 054). The go-live date is a target, so passing it isn't flagged.
    const lateDate = p.install_date ? lastInstallDay(p) : null;
    const overdue = lateDate && !['complete', 'cancelled'].includes(p.status)
      && new Date(lateDate) < new Date(new Date().toDateString());
    return (
      <div
        key={p.id}
        className={`board-card${savingId === p.id ? ' saving' : ''}`}
        draggable={canEdit}
        onDragStart={(e) => {
          if (e.target.closest && e.target.closest('.board-reorder')) {
            e.preventDefault();
            return;
          }
          setDragId(p.id);
        }}
        onDragEnd={() => { setDragId(null); setOverStatus(null); }}
      >
        <div className="board-card-tags">
          {p.clients?.name && <span className="client-badge">{projectClientLabel(p)}</span>}
          {p.source === 'intake' && <span className="client-badge intake-badge">Request</span>}
        </div>
        {/* Carries the board and its filters, so the project's back link
            returns here rather than dumping you on the list. */}
        {/* A plain click opens the project in a pop-up over the board;
            Ctrl/Cmd/middle-click still opens the full page in a new tab. */}
        <a
          className="board-card-title"
          href={projectHref(p.id, basePath, params)}
          onClick={(e) => {
            if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            const i = peekItems.findIndex((x) => x.id === p.id);
            if (i < 0) return;
            e.preventDefault();
            setPeekIndex(i);
          }}
        >
          {p.title}
        </a>
        {p.site_location && <div className="board-card-site">{p.site_location}</div>}
        <div className="board-card-foot">
          {total > 0 && (
            <span className="board-chip" title={`${done} of ${total} tasks done`}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" /></svg>
              {done}/{total}
            </span>
          )}
          {p.noteCount > 0 && (
            <span className="board-chip" title={`${p.noteCount} note${p.noteCount === 1 ? '' : 's'}`}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 10a1.5 1.5 0 0 1-1.5 1.5H5l-3 2.5v-11A1.5 1.5 0 0 1 3.5 1.5h8.5A1.5 1.5 0 0 1 13.5 3z" /></svg>
              {p.noteCount}
            </span>
          )}
          {p.screen_count != null && (
            <span className="board-chip" title={`${p.screen_count} screen${p.screen_count === 1 ? '' : 's'}`}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 2.5h13v8h-13zM5.5 13.5h5M8 10.5v3" /></svg>
              {p.screen_count}
            </span>
          )}
          {keyDate && (
            <span className={`board-chip${overdue ? ' overdue' : ''}`} title={p.install_date ? 'Install date' : 'Due date'}>
              {p.install_date ? 'Install ' : ''}{formatDate(keyDate)}
            </span>
          )}
          <span className="board-card-owner" title={p.owner?.full_name || p.owner?.email || 'Unassigned'}>
            {initials(p.owner)}
          </span>
          {canEdit && column && column.cards.length > 1 && (
            <span className="board-reorder">
              <button
                type="button"
                aria-label={`Move ${p.title} up`}
                title="Move up"
                disabled={index === 0}
                onClick={() => nudge(column, index, -1)}
              >&#9650;</button>
              <button
                type="button"
                aria-label={`Move ${p.title} down`}
                title="Move down"
                disabled={index === column.cards.length - 1}
                onClick={() => nudge(column, index, 1)}
              >&#9660;</button>
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      {error && <p className="error-text">{error}</p>}
      {orphans.length > 0 && (
        <div className="archived-banner">
          {orphans.length} project{orphans.length === 1 ? ' has a status' : 's have statuses'} that
          {orphans.length === 1 ? ' is' : ' are'} no longer on the board
          ({[...new Set(orphans.map((o) => o.status))].join(', ')}). They still show in the list view.
        </div>
      )}
      <div className="board">
        {columns.map((col) => {
          // Complete and Cancelled are an archive at the end of the board:
          // folded down to a count until opened, but still a place to drop a
          // card. Which ones are open is remembered on this browser.
          const archive = isClosed(col.key);
          const folded = archive && !openArchives.includes(col.key);
          return (
            <div
              key={col.key}
              className={`board-col${archive ? ' board-col-archive' : ''}${folded ? ' folded' : ''}${overStatus === col.key ? ' drop-target' : ''}`}
              onDragOver={(e) => { if (canEdit) { e.preventDefault(); setOverStatus(col.key); } }}
              onDragLeave={() => setOverStatus((s) => (s === col.key ? null : s))}
              onDrop={(e) => onDrop(e, col.key)}
            >
              <div className="board-col-head">
                <span className={`board-col-dot tone-${col.tone}`} />
                {col.label}
                <span className="board-col-count">{col.cards.length}</span>
              </div>
              {col.hint && <div className="board-col-hint">{col.hint}</div>}
              {archive && (
                <button type="button" className="board-archive-toggle" onClick={() => toggleArchive(col.key)} aria-expanded={!folded}>
                  {folded ? `Show ${col.cards.length} archived` : 'Fold away'}
                </button>
              )}
              {kind === 'screens' && !folded && col.cards.length > 0 && (
                <div className="board-col-screens">
                  {col.screens} screen{col.screens === 1 ? '' : 's'}
                  {col.unestimated > 0 ? ` · ${col.unestimated} not estimated` : ''}
                </div>
              )}
              {!folded && (
                <div className="board-col-body">
                  {col.cards.map((p, i) => renderCard(p, i, col))}
                  {col.cards.length === 0 && <div className="board-col-empty">Nothing here</div>}
                </div>
              )}
              {folded && <div className="board-col-folded-note">Drop a card here to {col.key === 'cancelled' ? 'cancel' : col.key === 'finished' ? 'close' : 'complete'} it</div>}
              {/* The board only carries recent closures (see the board page);
                  say so, and point at the rest. */}
              {closedWindowDays && archive && (
                <a className="board-col-more" href={`${basePath.replace(/\/board$/, '')}?status=${col.key}`}>
                  Last {closedWindowDays} days · See all {col.label.toLowerCase()}
                </a>
              )}
            </div>
          );
        })}
      </div>

      {peekIndex !== null && (
        <ProjectPeek
          items={peekItems}
          index={peekIndex}
          onIndex={setPeekIndex}
          onClose={closePeek}
        />
      )}
    </>
  );
}

function initials(owner) {
  const name = owner?.full_name || owner?.email;
  if (!name) return '—';
  const parts = name.replace(/@.*$/, '').split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || '')).toUpperCase() || name[0].toUpperCase();
}
