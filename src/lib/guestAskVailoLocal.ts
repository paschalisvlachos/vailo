import {
  inferCategoryPrimariesFromText,
  parseRequestedDistanceKm,
  type CategoryMatchOption,
} from './aiExpertChatIntent';
import {
  featureBelongsToCategory,
  gemBelongsToCategory,
} from './categoryLocale';
import { isHikingTrailsCategory, trailCoords, type LocalTrailRecord } from './localTrailsCore';
import { resolveLocalizedString } from './propertyContentLocales';
import {
  excursionDurationLabel,
  excursionLowestAdultPrice,
  formatExcursionPrice,
  type Excursion,
} from './excursion';
import { excursionCategoryLabel, isExcursionTourTypeCategory } from './excursionCategories';
import { askVailoExcursionListingKey } from './guestAskVailoHandoff';

const MAX_LOCAL_PLACES = 6;
const MAX_PLACES_PER_CATEGORY = 4;
const MAX_ASK_CATEGORIES = 3;
const WALKING_KM = 3;

const ASK_VAILO_INTENTS: Array<{ intent: RegExp; category: RegExp }> = [
  {
    intent: /\b(swim(?:ming)?|snorkel(?:ing)?|beach(?:es)?|sea|coast|cove|bays?)\b/i,
    category: /\b(beach(?:es)?|swim|coast|sea|coves?|bays?|shore)\b/i,
  },
  {
    intent: /\b(eat(?:ing)?|food|restaurant|taverna|lunch|dinner|breakfast|brunch|dine|meals?|supper|cuisine)\b/i,
    category: /\b(dining|food|restaurant|taverna|eat|meal|kitchen|bakery|breakfast|brunch)\b/i,
  },
  {
    intent: /\b(drink(?:s|ing)?|bar|wine|cocktail|beer|coffee|café|cafe|nightlife)\b/i,
    category: /\b(drink|bar|wine|coffee|café|cafe|night|cocktail)\b/i,
  },
  {
    intent: /\b(hike|hiking|trail|walk(?:ing)?)\b/i,
    category: /\b(hike|trail|walk)\b/i,
  },
  {
    intent: /\b(shop(?:ping)?|market|boutique)\b/i,
    category: /\b(shop|market|boutique|retail)\b/i,
  },
  {
    intent: /\b(culture|museum|history|historic|sightseeing|monument|archaeolog)\b/i,
    category: /\b(culture|museum|history|historic|sight|monument|archaeolog)\b/i,
  },
];

const STAY_RE =
  /\b(wi-?fi|wifi|check-?out|check-?in|parking|park|washer|washing|laundry|air.?condition|\bac\b|keys?|password|house rules?|appliance|oven|dishwasher|heating|hot water)\b/i;

const EXCURSION_RE =
  /\b(excursion|excursions|book\s*&\s*arrange|book and arrange|yacht|cruise|viator|private tour|group tour)\b/i;

const LOCAL_RE =
  /\b(today|nearby|near(?:by)?|local|restaurant|taverna|eat|food|beach|hike|hiking|trail|visit|drink|coffee|cafe|café|dinner|lunch|breakfast|brunch|what should we do|where should we|live like a local|places?|spots?)\b/i;

const NEARBY_LOCATION_RE =
  /\b(near me|nearby|near here|close to me|close by|around me|around here|my location|current location|where i am|κοντά μου|κοντα μου)\b/i;

export type AskVailoLocalPlace = {
  id: string;
  name: string;
  detail: string;
  category: string;
  distanceKm: number | null;
  photoUrl: string;
  googlePlaceId: string;
  googleMapsUrl: string;
  latitude: number | null;
  longitude: number | null;
};

export type AskVailoExcursionCard = {
  id: string;
  providerId: string;
  listingKey: string;
  title: string;
  detail: string;
  category: string;
  photoUrl: string;
  priceLabel: string;
  providerName: string;
};

