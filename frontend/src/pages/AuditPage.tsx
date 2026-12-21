import { useState } from 'react';
import type { AuditEvent, Page } from '@warmroute/shared';
import { get } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { AUDIT_TYPES, auditLabel, AuditList } from '../components/AuditList';
import { Empty, ErrorState, FilterChips, PageHeader, RefreshButton, SignInPrompt, Skeleton } from '../components/ui';
import { useAsync } from '../hooks/useAsync';

export default function AuditPage() {
  const { coordinator } = useAuth();
  if (!coordinator)
    return (
      <div>
        <PageHeader title="Audit history" />
        <SignInPrompt what="The audit history is coordinator-only." />
      </div>
    );
  return <AuditView />;
}

function AuditView() {
  const [type, setType] = useState<string>('');
  const feed = useAsync(() => get<Page<AuditEvent>>('/v1/audit', { entityType: type || undefined, limit: 100 }), [type]);
  const items = feed.data?.items ?? [];
  return (
    <div className="space-y-5">
      <PageHeader title="Audit history" subtitle="Every committed state change is recorded once, immutably. Newest first, covering the last 7 days.">
        <RefreshButton onClick={feed.reload} loading={feed.loading} />
      </PageHeader>
      <FilterChips label="Filter by event type" options={['', ...AUDIT_TYPES]} value={type} onChange={setType} format={(t) => (t ? auditLabel(t) : 'All events')} />
      {feed.loading && !feed.data && <Skeleton rows={4} />}
      {feed.error != null && <ErrorState error={feed.error} onRetry={feed.reload} />}
      {feed.data && items.length === 0 && <Empty icon="history">No audit events{type ? ` of type ${auditLabel(type)}` : ''} in the last 7 days.</Empty>}
      {items.length > 0 && (
        <section className={`card transition-opacity ${feed.loading ? 'opacity-60' : ''}`} aria-label="Audit events">
          <p className="mb-4 text-xs text-slate-600">Showing the latest {items.length} {items.length === 1 ? 'event' : 'events'}.</p>
          <AuditList events={items} className="max-h-[70vh]" />
        </section>
      )}
    </div>
  );
}
