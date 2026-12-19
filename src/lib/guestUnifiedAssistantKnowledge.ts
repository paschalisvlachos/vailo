import {
  excursionAudienceTag,
  excursionAudienceTagLabel,
  excursionLowestAdultPrice,
  formatExcursionPrice,
} from './excursion';
import type { GuestExcursionListing } from './guestExcursions';
import type { LocalTrailRecord } from './localTrailsGuest';
import { resolveLocalizedString } from './propertyContentLocales';

const MAX_GEMS = 60;
const MAX_FEATURES = 25;
const MAX_TRAILS = 20;
const MAX_DISCOVERED = 20;
const MAX_EXCURSIONS = 30;
const MAX_DESC = 240;

export type UnifiedAssistantKnowledgeInput = {
  locale: string;
  primaryLocale: string;
  reviewedLocales?: string[] | null;
  gems?: unknown[];
  features?: unknown[];
  trails?: LocalTrailRecord[];
  discoveredPlaces?: unknown[];
  excursions?: GuestExcursionListing[];
  categoryKnowledgeByPrimary?: Record<string, string>;
  catalogsLoading?: boolean;
};

export type UnifiedAssistantKnowledge = {
  localPlacesText: string;
  hostServicesText: string;
  trailsText: string;
  discoveredPlacesText: string;
  excursionsText: string;
  categoryKnowledgeText: string;
};

function clip(text: string, max = MAX_DESC): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trim()}…`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function list(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(str).filter(Boolean);
}

function localized(
  row: Record<string, unknown>,
  field: string,
  locale: string,
  primaryLocale: string,
  reviewedLocales?: string[] | null
): string {
  return (
    resolveLocalizedString(row, field, locale, primaryLocale, reviewedLocales) ||
    str(row[field])
  );
}

function formatPlaceLine(
  row: Record<string, unknown>,
  locale: string,
  primaryLocale: string,
  reviewedLocales?: string[] | null
): string | null {
  const name =
    localized(row, 'name', locale, primaryLocale, reviewedLocales) ||
    str(row.businessName);
  if (!name) return null;
  const category =
    localized(row, 'category', locale, primaryLocale, reviewedLocales) ||
    (Array.isArray(row.categories) ? row.categories.map(str).filter(Boolean).join(', ') : '') ||
    'Local';
  const description = clip(
    localized(row, 'description', locale, primaryLocale, reviewedLocales)
  );
  const distance =
    typeof row.distanceKm === 'number' && Number.isFinite(row.distanceKm)
      ? ` · ${row.distanceKm.toFixed(1)} km`
      : '';
  return `- ${name} (${category}${distance})${description ? `: ${description}` : ''}`;
}

function excursionPriceLabel(listing: GuestExcursionListing): string {
  const excursion = listing.excursion;
  const amount = excursionLowestAdultPrice(excursion);
  if (amount == null) return '';
  const formatted = formatExcursionPrice(amount, excursion.currency || 'EUR', {
    from: excursion.showPriceFrom !== false,
  });
  const unit = excursion.pricingModel === 'flat_rate' ? 'total' : 'per person';
  return `${formatted} ${unit}`;
}

function emptyCatalog(loading: boolean, noun: string): string {
  return loading ? `${noun} catalog is still loading.` : `No ${noun} on file.`;
}

export function buildUnifiedAssistantKnowledge(
  input: UnifiedAssistantKnowledgeInput
): UnifiedAssistantKnowledge {
  const locale = input.locale;
  const primary = input.primaryLocale;
  const reviewed = input.reviewedLocales;
  const loading = Boolean(input.catalogsLoading);

  const localPlaces = (input.gems || [])
    .map(asRecord)
    .filter((row): row is Record<string, unknown> => Boolean(row))
    .map((row) => formatPlaceLine(row, locale, primary, reviewed))
    .filter((line): line is string => Boolean(line))
    .slice(0, MAX_GEMS);

  const hostServices = (input.features || [])
    .map(asRecord)
    .filter((row): row is Record<string, unknown> => Boolean(row))
    .map((row) => formatPlaceLine(row, locale, primary, reviewed))
    .filter((line): line is string => Boolean(line))
    .slice(0, MAX_FEATURES);

  const trails = (input.trails || [])
    .map((trail) => {
      const name = str(trail.name);
      if (!name) return null;
      const bits = [
        trail.difficulty ? String(trail.difficulty) : '',
        typeof trail.lengthKm === 'number' ? `${trail.lengthKm} km` : '',
        typeof trail.rating === 'number' ? `${trail.rating}★` : '',
      ].filter(Boolean);
      const description = clip(str(trail.description));
      return `- ${name}${bits.length ? ` (${bits.join(' · ')})` : ''}${description ? `: ${description}` : ''}`;
    })
    .filter((line): line is string => Boolean(line))
    .slice(0, MAX_TRAILS);

  const discovered = (input.discoveredPlaces || [])
    .map(asRecord)
    .filter((row): row is Record<string, unknown> => Boolean(row))
    .map((row) => formatPlaceLine(row, locale, primary, reviewed))
    .filter((line): line is string => Boolean(line))
    .slice(0, MAX_DISCOVERED);

  const excursions = (input.excursions || [])
    .map((listing) => {
      const excursion = listing.excursion;
      const title = str(excursion?.title);
      if (!title) return null;
      const price = excursionPriceLabel(listing);
      const duration =
        str(excursion.durationLabel) ||
        (typeof excursion.durationMinutes === 'number'
          ? `${excursion.durationMinutes} min`
          : '');
      const categories = (excursion.categories || []).filter(Boolean).join(', ');
      const description = clip(str(excursion.description) || str(excursion.subtitle));
      const meeting = clip(str(excursion.meetingPoint), 120);
      const included = list(excursion.included).slice(0, 6).join(', ');
      const notes = clip(str(excursion.notes), 140);
      const audience = excursionAudienceTagLabel(excursionAudienceTag(excursion));
      const meta = [audience, listing.providerName, categories, duration, price]
        .filter(Boolean)
        .join(' · ');
      const extras = [
        meeting ? `Meeting: ${meeting}` : '',
        included ? `Included: ${included}` : '',
        notes ? `Notes: ${notes}` : '',
      ].filter(Boolean);
      return `- ${title}${meta ? ` (${meta})` : ''}${description ? `: ${description}` : ''}${
        extras.length ? ` [${extras.join(' · ')}]` : ''
      }`;
    })
    .filter((line): line is string => Boolean(line))
    .slice(0, MAX_EXCURSIONS);

  const categoryKnowledge = Object.entries(input.categoryKnowledgeByPrimary || {})
    .map(([category, notes]) => {
      const text = clip(str(notes), 320);
      return text ? `- ${category}: ${text}` : null;
    })
    .filter((line): line is string => Boolean(line));

  return {
    localPlacesText: localPlaces.join('\n') || emptyCatalog(loading, 'local places'),
    hostServicesText: hostServices.join('\n') || emptyCatalog(loading, 'host services'),
    trailsText: trails.join('\n') || emptyCatalog(loading, 'hiking trails'),
    discoveredPlacesText:
      discovered.join('\n') || emptyCatalog(loading, 'extra discovered places'),
    excursionsText: excursions.join('\n') || emptyCatalog(loading, 'bookable excursions'),
    categoryKnowledgeText:
      categoryKnowledge.join('\n') || emptyCatalog(loading, 'extra category notes'),
  };
}
