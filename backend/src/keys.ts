import { ULID_REGEX } from '@warmroute/shared';
import { badRequest } from './errors.js';

/** Any id placed in a key must be a strict ULID so a crafted id cannot address another item type. */
export function assertUlid(id: string, field = 'id'): string {
  if (!ULID_REGEX.test(id)) throw badRequest('Malformed id', [{ field, issue: 'must be a valid id' }]);
  return id;
}

export const key = {
  donor: (id: string) => ({ PK: `DONOR#${id}`, SK: 'META' }),
  donation: (donorId: string, id: string) => ({ PK: `DONOR#${donorId}`, SK: `DON#${id}` }),
  shelter: (id: string) => ({ PK: `SHELTER#${id}`, SK: 'META' }),
  request: (id: string) => ({ PK: `REQ#${id}`, SK: 'META' }),
  allocation: (reqId: string, id: string) => ({ PK: `REQ#${reqId}`, SK: `ALLOC#${id}` }),
  lot: (id: string) => ({ PK: `LOT#${id}`, SK: 'META' }),
  task: (id: string) => ({ PK: `TASK#${id}`, SK: 'META' }),
  volunteer: (id: string) => ({ PK: `VOL#${id}`, SK: 'META' }),
  run: (id: string) => ({ PK: `RUN#${id}`, SK: 'META' }),
};

export const gsi = {
  donors: 'DONORS',
  shelters: 'SHELTERS',
  volunteers: 'VOLUNTEERS',
  runs: 'RUNS',
  reqStatus: (s: string) => `REQSTATUS#${s}`,
  reqShelter: (id: string) => `REQSHELTER#${id}`,
  invCat: (c: string) => `INVCAT#${c}`,
  taskStatus: (s: string) => `TASKSTATUS#${s}`,
  taskVol: (id: string) => `TASKVOL#${id}`,
  auditDay: (day: string) => `AUDITDAY#${day}`,
};

export const auditPk = (entityType: string, entityId: string) => `AUDIT#${entityType}#${entityId}`;

/** Remove table/index key attributes (and secrets) before returning an item. */
const INTERNAL = new Set(['PK', 'SK', 'GSI1PK', 'GSI1SK', 'GSI2PK', 'GSI2SK', 'tokenHash', 'entity']);
export function strip<T = Record<string, unknown>>(item: Record<string, unknown>): T {
  return Object.fromEntries(Object.entries(item).filter(([k]) => !INTERNAL.has(k))) as T;
}
