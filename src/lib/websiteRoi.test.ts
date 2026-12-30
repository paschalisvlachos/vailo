import { describe, expect, it } from 'vitest';
import {
  calcRoi,
  FLAT_PRICE_EUR,
  isContactUsPlan,
  pickPlan,
  planAnnualTotal,
  planPricePerProperty,
  PLANS,
  ROI,
} from './websiteRoi';

describe('calcRoi', () => {
  it('saves 0.4 hours per guest', () => {
    expect(calcRoi(100).hoursSaved).toBeCloseTo(40);
    expect(calcRoi(10).hoursSaved).toBeCloseTo(4);
  });

  it('pays host 1/3 of Vailo margin — not of the guest ticket price', () => {
    const expected =
      100 * ROI.excursionConversion * ROI.avgBookingEur * ROI.exampleMarginRate * ROI.hostShareOfMargin;
    expect(calcRoi(100).monthlyIncome).toBeCloseTo(expected);
    expect(calcRoi(100).monthlyIncome).toBeCloseTo(50 / 3);
  });

  it('annualises monthly income', () => {
    expect(calcRoi(100).yearlyIncome).toBeCloseTo(calcRoi(100).monthlyIncome * 12);
  });

  it('estimates team capacity freed in FTE-months', () => {
    expect(calcRoi(400).fteFreed).toBeCloseTo(1);
    expect(calcRoi(120).fteFreed).toBeCloseTo(48 / 160);
  });
});

describe('pickPlan', () => {
  it('always returns Standard for self-serve math', () => {
    expect(pickPlan(1)?.id).toBe('standard');
    expect(pickPlan(50)?.id).toBe('standard');
    expect(pickPlan(200)?.id).toBe('standard');
  });

  it('marks Enterprise as contact-us', () => {
    const enterprise = PLANS.find((p) => p.id === 'enterprise')!;
    expect(isContactUsPlan(pickPlan(1))).toBe(false);
    expect(isContactUsPlan(enterprise)).toBe(true);
  });
});

describe('flat pricing', () => {
  it('charges €35 per property every year, VAT included', () => {
    expect(FLAT_PRICE_EUR).toBe(35);
    expect(planPricePerProperty(1)).toBe(35);
    expect(planPricePerProperty(50)).toBe(35);
    expect(planPricePerProperty(200)).toBe(35);
    expect(planAnnualTotal(1)).toBe(35);
    expect(planAnnualTotal(10)).toBe(35 * 10);
    expect(planAnnualTotal(50)).toBe(35 * 50);
    expect(planAnnualTotal(3)).toBe(105);
    expect(planAnnualTotal(3)).not.toBe(Math.round(105 * 1.24));
  });

  it('exposes Standard + Enterprise plans without a 1–50 band', () => {
    expect(PLANS.map((p) => p.id)).toEqual(['standard', 'enterprise']);
    const standard = PLANS.find((p) => p.id === 'standard')!;
    expect(standard.pricePerPropertyEur).toBe(35);
    expect(standard.maxProperties).toBeNull();
    expect(standard.propertiesLabel).not.toMatch(/50/);
    expect(PLANS.find((p) => p.id === 'enterprise')?.contactUs).toBe(true);
  });
});