const MAX_EXCURSIONS_PER_CATEGORY = 8;
const EXCURSION_STOP_WORDS = new Set([
  'what',
  'which',
  'where',
  'when',
  'can',
  'we',
  'you',
  'the',
  'for',
  'and',
  'any',
  'some',
  'please',
  'show',
  'list',
  'about',
  'with',
  'from',
  'your',
  'have',
  'book',
  'booking',
  'excursion',
  'excursions',
  'experience',
  'experiences',
  'arrange',
  'viator',
  'tour',
  'tours',
]);

export type AskVailoLocalSession = {
  categories: string[];
  distanceKm: number | null;
};

export type AskVailoLocalPending = {
  originalQuestion: string;
  categories: string[];
  distanceKm: number | null;
  awaiting: 'category' | 'distance' | 'location';
  useGuestLocation: boolean;
  locationResolved?: boolean;
};

export type AskVailoLocalStep =
  | { type: 'not-local' }
  | {
      type: 'ask-category';
      originalQuestion: string;
      categories: string[];
      distanceKm: number | null;
      useGuestLocation: boolean;
    }
  | {
      type: 'ask-location';
      originalQuestion: string;
      categories: string[];
      distanceKm: number | null;
      useGuestLocation: true;
    }
  | {
      type: 'ask-distance';
      originalQuestion: string;
      categories: string[];
      distanceKm: null;
      useGuestLocation: boolean;
    }
  | {
      type: 'ready';
      originalQuestion: string;
      categories: string[];
      distanceKm: number;
      useGuestLocation: boolean;
    };

