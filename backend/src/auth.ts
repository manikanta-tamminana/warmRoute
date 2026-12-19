import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { GetCommand } from '@aws-sdk/lib-dynamodb';
import type { Ctx } from './context.js';
import { unauthorized } from './errors.js';
import { ULID_REGEX } from '@warmroute/shared';
import { key } from './keys.js';

export type Headers = Record<string, string | undefined>;

const sha256 = (value: string) => createHash('sha256').update(value).digest();
export const hashToken = (token: string) => sha256(token).toString('hex');
export const generateToken = () => randomBytes(32).toString('base64url');

/** Constant-time string comparison (compares fixed-length digests). */
export function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(sha256(a), sha256(b));
}

/**
 * Coordinator check. Fails closed: if no secret is configured nothing authenticates.
 * Returns true for a valid key, false when the header is absent, and throws 401 when it is
 * present but wrong (contract: any request carrying an invalid key is rejected).
 */
export function checkCoordinator(ctx: Ctx, headers: Headers): boolean {
  const presented = headers['x-coordinator-key'];
  if (presented === undefined || presented === '') return false;
  const secret = ctx.config.coordinatorKey;
  if (!secret || !safeEqual(presented, secret)) throw unauthorized();
  return true;
}

export function requireCoordinator(ctx: Ctx, headers: Headers): void {
  if (!checkCoordinator(ctx, headers)) throw unauthorized();
}

const DUMMY_HASH = hashToken('warmroute-dummy-token');

/** Returns the authenticated volunteer id and the hash that was presented. */
export async function authenticateVolunteer(
  ctx: Ctx,
  headers: Headers,
): Promise<{ volunteerId: string; presentedHash: string }> {
  const id = headers['x-volunteer-id'];
  const token = headers['x-volunteer-token'];
  if (!id || !token || !ULID_REGEX.test(id)) throw unauthorized();
  const presentedHash = hashToken(token);
  const res = await ctx.doc.send(
    new GetCommand({ TableName: ctx.config.tableName, Key: key.volunteer(id), ConsistentRead: true }),
  );
  const stored = typeof res.Item?.tokenHash === 'string' ? res.Item.tokenHash : undefined;
  // Always compare, even for unknown volunteers, so timing does not reveal which ids exist.
  const match = safeEqual(presentedHash, stored ?? DUMMY_HASH);
  if (!res.Item || !stored || !match) throw unauthorized();
  return { volunteerId: id, presentedHash };
}
