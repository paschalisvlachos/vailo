import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./firebase', () => ({
  ai: {},
  app: {},
  auth: {},
  db: {},
  storage: {},
  cloudFunctions: {},
}));

vi.mock('firebase/ai', () => ({
  getGenerativeModel: vi.fn(),
}));

const resolveCustomLocation = vi.fn();

vi.mock('./geocoding', () => ({
  resolveCustomLocation: (...args: unknown[]) => resolveCustomLocation(...args),
  bareGooglePlaceId: (value: unknown) => String(value || '').replace(/^places\//, ''),
  isDirectPlaceMapsUrl: () => false,
}));

vi.mock('./guestDiscoveredPlaces', () => ({
  isGuestVerifiedDiscoveredPlace: () => false,
}));

vi.mock('./aiExpertPlanDebug', () => ({
  logPickEvent: () => undefined,
}));

import {
  parseRequestedDistanceKm,
} from './aiExpertChatIntent';
import {
  buildGeocodeQueryVariants,
  conciergeRadiusForAnchor,
  extractLocationQuery,
  filterCoordsWithinRadius,
  mentionsNearProperty,
  peekConciergeAnchorFromText,
  resolveConciergeLocation,
  type ConciergeAnchor,
} from './conciergeChatLocation';
import {
  buildConciergeMatchPool,
  filterConciergeMatchPool,
  finalizeConciergeCuratedItems,
  formatTextOnlyRecommendations,
  processConciergeRecommendations,
} from './conciergeRecommendations';
import {
  buildConciergeSystemPrompt,
  parseConciergeStructuredReply,
} from './liveLikeLocalConciergeChat';

const propertyAnchor: ConciergeAnchor = {
  label: 'Near Villa Petra, Villa Petra Philippos',
  coords: { lat: 35.339, lng: 23.548 },
  isProperty: true,
};

const paleochoraAnchor: ConciergeAnchor = {
  label: 'Paleochora, Chania',
  coords: { lat: 35.231, lng: 23.681 },
  isProperty: false,
  placeKind: 'town',
};

const allowDayTrip = async () => ({ ok: true as const });

describe('Live like a local chat location parsing', () => {
  it('keeps nearby and near-me questions on the stay instead of inventing a place', () => {
    expect(extractLocationQuery('Where should I eat nearby?')).toBeNull();
    expect(extractLocationQuery('Where can we swim near me?')).toBeNull();
    expect(extractLocationQuery('best tavernas around here')).toBeNull();
    expect(mentionsNearProperty('Where should I eat near the villa?')).toBe(true);
    expect(extractLocationQuery('Where should I eat near the villa?')).toBeNull();
    expect(mentionsNearProperty('κοντά στη βίλα')).toBe(true);
    expect(extractLocationQuery('κοντά στη βίλα')).toBeNull();
  });

  it('extracts a named town from natural chat questions', () => {
    expect(extractLocationQuery('where can I swim in paleochora')?.toLowerCase()).toBe(
      'paleochora'
    );
    expect(extractLocationQuery('restaurants in Paleochora tonight')?.toLowerCase()).toBe(
      'paleochora'
    );
    expect(extractLocationQuery('best beaches around Paleochora')?.toLowerCase()).toBe(
      'paleochora'
    );
  });

  it('extracts Greek place names from chat questions', () => {
    expect(extractLocationQuery('πού να φάμε στην Παλαιόχωρα')).toBe('Παλαιόχωρα');
  });

  it('does not treat meal words, times of day, or the sea as a destination', () => {
    expect(extractLocationQuery('somewhere to eat at lunch')).toBeNull();
    expect(extractLocationQuery('coffee in the morning')).toBeNull();
    expect(extractLocationQuery('where can I swim in the sea')).toBeNull();
    expect(extractLocationQuery('a quiet dinner in the evening')).toBeNull();
    expect(extractLocationQuery('places in walking distance')).toBeNull();
  });

  it('does not geocode generic venue words as if they were towns', () => {
    expect(extractLocationQuery('I want to eat at a taverna')).toBeNull();
    expect(extractLocationQuery('drinks at a beach bar')).toBeNull();
    expect(extractLocationQuery('stay at the villa')).toBeNull();
  });

  it('does not treat "to eat" as a location preposition', () => {
    expect(extractLocationQuery('best place to eat')).toBeNull();
  });

  it('peeks the Chania old town without a network lookup', () => {
    const peeked = peekConciergeAnchorFromText(
      'restaurants at the old port in Chania',
      'Chania'
    );
    expect(peeked?.label).toBe('Old Town, Chania');
    expect(peeked?.isProperty).toBe(false);
  });

  it('builds geocoder variants that keep the named town', () => {
    expect(buildGeocodeQueryVariants('paleochora', 'Chania', 'Greece')).toEqual(
      expect.arrayContaining(['paleochora', 'paleochora, Chania', 'paleochora, Chania, Greece'])
    );
  });
});

describe('Live like a local chat radius', () => {
  it('uses a tighter radius for a named town than for the stay', () => {
    expect(conciergeRadiusForAnchor(propertyAnchor, 'where should we eat?')).toBe(15);
    expect(conciergeRadiusForAnchor(paleochoraAnchor, 'where should we eat?')).toBe(8);
  });

  it('honours an explicit kilometre limit in the same message', () => {
    expect(parseRequestedDistanceKm('beaches within 12 km')).toBe(12);
    expect(conciergeRadiusForAnchor(propertyAnchor, 'beaches within 12km')).toBe(12);
    expect(conciergeRadiusForAnchor(paleochoraAnchor, 'food within 20 kilometres')).toBe(20);
  });

  it('keeps only places inside the chat radius', () => {
    const rows = [
      { name: 'near', latitude: 35.232, longitude: 23.682 },
      { name: 'far', latitude: 35.513, longitude: 24.018 },
      { name: 'nocoords' },
    ];
    const kept = filterCoordsWithinRadius(rows, paleochoraAnchor.coords, 8, {
      requireCoords: true,
      strict: true,
    });
    expect(kept.map((row) => row.name)).toEqual(['near']);
  });
});

describe('Live like a local chat location resolution', () => {
  beforeEach(() => {
    resolveCustomLocation.mockReset();
  });

  it('defaults to the property when the guest names no other place', async () => {
    const result = await resolveConciergeLocation({
      userText: 'Where should we eat tonight?',
      sessionAnchor: propertyAnchor,
      propertyAnchor,
      propCoords: propertyAnchor.coords,
      country: 'Greece',
      cityArea: 'Chania',
      locale: 'en',
      validateDayTrip: allowDayTrip,
    });
    expect(result).toMatchObject({
      status: 'ready',
      anchor: { isProperty: true },
      radiusKm: 15,
    });
    expect(resolveCustomLocation).not.toHaveBeenCalled();
  });

  it('moves the search to a named town instead of staying at the villa', async () => {
    resolveCustomLocation.mockResolvedValue({
      type: 'single',
      place: {
        lat: 35.231,
        lng: 23.681,
        label: 'Paleochora',
        displayName: 'Paleochora, Chania, Greece',
        placeKind: 'town',
      },
    });

    const result = await resolveConciergeLocation({
      userText: 'where can I swim in paleochora',
      sessionAnchor: propertyAnchor,
      propertyAnchor,
      propCoords: propertyAnchor.coords,
      country: 'Greece',
      cityArea: 'Chania',
      locale: 'en',
      validateDayTrip: allowDayTrip,
    });

    expect(resolveCustomLocation).toHaveBeenCalled();
    expect(result.status).toBe('ready');
    if (result.status === 'ready') {
      expect(result.anchor.isProperty).toBe(false);
      expect(result.anchor.label.toLowerCase()).toContain('paleochora');
      expect(result.anchor.coords).toEqual({ lat: 35.231, lng: 23.681 });
    }
  });

  it('keeps a previous named-town anchor for a follow-up with no new place', async () => {
    const result = await resolveConciergeLocation({
      userText: 'and somewhere for dinner?',
      sessionAnchor: paleochoraAnchor,
      propertyAnchor,
      propCoords: propertyAnchor.coords,
      country: 'Greece',
      cityArea: 'Chania',
      locale: 'en',
      validateDayTrip: allowDayTrip,
    });
    expect(result).toMatchObject({
      status: 'ready',
      anchor: { label: 'Paleochora, Chania', isProperty: false },
      radiusKm: 8,
    });
  });

  it('returns to the stay when the guest asks for places near the villa', async () => {
    resolveCustomLocation.mockResolvedValue({
      type: 'not_found',
      message: 'I couldn\'t find "villa".',
    });
    const result = await resolveConciergeLocation({
      userText: 'actually, food near the villa',
      sessionAnchor: paleochoraAnchor,
      propertyAnchor,
      propCoords: propertyAnchor.coords,
      country: 'Greece',
      cityArea: 'Chania',
      locale: 'en',
      validateDayTrip: allowDayTrip,
    });
    expect(result).toMatchObject({
      status: 'ready',
      anchor: { isProperty: true },
    });
  });

  it('asks the guest to choose when geocoding finds several matches', async () => {
    resolveCustomLocation.mockResolvedValue({
      type: 'choose',
      message: 'Which place did you mean?',
      candidates: [
        { lat: 35.23, lng: 23.68, label: 'Paleochora, Chania', displayName: 'Paleochora, Chania' },
        { lat: 35.51, lng: 24.02, label: 'Paleochora, Heraklion', displayName: 'Paleochora, Heraklion' },
      ],
    });

    const result = await resolveConciergeLocation({
      userText: 'beaches in Paleochora',
      sessionAnchor: propertyAnchor,
      propertyAnchor,
      propCoords: propertyAnchor.coords,
      country: 'Greece',
      cityArea: 'Chania',
      locale: 'en',
      validateDayTrip: allowDayTrip,
    });
    expect(result.status).toBe('choose');
  });

  it('declines a named place that is too far for a day trip', async () => {
    resolveCustomLocation.mockResolvedValue({
      type: 'single',
      place: {
        lat: 37.98,
        lng: 23.72,
        label: 'Athens',
        displayName: 'Athens, Greece',
        placeKind: 'city',
      },
    });

    const result = await resolveConciergeLocation({
      userText: 'restaurants in Athens',
      sessionAnchor: propertyAnchor,
      propertyAnchor,
      propCoords: propertyAnchor.coords,
      country: 'Greece',
      cityArea: 'Chania',
      locale: 'en',
      validateDayTrip: async () => ({
        ok: false as const,
        message: 'Athens is too far for a day trip from your stay.',
      }),
    });
    expect(result).toMatchObject({
      status: 'declined',
      message: 'Athens is too far for a day trip from your stay.',
    });
  });
});

describe('Live like a local chat reply parsing', () => {
  it('reads a discovery question with no places yet', () => {
    const parsed = parseConciergeStructuredReply(
      JSON.stringify({
        phase: 'discovery',
        replyText: 'Are you after a swim or a long beach walk?',
        recommendations: [],
      })
    );
    expect(parsed).toEqual({
      phase: 'discovery',
      replyText: 'Are you after a swim or a long beach walk?',
      recommendations: [],
    });
  });

  it('reads recommendations from fenced JSON', () => {
    const parsed = parseConciergeStructuredReply(`\`\`\`json
{
  "phase": "recommendations",
  "replyText": "Two easy swims near Paleochora.",
  "recommendations": [
    { "title": "Pachia Ammos", "description": "Long sandy beach.", "category": "Beach" },
    { "name": "Gialiskari", "description": "Sheltered cove.", "category": "Beach" }
  ]
}
\`\`\``);
    expect(parsed.phase).toBe('recommendations');
    expect(parsed.replyText).toBe('Two easy swims near Paleochora.');
    expect(parsed.recommendations.map((item) => item.title)).toEqual([
      'Pachia Ammos',
      'Gialiskari',
    ]);
  });

  it('repairs a truncated recommendations payload instead of dropping the list', () => {
    const parsed = parseConciergeStructuredReply(
      '{"phase":"recommendations","replyText":"Try these.","recommendations":[{"title":"Pachia Ammos","description":"Sandy beach."},{"title":"Gialiskari","description":"Calm cove."}'
    );
    expect(parsed.recommendations.map((item) => item.title)).toEqual([
      'Pachia Ammos',
      'Gialiskari',
    ]);
  });

  it('does not show raw JSON to the guest when replyText is missing', () => {
    const parsed = parseConciergeStructuredReply(
      JSON.stringify({
        phase: 'recommendations',
        recommendations: [
          { title: 'Pachia Ammos', description: 'Sandy beach.', category: 'Beach' },
        ],
      })
    );
    expect(parsed.replyText).not.toMatch(/^\s*\{/);
    expect(parsed.recommendations).toHaveLength(1);
  });

  it('strips markdown markers so guests do not see raw asterisks', () => {
    const parsed = parseConciergeStructuredReply(
      JSON.stringify({
        phase: 'recommendations',
        replyText: 'Try **Pachia Ammos** for a swim.',
        recommendations: [
          { title: '**Pachia Ammos**', description: 'A *quiet* sandy beach.', category: 'Beach' },
        ],
      })
    );
    expect(parsed.replyText).toBe('Try Pachia Ammos for a swim.');
    expect(parsed.recommendations[0]?.title).toBe('Pachia Ammos');
    expect(parsed.recommendations[0]?.description).toBe('A quiet sandy beach.');
  });
});

describe('Live like a local chat curated matching', () => {
  const pool = buildConciergeMatchPool({
    gems: [
      {
        name: 'Pachia Ammos',
        category: 'Beach',
        description: 'Long sandy beach.',
        photoUrl: 'https://example.com/pachia.jpg',
        googleMapsUrl: 'https://maps.example/pachia',
        latitude: 35.228,
        longitude: 23.67,
        alternateTitles: ['Pacheia Ammos'],
      },
      {
        name: 'Far Away Beach',
        category: 'Beach',
        latitude: 35.513,
        longitude: 24.018,
      },
    ],
    features: [
      {
        businessName: 'Methexis Taverna',
        categories: ['Dining'],
        description: 'Harbour taverna.',
        photoUrl: 'https://example.com/methexis.jpg',
        latitude: 35.23,
        longitude: 23.682,
      },
    ],
    discoveredPlaces: [
      {
        name: 'Unreviewed Cove',
        category: 'Beach',
        latitude: 35.229,
        longitude: 23.675,
        reviewStatus: 'pending',
      },
      {
        name: 'Reviewed Cove',
        category: 'Beach',
        latitude: 35.229,
        longitude: 23.675,
        reviewStatus: 'reviewed',
        photoUrl: 'https://example.com/cove.jpg',
      },
    ],
    locale: 'en',
    primaryLocale: 'en',
    reviewedLocales: ['en'],
  });

  it('includes gems, features, and reviewed discovered places only', () => {
    expect(pool.map((entry) => entry.name)).toEqual([
      'Pachia Ammos',
      'Far Away Beach',
      'Methexis Taverna',
      'Reviewed Cove',
    ]);
  });

  it('matches curated cards by official name or alternate title', () => {
    const processed = processConciergeRecommendations(
      {
        phase: 'recommendations',
        replyText: 'Two good options.',
        recommendations: [
          { title: 'Pacheia Ammos', description: 'Swim here.', category: 'Beach' },
          { title: 'Unknown Taverna', description: 'AI only.', category: 'Dining' },
        ],
      },
      pool
    );
    expect(processed.curatedItems.map((item) => item.title)).toEqual(['Pachia Ammos']);
    expect(processed.curatedItems[0]?.photoUrl).toBe('https://example.com/pachia.jpg');
    expect(processed.textOnly.map((item) => item.title)).toEqual(['Unknown Taverna']);
  });

  it('keeps mixed chat results grouped by the categories the guest asked about', () => {
    const processed = processConciergeRecommendations(
      {
        phase: 'recommendations',
        replyText: 'A swim and a meal.',
        recommendations: [
          { title: 'Pachia Ammos', description: 'Swim here.', category: 'Beach' },
          { title: 'Methexis Taverna', description: 'Eat here.', category: 'Dining' },
        ],
      },
      pool
    );
    expect(processed.curatedItems.map((item) => item.title)).toEqual([
      'Pachia Ammos',
      'Methexis Taverna',
    ]);
    expect(processed.categoryName).toMatch(/Beach/i);
    expect(processed.categoryName).toMatch(/Dining/i);
  });

  it('drops curated cards that sit outside the named-town radius', () => {
    const nearby = filterConciergeMatchPool(pool, paleochoraAnchor.coords, 8, {
      requireCoords: true,
      strict: true,
    });
    expect(nearby.map((entry) => entry.name)).toEqual([
      'Pachia Ammos',
      'Methexis Taverna',
      'Reviewed Cove',
    ]);

    const cards = finalizeConciergeCuratedItems(
      [
        {
          title: 'Pachia Ammos',
          latitude: 35.228,
          longitude: 23.67,
        },
        {
          title: 'Far Away Beach',
          latitude: 35.513,
          longitude: 24.018,
        },
        { title: 'No coords' },
      ],
      paleochoraAnchor.coords,
      8
    );
    expect(cards.map((item) => item.title)).toEqual(['Pachia Ammos']);
    expect(cards[0]?.estimatedDistance).toMatch(/km$/);
  });

  it('formats unmatched suggestions as a numbered list', () => {
    expect(
      formatTextOnlyRecommendations([
        { title: 'Unknown Taverna', description: 'Ask locally for today’s catch.' },
      ])
    ).toBe('1. Unknown Taverna\nAsk locally for today’s catch.');
  });
});

describe('Live like a local chat prompt', () => {
  it('anchors a named-town chat away from the accommodation', () => {
    const prompt = buildConciergeSystemPrompt('en', {
      propertyName: 'Villa Petra',
      propertyTypeName: 'Villa Petra Philippos',
      areaName: 'Chania',
      country: 'Greece',
      categories: [{ label: 'Beach', knowledge: 'Prefer organised beaches with shade.' }],
      curatedPlaces: [
        { name: 'Pachia Ammos', category: 'Beach', description: 'Sandy beach.', scope: 'area' },
      ],
      searchAnchor: {
        label: 'Paleochora',
        coords: paleochoraAnchor.coords,
        isProperty: false,
        radiusKm: 8,
      },
    });

    expect(prompt).toContain('NOT at their accommodation');
    expect(prompt).toContain('Paleochora');
    expect(prompt).toContain('within 8km');
    expect(prompt).toContain('Pachia Ammos');
    expect(prompt).toContain('Prefer organised beaches with shade.');
    expect(prompt).toMatch(/JSON/i);
  });

  it('anchors a stay chat on the villa', () => {
    const prompt = buildConciergeSystemPrompt('el', {
      propertyName: 'Villa Petra',
      areaName: 'Chania',
      country: 'Greece',
      categories: [],
      curatedPlaces: [],
      searchAnchor: {
        label: 'Villa Petra',
        coords: propertyAnchor.coords,
        isProperty: true,
        radiusKm: 15,
      },
    });
    expect(prompt).toContain("guest's accommodation");
    expect(prompt).toContain('within 15km');
    expect(prompt).toMatch(/Greek|el/i);
  });
});
