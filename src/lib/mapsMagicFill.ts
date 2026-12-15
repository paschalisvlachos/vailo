import { getFunctions, httpsCallable } from 'firebase/functions';

export type GooglePlaceDetailsResult = {
  name?: string;
  rating?: number | null;
  googlePlaceId?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  websiteUri?: string;
  photoUrl?: string | null;
  googleMapsUrl?: string | null;
  description?: string;
  category?: string;
  phoneNumber?: string;
  addressLine?: string;
  area?: string;
  city?: string;
  postCode?: string;
  country?: string;
  formattedAddress?: string;
};

/** Extract a human place name from a /maps/place/… URL when present. */
export function placeNameFallbackFromMapsUrl(url: string): string {
  const match = String(url || '').trim().match(/\/place\/([^/?@]+)/i);
  if (!match?.[1]) return '';
  try {
    return decodeURIComponent(match[1].replace(/\+/g, ' ')).trim();
  } catch {
    return match[1].replace(/\+/g, ' ').trim();
  }
}

/**
 * Always pass the raw Maps URL (including maps.app.goo.gl) to the Cloud Function.
 * Server expands short links; do not pre-strip to a name-only query.
 */
export async function fetchGooglePlaceDetailsFromMapsUrl(input: {
  mapsUrl: string;
  area?: string;
  usageCaller: string;
  fallbackName?: string;
  biasLat?: number | null;
  biasLng?: number | null;
  googlePlaceId?: string | null;
  photoUrl?: string | null;
  skipPhoto?: boolean;
}): Promise<GooglePlaceDetailsResult> {
  const mapsUrl = String(input.mapsUrl || '').trim();
  if (!mapsUrl) {
    throw new Error('Paste a Google Maps, maps.app.goo.gl, or share.google link first.');
  }

  const fallbackName =
    String(input.fallbackName || '').trim() || placeNameFallbackFromMapsUrl(mapsUrl);

  const getGooglePlaceDetails = httpsCallable(getFunctions(), 'getGooglePlaceDetails', {
    timeout: 120000,
  });
  const result = await getGooglePlaceDetails({
    // Always pass the raw URL — Cloud Function expands maps.app.goo.gl / share.google.
    searchQuery: mapsUrl,
    fallbackName: fallbackName || undefined,
    area: String(input.area || '').trim() || undefined,
    biasLat: input.biasLat ?? undefined,
    biasLng: input.biasLng ?? undefined,
    googlePlaceId: input.googlePlaceId ?? undefined,
    photoUrl: input.photoUrl ?? undefined,
    skipPhoto: input.skipPhoto === true,
    usageCaller: input.usageCaller,
  });
  return (result.data || {}) as GooglePlaceDetailsResult;
}
