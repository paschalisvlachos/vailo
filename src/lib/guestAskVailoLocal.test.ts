import { describe, expect, it } from 'vitest';
import {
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
      type: 'ask-distance',
      categories: ['Dining'],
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
    expect(step).toMatchObject({ type: 'ask-distance', categories: ['Dining'] });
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
    expect(step).toMatchObject({ type: 'ask-distance', categories: ['Dining'] });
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
});
