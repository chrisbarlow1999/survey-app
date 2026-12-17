import './globals.css';
import { SeasonalTheme } from '../components/SeasonalTheme';

// The site's own address, for link previews: WhatsApp, Teams and the rest need
// the share image as a full URL. NEXT_PUBLIC_APP_URL if set in Vercel, else
// Vercel's production domain (a system variable it provides automatically).
const SITE_URL = process.env.NEXT_PUBLIC_APP_URL
  || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:3000');

export const metadata = {
  metadataBase: new URL(SITE_URL),
  title: 'ScreenFlow',
  description: 'Surveys, installs, engineer visits and project management for digital signage',
  // The picture shown when a link is shared (WhatsApp, Teams, iMessage...):
  // the grey-text logo on white, since the white tab icon vanishes on the
  // white preview card. Logo centred so a square crop still shows all of it.
  // Rename the file (or bump ?v=) if it changes: apps cache previews hard.
  openGraph: {
    type: 'website',
    siteName: 'ScreenFlow',
    title: 'ScreenFlow',
    description: 'Surveys, installs, engineer visits and project management for digital signage',
    images: [
      { url: '/brand/sf-share.png?v=1', width: 1200, height: 630, alt: 'ScreenFlow' },
      { url: '/brand/sf-share-square.png?v=1', width: 600, height: 600, alt: 'ScreenFlow' },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    images: ['/brand/sf-share.png?v=1'],
  },
  // The tab icon, named explicitly. Browsers cache tab icons hard, so if it
  // changes again give the file a new name (or bump ?v=) rather than
  // overwriting it, or people keep seeing the old one.
  //
  // Always the white-text logo on a transparent background (chosen to suit the
  // tab bar the team uses). The home-screen (apple) icon keeps its black tile:
  // iOS needs a solid background.
  icons: {
    icon: [
      { url: '/favicon.ico?v=4', sizes: '16x16 32x32 48x48' },
      { url: '/brand/sf-tab-icon.png?v=4', type: 'image/png', sizes: '192x192' },
      { url: '/brand/sf-tab-icon.svg?v=4', type: 'image/svg+xml', sizes: 'any' },
    ],
    shortcut: '/favicon.ico?v=4',
    apple: '/brand/sf-apple-icon.png?v=2',
  },
};

// Runs before the first paint, so someone who has chosen dark never sees a
// flash of the light theme while React hydrates. With nothing stored it leaves
// the attribute off entirely and the stylesheet falls back to the OS setting.
// Wrapped in try/catch because localStorage throws outright in some privacy
// modes rather than returning null.
//
// The same script also marks a page shown inside a frame — a project opened in
// the board's pop-up (components/ProjectPeek.js) — so the sidebar, back link
// and seasonal decorations are hidden from the first paint ([data-embedded]
// in globals.css).
const themeScript = `(function(){try{var t=localStorage.getItem('theme');if(t==='dark'||t==='light'){document.documentElement.dataset.theme=t;}}catch(e){}try{if(window.self!==window.top){document.documentElement.dataset.embedded='1';}}catch(e){document.documentElement.dataset.embedded='1';}})();`;

export default function RootLayout({ children }) {
  return (
    // suppressHydrationWarning: the script above mutates <html> before React
    // hydrates, so server and client markup differ by design.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        {children}
        <SeasonalTheme />
      </body>
    </html>
  );
}
