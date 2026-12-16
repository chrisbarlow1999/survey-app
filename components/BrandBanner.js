// The ScreenFlow logo banner: above every public form (app/(public)/layout.js)
// and at the top of each submitted survey, install and visit. Grey-text logo on
// light backgrounds, white-text on dark (.logo-for-* in globals.css). Hidden
// when printed, so the client reports keep their own cover.
//
// inPage: sits inside the page's <main>, which already has its own padding.
export function BrandBanner({ inPage = false }) {
  return (
    <div className={`public-brand no-print${inPage ? ' in-page' : ''}`}>
      <img className="logo-for-light" src="/brand/sf-logo-grey.png" alt="ScreenFlow" width="546" height="478" />
      <img className="logo-for-dark" src="/brand/sf-logo-white.png" alt="ScreenFlow" width="546" height="478" />
    </div>
  );
}
