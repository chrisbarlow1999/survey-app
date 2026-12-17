import { ProjectBoardView } from '../../../../components/views/ProjectBoardView';

export const dynamic = 'force-dynamic';

// Screens projects. The board itself is shared with content jobs
// (components/views/ProjectBoardView.js).
export default function ProjectBoardPage({ searchParams }) {
  return <ProjectBoardView searchParams={searchParams} kind="screens" />;
}
