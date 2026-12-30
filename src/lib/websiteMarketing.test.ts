import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  HERO_BENEFITS,
  PLAN_COMING_SOON,
  PLAN_INCLUDES,
  PUBLIC_GUEST_DEMO_HREF,
  STANDARD_PRICE_PER_PROPERTY_LABEL,
  STANDARD_PRICE_VAT_INCLUDED,
  isPublicMarketingDemoHref,
} from './websiteMarketing';
import { FLAT_PRICE_EUR, planAnnualTotal } from './websiteRoi';

describe('public marketing copy', () => {
  it('labels Booking.com and Airbnb AI messaging as Coming Soon', () => {
    const benefit = HERO_BENEFITS.find((item) => item.label === 'Booking.com and Airbnb AI messaging');
    expect(benefit?.comingSoon).toBe(true);
    expect(PLAN_COMING_SOON).toContain('Booking.com and Airbnb AI messaging');
  });

  it('uses the required English marketing phrasing', () => {
    expect(HERO_BENEFITS.map((item) => item.label)).toEqual(
      expect.arrayContaining([
        'Answers guests instantly and saves up to 70% on management time',
        'Promote your featured partnerships (e.g., car rentals)',
        'Online check-in for guests before arrival',
      ])
    );
  });

  it('prices Standard as €35 VAT included, with no second VAT add-on', () => {
    expect(STANDARD_PRICE_VAT_INCLUDED).toBe(true);
    expect(FLAT_PRICE_EUR).toBe(35);
    expect(STANDARD_PRICE_PER_PROPERTY_LABEL).toMatch(/VAT included/);
    expect(planAnnualTotal(1)).toBe(35);
    expect(planAnnualTotal(4)).toBe(140);
    expect(planAnnualTotal(4)).not.toBe(Math.round(140 * 1.24));
  });

  it('keeps Standard and Enterprise on the same product feature list', () => {
    expect(PLAN_INCLUDES).toContain('Online check-in');
    expect(PLAN_INCLUDES.length).toBeGreaterThan(5);
  });

  it('uses a public demo URL without admin preview parameters', () => {
    expect(PUBLIC_GUEST_DEMO_HREF).toBe('/vailo-demo/villa-vailo');
    expect(isPublicMarketingDemoHref(PUBLIC_GUEST_DEMO_HREF)).toBe(true);
    expect(
      isPublicMarketingDemoHref(
        '/vailo-demo/villa-vailo?typeId=Kjtkq2IVUEB84CQAo30B&adminPreview=1&previewFrame=mobile'
      )
    ).toBe(false);
  });

  it('does not ship admin-preview marketing URLs in the website sources', () => {
    const website = readFileSync(new URL('../pages/website/VailoWebsite.tsx', import.meta.url), 'utf8');
    const legacy = readFileSync(new URL('../../public/website/index.html', import.meta.url), 'utf8');
    expect(website).not.toMatch(/adminPreview=1/);
    expect(legacy).not.toMatch(/adminPreview=1/);
    expect(website).toContain('PUBLIC_GUEST_DEMO_HREF');
  });
});
