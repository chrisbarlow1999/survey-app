import { ProjectBoardView } from '../../../../components/views/ProjectBoardView';

export const dynamic = 'force-dynamic';

// Content jobs (migration 066), on the same board as screens projects with
// their own columns.
export default function ContentBoardPage({ searchParams }) {
  return <ProjectBoardView searchParams={searchParams} kind="content" />;
}
