import { describe, expect, it } from 'vitest';
import {
  collectAskVailoClosestPlaces,
  collectAskVailoExcursions,
  collectAskVailoLocalPlaces,
  isAskVailoLocalQuestion,
  nextAskVailoLocalStep,
  parseAskVailoDistanceKm,
} from './guestAskVailoLocal';

const categories = [
  { primary: 'Dining', label: 'Dining' },
  { primary: 'Beaches', label: 'Beaches' },
  { primary: 'Hiking & Trails', label: 'Hiking & Trails' },
];

describe('Ask Vailo local personalization', () => {
  it('treats restaurant and today questions as Live like a local', () => {
    expect(isAskVailoLocalQuestion('Where should we eat nearby?', categories)).toBe(true);
    expect(isAskVailoLocalQuestion('What should we do today?', categories)).toBe(true);
    expect(isAskVailoLocalQuestion('How do I connect to the Wi-Fi?', categories)).toBe(false);
    expect(isAskVailoLocalQuestion('What excursions can we book?', categories)).toBe(false);
  });

  it('asks for category when it is missing, then distance', () => {
    const first = nextAskVailoLocalStep({
      text: 'What should we do today?',
      pending: null,
      session: { categories: [], distanceKm: null },
      categoryOptions: categories,
    });
    expect(first).toMatchObject({ type: 'ask-category' });

    const second = nextAskVailoLocalStep({
      text: 'Dining',
      pending: {
        originalQuestion: 'What should we do today?',
        categories: [],
        distanceKm: null,
        awaiting: 'category',
        useGuestLocation: false,
      },
      session: { categories: [], distanceKm: null },
      categoryOptions: categories,
    });
    expect(second).toMatchObject({ type: 'ask-distance', categories: ['Dining'] });
  });

  it('still offers distance choices when a previous distance is known', () => {
    const step = nextAskVailoLocalStep({
      text: 'Where should we eat nearby?',
      pending: null,
      session: { categories: ['Beaches'], distanceKm: 12 },
      categoryOptions: categories,
    });
    expect(step).toMatchObject({
      type: 'ask-location',
      categories: ['Dining'],
    });
  });

  it('asks to enable location for nearby searches', () => {
    const step = nextAskVailoLocalStep({
      text: 'Where should we eat near me?',
      pending: null,
      session: { categories: [], distanceKm: null },
      categoryOptions: categories,
    });
    expect(step).toMatchObject({
      type: 'ask-location',
      categories: ['Dining'],
    });
  });

  it('asks for distance after nearby location is available', () => {
    const step = nextAskVailoLocalStep({
      text: 'Where should we eat nearby?',
      pending: null,
      session: { categories: [], distanceKm: null },
      categoryOptions: categories,
      hasGuestLocation: true,
    });
    expect(step).toMatchObject({
      type: 'ask-distance',
      categories: ['Dining'],
      useGuestLocation: true,
    });
  });

  it('does not ask for location again after the villa is chosen', () => {
    const afterVilla = nextAskVailoLocalStep({
      text: 'Where should we eat nearby?',
      pending: {
        originalQuestion: 'Where should we eat nearby?',
        categories: ['Dining'],
        distanceKm: null,
        awaiting: 'location',
        useGuestLocation: true,
      },
      session: { categories: [], distanceKm: null },
      categoryOptions: categories,
      hasGuestLocation: false,
      locationResolved: true,
    });
    expect(afterVilla).toMatchObject({
      type: 'ask-distance',
      categories: ['Dining'],
      useGuestLocation: false,
    });

    const afterDistance = nextAskVailoLocalStep({
      text: '29km',
      pending: {
        originalQuestion: 'Where should we eat nearby?',
        categories: ['Dining'],
        distanceKm: null,
        awaiting: 'distance',
        useGuestLocation: false,
        locationResolved: true,
      },
      session: { categories: [], distanceKm: null },
      categoryOptions: categories,
      hasGuestLocation: false,
    });
    expect(afterDistance).toMatchObject({
      type: 'ready',
      categories: ['Dining'],
      distanceKm: 29,
      useGuestLocation: false,
    });
  });

  it('keeps every mentioned category that exists in Vailo', () => {
    const step = nextAskVailoLocalStep({
      text: 'Where can we eat and swim?',
      pending: null,
      session: { categories: [], distanceKm: null },
      categoryOptions: [
        { primary: 'Dining', label: 'Dining' },
        { primary: 'Beach', label: 'Beach' },
        { primary: 'Hiking & Trails', label: 'Hiking & Trails' },
      ],
      parentPrimaries: ['Dining', 'Beach', 'Hiking & Trails'],
    });
    expect(step).toMatchObject({
      type: 'ask-distance',
      categories: ['Dining', 'Beach'],
    });
  });

  it('skips category when the guest already asked for food', () => {
    const step = nextAskVailoLocalStep({
      text: 'Where should we eat nearby?',
      pending: null,
      session: { categories: [], distanceKm: null },
      categoryOptions: categories,
    });
    expect(step).toMatchObject({ type: 'ask-location', categories: ['Dining'] });
  });

  it('prefers one parent category for a general food question', () => {
    const step = nextAskVailoLocalStep({
      text: 'Where should we eat nearby?',
      pending: null,
      session: { categories: [], distanceKm: null },
      categoryOptions: [
        { primary: 'Breakfast / Brunch', label: 'Breakfast / Brunch' },
        { primary: 'Dining', label: 'Dining' },
        { primary: 'Street Food', label: 'Street Food' },
      ],
      parentPrimaries: ['Breakfast / Brunch', 'Dining', 'Street Food'],
    });
    expect(step).toMatchObject({ type: 'ask-location', categories: ['Dining'] });
  });

  it('parses walking and kilometre distances', () => {
    expect(parseAskVailoDistanceKm('within 10 km')).toBe(10);
    expect(parseAskVailoDistanceKm('walking distance')).toBe(3);
    expect(parseAskVailoDistanceKm('12km')).toBe(12);
  });

  it('returns nearby photographed places for the chosen category', () => {
    const places = collectAskVailoLocalPlaces(['Dining'], 10, {
      locale: 'en',
      primaryLocale: 'en',
      startCoords: { lat: 35.5, lng: 24.0 },
      gems: [
        {
          id: 'near',
          name: 'Harbour Taverna',
          category: 'Dining',
          description: 'Seafood by the quay.',
          photoUrl: 'https://example.com/taverna.jpg',
          latitude: 35.51,
          longitude: 24.01,
        },
        {
          id: 'far',
          name: 'Mountain Grill',
          category: 'Dining',
          photoUrl: 'https://example.com/grill.jpg',
          latitude: 35.9,
          longitude: 24.4,
        },
        {
          id: 'beach',
          name: 'Quiet Cove',
          category: 'Beaches',
          photoUrl: 'https://example.com/cove.jpg',
          latitude: 35.505,
          longitude: 24.002,
        },
      ],
    });

    expect(places.map((place) => place.name)).toEqual(['Harbour Taverna']);
    expect(places[0]?.photoUrl).toContain('taverna.jpg');
  });

  it('returns places for each requested category', () => {
    const places = collectAskVailoLocalPlaces(['Dining', 'Beaches'], 10, {
      locale: 'en',
      primaryLocale: 'en',
      startCoords: { lat: 35.5, lng: 24.0 },
      gems: [
        {
          id: 'near',
          name: 'Harbour Taverna',
          category: 'Dining',
          photoUrl: 'https://example.com/taverna.jpg',
          latitude: 35.51,
          longitude: 24.01,
        },
        {
          id: 'beach',
          name: 'Quiet Cove',
          category: 'Beaches',
          photoUrl: 'https://example.com/cove.jpg',
          latitude: 35.505,
          longitude: 24.002,
        },
      ],
    });

    expect(places.map((place) => `${place.category}:${place.name}`)).toEqual([
      'Dining:Harbour Taverna',
      'Beaches:Quiet Cove',
    ]);
  });

  it('measures guest-location searches from the guest, not stored villa distances', () => {
    const catalog = {
      locale: 'en',
      primaryLocale: 'en',
      startCoords: { lat: 35.5, lng: 24.0 },
      requirePlaceCoords: true,
      gems: [
        {
          id: 'near-villa',
          name: 'Harbour Taverna',
          category: 'Dining',
          photoUrl: 'https://example.com/taverna.jpg',
          latitude: 35.51,
          longitude: 24.01,
          distanceKm: 0.4,
        },
      ],
    };

    expect(collectAskVailoLocalPlaces(['Dining'], 12, catalog).map((place) => place.name)).toEqual([
      'Harbour Taverna',
    ]);
    expect(
      collectAskVailoLocalPlaces(['Dining'], 12, {
        ...catalog,
        startCoords: { lat: 37.94, lng: -91.15 },
      })
    ).toEqual([]);
    expect(
      collectAskVailoClosestPlaces(['Dining'], {
        ...catalog,
        startCoords: { lat: 37.94, lng: -91.15 },
      }).map((place) => place.name)
    ).toEqual(['Harbour Taverna']);
  });

  it('returns beaches near a named town instead of the villa', () => {
    const gems = [
      {
        id: 'villa-beach',
        name: 'Georgioupoli Beach',
        category: 'Beaches',
        photoUrl: 'https://example.com/geo.jpg',
        latitude: 35.36,
        longitude: 24.26,
      },
      {
        id: 'paleochora-beach',
        name: 'Pachia Ammos Beach (Paleochora)',
        category: 'Beaches',
        photoUrl: 'https://example.com/paleochora.jpg',
        latitude: 35.2323,
        longitude: 23.6781,
      },
    ];

    expect(
      collectAskVailoLocalPlaces(['Beaches'], 29, {
        locale: 'en',
        primaryLocale: 'en',
        startCoords: { lat: 35.36, lng: 24.26 },
        gems,
      }).map((place) => place.name)
    ).toEqual(['Georgioupoli Beach']);

    expect(
      collectAskVailoLocalPlaces(['Beaches'], 12, {
        locale: 'en',
        primaryLocale: 'en',
        startCoords: { lat: 35.231, lng: 23.681 },
        requirePlaceCoords: true,
        gems,
      }).map((place) => place.name)
    ).toEqual(['Pachia Ammos Beach (Paleochora)']);
  });

  it('groups bookable excursions by category for carousel rows', () => {
    const excursions = collectAskVailoExcursions(
      [
        {
          providerId: 'p1',
          providerName: 'Blue Sea',
          excursion: {
            id: 'sail-1',
            title: 'Daily Sailing',
            subtitle: 'Group cruise',
            categories: ['sailing'],
            durationType: 'full_day',
            heroPhotoUrl: 'https://example.com/sail.jpg',
            currency: 'EUR',
            pricingModel: 'per_person',
            seasonPrices: [{ adult: 120, fromDate: '2026-01-01', toDate: '2026-12-31' }],
          },
        },
        {
          providerId: 'p2',
          providerName: 'Peak Guides',
          excursion: {
            id: 'hike-1',
            title: 'Gorge Walk',
            categories: ['hiking_tours'],
            durationType: 'half_day',
            heroPhotoUrl: 'https://example.com/hike.jpg',
            currency: 'EUR',
            pricingModel: 'per_person',
            seasonPrices: [{ adult: 45, fromDate: '2026-01-01', toDate: '2026-12-31' }],
          },
        },
      ],
      'What excursions can we book?'
    );

    expect(excursions.map((item) => `${item.category}:${item.title}`)).toEqual([
      'Sailing:Daily Sailing',
      'Hiking tours:Gorge Walk',
    ]);
    expect(excursions[0]?.photoUrl).toContain('sail.jpg');
    expect(excursions[0]?.listingKey).toBe('p1/sail-1');
  });
});
