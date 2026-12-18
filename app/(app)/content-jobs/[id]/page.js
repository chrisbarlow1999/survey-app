import ProjectPage from '../../projects/[id]/page';

export const dynamic = 'force-dynamic';

// A content job's own address (migration 066 made content jobs projects with
// kind = 'content'). Same page as a screens project; being under
// /content-jobs is what makes the sidebar show it under Content. A screens
// project opened here is sent to /projects/<id>, and the other way round.
export default function ContentJobPage({ params, searchParams }) {
  return <ProjectPage params={params} searchParams={searchParams} routeKind="content" />;
}
