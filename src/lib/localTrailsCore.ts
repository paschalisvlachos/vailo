export const HIKING_TRAILS_CATEGORY_PRIMARY = 'Hiking & Trails';

export type LocalTrailRecord = {
  id: string;
  allTrailsId?: string | null;
  name: string;
  description?: string;
  difficulty?: string | null;
  lengthKm?: number | null;
  lengthMiles?: number | null;
  elevationGainFt?: number | null;
  elevationGainM?: number | null;
  rating?: number | null;
  reviewCount?: number | null;
  routeType?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  photoUrl?: string | null;
  allTrailsUrl?: string | null;
  allTrailsSlug?: string | null;
  allTrailsEmbedSrc?: string | null;
  allTrailsWidgetUrl?: string | null;
};

/** Match area category names like "Hiking & Trails". */
export function isHikingTrailsCategory(name: string): boolean {
  const n = name.trim().toLowerCase();
  if (!n) return false;
  if (n === 'hiking & trails' || n === 'hiking and trails' || n === 'hiking trails' || n === 'local trails') return true;
  return n.includes('hiking') && n.includes('trail');
}

export function trailCoords(trail: LocalTrailRecord): { lat: number; lng: number } | null {
  const lat = typeof trail.latitude === 'number' ? trail.latitude : parseFloat(String(trail.latitude ?? ''));
  const lng = typeof trail.longitude === 'number' ? trail.longitude : parseFloat(String(trail.longitude ?? ''));
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}
