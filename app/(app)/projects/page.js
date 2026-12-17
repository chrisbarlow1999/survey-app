import { ProjectListView } from '../../../components/views/ProjectListView';

export const dynamic = 'force-dynamic';

// Screens projects. The list itself is shared with content jobs
// (components/views/ProjectListView.js).
export default function ProjectsPage({ searchParams }) {
  return <ProjectListView searchParams={searchParams} kind="screens" />;
}
