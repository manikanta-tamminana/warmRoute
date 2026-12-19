import { useState } from 'react';
import { TASK_STATUSES, type TaskStatus } from '@warmroute/shared';
import { post, errorText } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../components/Toast';
import { TaskRow } from '../components/TaskRow';
import { Empty, ErrorState, PageHeader, Skeleton } from '../components/ui';
import { loadTasks, useShelters } from '../hooks/useData';
import { useAsync } from '../hooks/useAsync';

export default function DeliveriesPage() {
  const [status, setStatus] = useState<TaskStatus | ''>('');
  const shelters = useShelters();
  const { coordinator } = useAuth();
  const toast = useToast();
  const [busyId, setBusyId] = useState('');
  async function unassign(id: string) {
    if (!window.confirm('Return this delivery to OPEN? The current volunteer loses it.')) return;
    setBusyId(id);
    try {
      await post(`/v1/tasks/${id}/unassign`);
      toast('success', 'Delivery returned to the open pool');
      tasks.reload();
    } catch (x) {
      toast('error', errorText(x));
    } finally {
      setBusyId('');
    }
  }
  const tasks = useAsync(() => loadTasks(status ? { status } : {}), [status]);
  return (
    <div className="space-y-4">
      <PageHeader title="Deliveries" subtitle={coordinator ? 'Delivery tracking. Coordinators can unassign a stuck claimed delivery.' : 'Public delivery tracking.'}>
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
      <ul className="space-y-3">{tasks.data?.map((t) => <TaskRow key={t.taskId} t={t} shelter={shelters.name(t.shelterId)}
        actions={coordinator && (t.status === 'CLAIMED' || t.status === 'IN_TRANSIT') ? <button className="btn-secondary" disabled={busyId === t.taskId} onClick={() => unassign(t.taskId)}>Unassign</button> : undefined} />)}</ul>
    </div>
  );
}
