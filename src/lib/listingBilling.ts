/**
 * Agency free listings + per-listing billing marks.
 *
 * - freeListings on the agency shell: complimentary slots that never bill.
 * - paidBillableSlots: prepaid billable capacity (capacity − free), never includes free.
 * - billingStatus on each listing: free_forever | pending_payment | paid
 * Free-forever and paid are sticky once set.
 */

import { parseMaxListings, UNLIMITED_LISTINGS } from './ownerListingQuota';
import { FLAT_PRICE_EUR, planAnnualTotal } from './websiteRoi';

export type ListingBillingStatus = 'free_forever' | 'pending_payment' | 'paid';

export const LISTING_BILLING_STATUSES: ListingBillingStatus[] = [
  'free_forever',
  'pending_payment',
  'paid',
];

export function parseFreeListings(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Math.floor(value);
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n) && n >= 0) return Math.floor(n);
  }
  return 0;
}

export function parsePaidBillableSlots(value: unknown): number {
  return parseFreeListings(value);
}

/** Paid listings currently used vs prepaid billable slots purchased. */
export function paidSlotsUsageLabel(
  paidListings: unknown,
  paidBillableSlotsRaw: unknown
): { used: number; purchased: number } {
  const used = Math.max(0, Math.floor(Number(paidListings) || 0));
  const purchased = parsePaidBillableSlots(paidBillableSlotsRaw);
  return { used, purchased };
}

export function parseListingBillingStatus(value: unknown): ListingBillingStatus | null {
  const raw = String(value || '').trim().toLowerCase();
  if (raw === 'free_forever' || raw === 'free') return 'free_forever';
  if (raw === 'pending_payment' || raw === 'pending') return 'pending_payment';
  if (raw === 'paid') return 'paid';
  return null;
}

/**
 * Billable capacity the agency must pay for (excludes free listings).
 * Limited capacity → max − free. Unlimited / unset → null (use pending count at checkout).
 */
export function billableCapacitySlots(
  maxListings: unknown,
  freeListings: unknown
): number | null {
  const max = parseMaxListings(maxListings);
  const free = parseFreeListings(freeListings);
  if (max == null || max === UNLIMITED_LISTINGS) return null;
  return Math.max(0, max - free);
}

/** Annual EUR for billable slots (€35 × slots). */
export function billableCapacityAnnualEur(billableSlots: number): number {
  const n = Math.max(0, Math.floor(billableSlots));
  if (n <= 0) return 0;
  return planAnnualTotal(n);
}

export { FLAT_PRICE_EUR };

export type BillingListingInput = {
  id: string;
  createdAt?: string | null;
  billingStatus?: unknown;
};

export type ListingBillingPlan = {
  statusById: Record<string, ListingBillingStatus>;
  /** Listings whose stored status should change. */
  updates: Array<{ id: string; billingStatus: ListingBillingStatus }>;
  freeForever: number;
  pendingPayment: number;
  paid: number;
  freeAllowance: number;
  paidBillableSlots: number;
  /** Listings that still need payment (pending). */
  payableCount: number;
  /** Capacity-based slots still unpaid (capacity − free − already paid). Null if unlimited. */
  unpaidBillableCapacity: number | null;
};

function listingSortKey(listing: BillingListingInput): string {
  const created = String(listing.createdAt || '').trim();
  // Oldest first; missing createdAt sorts last among unknowns then by id.
  return `${created || '9999'}:${listing.id}`;
}

/**
 * Compute target billing marks for an agency’s listings.
 * - paid stays paid
 * - free_forever stays free forever (sticky)
 * - remaining free slots go to the oldest unmarked listings
 * - remaining paidBillableSlots go to the oldest still unmarked → paid
 * - everything else becomes pending_payment
 */
