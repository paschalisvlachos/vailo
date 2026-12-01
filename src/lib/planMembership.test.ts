import { describe, expect, it } from 'vitest';
import {
  daysUntilPlanExpiry,
  formatPlanExpiryLabel,
  isPlanMembershipActive,
} from './planMembership';

describe('planMembership', () => {
  const now = new Date('2026-06-15T12:00:00.000Z');

  it('treats missing expiry as active', () => {
    expect(isPlanMembershipActive(null, now)).toBe(true);
  });

  it('detects active vs expired', () => {
    expect(isPlanMembershipActive('2026-06-16T12:00:00.000Z', now)).toBe(true);
    expect(isPlanMembershipActive('2026-06-14T12:00:00.000Z', now)).toBe(false);
  });

  it('formats remaining days', () => {
    expect(daysUntilPlanExpiry('2026-06-20T12:00:00.000Z', now)).toBe(5);
    expect(formatPlanExpiryLabel('2026-06-20T12:00:00.000Z', now)).toBe('5 days left');
    expect(formatPlanExpiryLabel('2026-06-14T12:00:00.000Z', now)).toBe('Expired 1 day ago');
  });
});
