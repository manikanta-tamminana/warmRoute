import type { DeliveryTask, Shelter, SupplyRequest } from '@warmroute/shared';
import { getAll } from '../api/client';
import { useAsync } from './useAsync';

export function useShelters() {
  const s = useAsync(() => getAll<Shelter>('/v1/shelters'), []);
  const byId = new Map((s.data ?? []).map((x) => [x.shelterId, x]));
  return { ...s, byId, name: (id: string) => byId.get(id)?.name ?? id };
}
export const loadRequests = (q: { status?: string; shelterId?: string } = {}) => getAll<SupplyRequest>('/v1/requests', q);
export const loadTasks = (q: { status?: string; volunteerId?: string } = {}) => getAll<DeliveryTask>('/v1/tasks', q);
