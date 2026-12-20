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

import {
  buildWizardTimelinePlan,
  timelineStopCapForDuration,
} from './flexiblePicks';

const startCoords = { lat: 35.513, lng: 24.018 };
const catalogDocs = [
  { name: 'Beach', nameByLocale: { en: 'Beach' } },
  { name: 'Dining', nameByLocale: { en: 'Dining' } },
  { name: 'Horse Riding', nameByLocale: { en: 'Horse Riding' } },
];

describe('buildWizardTimelinePlan', () => {
  it('caps activity stops from the chosen outing length', () => {
    expect(timelineStopCapForDuration(2)).toBe(3);
    expect(timelineStopCapForDuration(6)).toBe(6);
    expect(timelineStopCapForDuration(12)).toBe(6);
  });

  it('interleaves catalog stops from every selected category that has places', () => {
    const plan = buildWizardTimelinePlan({
      categories: ['Beach', 'Horse Riding', 'Dining'],
      maxKm: 29,
      startCoords,
      durationHours: 6,
      gems: [
        {
          name: 'Pachia Ammos',
          category: 'Beach',
          description: 'A long sandy beach.',
          latitude: 35.516,
          longitude: 24.012,
        },
        {
          name: 'Gialiskari',
          category: 'Beach',
          description: 'A sheltered swimming cove.',
          latitude: 35.51,
          longitude: 24.03,
        },
        {
          name: 'To Karnagio',
          category: 'Dining',
          description: 'Seafood by the harbour.',
          latitude: 35.515,
          longitude: 24.019,
        },
      ],
      features: [
        {
          name: 'Melidoni Riding',
          categories: ['Horse Riding'],
          description: 'Trail rides inland.',
          latitude: 35.52,
          longitude: 24.03,
        },
      ],
      recentlyShown: new Set(),
      catalogDocs,
      primaryLocale: 'en',
    });

    expect(plan.type).toBe('timeline');
    expect(plan.plan.length).toBeGreaterThanOrEqual(3);
    expect(plan.plan.map((stop) => stop.title)).toEqual(
      expect.arrayContaining(['Pachia Ammos', 'Melidoni Riding', 'To Karnagio'])
    );
    expect(plan.plan.every((stop) => stop.source === 'database')).toBe(true);
  });
});