export function planListingBillingMarks(
  listings: BillingListingInput[],
  freeListingsRaw: unknown,
  paidBillableSlotsRaw: unknown = 0
): ListingBillingPlan {
  const configuredFree = parseFreeListings(freeListingsRaw);
  const paidBillableSlots = parsePaidBillableSlots(paidBillableSlotsRaw);
  const ordered = [...listings].sort((a, b) =>
    listingSortKey(a).localeCompare(listingSortKey(b))
  );

  const statusById: Record<string, ListingBillingStatus> = {};
  let stickyFree = 0;
  let stickyPaid = 0;

  for (const listing of ordered) {
    const current = parseListingBillingStatus(listing.billingStatus);
    if (current === 'paid') {
      statusById[listing.id] = 'paid';
      stickyPaid += 1;
    } else if (current === 'free_forever') {
      statusById[listing.id] = 'free_forever';
      stickyFree += 1;
    }
  }

  // Sticky free forever always counts toward the complimentary allowance
  // (never show e.g. 3/0 when three listings are already free forever).
  const freeAllowance = Math.max(configuredFree, stickyFree);

  let freeSlotsLeft = Math.max(0, freeAllowance - stickyFree);
  for (const listing of ordered) {
    if (statusById[listing.id]) continue;
    if (freeSlotsLeft > 0) {
      statusById[listing.id] = 'free_forever';
      freeSlotsLeft -= 1;
    }
  }

  // Prepaid billable capacity (excludes free). Sticky paid already counts toward this.
  let paidSlotsLeft = Math.max(0, paidBillableSlots - stickyPaid);
  for (const listing of ordered) {
    if (statusById[listing.id]) continue;
    if (paidSlotsLeft > 0) {
      statusById[listing.id] = 'paid';
      paidSlotsLeft -= 1;
    } else {
      statusById[listing.id] = 'pending_payment';
    }
  }

  const updates: Array<{ id: string; billingStatus: ListingBillingStatus }> = [];
  let freeForever = 0;
  let pendingPayment = 0;
  let paid = 0;

  for (const listing of ordered) {
    const next = statusById[listing.id] || 'pending_payment';
    if (next === 'free_forever') freeForever += 1;
    else if (next === 'pending_payment') pendingPayment += 1;
    else if (next === 'paid') paid += 1;

    const current = parseListingBillingStatus(listing.billingStatus);
    if (current !== next) {
      updates.push({ id: listing.id, billingStatus: next });
    }
  }

  return {
    statusById,
    updates,
    freeForever,
    pendingPayment,
    paid,
    freeAllowance,
    paidBillableSlots,
    payableCount: pendingPayment,
    unpaidBillableCapacity: null,
  };
}

/** Attach unpaid billable capacity onto a plan (needs agency maxListings). */
export function withUnpaidBillableCapacity(
  plan: ListingBillingPlan,
  maxListings: unknown,
  freeListings: unknown
): ListingBillingPlan {
  const billable = billableCapacitySlots(maxListings, freeListings);
  if (billable == null) {
    return { ...plan, unpaidBillableCapacity: null };
  }
  return {
    ...plan,
    unpaidBillableCapacity: Math.max(0, billable - plan.paidBillableSlots),
  };
}

/**
 * How many slots to charge at checkout: full billable capacity (capacity − free).
 * Falls back to pending listing count when capacity is unlimited/unset.
 */
export function checkoutBillableSlots(input: {
  maxListings?: unknown;
  freeListings?: unknown;
  paidBillableSlots?: unknown;
  pendingPaymentCount?: number;
}): { slots: number; annualEur: number; alreadyPaid: number; billableCapacity: number | null } {
  const alreadyPaid = parsePaidBillableSlots(input.paidBillableSlots);
  const capacity = billableCapacitySlots(input.maxListings, input.freeListings);
  if (capacity != null) {
    const slots = Math.max(0, capacity - alreadyPaid);
    return {
      slots,
      annualEur: billableCapacityAnnualEur(slots),
      alreadyPaid,
      billableCapacity: capacity,
    };
  }
  const pending = Math.max(0, Math.floor(Number(input.pendingPaymentCount) || 0));
  return {
    slots: pending,
    annualEur: billableCapacityAnnualEur(pending),
    alreadyPaid,
    billableCapacity: null,
  };
}

/** True when any listing still needs payment — blocks adding more listings. */
export function hasPendingListingPayment(
  listings: BillingListingInput[],
  freeListingsRaw: unknown,
  paidBillableSlotsRaw: unknown = 0
): boolean {
  return (
    planListingBillingMarks(listings, freeListingsRaw, paidBillableSlotsRaw).pendingPayment > 0
  );
}

/** True when this listing itself is unpaid and must not be opened/edited. */
export function isListingPendingPayment(
  status: unknown,
  plannedStatus?: ListingBillingStatus | null
): boolean {
  return (parseListingBillingStatus(status) || plannedStatus || null) === 'pending_payment';
}

export const LISTING_YEAR_DAYS = 365;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Agency paid year still active (no expiry set → treat as active). */
export function isAgencyListingPeriodActive(
  expiresAt: string | null | undefined,
  now: Date = new Date()
): boolean {
  if (!expiresAt) return true;
  const exp = new Date(expiresAt).getTime();
  if (!Number.isFinite(exp)) return true;
  return exp > now.getTime();
}

