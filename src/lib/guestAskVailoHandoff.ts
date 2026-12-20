export type AskVailoBookHandoff = {
  listingKeys: string[];
  openListingKey?: string;
};

export type AskVailoLocalHandoff = {
  categories: string[];
  distanceKm: number | null;
  locationLabel?: string;
  locationCoords?: { lat: number; lng: number } | null;
  nearProperty?: boolean;
};

export function askVailoExcursionListingKey(providerId: string, excursionId: string): string {
  const provider = providerId.trim();
  const excursion = excursionId.trim();
  if (!provider || !excursion) return '';
  return `${provider}/${excursion}`;
}

export function listingKeysFromExcursionCards(
  cards: Array<{ listingKey?: string; providerId?: string; id?: string }>
): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const card of cards) {
    const key =
      (card.listingKey || '').trim() ||
      askVailoExcursionListingKey(card.providerId || '', card.id || '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
  }
  return keys;
}
