import { useState } from 'react';
import { TASK_STATUSES, type TaskStatus } from '@warmroute/shared';
import { AnimatedNumber } from '../components/ui';
import { post, errorText } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../components/Toast';
import { TaskRow } from '../components/TaskRow';
import { Busy, Empty, ErrorState, FilterChips, PageHeader, RefreshButton, Skeleton } from '../components/ui';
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
  // One load of every delivery; the status chips filter it locally so the stage counts stay visible.
  const tasks = useAsync(() => loadTasks(), []);
  const all = tasks.data ?? [];
  const shown = status ? all.filter((t) => t.status === status) : all;
  const count = (s: TaskStatus) => all.filter((t) => t.status === s).length;
  return (
    <div className="space-y-4">
      <PageHeader title="Deliveries" subtitle={coordinator ? 'Delivery tracking. Coordinators can unassign a stuck claimed delivery.' : 'Public delivery tracking.'}>
        <RefreshButton onClick={tasks.reload} loading={tasks.loading} />
      </PageHeader>
      {tasks.data && (
        <ol aria-label="Deliveries by stage" className="stagger grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(['OPEN', 'CLAIMED', 'IN_TRANSIT', 'DELIVERED'] as const).map((s, i) => (
            <li key={s} className="card flex items-center gap-3 !p-3.5">
              <span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-full bg-ice-100 text-sm font-bold text-frost-700">{i + 1}</span>
              <div>
                <p className="text-xl font-bold tabular-nums text-frost-900"><AnimatedNumber value={count(s)} /></p>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{s.replace(/_/g, ' ')}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
      <FilterChips label="Filter by status" options={['', ...TASK_STATUSES.filter((s) => s !== 'CANCELLED')]} value={status} onChange={setStatus} format={(s) => (s ? s.replace(/_/g, ' ') : 'All')} />
      {tasks.loading && !tasks.data && <Skeleton />}
      {tasks.error != null && <ErrorState error={tasks.error} onRetry={tasks.reload} />}
      {tasks.data && shown.length === 0 && <Empty icon="truck">{status ? `No ${status.replace(/_/g, ' ').toLowerCase()} deliveries.` : 'No deliveries yet. They appear after an allocation run.'}</Empty>}
      <ul key={status} className={`stagger space-y-3 transition-opacity ${tasks.loading ? 'opacity-60' : ''}`}>{shown.map((t) => <TaskRow key={t.taskId} t={t} shelter={shelters.name(t.shelterId)}
        actions={coordinator && (t.status === 'CLAIMED' || t.status === 'IN_TRANSIT') ? <button className="btn-secondary" disabled={busyId === t.taskId} onClick={() => unassign(t.taskId)}>{busyId === t.taskId && <Busy />}Unassign</button> : undefined} />)}</ul>
    </div>
  );
}
