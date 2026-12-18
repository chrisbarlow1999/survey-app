import { ProjectBoardView } from '../../../../components/views/ProjectBoardView';

export const dynamic = 'force-dynamic';

// General projects (migration 069) on the shared board, with their own columns.
export default function GeneralProjectsBoardPage({ searchParams }) {
  return <ProjectBoardView searchParams={searchParams} kind="general" />;
}
