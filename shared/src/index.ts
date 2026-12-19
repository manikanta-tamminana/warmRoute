/**
 * WarmRoute shared contract: Zod request schemas and TypeScript types consumed by both
 * the backend (validation) and the frontend (forms and API types). No I/O, no AWS SDK (DEC-008).
 * Must stay in step with docs/api-contract.md.
 */
import { z } from 'zod';

// ---------- Constants ----------
export const CATEGORIES = [
  'FOOD',
  'DRINKING_WATER',
  'CLOTHING',
  'BLANKETS_BEDDING',
  'HEATING_SUPPLIES',
  'HYGIENE_SANITATION',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  FOOD: 'Food',
  DRINKING_WATER: 'Drinking water',
  CLOTHING: 'Clothing',
  BLANKETS_BEDDING: 'Blankets & bedding',
  HEATING_SUPPLIES: 'Heating supplies',
  HYGIENE_SANITATION: 'Hygiene & sanitation',
};

export const SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const REQUEST_STATUSES = [
  'OPEN',
  'PARTIALLY_ALLOCATED',
  'ALLOCATED',
  'FULFILLED',
  'CANCELLED',
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const TASK_STATUSES = ['OPEN', 'CLAIMED', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const LIMITS = {
  stringMax: 200,
  noteMax: 500,
  itemsPerDonation: 20,
  quantityMax: 100_000,
  headcountMax: 10_000,
  bodyMaxBytes: 64 * 1024,
  allocationsPerRun: 25,
} as const;

export const ULID_REGEX = /^[0-9A-HJKMNP-TV-Z]{26}$/;

// ---------- Request schemas (all strict: unknown fields are rejected) ----------
const text = (max: number = LIMITS.stringMax) => z.string().trim().min(1).max(max);
const quantity = z.number().int().min(1).max(LIMITS.quantityMax);
export const UlidSchema = z.string().regex(ULID_REGEX, 'must be a valid id');

export const CategorySchema = z.enum(CATEGORIES);
export const SeveritySchema = z.enum(SEVERITIES);

export const DonorCreateSchema = z.object({ name: text(), contact: text() }).strict();
export type DonorCreate = z.infer<typeof DonorCreateSchema>;

export const DonationCreateSchema = z
  .object({
    donorId: UlidSchema,
    items: z
      .array(z.object({ category: CategorySchema, unit: text(30), quantity }).strict())
      .min(1)
      .max(LIMITS.itemsPerDonation),
  })
  .strict();
export type DonationCreate = z.infer<typeof DonationCreateSchema>;

const capacity = z.number().int().min(1).max(LIMITS.headcountMax);
const occupants = z.number().int().min(0).max(LIMITS.headcountMax);

export const ShelterCreateSchema = z
  .object({ name: text(), address: text(), capacity, occupants, contact: text() })
  .strict()
  .refine((s) => s.occupants <= s.capacity, {
    path: ['occupants'],
    message: 'occupants cannot exceed capacity',
  });
export type ShelterCreate = z.infer<typeof ShelterCreateSchema>;

export const ShelterUpdateSchema = z
  .object({
    name: text().optional(),
    address: text().optional(),
    capacity: capacity.optional(),
    occupants: occupants.optional(),
    contact: text().optional(),
  })
  .strict()
  .refine((s) => Object.keys(s).length > 0, { message: 'at least one field is required' });
export type ShelterUpdate = z.infer<typeof ShelterUpdateSchema>;

export const RequestCreateSchema = z
  .object({
    category: CategorySchema,
    quantity,
    severity: SeveritySchema,
    note: text(LIMITS.noteMax).optional(),
  })
  .strict();
export type RequestCreate = z.infer<typeof RequestCreateSchema>;

export const VolunteerCreateSchema = z.object({ name: text(), contact: text() }).strict();
export type VolunteerCreate = z.infer<typeof VolunteerCreateSchema>;

export const TaskStatusUpdateSchema = z
  .object({ status: z.enum(['IN_TRANSIT', 'DELIVERED']) })
  .strict();
export type TaskStatusUpdate = z.infer<typeof TaskStatusUpdateSchema>;

export const AllocationRunSchema = z.object({ dryRun: z.boolean().optional() }).strict();
export type AllocationRunBody = z.infer<typeof AllocationRunSchema>;

// ---------- Response types ----------
export interface Donor {
  donorId: string;
  name: string;
  createdAt: string;
}
export interface Donation {
  donationId: string;
  donorId: string;
  createdAt: string;
}
export interface InventoryLot {
  lotId: string;
  donationId: string;
  donorId: string;
  category: Category;
  unit: string;
  quantityTotal: number;
  quantityAvailable: number;
  createdAt: string;
}
export interface Shelter {
  shelterId: string;
  name: string;
  address: string;
  capacity: number;
  occupants: number;
  createdAt: string;
  updatedAt: string;
  /** Present only when the caller sent a valid coordinator key. */
  contact?: string;
}
export interface SupplyRequest {
  requestId: string;
  shelterId: string;
  category: Category;
  severity: Severity;
  quantityRequested: number;
  quantityAllocated: number;
  quantityDelivered: number;
  remaining: number;
  status: RequestStatus;
  note?: string;
  createdAt: string;
  /** Live urgency, computed at read time with the same formula the allocator uses. */
  urgency?: ScoreResult | null;
}
export interface ScoreComponent {
  component: 'SEVERITY' | 'SHORTFALL' | 'OCCUPANCY' | 'WAITING';
  value: number;
  weight: number;
  contribution: number;
}
export interface ScoreResult {
  score: number;
  breakdown: ScoreComponent[];
  scoringConfigVersion: string;
}
export interface Allocation {
  allocationId: string;
  requestId: string;
  lotId: string;
  shelterId: string;
  category: Category;
  quantity: number;
  score: number;
  scoreBreakdown: ScoreComponent[];
  scoringConfigVersion: string;
  createdAt: string;
}
export interface DeliveryTask {
  taskId: string;
  allocationId: string;
  requestId: string;
  shelterId: string;
  lotId: string;
  category: Category;
  quantity: number;
  status: TaskStatus;
  claimedBy: string | null;
  claimedAt: string | null;
  inTransitAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
}
export interface Volunteer {
  volunteerId: string;
  name: string;
  createdAt: string;
  hasActiveToken: boolean;
  contact?: string;
}
export interface AuditEvent {
  eventId: string;
  correlationId: string;
  entityType: string;
  entityId: string;
  action: string;
  actor: string;
  summary: string;
  ts: string;
}
export type SkipReason =
  | 'INSUFFICIENT_INVENTORY'
  | 'REQUEST_NOT_ALLOCATABLE'
  | 'INVALID_SCORING_INPUT'
  | 'RUN_CAP_REACHED'
  | 'CONFLICT';
export interface RunRequestSummary {
  requestId: string;
  shelterId: string;
  category: Category;
  score: number | null;
  scoreBreakdown: ScoreComponent[];
  allocatedThisRun: number;
  remainingAfterRun: number;
  outcome: 'FULLY_ALLOCATED' | 'PARTIALLY_ALLOCATED' | 'SKIPPED';
  reason?: SkipReason;
}
export interface AllocationRunResult {
  runId: string | null;
  dryRun: boolean;
  ranAt: string;
  allocations: Allocation[];
  requests: RunRequestSummary[];
  skipped: { requestId: string; reason: SkipReason; detail?: string }[];
  truncated: boolean;
  totals: { requestsConsidered: number; allocations: number; unitsAllocated: number };
}
export interface AllocationRunRecord {
  runId: string;
  ranAt: string;
  totals: AllocationRunResult['totals'];
  truncated: boolean;
  allocations: Allocation[];
  skipped: AllocationRunResult['skipped'];
}
export interface InventorySummaryRow {
  category: Category;
  quantityTotal: number;
  quantityAvailable: number;
  /** quantityTotal - quantityAvailable: reserved by allocations (including already delivered units). */
  quantityAllocated: number;
  lots: number;
}
export interface VolunteerActivity {
  volunteerId: string;
  name: string;
  claimed: number;
  inTransit: number;
  delivered: number;
}
export interface Dashboard {
  generatedAt: string;
  truncated: boolean;
  donatedUnits: number;
  donationLots: number;
  availableUnits: number;
  shelters: number;
  pendingRequests: number;
  allocatedUnits: number;
  deliveredUnits: number;
  tasks: Record<TaskStatus, number>;
  activeDeliveries: number;
  completedDeliveries: number;
  volunteers: { registered: number; withActiveToken: number; activeNow: number };
  volunteerActivity: VolunteerActivity[];
  inventory: InventorySummaryRow[];
  topRequests: SupplyRequest[];
  recentActivity: AuditEvent[];
}
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}
export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: { field: string; issue: string }[];
    requestId: string;
  };
}
