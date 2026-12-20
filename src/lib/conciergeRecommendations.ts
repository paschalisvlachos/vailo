import { effectiveMaxDistanceKm } from './flexiblePicks';
import { resolveLocalizedString } from './propertyContentLocales';
import { namesLikelySame, normalizePlaceName } from './placeNameUtils';
import type { UnverifiedAiMention } from './guestDiscoveredPlaces';

export type ConciergeRecommendation = {
  title: string;
  description: string;
  category?: string;
};

export type ConciergeStructuredReply = {
  phase: 'discovery' | 'recommendations';
  replyText: string;
  recommendations: ConciergeRecommendation[];
};

export type ConciergePickItem = {
  title: string;
  description?: string;
  estimatedDistance?: string;
  source?: string;
  photoUrl?: string;
  googleMapsUrl?: string;
  googlePlaceId?: string;
  latitude?: number;
  longitude?: number;
  sourceAreaLabel?: string;
  category?: string;
};

type PoolEntry = {
  name: string;
  category: string;
  description?: string;
  photoUrl?: string;
  googleMapsUrl?: string;
  googlePlaceId?: string;
  latitude?: number;
  longitude?: number;
  alternateTitles?: string[];
  curatedScope?: 'property' | 'area' | 'neighbor';
  sourceAreaLabel?: string;
};

export type ConciergePickGroup = {
  categoryName: string;
  items: ConciergePickItem[];
};

export type ProcessedConciergeRecommendations = {
  replyText: string;
  categoryName: string;
  curatedItems: ConciergePickItem[];
  categoryGroups: ConciergePickGroup[];
  textOnly: ConciergeRecommendation[];
  unverifiedMentions: UnverifiedAiMention[];
};

function parseCoord(value: unknown): number | undefined {
  if (typeof value === 'number' && !isNaN(value)) return value;
  const n = parseFloat(String(value ?? ''));
  return isNaN(n) ? undefined : n;
}

function rowName(row: Record<string, unknown>): string {
  return String(row.name || row.businessName || '').trim();
}

function isReviewedDiscovered(row: Record<string, unknown>): boolean {
  if (String(row.status || '').toLowerCase() === 'hidden') return false;
  return String(row.reviewStatus || '').toLowerCase() === 'reviewed';
}

