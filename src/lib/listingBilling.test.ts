import { describe, expect, it } from 'vitest';
import {
  billableCapacitySlots,
  checkoutBillableSlots,
  hasPendingListingPayment,
  isListingBillingActive,
  listingPaymentReminder,
  listingYearProgress,
  parseFreeListings,
  parseListingBillingStatus,
  paidSlotsUsageLabel,
  planListingBillingMarks,
  withUnpaidBillableCapacity,
} from './listingBilling';

describe('listingBilling', () => {
  it('parses free listing counts', () => {
    expect(parseFreeListings(3)).toBe(3);
    expect(parseFreeListings('2')).toBe(2);
    expect(parseFreeListings(-1)).toBe(0);
    expect(parseFreeListings(undefined)).toBe(0);
  });

  it('computes billable capacity excluding free', () => {
    expect(billableCapacitySlots(23, 3)).toBe(20);
    expect(billableCapacitySlots(3, 3)).toBe(0);
    expect(billableCapacitySlots(-1, 3)).toBeNull();
    expect(billableCapacitySlots(undefined, 3)).toBeNull();
  });

  it('checkout charges capacity − free − already paid', () => {
    const quote = checkoutBillableSlots({
      maxListings: 23,
      freeListings: 3,
      paidBillableSlots: 0,
    });
    expect(quote.slots).toBe(20);
    expect(quote.annualEur).toBe(20 * 35);
  });

  it('marks oldest listings free forever within allowance', () => {
    const plan = planListingBillingMarks(
      [
        { id: 'c', createdAt: '2026-03-01' },
        { id: 'a', createdAt: '2026-01-01' },
        { id: 'b', createdAt: '2026-02-01' },
        { id: 'd', createdAt: '2026-04-01' },
      ],
      3
    );
    expect(plan.statusById.a).toBe('free_forever');
    expect(plan.statusById.b).toBe('free_forever');
    expect(plan.statusById.c).toBe('free_forever');
    expect(plan.statusById.d).toBe('pending_payment');
    expect(plan.payableCount).toBe(1);
  });

  it('applies prepaid billable slots after free slots', () => {
    const plan = planListingBillingMarks(
      [
        { id: 'a', createdAt: '2026-01-01' },
        { id: 'b', createdAt: '2026-02-01' },
        { id: 'c', createdAt: '2026-03-01' },
        { id: 'd', createdAt: '2026-04-01' },
      ],
      1,
      2
    );
    expect(plan.statusById.a).toBe('free_forever');
    expect(plan.statusById.b).toBe('paid');
    expect(plan.statusById.c).toBe('paid');
    expect(plan.statusById.d).toBe('pending_payment');
  });

  it('keeps free_forever sticky when allowance shrinks', () => {
    const plan = planListingBillingMarks(
      [
        { id: 'a', createdAt: '2026-01-01', billingStatus: 'free_forever' },
        { id: 'b', createdAt: '2026-02-01', billingStatus: 'free_forever' },
        { id: 'c', createdAt: '2026-03-01', billingStatus: 'free_forever' },
        { id: 'd', createdAt: '2026-04-01', billingStatus: 'pending_payment' },
      ],
      1
    );
    expect(plan.statusById.a).toBe('free_forever');
    expect(plan.statusById.b).toBe('free_forever');
    expect(plan.statusById.c).toBe('free_forever');
    expect(plan.statusById.d).toBe('pending_payment');
    expect(plan.updates).toHaveLength(0);
    // Display allowance floors at sticky free forever (never 3/0).
    expect(plan.freeForever).toBe(3);
    expect(plan.freeAllowance).toBe(3);
  });

  it('never rewrites paid listings', () => {
    const plan = planListingBillingMarks(
      [
        { id: 'a', createdAt: '2026-01-01', billingStatus: 'paid' },
        { id: 'b', createdAt: '2026-02-01' },
        { id: 'c', createdAt: '2026-03-01' },
      ],
      2
    );
    expect(plan.statusById.a).toBe('paid');
    expect(plan.statusById.b).toBe('free_forever');
    expect(plan.statusById.c).toBe('free_forever');
    expect(plan.paid).toBe(1);
    expect(plan.freeForever).toBe(2);
  });

  it('reports unpaid billable capacity', () => {
    const plan = withUnpaidBillableCapacity(
      planListingBillingMarks([], 3, 5),
      23,
      3
    );
    expect(plan.unpaidBillableCapacity).toBe(15);
  });

  it('parses billing status aliases', () => {
    expect(parseListingBillingStatus('free')).toBe('free_forever');
    expect(parseListingBillingStatus('pending')).toBe('pending_payment');
    expect(parseListingBillingStatus('paid')).toBe('paid');
  });

  it('detects pending payment that should block new listings', () => {
    expect(
      hasPendingListingPayment(
        [
          { id: 'a', createdAt: '2026-01-01', billingStatus: 'free_forever' },
          { id: 'b', createdAt: '2026-02-01', billingStatus: 'pending_payment' },
        ],
        1
      )
    ).toBe(true);
    expect(
      hasPendingListingPayment(
        [
          { id: 'a', createdAt: '2026-01-01', billingStatus: 'free_forever' },
          { id: 'b', createdAt: '2026-02-01', billingStatus: 'paid' },
        ],
        1,
        1
      )
    ).toBe(false);
  });

  it('keeps free forever active and paid only during the year', () => {
    const paidAt = '2026-01-01T00:00:00.000Z';
    const expiresAt = '2027-01-01T00:00:00.000Z';
    const midYear = new Date('2026-01-03T12:00:00.000Z');
    expect(isListingBillingActive('free_forever', expiresAt, null, midYear)).toBe(true);
    expect(isListingBillingActive('pending_payment', expiresAt, null, midYear)).toBe(false);
    expect(isListingBillingActive('paid', expiresAt, null, midYear)).toBe(true);
    expect(
      isListingBillingActive('paid', expiresAt, null, new Date('2027-01-02T00:00:00.000Z'))
    ).toBe(false);

    const progress = listingYearProgress(paidAt, expiresAt, midYear);
    expect(progress?.counterLabel).toBe('3/365 days');
    expect(progress?.daysRemaining).toBeGreaterThan(300);
    expect(listingPaymentReminder(progress, 30)).toBeNull();
  });

  it('shows paid listings against purchased billable slots', () => {
    expect(paidSlotsUsageLabel(1, 20)).toEqual({ used: 1, purchased: 20 });
    expect(paidSlotsUsageLabel(0, undefined)).toEqual({ used: 0, purchased: 0 });
  });
});
