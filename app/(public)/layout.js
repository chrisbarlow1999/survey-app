import { AppShell } from '../../components/AppShell';
import { PUBLIC_NAV } from '../../lib/nav';

// Every public page: the engineer forms (survey, install, visit), client
// request and self-survey forms, tracking, approvals, quotes and sign-in.
// The logo banner sits above each one, so it shows on a phone too, where the
// sidebar (and its logo) is folded away.
export default function PublicLayout({ children }) {
  return (
    <AppShell navItems={PUBLIC_NAV} footer={<a href="/login" className="sidebar-footer-link">Login</a>} checkSession>
      <div className="public-brand">
        <img className="logo-for-light" src="/brand/sf-logo-grey.png" alt="ScreenFlow" width="546" height="478" />
        <img className="logo-for-dark" src="/brand/sf-logo-white.png" alt="ScreenFlow" width="546" height="478" />
      </div>
      {children}
    </AppShell>
  );
}