function drivingKmFromAnchor(
  anchor: { lat: number; lng: number },
  lat: number,
  lng: number
): number {
  const R = 6371;
  const dLat = ((lat - anchor.lat) * Math.PI) / 180;
  const dLon = ((lng - anchor.lng) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((anchor.lat * Math.PI) / 180) *
      Math.cos((lat * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 1.35;
}

/** Keep pool entries within radius of the chat search anchor. */
export function filterConciergeMatchPool(
  pool: PoolEntry[],
  anchorCoords: { lat: number; lng: number },
  maxKm: number,
  opts?: { requireCoords?: boolean; strict?: boolean }
): PoolEntry[] {
  const cap = opts?.strict === false ? effectiveMaxDistanceKm(maxKm) : maxKm;
  return pool.filter((entry) => {
    if (entry.latitude == null || entry.longitude == null) {
      return !opts?.requireCoords;
    }
    return drivingKmFromAnchor(anchorCoords, entry.latitude, entry.longitude) <= cap;
  });
}

/** Drop far picks, attach distance labels, sort nearest-first. */
export function finalizeConciergeCuratedItems(
  items: ConciergePickItem[],
  anchorCoords: { lat: number; lng: number },
  maxKm: number
): ConciergePickItem[] {
  const withDistance: ConciergePickItem[] = [];
  for (const item of items) {
    const lat = item.latitude;
    const lng = item.longitude;
    if (lat == null || lng == null || isNaN(lat) || isNaN(lng)) continue;
    const km = drivingKmFromAnchor(anchorCoords, lat, lng);
    if (km > maxKm) continue;
    withDistance.push({
      ...item,
      estimatedDistance: `${km.toFixed(1)}km`,
    });
  }
  return withDistance.sort((a, b) => {
    const aKm = parseFloat(String(a.estimatedDistance || '').replace('km', '')) || 999;
    const bKm = parseFloat(String(b.estimatedDistance || '').replace('km', '')) || 999;
    return aKm - bKm;
  });
}

export function buildConciergeMatchPool(params: {
  gems: Record<string, unknown>[];
  features: Record<string, unknown>[];
  discoveredPlaces: Record<string, unknown>[];
  locale: string;
  primaryLocale: string;
  reviewedLocales: string[];
}): PoolEntry[] {
  const { gems, features, discoveredPlaces, locale, primaryLocale, reviewedLocales } = params;
  const out: PoolEntry[] = [];

  const push = (row: Record<string, unknown>, categoryFallback: string) => {
    const name =
      resolveLocalizedString(row, 'name', locale, primaryLocale, reviewedLocales) ||
      rowName(row);
    if (!name) return;
    out.push({
      name,
      category:
        resolveLocalizedString(row, 'category', locale, primaryLocale, reviewedLocales) ||
        categoryFallback,
      description: resolveLocalizedString(row, 'description', locale, primaryLocale, reviewedLocales),
      photoUrl: String(row.photoUrl || '').trim() || undefined,
      googleMapsUrl: String(row.googleMapsUrl || row.verifiedGoogleMapsUrl || '').trim() || undefined,
      googlePlaceId: String(row.googlePlaceId || '').trim() || undefined,
      latitude: parseCoord(row.latitude ?? row.lat),
      longitude: parseCoord(row.longitude ?? row.lng),
      alternateTitles: Array.isArray(row.alternateTitles)
        ? row.alternateTitles.map((t) => String(t || '').trim()).filter(Boolean)
        : undefined,
      curatedScope:
        row.curatedScope === 'neighbor'
          ? 'neighbor'
          : row.curatedScope === 'area'
            ? 'area'
            : 'property',
      sourceAreaLabel:
        typeof row.sourceAreaLabel === 'string' ? row.sourceAreaLabel.trim() || undefined : undefined,
    });
  };

  for (const gem of gems) push(gem, 'Local gem');
  for (const feature of features) {
    const cats = Array.isArray(feature.categories) ? feature.categories.join(', ') : 'Local';
    push(feature, cats);
  }
  for (const place of discoveredPlaces) {
    if (!isReviewedDiscovered(place)) continue;
    push(place, String(place.category || 'Discovered'));
  }

  return out;
}

function titleMatchesPool(title: string, entry: PoolEntry): boolean {
  const normalized = normalizePlaceName(title);
  if (!normalized) return false;
  if (namesLikelySame(normalized, normalizePlaceName(entry.name))) return true;
  for (const alt of entry.alternateTitles || []) {
    if (namesLikelySame(normalized, normalizePlaceName(alt))) return true;
  }
  return false;
}

function poolEntryToPick(entry: PoolEntry, category?: string): ConciergePickItem {
  return {
    title: entry.name,
    description: entry.description,
    source: 'database',
    photoUrl: entry.photoUrl,
    googleMapsUrl: entry.googleMapsUrl,
    googlePlaceId: entry.googlePlaceId,
    latitude: entry.latitude,
    longitude: entry.longitude,
    sourceAreaLabel: entry.sourceAreaLabel,
    category: category || entry.category,
  };
}

function groupCuratedItems(items: ConciergePickItem[]): ConciergePickGroup[] {
  const groups: ConciergePickGroup[] = [];
  const indexByCategory = new Map<string, number>();
  for (const item of items) {
    const categoryName = String(item.category || '').trim() || 'Recommendations';
    const existing = indexByCategory.get(categoryName);
    if (existing == null) {
      indexByCategory.set(categoryName, groups.length);
      groups.push({ categoryName, items: [item] });
    } else {
      groups[existing].items.push(item);
    }
  }
  return groups;
}

export function processConciergeRecommendations(
  reply: ConciergeStructuredReply,
  pool: PoolEntry[]
): ProcessedConciergeRecommendations {
  if (reply.phase !== 'recommendations' || reply.recommendations.length === 0) {
    return {
      replyText: reply.replyText,
      categoryName: '',
      curatedItems: [],
      categoryGroups: [],
      textOnly: [],
      unverifiedMentions: [],
    };
  }

  const curatedItems: ConciergePickItem[] = [];
  const textOnly: ConciergeRecommendation[] = [];
  const usedPoolIndexes = new Set<number>();

  for (const rec of reply.recommendations) {
    const title = String(rec.title || '').trim();
    if (!title) continue;

    let matchIdx = -1;
    for (let i = 0; i < pool.length; i++) {
      if (usedPoolIndexes.has(i)) continue;
      if (titleMatchesPool(title, pool[i])) {
        matchIdx = i;
        break;
      }
    }

    if (matchIdx >= 0) {
      usedPoolIndexes.add(matchIdx);
      curatedItems.push(poolEntryToPick(pool[matchIdx], rec.category || pool[matchIdx].category));
    } else {
      textOnly.push({
        title,
        description: String(rec.description || '').trim(),
        category: rec.category,
      });
    }
  }

  const categoryGroups = groupCuratedItems(curatedItems);
  const categoryNames = [
    ...categoryGroups.map((group) => group.categoryName),
    ...textOnly.map((item) => item.category?.trim() || ''),
  ].filter(Boolean);
  const uniqueCategoryNames = [...new Set(categoryNames)];
  const categoryName =
    uniqueCategoryNames.join(' · ') ||
    reply.recommendations.find((r) => r.category?.trim())?.category?.trim() ||
    textOnly[0]?.category?.trim() ||
    'Recommendations';

  const unverifiedMentions: UnverifiedAiMention[] = textOnly.map((item) => ({
    title: item.title,
    description: item.description,
    category: item.category,
    failureReason: 'concierge_chat_unverified',
  }));

  return {
    replyText: reply.replyText,
    categoryName,
    curatedItems,
    categoryGroups,
    textOnly,
    unverifiedMentions,
  };
}

export function formatTextOnlyRecommendations(items: ConciergeRecommendation[]): string {
  if (!items.length) return '';
  return items
    .map((item, i) => {
      const desc = item.description?.trim();
      return desc ? `${i + 1}. ${item.title}\n${desc}` : `${i + 1}. ${item.title}`;
    })
    .join('\n\n');
}
