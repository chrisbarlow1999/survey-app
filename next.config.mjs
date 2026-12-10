// Security headers on every page (December 2026 security review).
//
//   frame-ancestors 'self' / X-Frame-Options SAMEORIGIN
//     Only this site may show its pages inside a frame. Stops another website
//     loading, say, a client's quote approval page invisibly and tricking
//     someone into clicking Approve ("clickjacking"). The board's project
//     pop-up frames our own pages, which this still allows.
//   X-Content-Type-Options nosniff
//     Browsers use the file type we send, never a guess, so an uploaded file
//     can't be run as something else.
//   Referrer-Policy
//     Other sites see only our domain, never a full address (tracking,
//     approval and quote links carry their token in the address).
//   Permissions-Policy
//     The site never needs the microphone or location; the camera is allowed
//     for our own pages (photo capture on the engineer forms).
//
// The office events screen (public/screen/) is left out of the frame rules:
// the signage software may show it inside its own frame.
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
];

const frameHeaders = [
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
];

const nextConfig = {
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // Everything except the events screen.
      { source: '/((?!screen/).*)', headers: frameHeaders },
    ];
  },
};

export default nextConfig;
