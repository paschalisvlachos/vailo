import { describe, expect, it, vi } from 'vitest';

vi.mock('./geocoding', () => ({
  bareGooglePlaceId: (value: unknown) => String(value || '').replace(/^places\//, ''),
  isDirectPlaceMapsUrl: () => false,
}));

vi.mock('./guestDiscoveredPlaces', () => ({
  isGuestVerifiedDiscoveredPlace: (row: {
    reviewStatus?: string;
    status?: string;
    latitude?: number | null;
    longitude?: number | null;
    photoUrl?: string;
    googleMapsUrl?: string;
  }) => {
    if (String(row.status || '').toLowerCase() === 'hidden') return false;
    if (String(row.reviewStatus || '').toLowerCase() !== 'reviewed') return false;
    if (typeof row.latitude !== 'number' || typeof row.longitude !== 'number') return false;
    return Boolean(String(row.photoUrl || '').trim() || String(row.googleMapsUrl || '').trim());
  },
}));

vi.mock('./aiExpertPlanDebug', () => ({
  logPickEvent: () => undefined,
}));

import { buildWizardGemsOnlyPlan } from './flexiblePicks';

const startCoords = { lat: 35.513, lng: 24.018 };
const catalogDocs = [
  { name: 'Beach', nameByLocale: { en: 'Beach' } },
  { name: 'Dining', nameByLocale: { en: 'Dining' } },
  { name: 'Horse Riding', nameByLocale: { en: 'Horse Riding' } },
];

describe('buildWizardGemsOnlyPlan', () => {
  it('keeps every selected category even when one has no curated picks', () => {
    const plan = buildWizardGemsOnlyPlan({
      categories: ['Beach', 'Horse Riding', 'Dining'],
      maxKm: 29,
      startCoords,
      gems: [
        {
          name: 'Nea Chora Beach',
          category: 'Beach',
          latitude: 35.516,
          longitude: 24.012,
        },
        {
          name: 'To Karnagio',
          category: 'Dining',
          latitude: 35.515,
          longitude: 24.019,
        },
      ],
      recentlyShown: new Set(),
      catalogDocs,
      primaryLocale: 'en',
    });

    expect(plan.categories.map((cat) => cat.categoryName)).toEqual([
      'Beach',
      'Horse Riding',
      'Dining',
    ]);
    expect(plan.categories[0].items.length).toBeGreaterThan(0);
    expect(plan.categories[1].items).toEqual([]);
    expect(plan.categories[2].items.length).toBeGreaterThan(0);
  });

  it('fills a category from features and verified discovered places when gems are missing', () => {
    const plan = buildWizardGemsOnlyPlan({
      categories: ['Horse Riding', 'Dining'],
      maxKm: 29,
      startCoords,
      gems: [
        {
          name: 'To Karnagio',
          category: 'Dining',
          latitude: 35.515,
          longitude: 24.019,
        },
      ],
      features: [
        {
          name: 'Melidoni Riding',
          categories: ['Horse Riding'],
          latitude: 35.52,
          longitude: 24.03,
        },
      ],
      discoveredPlaces: [
        {
          name: 'Unreviewed Stable',
          category: 'Horse Riding',
          latitude: 35.521,
          longitude: 24.031,
          photoUrl: 'https://example.com/a.jpg',
          reviewStatus: 'pending',
        },
      ],
      recentlyShown: new Set(),
      catalogDocs,
      primaryLocale: 'en',
    });

    expect(plan.categories.map((cat) => cat.categoryName)).toEqual(['Horse Riding', 'Dining']);
    expect(plan.categories[0].items.map((item) => item.title)).toContain('Melidoni Riding');
    expect(plan.categories[0].items.map((item) => item.title)).not.toContain('Unreviewed Stable');
  });
});
