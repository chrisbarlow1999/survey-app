import { ProjectListView } from '../../../components/views/ProjectListView';

export const dynamic = 'force-dynamic';

// General projects (migration 069): anything that isn't an install or content.
// The same list as install projects, with its own stages.
export default function GeneralProjectsPage({ searchParams }) {
  return <ProjectListView searchParams={searchParams} kind="general" />;
}
