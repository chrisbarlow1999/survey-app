'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { createClient } from '../lib/supabaseClient';
import { LogoutButton } from './LogoutButton';
import { ThemeToggle } from './ThemeToggle';
import { buildNav } from '../lib/nav';

function isActive(pathname, href) {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(href + '/');
}

function isGroupActive(pathname, group) {
  return group.children.some((c) => isActive(pathname, c.href));
}

// Within a group, only the most specific match is highlighted — on
// /projects/screens that's Screen Pipeline, not Projects as well.
function activeChildHref(pathname, children) {
  let best = null;
  for (const c of children) {
    if (isActive(pathname, c.href) && (!best || c.href.length > best.length)) best = c.href;
  }
  return best;
}

// Whichever group holds the page you're on starts open; the rest start closed.
function initialExpandedGroups(navItems, pathname) {
  const initial = new Set();
  navItems.forEach((item) => {
    if (item.children && isGroupActive(pathname, item)) initial.add(item.label);
  });
  return initial;
}

// checkSession: only set by the public layout. Public pages (/, /install) stay
// fully static server-side on purpose — no auth check there, so a logged-in
// admin visiting them would otherwise see the stripped-down public nav. This
// does a cheap client-side session check after the static page has already
// loaded, and swaps in the full nav if one's found. Costs nothing for the
// anonymous majority (no session → no swap, no extra network call).
export function AppShell({ navItems, footer, checkSession, role, children }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [sessionNav, setSessionNav] = useState(null);
  const [sessionRole, setSessionRole] = useState(null);
  const [accountName, setAccountName] = useState(null);
  const [expandedGroups, setExpandedGroups] = useState(() => initialExpandedGroups(navItems, pathname));

  useEffect(() => {
    if (!checkSession) return;
    let cancelled = false;
    const supabase = createClient();
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session || cancelled) return;
      const { data: profile } = await supabase.from('profiles').select('role, full_name, email').eq('id', session.user.id).single();
      if (cancelled) return;
      const upgraded = buildNav(profile?.role || 'user');
      setSessionNav(upgraded);
      setSessionRole(profile?.role || 'user');
      // The public nav only had Forms, so a group that's now active (never on a
      // public page today, but true if one moves) would otherwise stay shut.
      setExpandedGroups(initialExpandedGroups(upgraded, pathname));
      setAccountName(profile?.full_name || profile?.email || null);
    });
    return () => { cancelled = true; };
  }, [checkSession]);

  const items = sessionNav || navItems;
  const activeFooter = sessionNav ? <LogoutButton name={accountName} /> : footer;
  // checkSession is only set by the public layout, so its absence means we're
  // inside the gated app and there is definitely a session. On a public page,
  // sessionNav appears once the client-side check finds one. Anonymous
  // visitors get no search box — they have nothing they're allowed to search.
  const authed = !checkSession || Boolean(sessionNav);
  // Engineers (migration 057) can't see projects or records, so a search box
  // would only ever come back empty for them.
  const canSearch = authed && (sessionRole || role) !== 'engineer';

  function toggleGroup(label) {
    setExpandedGroups((s) => {
      const next = new Set(s);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });
  }

  return (
    // The role as a class, so pages can hide what a role never sees — e.g.
    // client viewers get no "internal-only" boxes (their values come back
    // blank anyway, migration 061).
    <div className={`shell${(sessionRole || role) ? ` role-${sessionRole || role}` : ''}`}>
      <button className="sidebar-toggle no-print" onClick={() => setOpen((o) => !o)} aria-label="Toggle menu">
        <span></span><span></span><span></span>
      </button>

      <aside className={`sidebar no-print${open ? ' open' : ''}`}>
        <a href="/" className="brand">
          <img className="mark logo-for-light" src="/brand/sf-logo-grey.png" alt="" width="546" height="478" />
          <img className="mark logo-for-dark" src="/brand/sf-logo-white.png" alt="" width="546" height="478" />
          ScreenFlow
        </a>
        {canSearch && (
          <form className="sidebar-search" method="get" action="/search" role="search">
            <input
              type="search"
              name="q"
              placeholder="Search everything…"
              aria-label="Search projects, sites and records"
            />
          </form>
        )}
        <nav>
          {items.map((item) => {
            if (item.children) {
              const groupActive = isGroupActive(pathname, item);
              const activeHref = activeChildHref(pathname, item.children);
              const expanded = expandedGroups.has(item.label);
              return (
                <div className="sidebar-group" key={item.label}>
                  <button
                    type="button"
                    className={`sidebar-group-toggle${groupActive ? ' active' : ''}`}
                    onClick={() => toggleGroup(item.label)}
                    aria-expanded={expanded}
                  >
                    {item.label}
                    <span className={`sidebar-group-chevron${expanded ? ' open' : ''}`}>&#9656;</span>
                  </button>
                  {expanded && (
                    <div className="sidebar-group-children">
                      {item.children.map((child) => (
                        <a
                          key={child.href}
                          href={child.href}
                          className={child.href === activeHref ? 'active' : ''}
                          onClick={() => setOpen(false)}
                        >
                          {child.label}
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              );
            }
            return (
              <a
                key={item.href}
                href={item.href}
                className={isActive(pathname, item.href) ? 'active' : ''}
                onClick={() => setOpen(false)}
              >
                {item.label}
              </a>
            );
          })}
        </nav>
        <div className="sidebar-footer">
          <ThemeToggle />
          {activeFooter}
        </div>
      </aside>

      {open && <div className="sidebar-backdrop no-print" onClick={() => setOpen(false)} />}

      <div className="shell-content">{children}</div>
    </div>
  );
}
