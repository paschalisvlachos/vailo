/** Frontend helpers for self-serve plan slots + yearly membership (mirror functions/planMembership.js). */

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function isPlanMembershipActive(
  planExpiresAt: string | null | undefined,
  now: Date = new Date()
): boolean {
  if (!planExpiresAt) return true;
  const exp = new Date(planExpiresAt).getTime();
  if (!Number.isFinite(exp)) return true;
  return exp > now.getTime();
}

export function daysUntilPlanExpiry(
  planExpiresAt: string | null | undefined,
  now: Date = new Date()
): number | null {
  if (!planExpiresAt) return null;
  const exp = new Date(planExpiresAt).getTime();
  if (!Number.isFinite(exp)) return null;
  return Math.ceil((exp - now.getTime()) / MS_PER_DAY);
}

export function formatPlanExpiryLabel(
  planExpiresAt: string | null | undefined,
  now: Date = new Date()
): string | null {
  if (!planExpiresAt) return null;
  const days = daysUntilPlanExpiry(planExpiresAt, now);
  if (days == null) return null;
  if (days < 0) return `Expired ${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} ago`;
  if (days === 0) return 'Expires today';
  if (days === 1) return 'Expires tomorrow';
  return `${days} days left`;
}