export type ListingYearProgress = {
  dayOfYear: number;
  daysRemaining: number;
  totalDays: number;
  /** e.g. "3/365 days" */
  counterLabel: string;
  expired: boolean;
  expiresAt: string;
  paidAt: string | null;
};

/**
 * Year counter after payment: day-of-period / 365 plus remaining days.
 * Uses paidAt when present; otherwise back-calculates from expiresAt − 365 days.
 */
export function listingYearProgress(
  paidAt: string | null | undefined,
  expiresAt: string | null | undefined,
  now: Date = new Date()
): ListingYearProgress | null {
  if (!expiresAt) return null;
  const expMs = new Date(expiresAt).getTime();
  if (!Number.isFinite(expMs)) return null;

  const paidMs = paidAt ? new Date(paidAt).getTime() : NaN;
  const startMs = Number.isFinite(paidMs)
    ? paidMs
    : expMs - LISTING_YEAR_DAYS * MS_PER_DAY;

  const nowMs = now.getTime();
  const expired = nowMs >= expMs;
  const elapsedDays = Math.max(0, Math.floor((nowMs - startMs) / MS_PER_DAY));
  const dayOfYear = expired
    ? LISTING_YEAR_DAYS
    : Math.min(LISTING_YEAR_DAYS, Math.max(1, elapsedDays + 1));
  const daysRemaining = expired
    ? 0
    : Math.max(0, Math.ceil((expMs - nowMs) / MS_PER_DAY));

  return {
    dayOfYear,
    daysRemaining,
    totalDays: LISTING_YEAR_DAYS,
    counterLabel: `${dayOfYear}/${LISTING_YEAR_DAYS} days`,
    expired,
    expiresAt,
    paidAt: paidAt ? String(paidAt) : null,
  };
}

/** Reminder when the paid year is ending or already expired. */
export function listingPaymentReminder(
  progress: ListingYearProgress | null,
  warnWithinDays = 30
): { tone: 'expired' | 'warning'; message: string } | null {
  if (!progress) return null;
  if (progress.expired) {
    return {
      tone: 'expired',
      message: 'Paid year ended. Renew to reactivate paid listings.',
    };
  }
  if (progress.daysRemaining <= warnWithinDays) {
    return {
      tone: 'warning',
      message: `${progress.daysRemaining} day${
        progress.daysRemaining === 1 ? '' : 's'
      } left in the paid year · ${progress.counterLabel}`,
    };
  }
  return null;
}

/**
 * Guest + admin “active” gate: free forever always; pending never;
 * paid only while the agency paid year is active.
 */
export function isListingBillingActive(
  status: unknown,
  expiresAt?: string | null,
  plannedStatus?: ListingBillingStatus | null,
  now: Date = new Date()
): boolean {
  const resolved = parseListingBillingStatus(status) || plannedStatus || null;
  // Legacy unmarked listings stay reachable until billing marks are synced.
  if (!resolved) return true;
  if (resolved === 'free_forever') return true;
  if (resolved === 'pending_payment') return false;
  if (resolved === 'paid') return isAgencyListingPeriodActive(expiresAt, now);
  return false;
}

/** True when listing should be locked in admin (unpaid or paid year expired). */
export function isListingBillingLocked(
  status: unknown,
  expiresAt?: string | null,
  plannedStatus?: ListingBillingStatus | null,
  now: Date = new Date()
): boolean {
  return !isListingBillingActive(status, expiresAt, plannedStatus, now);
}

export function listingBillingBadge(
  status: ListingBillingStatus | null | undefined,
  options?: { periodActive?: boolean }
): {
  label: string;
  className: string;
} | null {
  if (!status) return null;
  if (status === 'free_forever') {
    return {
      label: 'Free forever',
      className: 'text-emerald-700 bg-emerald-50 border-emerald-100',
    };
  }
  if (status === 'paid') {
    if (options?.periodActive === false) {
      return {
        label: 'Inactive · renew',
        className: 'text-amber-800 bg-amber-50 border-amber-100',
      };
    }
    return {
      label: 'Paid · active',
      className: 'text-vailo-teal bg-vailo-teal/10 border-vailo-teal/20',
    };
  }
  return {
    label: 'Pending payment',
    className: 'text-amber-800 bg-amber-50 border-amber-100',
  };
}
