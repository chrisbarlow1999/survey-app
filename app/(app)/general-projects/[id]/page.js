import ProjectPage from '../../projects/[id]/page';

export const dynamic = 'force-dynamic';

// A general project's own address (migration 069), so the sidebar shows it
// under Projects rather than Installs. Same page as every other kind; one
// opened at the wrong address is sent to the right one.
export default function GeneralProjectPage({ params, searchParams }) {
  return <ProjectPage params={params} searchParams={searchParams} routeKind="general" />;
}