export type AskVailoLocalCatalog = {
  locale: string;
  primaryLocale: string;
  reviewedLocales?: string[] | null;
  gems?: unknown[];
  features?: unknown[];
  discoveredPlaces?: unknown[];
  trails?: LocalTrailRecord[];
  catalogDocs?: Record<string, unknown>[];
  subcategoriesByParentPrimary?: Record<string, CategoryMatchOption[]>;
  startCoords?: { lat: number; lng: number } | null;
  /** When true, only places with real coordinates are kept and villa distanceKm is ignored. */
  requirePlaceCoords?: boolean;
};

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function clip(text: string, max = 140): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trim()}…`;
}

function extractCoords(obj: Record<string, unknown> | null | undefined): { lat: number; lng: number } | null {
  if (!obj) return null;
  const nested = asRecord(obj.coords) || asRecord(obj.location) || asRecord(obj.geo);
  let latRaw: unknown = obj.latitude ?? obj.lat ?? nested?.latitude ?? nested?.lat;
  let lngRaw: unknown = obj.longitude ?? obj.lng ?? nested?.longitude ?? nested?.lng;
  if (typeof obj.coordinates === 'string' && obj.coordinates.includes(',')) {
    const parts = obj.coordinates.split(',');
    latRaw = parts[0]?.trim();
    lngRaw = parts[1]?.trim();
  }
  const lat = parseFloat(String(latRaw ?? ''));
  const lng = parseFloat(String(lngRaw ?? ''));
  if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  return null;
}

export function askVailoDistanceKm(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number }
): number {
  return drivingKm(from.lat, from.lng, to.lat, to.lng);
}

function drivingKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 1.35;
}

function localized(
  row: Record<string, unknown>,
  field: string,
  locale: string,
  primaryLocale: string,
  reviewedLocales?: string[] | null
): string {
  return resolveLocalizedString(row, field, locale, primaryLocale, reviewedLocales) || str(row[field]);
}

export function isAskVailoStayQuestion(text: string): boolean {
  return STAY_RE.test(text);
}

export function isAskVailoExcursionQuestion(text: string): boolean {
  return EXCURSION_RE.test(text) && !LOCAL_RE.test(text);
}

export function isAskVailoNearbyLocationQuestion(text: string): boolean {
  return NEARBY_LOCATION_RE.test(text);
}

export function parseAskVailoDistanceKm(text: string): number | null {
  const explicit = parseRequestedDistanceKm(text);
  if (explicit != null) return explicit;
  if (/\b(walk|walking|on foot)\b/i.test(text)) return WALKING_KM;
  const chip = text.trim().match(/^(\d{1,3})\s*km$/i);
  if (chip) {
    const n = parseInt(chip[1], 10);
    if (n > 0 && n <= 300) return n;
  }
  return null;
}

export function flattenAskVailoCategoryOptions(
  parents: CategoryMatchOption[],
  subcategoriesByParentPrimary: Record<string, CategoryMatchOption[]> = {}
): CategoryMatchOption[] {
  const out: CategoryMatchOption[] = [...parents];
  const seen = new Set(parents.map((c) => c.primary.toLowerCase()));
  for (const subs of Object.values(subcategoriesByParentPrimary)) {
    for (const sub of subs) {
      const key = sub.primary.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(sub);
    }
  }
  return out;
}

function categoryBlob(primary: string, categories: CategoryMatchOption[]): string {
  const option = categories.find((cat) => cat.primary === primary);
  return `${primary} ${option?.label || ''}`.toLowerCase();
}

function categoryNamedInText(text: string, option: CategoryMatchOption): boolean {
  const norm = text.toLowerCase();
  const primary = option.primary.trim().toLowerCase();
  if (primary.length >= 3 && norm.includes(primary)) return true;
  return option.label
    .toLowerCase()
    .split(/[/&,+]/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 3)
    .some((part) => norm.includes(part));
}

export function inferAskVailoLocalCategories(
  text: string,
  categories: CategoryMatchOption[],
  parentPrimaries?: string[]
): string[] {
  const chip = categories.find(
    (cat) =>
      cat.primary.toLowerCase() === text.trim().toLowerCase() ||
      cat.label.toLowerCase() === text.trim().toLowerCase()
  );
  if (chip) return [chip.primary];

  const inferred = inferCategoryPrimariesFromText(text, categories, 8);
  if (!inferred.length) return [];

  const parentSet = new Set(
    (parentPrimaries?.length ? parentPrimaries : categories.map((cat) => cat.primary)).map((primary) =>
      primary.toLowerCase()
    )
  );
  const kept: string[] = [];

  for (const primary of inferred) {
    const option = categories.find((cat) => cat.primary === primary);
    if (option && categoryNamedInText(text, option)) kept.push(primary);
  }

  for (const { intent, category } of ASK_VAILO_INTENTS) {
    if (!intent.test(text)) continue;
    const siblings = inferred.filter((primary) => category.test(categoryBlob(primary, categories)));
    if (siblings.some((primary) => kept.includes(primary))) continue;
    const parentSiblings = siblings.filter((primary) => parentSet.has(primary.toLowerCase()));
    const pool = parentSiblings.length ? parentSiblings : siblings;
    if (pool.length) kept.push(preferAskVailoCategory(text, pool));
  }

  if (!kept.length) {
    const parents = inferred.filter((primary) => parentSet.has(primary.toLowerCase()));
    kept.push(preferAskVailoCategory(text, parents.length ? parents : inferred));
  }

  return [...new Set(kept)]
    .sort((left, right) => categoryMentionIndex(text, left, categories) - categoryMentionIndex(text, right, categories))
    .slice(0, MAX_ASK_CATEGORIES);
}

function categoryMentionIndex(
  text: string,
  primary: string,
  categories: CategoryMatchOption[]
): number {
  const norm = text.toLowerCase();
  const option = categories.find((cat) => cat.primary === primary);
  const tokens = [
    primary.toLowerCase(),
    ...(option?.label.toLowerCase().split(/[/&,+]/).map((part) => part.trim()) || []),
  ].filter((part) => part.length >= 3);
  for (const { intent, category } of ASK_VAILO_INTENTS) {
    if (category.test(categoryBlob(primary, categories))) {
      const match = intent.exec(norm);
      if (match?.index != null) tokens.push(match[0]);
    }
  }
  const indexes = tokens
    .map((token) => norm.indexOf(token))
    .filter((index) => index >= 0);
  return indexes.length ? Math.min(...indexes) : Number.MAX_SAFE_INTEGER;
}

function preferAskVailoCategory(text: string, candidates: string[]): string {
  const named = candidates.find((primary) => text.toLowerCase().includes(primary.toLowerCase()));
  if (named) return named;
  if (/\b(breakfast|brunch)\b/i.test(text)) {
    const breakfast = candidates.find((primary) => /breakfast|brunch/i.test(primary));
    if (breakfast) return breakfast;
  }
  if (/\b(street food|gyros?|souvlaki)\b/i.test(text)) {
    const street = candidates.find((primary) => /street/i.test(primary));
    if (street) return street;
  }
  if (/\b(eat(?:ing)?|food|restaurant|taverna|lunch|dinner|dine|meal)\b/i.test(text)) {
    const dining = candidates.find(
      (primary) =>
        /dining|restaurant/i.test(primary) && !/street|breakfast|dessert|brunch/i.test(primary)
    );
    if (dining) return dining;
  }
  return candidates[0];
}

export function isAskVailoLocalQuestion(
  text: string,
  categories: CategoryMatchOption[]
): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (isAskVailoStayQuestion(trimmed)) return false;
  if (isAskVailoExcursionQuestion(trimmed)) return false;
  if (inferAskVailoLocalCategories(trimmed, categories).length > 0) return true;
  return LOCAL_RE.test(trimmed);
}

export function expandAskVailoCategoryPrimaries(
  selected: string[],
  subcategoriesByParentPrimary: Record<string, CategoryMatchOption[]> = {}
): string[] {
  const out: string[] = [];
  for (const cat of selected) {
    out.push(cat);
    for (const sub of subcategoriesByParentPrimary[cat] || []) out.push(sub.primary);
  }
  return [...new Set(out.filter(Boolean))];
}

function needsGuestLocationPrompt(input: {
  originalQuestion: string;
  useGuestLocation: boolean;
  hasGuestLocation?: boolean;
  locationResolved?: boolean;
}): boolean {
  if (input.hasGuestLocation) return false;
  if (input.locationResolved) return false;
  return input.useGuestLocation || isAskVailoNearbyLocationQuestion(input.originalQuestion);
}

function guestLocationWanted(input: {
  originalQuestion: string;
  useGuestLocation: boolean;
  hasGuestLocation?: boolean;
  locationResolved?: boolean;
}): boolean {
  if (input.locationResolved) {
    return Boolean(input.hasGuestLocation && (input.useGuestLocation || isAskVailoNearbyLocationQuestion(input.originalQuestion)));
  }
  return input.useGuestLocation || isAskVailoNearbyLocationQuestion(input.originalQuestion);
}

export function nextAskVailoLocalStep(input: {
  text: string;
  pending: AskVailoLocalPending | null;
  session: AskVailoLocalSession;
  categoryOptions: CategoryMatchOption[];
  parentPrimaries?: string[];
  hasGuestLocation?: boolean;
  locationResolved?: boolean;
}): AskVailoLocalStep {
  const text = input.text.trim();
  if (!text) return { type: 'not-local' };

  if (input.pending) {
    if (isAskVailoStayQuestion(text) || isAskVailoExcursionQuestion(text)) {
      return { type: 'not-local' };
    }

    const inferred = inferAskVailoLocalCategories(
      text,
      input.categoryOptions,
      input.parentPrimaries
    );
    const parsedDistance = parseAskVailoDistanceKm(text);
    const categories =
      inferred.length > 0
        ? inferred
        : input.pending.categories.length
          ? input.pending.categories
          : input.session.categories;
    const distanceKm = parsedDistance ?? input.pending.distanceKm;
    const locationResolved = Boolean(input.locationResolved || input.pending.locationResolved);
    const wantedGuestLocation = guestLocationWanted({
      originalQuestion: input.pending.originalQuestion,
      useGuestLocation: input.pending.useGuestLocation,
      hasGuestLocation: input.hasGuestLocation,
      locationResolved,
    });

    if (!categories.length) {
      return {
        type: 'ask-category',
        originalQuestion: input.pending.originalQuestion,
        categories: [],
        distanceKm,
        useGuestLocation: wantedGuestLocation,
      };
    }
    if (
      needsGuestLocationPrompt({
        originalQuestion: input.pending.originalQuestion,
        useGuestLocation: wantedGuestLocation,
        hasGuestLocation: input.hasGuestLocation,
        locationResolved,
      })
    ) {
      return {
        type: 'ask-location',
        originalQuestion: input.pending.originalQuestion,
        categories,
        distanceKm,
        useGuestLocation: true,
      };
    }
    if (distanceKm == null) {
      return {
        type: 'ask-distance',
        originalQuestion: input.pending.originalQuestion,
        categories,
        distanceKm: null,
        useGuestLocation: Boolean(wantedGuestLocation && input.hasGuestLocation),
      };
    }
    return {
      type: 'ready',
      originalQuestion: input.pending.originalQuestion,
      categories,
      distanceKm,
      useGuestLocation: Boolean(wantedGuestLocation && input.hasGuestLocation),
    };
  }

  if (!isAskVailoLocalQuestion(text, input.categoryOptions)) return { type: 'not-local' };

  const inferred = inferAskVailoLocalCategories(
    text,
    input.categoryOptions,
    input.parentPrimaries
  );
  const parsedDistance = parseAskVailoDistanceKm(text);
  const categories = inferred.length ? inferred : [];
  const distanceKm = parsedDistance;
  const useGuestLocation = isAskVailoNearbyLocationQuestion(text);

  if (!categories.length) {
    return {
      type: 'ask-category',
      originalQuestion: text,
      categories: [],
      distanceKm,
      useGuestLocation,
    };
  }
  if (
    needsGuestLocationPrompt({
      originalQuestion: text,
      useGuestLocation,
      hasGuestLocation: input.hasGuestLocation,
      locationResolved: input.locationResolved,
    })
  ) {
    return {
      type: 'ask-location',
      originalQuestion: text,
      categories,
      distanceKm,
      useGuestLocation: true,
    };
  }
  if (distanceKm == null) {
    return {
      type: 'ask-distance',
      originalQuestion: text,
      categories,
      distanceKm: null,
      useGuestLocation: Boolean(useGuestLocation && input.hasGuestLocation),
    };
  }
  return {
    type: 'ready',
    originalQuestion: text,
    categories,
    distanceKm,
    useGuestLocation: Boolean(useGuestLocation && input.hasGuestLocation),
  };
}

function collectPlacesForCategory(
  category: string,
  maxKm: number,
  catalog: AskVailoLocalCatalog,
  seen: Set<string>
): AskVailoLocalPlace[] {
  const expanded = expandAskVailoCategoryPrimaries(
    [category],
    catalog.subcategoriesByParentPrimary
  );
  const places: AskVailoLocalPlace[] = [];

  const push = (place: AskVailoLocalPlace | null) => {
    if (!place) return;
    const key = place.name.toLowerCase();
    if (seen.has(key)) return;
    if (catalog.requirePlaceCoords && place.distanceKm == null) return;
    if (place.distanceKm != null && place.distanceKm > maxKm) return;
    seen.add(key);
    places.push({ ...place, category });
  };

  if (expanded.some(isHikingTrailsCategory)) {
    for (const [index, trail] of (catalog.trails || []).entries()) {
      const coords = trailCoords(trail);
      const distanceKm =
        catalog.startCoords && coords
          ? drivingKm(catalog.startCoords.lat, catalog.startCoords.lng, coords.lat, coords.lng)
          : null;
      push({
        id: trail.id || `trail-${index}`,
        name: str(trail.name),
        detail: clip(str(trail.description)),
        category,
        distanceKm,
        photoUrl: str(trail.photoUrl),
        googlePlaceId: '',
        googleMapsUrl: str(trail.allTrailsUrl),
        latitude: coords?.lat ?? null,
        longitude: coords?.lng ?? null,
      });
    }
  }

  (catalog.gems || []).forEach((raw, index) => {
    const row = asRecord(raw);
    if (!row || !matchesAnyCategory(row, expanded, catalog, 'gem')) return;
    push(toPlace(row, catalog, category, index));
  });

  (catalog.features || []).forEach((raw, index) => {
    const row = asRecord(raw);
    if (!row || !matchesAnyCategory(row, expanded, catalog, 'feature')) return;
    push(toPlace(row, catalog, category, index));
  });

  (catalog.discoveredPlaces || []).forEach((raw, index) => {
    const row = asRecord(raw);
    if (!row || !matchesAnyCategory(row, expanded, catalog, 'place')) return;
    push(toPlace(row, catalog, category, index));
  });

  places.sort((a, b) => {
    const aPhoto = a.photoUrl ? 0 : 1;
    const bPhoto = b.photoUrl ? 0 : 1;
    if (aPhoto !== bPhoto) return aPhoto - bPhoto;
    if (a.distanceKm == null && b.distanceKm == null) return a.name.localeCompare(b.name);
    if (a.distanceKm == null) return 1;
    if (b.distanceKm == null) return -1;
    return a.distanceKm - b.distanceKm;
  });

  return places;
}

function matchesAnyCategory(
  row: Record<string, unknown>,
  categories: string[],
  catalog: AskVailoLocalCatalog,
  kind: 'gem' | 'feature' | 'place'
): boolean {
  const docs = catalog.catalogDocs || [];
  return categories.some((cat) => {
    if (kind === 'feature') {
      return featureBelongsToCategory(row, cat, docs, catalog.primaryLocale);
    }
    if (gemBelongsToCategory(row, cat, docs, catalog.primaryLocale, catalog.locale)) return true;
    const raw = str(row.category).toLowerCase();
    return Boolean(raw && raw === cat.toLowerCase());
  });
}

function distanceFor(
  row: Record<string, unknown>,
  catalog: AskVailoLocalCatalog
): number | null {
  const coords = extractCoords(row);
  const start = catalog.startCoords;
  if (start && coords) return drivingKm(start.lat, start.lng, coords.lat, coords.lng);
  if (catalog.requirePlaceCoords) return null;
  if (typeof row.distanceKm === 'number' && Number.isFinite(row.distanceKm)) return row.distanceKm;
  return null;
}

function toPlace(
  row: Record<string, unknown>,
  catalog: AskVailoLocalCatalog,
  fallbackCategory: string,
  index: number
): AskVailoLocalPlace | null {
  const name =
    localized(row, 'name', catalog.locale, catalog.primaryLocale, catalog.reviewedLocales) ||
    str(row.businessName);
  if (!name) return null;
  const category = fallbackCategory;
  const description = clip(
    localized(row, 'description', catalog.locale, catalog.primaryLocale, catalog.reviewedLocales)
  );
  const distanceKm = distanceFor(row, catalog);
  const coords = extractCoords(row);
  return {
    id: str(row.id) || `${name}-${index}`,
    name,
    detail: description,
    category,
    distanceKm,
    photoUrl: str(row.photoUrl),
    googlePlaceId: str(row.googlePlaceId),
    googleMapsUrl: str(row.googleMapsUrl),
    latitude: coords?.lat ?? null,
    longitude: coords?.lng ?? null,
  };
}

export function collectAskVailoLocalPlaces(
  categories: string[],
  maxKm: number,
  catalog: AskVailoLocalCatalog
): AskVailoLocalPlace[] {
  const selected = categories.filter(Boolean);
  const seen = new Set<string>();
  const places: AskVailoLocalPlace[] = [];
  const perCategoryCap = selected.length > 1 ? MAX_PLACES_PER_CATEGORY : MAX_LOCAL_PLACES;

  for (const category of selected) {
    places.push(...collectPlacesForCategory(category, maxKm, catalog, seen).slice(0, perCategoryCap));
  }

  return places;
}

export function collectAskVailoClosestPlaces(
  categories: string[],
  catalog: AskVailoLocalCatalog
): AskVailoLocalPlace[] {
  return collectAskVailoLocalPlaces(categories, 50_000, {
    ...catalog,
    requirePlaceCoords: true,
  });
}

export function categoryLabelsForPrimaries(
  primaries: string[],
  options: CategoryMatchOption[]
): string {
  return primaries
    .map((primary) => options.find((opt) => opt.primary === primary)?.label || primary)
    .filter(Boolean)
    .join(', ');
}

function excursionCategoryName(categories: string[] | undefined): string {
  const raw =
    (categories || []).find((value) => value && !isExcursionTourTypeCategory(value)) ||
    (categories || [])[0] ||
    'Experiences';
  return excursionCategoryLabel(raw) || raw;
}

function excursionSearchBlob(listing: Record<string, unknown>, excursion: Record<string, unknown>): string {
  const categories = Array.isArray(excursion.categories)
    ? excursion.categories.map((value) => String(value || '')).join(' ')
    : '';
  return [
    str(excursion.title),
    str(excursion.subtitle),
    str(excursion.description),
    str(listing.providerName),
    categories,
    excursionCategoryName(Array.isArray(excursion.categories) ? excursion.categories.map(String) : []),
  ]
    .join(' ')
    .toLowerCase();
}

export function collectAskVailoExcursions(
  listings: unknown[],
  question: string
): AskVailoExcursionCard[] {
  const cards: Array<AskVailoExcursionCard & { searchBlob: string }> = [];
  const seen = new Set<string>();

  for (const [index, raw] of listings.entries()) {
    const listing = asRecord(raw);
    const excursion = asRecord(listing?.excursion);
    if (!listing || !excursion) continue;
    const title = str(excursion.title);
    if (!title) continue;
    const providerId = str(listing.providerId);
    const excursionId = str(excursion.id) || `${providerId}-${title}-${index}`;
    const id = excursionId;
    const listingKey = askVailoExcursionListingKey(providerId, str(excursion.id) || excursionId);
    if (seen.has(id)) continue;
    seen.add(id);

    const duration = excursionDurationLabel(excursion as Pick<
      Excursion,
      'durationType' | 'durationMinutes' | 'durationLabel'
    >);
    const lowest = excursionLowestAdultPrice(
      excursion as Pick<Excursion, 'seasonPrices' | 'pricingModel'>
    );
    const priceLabel =
      lowest != null
        ? formatExcursionPrice(lowest, str(excursion.currency) || 'EUR', {
            from: excursion.showPriceFrom !== false,
          })
        : '';
    const providerName = str(listing.providerName);
    const subtitle = str(excursion.subtitle);
    const durationText = duration !== '—' ? duration : '';
    const detail = [
      subtitle,
      durationText && !subtitle.toLowerCase().includes(durationText.toLowerCase()) ? durationText : '',
      providerName,
    ]
      .filter(Boolean)
      .join(' · ');

    cards.push({
      id,
      providerId,
      listingKey,
      title,
      detail,
      category: excursionCategoryName(
        Array.isArray(excursion.categories) ? excursion.categories.map((value) => String(value || '')) : []
      ),
      photoUrl: str(excursion.heroPhotoUrl),
      priceLabel,
      providerName,
      searchBlob: excursionSearchBlob(listing, excursion),
    });
  }

  const keywords = question
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .map((token) => token.trim())
    .filter((token) => token.length >= 3 && !EXCURSION_STOP_WORDS.has(token));

  const matched = keywords.length
    ? cards.filter((card) => keywords.some((keyword) => card.searchBlob.includes(keyword)))
    : cards;

  const selected = matched.length ? matched : cards;
  const grouped = new Map<string, AskVailoExcursionCard[]>();
  for (const card of selected) {
    const list = grouped.get(card.category) || [];
    if (list.length >= MAX_EXCURSIONS_PER_CATEGORY) continue;
    const visible: AskVailoExcursionCard & { searchBlob?: string } = { ...card };
    delete visible.searchBlob;
    list.push(visible);
    grouped.set(card.category, list);
  }
  return [...grouped.values()].flat();
}
