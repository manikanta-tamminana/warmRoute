import { describe, expect, it } from 'vitest';
import { CATEGORIES, DonationCreateSchema, RequestCreateSchema, ShelterCreateSchema, ShelterUpdateSchema, TaskStatusUpdateSchema, ULID_REGEX } from '@warmroute/shared';

const ULID = '01HZX0000000000000000000AA';

describe('shared schemas', () => {
  it('has exactly the six approved categories', () => {
    expect([...CATEGORIES]).toEqual(['FOOD', 'DRINKING_WATER', 'CLOTHING', 'BLANKETS_BEDDING', 'HEATING_SUPPLIES', 'HYGIENE_SANITATION']);
  });
  it('rejects unknown categories and non-positive / fractional quantities', () => {
    const ok = { donorId: ULID, items: [{ category: 'FOOD', unit: 'kg', quantity: 5 }] };
    expect(DonationCreateSchema.safeParse(ok).success).toBe(true);
    for (const bad of [
      { category: 'MEDICINE', unit: 'kg', quantity: 5 }, { category: 'FOOD', unit: 'kg', quantity: 0 },
      { category: 'FOOD', unit: 'kg', quantity: -3 }, { category: 'FOOD', unit: 'kg', quantity: 1.5 },
      { category: 'FOOD', unit: 'kg', quantity: 100001 },
    ]) expect(DonationCreateSchema.safeParse({ ...ok, items: [bad] }).success).toBe(false);
  });
  it('rejects unknown fields and empty item lists', () => {
    expect(DonationCreateSchema.safeParse({ donorId: ULID, items: [], x: 1 }).success).toBe(false);
    expect(DonationCreateSchema.safeParse({ donorId: ULID, items: [{ category: 'FOOD', unit: 'kg', quantity: 1, price: 3 }] }).success).toBe(false);
  });
  it('validates shelter capacity and occupancy', () => {
    const s = { name: 'A', address: 'B', capacity: 10, occupants: 5, contact: 'c' };
    expect(ShelterCreateSchema.safeParse(s).success).toBe(true);
    expect(ShelterCreateSchema.safeParse({ ...s, capacity: 0 }).success).toBe(false);
    expect(ShelterCreateSchema.safeParse({ ...s, occupants: -1 }).success).toBe(false);
    expect(ShelterCreateSchema.safeParse({ ...s, occupants: 11 }).success).toBe(false);
    expect(ShelterUpdateSchema.safeParse({}).success).toBe(false);
  });
  it('requires a valid severity on requests', () => {
    expect(RequestCreateSchema.safeParse({ category: 'FOOD', quantity: 3, severity: 'HIGH' }).success).toBe(true);
    expect(RequestCreateSchema.safeParse({ category: 'FOOD', quantity: 3, severity: 'URGENT' }).success).toBe(false);
    expect(RequestCreateSchema.safeParse({ category: 'FOOD', quantity: 3 }).success).toBe(false);
  });
  it('only allows IN_TRANSIT or DELIVERED as status updates', () => {
    expect(TaskStatusUpdateSchema.safeParse({ status: 'OPEN' }).success).toBe(false);
    expect(TaskStatusUpdateSchema.safeParse({ status: 'CLAIMED' }).success).toBe(false);
    expect(TaskStatusUpdateSchema.safeParse({ status: 'DELIVERED' }).success).toBe(true);
  });
  it('ULID regex rejects key-injection attempts', () => {
    expect(ULID_REGEX.test(ULID)).toBe(true);
    for (const s of ['TASK#x', ULID + '#META', '', '../x']) expect(ULID_REGEX.test(s)).toBe(false);
  });
});
