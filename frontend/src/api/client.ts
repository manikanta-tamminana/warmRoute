import type { ApiErrorBody, Page } from '@warmroute/shared';
import { session } from '../auth/session';

const BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: { field: string; issue: string }[],
    public requestId?: string,
  ) {
    super(message);
  }
}

export type AuthMode = 'coordinator' | 'volunteer' | 'auto';

interface Opts {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
  /** 'auto' (default) sends the coordinator key when signed in; 'volunteer' sends volunteer headers. */
  auth?: AuthMode;
}

export async function api<T>(method: string, path: string, opts: Opts = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.auth === 'volunteer') {
    const v = session.getVolunteer();
    if (v) {
      headers['X-Volunteer-Id'] = v.id;
      headers['X-Volunteer-Token'] = v.token;
    }
  } else {
    const k = session.getCoordinatorKey();
    if (k) headers['X-Coordinator-Key'] = k;
  }
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined && v !== '') qs.set(k, String(v));
  const url = `${BASE}${path}${qs.size ? `?${qs}` : ''}`;
  let res: Response;
  try {
    res = await fetch(url, { method, headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach the WarmRoute API. Is the backend running?');
  }
  if (res.status === 204) return undefined as T;
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON body */
  }
  if (!res.ok) {
    // A stale/revoked coordinator key would make even public reads fail with 401: drop it.
    if (res.status === 401 && headers['X-Coordinator-Key']) window.dispatchEvent(new Event('wr:coordinator-invalid'));
    const e = (json as ApiErrorBody | null)?.error;
    throw new ApiError(res.status, e?.code ?? 'ERROR', e?.message ?? `Request failed (${res.status})`, e?.details, e?.requestId);
  }
  return json as T;
}

export const get = <T>(path: string, query?: Opts['query'], auth?: AuthMode) => api<T>('GET', path, { query, auth });
export const post = <T>(path: string, body?: unknown, auth?: AuthMode) => api<T>('POST', path, { body, auth });

/** Follow nextCursor until exhausted (bounded) and return all items. */
export async function getAll<T>(path: string, query: Opts['query'] = {}, maxPages = 10): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < maxPages; i++) {
    const page = await get<Page<T>>(path, { ...query, limit: 100, cursor });
    out.push(...page.items);
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return out;
}

export function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    const d = e.details?.map((x) => `${x.field}: ${x.issue}`).join('; ');
    return d ? `${e.message} (${d})` : e.message;
  }
  return e instanceof Error ? e.message : 'Unexpected error';
}
