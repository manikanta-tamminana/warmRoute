import { useState } from 'react';
import { TASK_STATUSES, type TaskStatus } from '@warmroute/shared';
import { TaskRow } from '../components/TaskRow';
import { Empty, ErrorState, PageHeader, Skeleton } from '../components/ui';
import { loadTasks, useShelters } from '../hooks/useData';
import { useAsync } from '../hooks/useAsync';

export default function DeliveriesPage() {
  const [status, setStatus] = useState<TaskStatus | ''>('');
  const shelters = useShelters();
  const tasks = useAsync(() => loadTasks(status ? { status } : {}), [status]);
  return (
    <div className="space-y-4">
      <PageHeader title="Deliveries" subtitle="Public delivery tracking.">
        <button className="btn-secondary" onClick={tasks.reload}>Refresh</button>
      </PageHeader>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
        {(['', ...TASK_STATUSES.filter((s) => s !== 'CANCELLED')] as const).map((s) => (
          <button key={s || 'all'} aria-pressed={status === s} onClick={() => setStatus(s)}
            className={`rounded-full border px-3 py-1 text-sm font-medium ${status === s ? 'border-frost-700 bg-frost-700 text-white' : 'border-frost-500 bg-white text-frost-700 hover:bg-ice-100'}`}>
            {s ? s.replace(/_/g, ' ') : 'All'}
          </button>
        ))}
      </div>
      {tasks.loading && !tasks.data && <Skeleton />}
      {tasks.error != null && <ErrorState error={tasks.error} onRetry={tasks.reload} />}
      {tasks.data?.length === 0 && <Empty>No deliveries yet. They appear after an allocation run.</Empty>}
      <ul className="space-y-3">{tasks.data?.map((t) => <TaskRow key={t.taskId} t={t} shelter={shelters.name(t.shelterId)} />)}</ul>
    </div>
  );
}
