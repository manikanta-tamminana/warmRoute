import type { z } from 'zod';

/** Client-side validation with the shared Zod schemas; returns a readable error list. */
export function validate<S extends z.ZodTypeAny>(schema: S, value: unknown): { ok: true; data: z.infer<S> } | { ok: false; errors: string[] } {
  const r = schema.safeParse(value);
  if (r.success) return { ok: true, data: r.data };
  return { ok: false, errors: r.error.issues.map((i) => `${i.path.join('.') || 'form'}: ${i.message}`) };
}
