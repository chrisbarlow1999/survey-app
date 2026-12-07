import './globals.css';
import { SeasonalTheme } from '../components/SeasonalTheme';

export const metadata = {
  title: 'ScreenFlow',
  description: 'Surveys, installs, engineer visits and project management for digital signage',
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
