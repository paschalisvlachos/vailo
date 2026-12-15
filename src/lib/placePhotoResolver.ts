import { httpsCallable } from 'firebase/functions';
import { cloudFunctions } from './firebase';
import { normalizePlaceName } from './placeNameUtils';
import { getCachedMirrorResult, setCachedMirrorResult } from './photoMirrorCache';
import { enqueuePhotoMirror } from './photoMirrorQueue';

/**
 * Bare Places API (New) photo resource name, e.g. places/ChIJ…/photos/Ab43…
 * Often saved by older imports instead of a https media URL — cannot load in <img>.
 */
export function isPlacesPhotoResourceName(url: unknown): boolean {
  if (typeof url !== 'string' || !url.trim()) return false;
  return /^places\/[^/]+\/photos\/[^/?#]+$/i.test(url.trim());
}

/** Turn a bare resource name into a Places media URL (still needs server mirror / API key). */
export function toPlacesApiMediaUrl(urlOrResource: string): string {
  const trimmed = String(urlOrResource || '').trim();
  if (!trimmed) return '';
  if (isPlacesPhotoResourceName(trimmed)) {
    return `https://places.googleapis.com/v1/${trimmed}/media?maxHeightPx=800&maxWidthPx=800`;
  }
  return trimmed;
}

/** Places API media endpoints that never load in a browser <img> without server mirroring. */
export function isPlacesApiMediaPhotoUrl(url: unknown): boolean {
  if (typeof url !== 'string' || !url.trim()) return false;
  if (isPlacesPhotoResourceName(url)) return true;
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();

    if (
      host === 'places.googleapis.com' &&
      path.includes('/photos/') &&
      path.endsWith('/media')
    ) {
      return true;
    }

    if (host === 'maps.googleapis.com' && path.startsWith('/maps/api/place/photo')) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

/**
 * Google CDN place photos (grass-cs imports, place-photos redirects, etc.).
 * Often 403 in <img> when the browser sends a Referer — use referrerPolicy=no-referrer
 * and/or mirror to Firebase Storage.
 */
export function isGoogleCdnPlacePhotoUrl(url: unknown): boolean {
  if (typeof url !== 'string' || !url.trim()) return false;
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();
    if (!host.endsWith('.googleusercontent.com')) return false;
    return (
      path.includes('/place-photos/') ||
      path.includes('/grass-cs/') ||
      path.includes('/a-/') ||
      path.includes('/places/')
    );
  } catch {
    return false;
  }
}

/** True when the URL is a metered / fragile Google Place Photo endpoint that should be mirrored. */
export function isGooglePlacesPhotoUrl(url: unknown): boolean {
  return isPlacesApiMediaPhotoUrl(url) || isGoogleCdnPlacePhotoUrl(url);
}

export type MirrorPlacePhotoParams = {
  photoUrl: string;
  country?: string;
  areaId?: string;
  docId?: string;
  googlePlaceId?: string | null;
  propertyId?: string;
  propertyTypeId?: string;
  propertyGemId?: string;
};

const inFlightMirrors = new Map<string, Promise<string>>();

/** Mirror once to Firebase Storage; returns empty string on failure (never a Google URL). */
export async function mirrorPlacePhotoUrl(params: MirrorPlacePhotoParams): Promise<string> {
  const raw = String(params.photoUrl || '').trim();
  if (!raw) return '';
  const trimmed = toPlacesApiMediaUrl(raw);
  if (!isGooglePlacesPhotoUrl(trimmed) && !isPlacesPhotoResourceName(raw)) {
    return raw;
  }
  // Server accepts bare resource names or full media URLs.
  const requestUrl = isPlacesPhotoResourceName(raw) ? raw : trimmed;

  const cacheKey = raw;
  const cached = getCachedMirrorResult(cacheKey);
  if (cached !== undefined) {
    return cached || '';
  }

  const existing = inFlightMirrors.get(cacheKey);
  if (existing) return existing;

  const promise = enqueuePhotoMirror(async () => {
    try {
      const callable = httpsCallable(cloudFunctions, 'mirrorPlacePhoto');
      const result = await callable({
        photoUrl: requestUrl,
        country: params.country,
        areaId: params.areaId,
        docId: params.docId,
        googlePlaceId: params.googlePlaceId || undefined,
        propertyId: params.propertyId,
        propertyTypeId: params.propertyTypeId,
        propertyGemId: params.propertyGemId,
      });
      const data = result.data as { photoUrl?: string | null };
      const mirrored =
        typeof data.photoUrl === 'string' &&
        data.photoUrl.trim() &&
        !isGooglePlacesPhotoUrl(data.photoUrl.trim())
          ? data.photoUrl.trim()
          : '';
      if (mirrored) {
        setCachedMirrorResult(cacheKey, mirrored);
        if (requestUrl !== cacheKey) setCachedMirrorResult(requestUrl, mirrored);
      } else if (!params.googlePlaceId && !isGoogleCdnPlacePhotoUrl(raw)) {
        // Sticky-fail only when there is no place-id recovery path.
        setCachedMirrorResult(cacheKey, null);
      }
      return mirrored;
    } catch {
      if (!params.googlePlaceId && !isGoogleCdnPlacePhotoUrl(raw)) {
        setCachedMirrorResult(cacheKey, null);
      }
      return '';
    } finally {
      inFlightMirrors.delete(cacheKey);
    }
  });

  inFlightMirrors.set(cacheKey, promise);
  return promise;
}

export type ResolvedPlacePhoto = {
  photoUrl: string | null;
  googleMapsUrl?: string | null;
  googlePlaceId?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  placeName?: string | null;
  discoveredPlaceId?: string | null;
  fromDiscoveredDb?: boolean;
  fromCache?: boolean;
  notFound?: boolean;
  /** Set by cloud function when a live Google Places call was billed. */
  googleApiBilled?: boolean;
  /** Where the match came from (e.g. discovered_place, google). */
  resolveOrigin?: string;
  localSource?: string;
};

const sessionPhotoCache = new Map<string, ResolvedPlacePhoto>();

export async function resolvePlacePhoto(params: {
  title: string;
  area: string;
  country: string;
  areaId: string;
  latitude?: number;
  longitude?: number;
  anchorLat?: number;
  anchorLng?: number;
  maxKm?: number;
  knowledgeMode?: 'areas' | 'business' | 'any';
  boundaryRing?: Array<{ lat: number; lng: number }>;
  usageCaller?: string;
  discoverSource?: string;
  discoverCategory?: string;
  discoverDescription?: string;
  discoverConfidence?: string;
  discoverLocality?: string;
}): Promise<ResolvedPlacePhoto> {
  const normalized = normalizePlaceName(params.title);
  const coordSuffix =
    typeof params.latitude === 'number' && typeof params.longitude === 'number'
      ? `@${params.latitude.toFixed(4)},${params.longitude.toFixed(4)}`
      : '';
  const key = `${normalized}::${params.country}::${params.areaId}${coordSuffix}`;
  const exactHit = sessionPhotoCache.get(key);
  if (exactHit && !isGooglePlacesPhotoUrl(exactHit.photoUrl)) return exactHit;

  const callable = httpsCallable(cloudFunctions, 'resolvePlacePhoto');
  const result = await callable({
    title: params.title,
    area: params.area,
    country: params.country,
    areaId: params.areaId,
    latitude: params.latitude,
    longitude: params.longitude,
    anchorLat: params.anchorLat,
    anchorLng: params.anchorLng,
    maxKm: params.maxKm,
    knowledgeMode: params.knowledgeMode || 'any',
    boundaryRing: params.boundaryRing,
    usageCaller: params.usageCaller,
    discoverSource: params.discoverSource,
    discoverCategory: params.discoverCategory,
    discoverDescription: params.discoverDescription,
    discoverConfidence: params.discoverConfidence,
    discoverLocality: params.discoverLocality,
  });

  const data = result.data as ResolvedPlacePhoto;
  sessionPhotoCache.set(key, data);
  return data;
}
