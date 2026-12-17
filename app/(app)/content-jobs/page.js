import { ProjectListView } from '../../../components/views/ProjectListView';

export const dynamic = 'force-dynamic';

// Content jobs (migration 066): projects with kind = 'content', in the same
// list as screens projects with their own stages.
export default function ContentJobsPage({ searchParams }) {
  return <ProjectListView searchParams={searchParams} kind="content" />;
}
