import { useState, useEffect, useRef, useCallback, useLayoutEffect, useMemo } from 'react';
import { areaNameToId } from '../../lib/areaUtils';
import { useGuestAreaData } from '../../lib/guestAreaDataStore';
import {
  loadSearchAreaContentOnce,
  useLiveLikeLocalAreaOverlay,
  type LiveLikeLocalAreaOverlay,
} from '../../lib/useLiveLikeLocalAreaOverlay';
import { resolveSearchAreaContext } from '../../lib/searchAreaContext';
import type { ListingAreaContext } from '../../lib/listingAreaContext';
import { generateGuestLiveLikeLocalPlanCallable } from '../../lib/guestPortalCallables';
import {
  resolveCustomLocation,
  enrichPlanWithMapLinks,
  type GeocodedPlace,
  type MapEnrichmentContext,
} from '../../lib/geocoding';
import { enrichPlanWithAllPhotos, type PlanPhotoContext } from '../../lib/planPhotos';
import {
  aiCandidatePoolSize,
  applyPickVerificationToPlan,
  buildFlexiblePicksDbContext,
  buildFlexiblePicksPromptSection,
  buildWizardGemsOnlyPlan,
  buildWizardTimelinePlan,
  collectUnverifiedMentionsFromPlan,
  effectiveMaxDistanceKm,
  maxPicksForRadius,
  normalizeFlexiblePicksPlan,
  trimFlexiblePicksToDisplayCap,
} from '../../lib/flexiblePicks';
import { persistUnverifiedAiMentions } from '../../lib/guestDiscoveredPlaces';
import { buildWizardDistanceTiers } from '../../lib/categoryCoverageDistances';
import {
  getRecentlyShownKeys,
  markItemsShown,
  pickKeyForItem,
} from '../../lib/picksFairness';
import {
  ensureTimelinePropertyBookends,
  type PropertyBookendContext,
} from '../../lib/timelinePropertyBookends';
import { scheduleTimelinePlan } from '../../lib/timelineScheduling';
import CategoryPickCarousel from '../../components/guest/CategoryPickCarousel';
import TrailPickCarousel from '../../components/guest/TrailPickCarousel';
import MapLinkButtons from '../../components/guest/MapLinkButtons';
import {
  buildHikingTrailCategories,
  isHikingTrailsCategory,
  type TrailPickItem,
} from '../../lib/localTrailsGuest';
import ExpandableDescription from '../../components/guest/ExpandableDescription';
import PlanImage from '../../components/guest/PlanImage';
import PickFeedbackButtons from '../../components/guest/PickFeedbackButtons';
import PickSaveButton from '../../components/guest/PickSaveButton';
import { useGuestAnalytics } from '../../context/GuestAnalyticsContext';
import { useGuestLocale } from '../../context/GuestLocaleContext';
import { guestAiLanguageBlock } from '../../lib/guestAiLanguage';
import type { GuestLocale } from '../../lib/guestLocale';
import { resolveLocalizedString } from '../../lib/propertyContentLocales';
import { usePropertyContentLocaleSettings } from '../../hooks/usePropertyContentLocaleSettings';
import {
  gemBelongsToCategory,
  normalizeCategorySelectionList,
} from '../../lib/categoryLocale';
import {
  MAX_WIZARD_PARENT_CATEGORIES,
  pickWizardCategoryItem,
  resolveWizardCategoryPicks,
} from '../../lib/categoryHierarchy';
import {
  buildCategoryKnowledgePromptSection,
  filterPrimariesForLiveLikeLocal,
  getCategoryKnowledgeMode,
  stripExcludedCategoriesFromPlan,
} from '../../lib/liveLikeLocalCategories';
import { stripTrailingLocality } from '../../lib/placeNameUtils';
import { guestUiTFormat, type GuestLocaleUiKey } from '../../lib/guestLocaleUi';
import GuestLanguageMenu from '../../components/guest/GuestLanguageMenu';
import type { AskVailoLocalHandoff } from '../../lib/guestAskVailoHandoff';
import AiExpertCuratingLoader from '../../components/guest/AiExpertCuratingLoader';
import VailoMark from '../../components/guest/VailoMark';
import { serializePlanForAnalytics } from '../../lib/guestAnalytics';
import { logPickEvent, logPlanStage } from '../../lib/aiExpertPlanDebug';
import { guestSubviewPositionClass } from '../../lib/guestPortalLayers';
import {
  sendConciergeChatMessage,
  type ConciergeChatContext,
  type ConciergeChatMessage,
  type ConciergeSearchAnchor,
} from '../../lib/liveLikeLocalConciergeChat';
import {
  buildConciergeMatchPool,
  filterConciergeMatchPool,
  finalizeConciergeCuratedItems,
  formatTextOnlyRecommendations,
  processConciergeRecommendations,
} from '../../lib/conciergeRecommendations';
import {
  filterCoordsWithinRadius,
  resolveConciergeLocation,
  conciergeRadiusForAnchor,
  peekConciergeAnchorFromText,
  type ConciergeAnchor,
} from '../../lib/conciergeChatLocation';
import { runSilentAiPlaceDiscovery } from '../../lib/silentAiDiscovery';
import { Sparkles, ArrowLeft, Navigation, Clock, MapPin, Send, Loader2, Compass, Heart, Eye } from 'lucide-react';

type GuestLocaleOption = { code: string; label: string; nativeLabel: string };

const WIZARD_STEP_KEYS = ['LOCATION', 'CATEGORIES', 'DISTANCE', 'TIME'] as const;

const CURATING_STEP_KEYS: GuestLocaleUiKey[] = [
  'aiExpertCuratingStepExplore',
  'aiExpertCuratingStepMatch',
  'aiExpertCuratingStepBuild',
  'aiExpertCuratingStepFinishing',
];

const AI_EXPERT_DESC_BODY = 'text-sm text-white/70 leading-relaxed';
const AI_EXPERT_DESC_TOGGLE =
  'mt-1.5 text-sm font-semibold normal-case tracking-wide text-vailo-gold hover:text-white transition-colors min-h-[44px]';
const AI_EXPERT_PANEL =
  'rounded-2xl border border-white/15 bg-white/10 backdrop-blur-sm p-5 shadow-[0_8px_30px_rgba(5,31,38,0.2)]';
const AI_EXPERT_PANEL_TITLE = 'text-base font-semibold text-white mb-1';
const AI_EXPERT_PANEL_SUB = 'text-sm text-white/60 mb-4 leading-relaxed';
const AI_EXPERT_BTN_PRIMARY =
  'bg-gradient-to-br from-vailo-gold to-[#a88648] text-white font-semibold shadow-[0_4px_16px_rgba(197,160,89,0.4)] hover:from-[#d4ad65] hover:to-vailo-gold hover:shadow-[0_6px_22px_rgba(197,160,89,0.5)] disabled:opacity-40 transition-all';
const AI_EXPERT_BTN_PRIMARY_PILL =
  'bg-gradient-to-br from-vailo-gold to-[#a88648] text-white border border-vailo-gold/80 shadow-[0_2px_12px_rgba(197,160,89,0.35)]';
const AI_EXPERT_BTN_SECONDARY =
  'bg-vailo-gold/20 text-white border border-vailo-gold/50 font-semibold hover:bg-vailo-gold/30 hover:border-vailo-gold/70 shadow-[0_2px_12px_rgba(197,160,89,0.2)] transition-all';

function wizardCategoryPillClass(
  active: boolean,
  deactivated: boolean,
  blocked: boolean,
  size: 'sm' | 'md' = 'md'
): string {
  const sizing =
    size === 'sm'
      ? 'guest-pill px-3 py-2 rounded-full text-xs font-semibold'
      : 'guest-pill px-4 py-2.5 rounded-full text-sm font-semibold';
  const base = `${sizing} transition-all border`;
  if (active) return `${base} ${AI_EXPERT_BTN_PRIMARY_PILL}`;
  if (blocked) return `${base} bg-white/5 text-white/30 border-white/10 cursor-not-allowed opacity-50`;
  if (deactivated) return `${base} bg-white/5 text-white/35 border-white/10 hover:border-white/20`;
  return `${base} bg-white/8 text-white/80 border-white/15 hover:border-vailo-gold/40`;
}

type GuestListingDoc = {
  id?: string;
  propertyName?: string;
  propertyTypeName?: string;
  name?: string;
  country?: string;
  city?: string;
  area?: string;
  address?: string;
  postalCode?: string;
  pc?: string;
  zip?: string;
  photoUrl?: string;
  latitude?: unknown;
  longitude?: unknown;
};

type AiExpertPlanItem = {
  title?: string;
  description?: string;
  time?: string;
  photoUrl?: string;
  source?: string;
  isProperty?: boolean;
  latitude?: number;
  lat?: number;
  longitude?: number;
  lng?: number;
  googlePlaceId?: string;
  googleMapsUrl?: string;
  previouslyShown?: boolean;
  itemType?: string;
  estimatedDistance?: string;
  beyondRadius?: boolean;
  transportToNext?: string;
  [key: string]: unknown;
};

type AiExpertPlanCategory = {
  categoryName?: string;
  isTrails?: boolean;
  items?: AiExpertPlanItem[];
  unverifiedMentions?: Array<{ title: string; description?: string }>;
};

type AiExpertPlanData = {
  type?: string;
  categories?: AiExpertPlanCategory[];
  plan?: AiExpertPlanItem[];
  trailCategories?: AiExpertPlanCategory[];
} & Record<string, unknown>;

interface AiExpertViewProps {
  onClose: () => void;
  property: GuestListingDoc | null;
  propertyType?: GuestListingDoc | null;
  features: Array<Record<string, unknown>>;
  gems: Array<Record<string, unknown>>;
  /** Same locale state as GuestPortal (shared via GuestLocaleProvider). */
  locale: GuestLocale;
  setLocale: (next: GuestLocale) => void;
  localeOptions: GuestLocaleOption[];
  isMobileFramePreview?: boolean;
  startHandoff?: AskVailoLocalHandoff | null;
}

interface Message {
  id: string;
  role: 'ai' | 'user';
  type: 'text' | 'plan' | 'selection';
  text?: string;
  data?: AiExpertPlanData;
}

type Step = 'LOCATION' | 'CATEGORIES' | 'DISTANCE' | 'TIME' | 'DONE';
type InteractionMode = 'wizard' | 'chat';

const CONCIERGE_AI_TIMEOUT_MS = 45_000;

/**
 * Parse the model's JSON reply, tolerating markdown fences and truncated output.
 * gemini can occasionally cut a long response mid-object; we attempt to close
 * any dangling strings/brackets so a partial-but-usable plan still renders.
 */
function parseAiJson(raw: string): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'string') return null;

  const tryParse = (s: string): Record<string, unknown> | null => {
    try {
      const parsed = JSON.parse(s);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  };

  const direct = tryParse(raw.trim());
  if (direct) return direct;

  const firstBrace = raw.indexOf('{');
  const lastBrace = raw.lastIndexOf('}');
  if (firstBrace === -1) return null;

  if (lastBrace > firstBrace) {
    const sliced = tryParse(raw.substring(firstBrace, lastBrace + 1));
    if (sliced) return sliced;
  }

  return repairTruncatedJson(raw.substring(firstBrace));
}

/** Best-effort repair of a JSON object that was cut off before completion. */
function repairTruncatedJson(fragment: string): Record<string, unknown> | null {
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  let lastSafe = -1;

  for (let i = 0; i < fragment.length; i++) {
    const ch = fragment[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{' || ch === '[') {
      stack.push(ch === '{' ? '}' : ']');
    } else if (ch === '}' || ch === ']') {
      stack.pop();
    }
    // A comma or closing bracket outside a string marks a clean cut point.
    if (!inString && (ch === ',' || ch === '}' || ch === ']')) {
      lastSafe = i;
    }
  }

  if (lastSafe === -1) return null;

  // Trim a trailing comma, then close any still-open brackets/braces.
  let candidate = fragment.substring(0, lastSafe + 1).replace(/,\s*$/, '');
  const reopen: string[] = [];
  inString = false;
  escaped = false;
  for (let i = 0; i < candidate.length; i++) {
    const ch = candidate[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') reopen.push('}');
    else if (ch === '[') reopen.push(']');
    else if (ch === '}' || ch === ']') reopen.pop();
  }
  candidate += reopen.reverse().join('');

  try {
    const parsed = JSON.parse(candidate);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/** Pull every DB-sourced item from a finalized plan (picks or timeline) for fairness tracking. */
function collectDbItemsFromPlan(plan: AiExpertPlanData | null | undefined): AiExpertPlanItem[] {
  if (!plan) return [];
  const out: AiExpertPlanItem[] = [];
  if (plan.type === 'picks' && Array.isArray(plan.categories)) {
    for (const cat of plan.categories) {
      for (const item of cat.items || []) {
        if (item?.source === 'database') out.push(item);
      }
    }
  } else if (plan.type === 'timeline' && Array.isArray(plan.plan)) {
    for (const item of plan.plan) {
      if (item?.source === 'database') out.push(item);
    }
  }
  return out;
}

/**
 * Display-only: drop a trailing ", <town>" the AI sometimes appends to an AI
 * pick's name. The verified map link / coordinates carry the real location, and
 * the appended town is frequently wrong (e.g. "Taverna Glaros, Kalyves" when the
 * place is actually in Georgioupolis). Database picks keep their curated names.
 */
function cleanAiPickDisplayTitles(plan: AiExpertPlanData) {
  if (!plan || typeof plan !== 'object') return plan;
  const cleanItem = (it: AiExpertPlanItem) =>
    it && it.source !== 'database' && typeof it.title === 'string'
      ? { ...it, title: stripTrailingLocality(it.title) }
      : it;
  const next = { ...plan };
  if (Array.isArray(next.categories)) {
    next.categories = next.categories.map((cat) => ({
      ...cat,
      items: Array.isArray(cat?.items) ? cat.items.map(cleanItem) : cat?.items,
    }));
  }
  if (Array.isArray(next.plan)) {
    next.plan = next.plan.map(cleanItem);
  }
  return next;
}

function mergeTrailCategoriesIntoPlan(
  plan: AiExpertPlanData,
  trailBlocks: Array<{ categoryName: string; isTrails: true; items: AiExpertPlanItem[] }>
) {
  if (!trailBlocks.length) return plan;

  if (plan?.type === 'picks') {
    const existing = Array.isArray(plan.categories) ? plan.categories : [];
    const filtered = existing.filter(
      (c: { categoryName?: string }) => !isHikingTrailsCategory(String(c.categoryName || ''))
    );
    return { ...plan, categories: [...trailBlocks, ...filtered] };
  }

  if (plan?.type === 'timeline') {
    return { ...plan, trailCategories: trailBlocks };
  }

  return plan;
}

function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const dLat = (b.lat - a.lat) * (Math.PI / 180);
  const dLng = (b.lng - a.lng) * (Math.PI / 180);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * (Math.PI / 180)) *
      Math.cos(b.lat * (Math.PI / 180)) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s)) * 1.35;
}

/**
 * Walks a timeline plan, drops AI stops that resolved farther than the effective
 * limit, and marks DB stops with previouslyShown when their key was seen recently.
 */
function filterTimelinePlanByDistance(
  plan: AiExpertPlanData,
  maxKm: number,
  startCoords: { lat: number; lng: number } | null,
  recentlyShown: Set<string>
): AiExpertPlanData {
  if (!plan || plan.type !== 'timeline' || !Array.isArray(plan.plan) || !startCoords) {
    return plan;
  }
  const hardCap = effectiveMaxDistanceKm(maxKm);
  const filtered = plan.plan.filter((item) => {
    if (item?.isProperty || item?.source === 'property') return true;
    const lat = item?.latitude ?? item?.lat;
    const lng = item?.longitude ?? item?.lng;
    if (typeof lat !== 'number' || typeof lng !== 'number') return true;
    const km = haversineKm(startCoords, { lat, lng });
    return km <= hardCap;
  }).map((item) => {
    if (item.source !== 'database') return item;
    const key = pickKeyForItem({
      name: item.title,
      googlePlaceId: item.googlePlaceId,
      googleMapsUrl: item.googleMapsUrl,
      latitude: item.latitude as number | undefined,
      longitude: item.longitude as number | undefined,
    });
    return { ...item, previouslyShown: !!(key && recentlyShown.has(key)) };
  });
  return { ...plan, plan: filtered };
}

// --- BULLETPROOF COORDINATE EXTRACTOR ---
type CoordExtractSource = {
  latitude?: unknown;
  lat?: unknown;
  longitude?: unknown;
  lng?: unknown;
  coords?: { latitude?: unknown; lat?: unknown; longitude?: unknown; lng?: unknown };
  location?: { latitude?: unknown; lat?: unknown; longitude?: unknown; lng?: unknown };
  coordinates?: string | { latitude?: unknown; longitude?: unknown };
};

const extractCoords = (obj: unknown) => {
  if (!obj) return null;

  let lat = (obj as CoordExtractSource).latitude ?? (obj as CoordExtractSource).lat ?? (obj as CoordExtractSource).coords?.latitude ?? (obj as CoordExtractSource).coords?.lat ?? (obj as CoordExtractSource).location?.latitude ?? (obj as CoordExtractSource).location?.lat;
  let lng = (obj as CoordExtractSource).longitude ?? (obj as CoordExtractSource).lng ?? (obj as CoordExtractSource).coords?.longitude ?? (obj as CoordExtractSource).coords?.lng ?? (obj as CoordExtractSource).location?.longitude ?? (obj as CoordExtractSource).location?.lng;

  if (typeof (obj as CoordExtractSource).coordinates === 'string' && ((obj as CoordExtractSource).coordinates as string).includes(',')) {
    const parts = ((obj as CoordExtractSource).coordinates as string).split(',');
    lat = parts[0].trim();
    lng = parts[1].trim();
  }

  if ((obj as CoordExtractSource).coordinates && typeof ((obj as CoordExtractSource).coordinates as { latitude?: unknown }).latitude === 'number') {
    lat = ((obj as CoordExtractSource).coordinates as { latitude?: unknown; longitude?: unknown }).latitude;
    lng = ((obj as CoordExtractSource).coordinates as { latitude?: unknown; longitude?: unknown }).longitude;
  }

  const parsedLat = parseFloat(lat as string);
  const parsedLng = parseFloat(lng as string);
  
  if (!isNaN(parsedLat) && !isNaN(parsedLng)) {
    return { lat: parsedLat, lng: parsedLng };
  }
  return null;
};

// --- ZERO-COST MATHEMATICAL ROUTING ---
const calculateRealisticDrivingDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const R = 6371; 
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a = 
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) * Math.sin(dLon / 2) * Math.sin(dLon / 2); 
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)); 
  const straightLineDistance = R * c; 
  return straightLineDistance * 1.35; 
};

const parseTimeToMinutes = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

const to24HourString = (minutes: number) => {
  const normalized = ((minutes % (24 * 60)) + 24 * 60) % (24 * 60);
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
};

const formatTime12 = (minutes: number, nextDay = false) => {
  const normalized = minutes % (24 * 60);
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  const base = `${h12}:${m.toString().padStart(2, '0')} ${period}`;
  return nextDay ? `${base} (next day)` : base;
};

const START_TIME_OPTIONS: string[] = [];
for (let m = 5 * 60 + 30; m <= 14 * 60; m += 30) {
  START_TIME_OPTIONS.push(to24HourString(m));
}

const MAX_RETURN_MINUTES = 24 * 60 + 5 * 60 + 30; // 5:30 AM next day

const computeEndFromDuration = (startTime: string, durationHours: number) => {
  const startMin = parseTimeToMinutes(startTime);
  const endMin = Math.min(startMin + durationHours * 60, MAX_RETURN_MINUTES);
  return {
    end24: to24HourString(endMin >= 24 * 60 ? endMin - 24 * 60 : endMin),
    endMin,
    nextDay: endMin >= 24 * 60,
  };
};

const formatTripWindow = (startTime: string, durationHours: number) => {
  const startMin = parseTimeToMinutes(startTime);
  const { endMin, nextDay } = computeEndFromDuration(startTime, durationHours);
  return `${formatTime12(startMin)} → ${formatTime12(endMin, nextDay)}`;
};

function countPlanStops(plan: unknown): number {
  if (!plan || typeof plan !== 'object') return 0;
  const p = plan as { plan?: unknown[]; categories?: { items?: unknown[] }[] };
  if (Array.isArray(p.plan)) return p.plan.length;
  if (Array.isArray(p.categories)) {
    return p.categories.reduce((n, c) => n + (c.items?.length || 0), 0);
  }
  return 0;
}

export default function AiExpertView({
  onClose,
  property,
  propertyType,
  features: _features,
  gems: _gems,
  locale,
  setLocale,
  localeOptions,
  isMobileFramePreview = false,
  startHandoff = null,
}: AiExpertViewProps) {
  const { track } = useGuestAnalytics();
  const { t } = useGuestLocale();
  const typeId = propertyType?.id as string | undefined;
  const guestAreaSnapshot = useGuestAreaData();
  const { listingAreaCtx, areaConfigIssue, invalidMasterAreaRaw } = guestAreaSnapshot;

  const contentSettings = usePropertyContentLocaleSettings(
    property as Record<string, unknown> | undefined
  );

  const [activeSearchAreaCtx, setActiveSearchAreaCtx] = useState<ListingAreaContext | null>(null);
  const llalContentOverrideRef = useRef<LiveLikeLocalAreaOverlay | null>(null);

  const llalOverlay = useLiveLikeLocalAreaOverlay({
    listingSnapshot: guestAreaSnapshot,
    searchAreaCtx: activeSearchAreaCtx,
    propertyGems: _gems,
    propertyFeatures: _features,
    locale,
    contentSettings,
  });

  const llalContentRef = useRef(llalOverlay);
  llalContentRef.current = llalContentOverrideRef.current ?? llalOverlay;

  const {
    contentAreaCtx,
    categoriesLoading,
    parentCategories,
    subcategoriesByParentPrimary,
    availableCategories,
    excludedLiveLikeLocalPrimaries,
    categoryKnowledgeByPrimary,
    categoryCatalogDocs,
    discoveredPlaces,
    mergedGems,
    mergedFeatures,
    verifiedDiscoveredPlaces,
    guestEligibleTrails,
  } = llalOverlay;

  const logWizardMessage = useCallback(
    (
      message: Pick<Message, 'role' | 'type' | 'text' | 'data'>,
      wizardStep: Step
    ) => {
      const planCategories =
        message.type === 'plan' && message.data && typeof message.data === 'object'
          ? (
              (message.data as { categories?: { categoryName?: string }[] }).categories || []
            )
              .map((c) => c.categoryName)
              .filter((name): name is string => Boolean(name))
          : undefined;
      track('ai_expert_wizard_message', {
        wizardStep,
        messageRole: message.role,
        messageType: message.type,
        text: message.text,
        planData: message.type === 'plan' ? serializePlanForAnalytics(message.data) : undefined,
        planStopCount: message.type === 'plan' ? countPlanStops(message.data) : undefined,
        planCategories,
      });
      if (message.type === 'plan') {
        track('ai_expert_plan', {
          planStopCount: countPlanStops(message.data),
          planCategories,
          planData: serializePlanForAnalytics(message.data),
        });
      }
    },
    [track]
  );

  const syncSearchAreaForPlace = useCallback(
    async (place: GeocodedPlace, userInput: string, isNearProperty: boolean) => {
      if (isNearProperty) {
        setActiveSearchAreaCtx(null);
        llalContentOverrideRef.current = null;
        return null;
      }

      const country =
        listingAreaCtx?.country ||
        (typeof propertyType?.country === 'string' ? propertyType.country.trim() : '') ||
        (typeof property?.country === 'string' ? property.country.trim() : '');
      if (!country) {
        setActiveSearchAreaCtx(null);
        llalContentOverrideRef.current = null;
        return null;
      }

      const resolved = await resolveSearchAreaContext({
        country,
        place,
        userInput,
        listingAreaCtx,
      });
      setActiveSearchAreaCtx(resolved);
      llalContentOverrideRef.current = null;

      if (resolved) {
        llalContentOverrideRef.current = await loadSearchAreaContentOnce({
          areaCtx: resolved,
          propertyGems: _gems,
          propertyFeatures: _features,
          locale,
          contentSettings,
        });
      }

      return resolved;
    },
    [
      _features,
      _gems,
      contentSettings,
      listingAreaCtx,
      locale,
      property?.country,
      propertyType?.country,
    ]
  );

  const logConciergeChatMessage = useCallback(
    (
      role: 'user' | 'model',
      text: string,
      extras?: { picksSummary?: string }
    ) => {
      track('ai_expert_chat_message', {
        messageRole: role,
        messageType: 'text',
        text,
        picksSummary: extras?.picksSummary,
      });
    },
    [track]
  );

  const tf = (key: GuestLocaleUiKey, vars: Record<string, string | number>) =>
    guestUiTFormat(locale, key, vars);

  const wizardSteps = useMemo(
    () =>
      WIZARD_STEP_KEYS.map((key) => ({
        key,
        label: t(
          key === 'LOCATION'
            ? 'aiExpertWizardLocation'
            : key === 'CATEGORIES'
              ? 'aiExpertWizardCategories'
              : key === 'DISTANCE'
                ? 'aiExpertWizardDistance'
                : 'aiExpertWizardTime'
        ),
      })),
    [locale, t]
  );

  const getReturnDurationOptions = useCallback(
    (startTime: string) => {
      const startMin = parseTimeToMinutes(startTime);
      const maxHours = (MAX_RETURN_MINUTES - startMin) / 60;
      const presets: { key: GuestLocaleUiKey; hours: number }[] = [
        { key: 'aiExpertDuration3h', hours: 3 },
        { key: 'aiExpertDuration4h', hours: 4 },
        { key: 'aiExpertDuration5h', hours: 5 },
        { key: 'aiExpertDuration6h', hours: 6 },
        { key: 'aiExpertDuration8h', hours: 8 },
        { key: 'aiExpertDuration10h', hours: 10 },
        { key: 'aiExpertDuration12h', hours: 12 },
      ];
      const options = presets
        .filter((p) => p.hours <= maxHours)
        .map((p) => ({ label: t(p.key), hours: p.hours }));
      const hoursToMorning = (MAX_RETURN_MINUTES - startMin) / 60;
      if (hoursToMorning >= 3) {
        options.push({
          label: t('aiExpertDurationUntilMorning'),
          hours: Math.round(hoursToMorning * 10) / 10,
        });
      }
      return options;
    },
    [locale, t]
  );

  const [messages, setMessages] = useState<Message[]>([]);
  const [step, setStep] = useState<Step>('LOCATION');
  const [interactionMode, setInteractionMode] = useState<InteractionMode>('wizard');
  /** Bottom chat visible at start; hidden after any wizard step; stays on in concierge chat. */
  const [chatEnabled, setChatEnabled] = useState(true);
  const [chatInput, setChatInput] = useState('');
  const [conciergeMessages, setConciergeMessages] = useState<ConciergeChatMessage[]>([]);
  const [conciergeSending, setConciergeSending] = useState(false);
  const [conciergeLocationCandidates, setConciergeLocationCandidates] = useState<GeocodedPlace[]>([]);
  const [conciergeAnchorLabel, setConciergeAnchorLabel] = useState('');
  const conciergeAnchorRef = useRef<ConciergeAnchor | null>(null);
  const conciergePendingMessageRef = useRef<string | null>(null);
  const conciergeMessagesRef = useRef<ConciergeChatMessage[]>([]);
  const [isThinking, setIsThinking] = useState(false);
  const [thinkingLabel, setThinkingLabel] = useState<GuestLocaleUiKey>('aiExpertThinking');
  const [curatingStepIndex, setCuratingStepIndex] = useState(0);
  const [locationCandidates, setLocationCandidates] = useState<GeocodedPlace[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const chatTextareaRef = useRef<HTMLTextAreaElement>(null);
  const isFirstScrollRef = useRef(true);

  const CHAT_TEXTAREA_MAX_PX = 128;

  const resizeChatTextarea = useCallback(() => {
    const el = chatTextareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const next = Math.min(el.scrollHeight, CHAT_TEXTAREA_MAX_PX);
    el.style.height = `${next}px`;
    el.style.overflowY = el.scrollHeight > CHAT_TEXTAREA_MAX_PX ? 'auto' : 'hidden';
  }, []);
  const prevMessagesLenRef = useRef(0);
  const prevConciergeLenRef = useRef(0);
  const [timeChoiceMode, setTimeChoiceMode] = useState<'choose' | 'timeline'>('choose');

  const [dynamicDistances, setDynamicDistances] = useState<string[]>([]);
  const [distanceNearestByCategory, setDistanceNearestByCategory] = useState<
    Record<string, number | null>
  >({});
  
  // State to hold the dynamically fetched Village/Municipality name
  const [richLocationName, setRichLocationName] = useState<string>('');
  const propertyCoords = useMemo(
    () => extractCoords(property) || extractCoords(propertyType),
    [property, propertyType]
  );

  const [preferences, setPreferences] = useState({
    location: '',
    locationCoords: null as { lat: number, lng: number } | null,
    locationFullName: '',
    categories: [] as string[],
    distance: '',
    timeFrame: ''
  });

  const [customLoc, setCustomLoc] = useState('');
  const [wizardCategoryPicks, setWizardCategoryPicks] = useState<Record<string, string>>({});
  const [startTime, setStartTime] = useState('09:00');
  const [tripDurationHours, setTripDurationHours] = useState<number | null>(6);

  // Ref keeps starting-point coords in sync immediately (avoids stale closure in async wizard steps)
  const locationCoordsRef = useRef<{ lat: number; lng: number } | null>(null);
  const locationFullNameRef = useRef('');

  const getPropertyTypeName = () =>
    propertyType?.propertyTypeName || propertyType?.name || '';

  const conciergeMatchPool = useMemo(
    () =>
      buildConciergeMatchPool({
        gems: mergedGems,
        features: mergedFeatures,
        discoveredPlaces,
        locale,
        primaryLocale: contentSettings.primaryLocale,
        reviewedLocales: contentSettings.reviewedLocales,
      }),
    [
      mergedGems,
      mergedFeatures,
      discoveredPlaces,
      locale,
      contentSettings.primaryLocale,
      contentSettings.reviewedLocales,
    ]
  );

  const getPropertyDisplayName = () => {
    const name = property?.propertyName;
    const typeName = getPropertyTypeName();
    if (!name) return typeName || t('aiExpertYourStay');
    return typeName ? `${name}, ${typeName}` : name;
  };

  const getNearPropertyLabel = () => {
    const name = property?.propertyName;
    const typeName = getPropertyTypeName();
    if (!name) return t('aiExpertNearYourProperty');
    const label = typeName ? `${name}, ${typeName}` : name;
    return tf('aiExpertNearProperty', { name: label });
  };

  const isNearPropertyLocation = (location: string) => {
    if (!location) return false;
    return location === getNearPropertyLabel() || location.startsWith('Near ');
  };

  /** Human-readable label for the chosen starting point (property or custom). */
  const getStartingPointLabel = (): string => {
    if (isNearPropertyLocation(preferences.location)) {
      return getPropertyDisplayName();
    }
    return (
      locationFullNameRef.current ||
      preferences.locationFullName ||
      preferences.location ||
      ''
    );
  };

  useEffect(() => {
    conciergeMessagesRef.current = conciergeMessages;
  }, [conciergeMessages]);

  useEffect(() => {
    if (!propertyCoords || conciergeAnchorRef.current) return;
    const anchor: ConciergeAnchor = {
      label: getNearPropertyLabel(),
      coords: propertyCoords,
      isProperty: true,
    };
    conciergeAnchorRef.current = anchor;
    setConciergeAnchorLabel(anchor.label);
  }, [propertyCoords, property, propertyType, locale]);

  useEffect(() => {
    if (!propertyCoords || preferences.location?.trim()) return;
    const nearLabel = getNearPropertyLabel();
    locationCoordsRef.current = propertyCoords;
    locationFullNameRef.current = '';
    setPreferences((prev) => ({
      ...prev,
      location: nearLabel,
      locationCoords: propertyCoords,
      locationFullName: '',
    }));
  }, [propertyCoords]);

  /**
   * Geographic hint we pass to Google Maps "View" URLs and to Nominatim. MUST be
   * a real city / region, not the user's start-point label, otherwise queries
   * like "Omprogialos, Near Villa Petra, Villa Petra Philippos" return a list of
   * results instead of the place card. Always falls back to something useful.
   */
  const getGeographicAreaHint = (): string => {
    const masterArea =
      contentAreaCtx?.masterArea || listingAreaCtx?.masterArea || '';
    const country = propertyType?.country || property?.country || '';
    const parts = [masterArea, country].filter(Boolean);
    if (parts.length > 0) return parts.join(', ');
    // last-resort fallbacks — still avoid using a property name as a place hint
    return richLocationName || propertyType?.city || property?.city || '';
  };

  useEffect(() => {
    setMessages([
      {
        id: Date.now().toString(),
        role: 'ai',
        type: 'text',
        text: `welcome:${getPropertyDisplayName()}`,
      },
    ]);

    const fetchRichLocation = async () => {
      const coords = extractCoords(property) || extractCoords(propertyType);
      if (!coords) return;
      
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${coords.lat}&lon=${coords.lng}&zoom=14&addressdetails=1`, {
          headers: { 'Accept-Language': 'en' }
        });
        const data = await res.json();
        
        if (data && data.address) {
          const village = data.address.village || data.address.town || data.address.city_district || '';
          const municipality = data.address.municipality || data.address.county || '';
          
          const richName = [village, municipality].filter(Boolean).join(', ');
          setRichLocationName(richName);
        }
      } catch (error) {
        console.error("Free Geocoding failed:", error);
      }
    };

    fetchRichLocation();
  }, [property, propertyType]);

  const allCategoryOptions = useMemo(() => {
    const subs = Object.values(subcategoriesByParentPrimary).flat();
    return [...parentCategories, ...subs];
  }, [parentCategories, subcategoriesByParentPrimary]);

  const resolveCategoryDisplayLabel = useCallback(
    (primary: string) =>
      allCategoryOptions.find((c) => c.primary === primary)?.label ??
      availableCategories.find((c) => c.primary === primary)?.label ??
      primary,
    [allCategoryOptions, availableCategories]
  );

  const wizardCategoryGroupCount = Object.keys(wizardCategoryPicks).length;

  const effectiveWizardCategories = useMemo(
    () => resolveWizardCategoryPicks(wizardCategoryPicks),
    [wizardCategoryPicks]
  );

  const wizardCategoriesDisplayText = useMemo(
    () =>
      effectiveWizardCategories.map((primary) => resolveCategoryDisplayLabel(primary)).join(' · '),
    [effectiveWizardCategories, resolveCategoryDisplayLabel]
  );

  const selectWizardCategoryItem = (parentPrimary: string, primary: string) => {
    setWizardCategoryPicks((prev) => pickWizardCategoryItem(prev, parentPrimary, primary));
  };

  const resetWizardCategories = () => setWizardCategoryPicks({});

  const canSelectWizardGroup = (parentPrimary: string) =>
    parentPrimary in wizardCategoryPicks ||
    wizardCategoryGroupCount < MAX_WIZARD_PARENT_CATEGORIES;

  useEffect(() => {
    if (step === 'TIME') setTimeChoiceMode('choose');
  }, [step]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    if (isFirstScrollRef.current) {
      isFirstScrollRef.current = false;
      requestAnimationFrame(() => {
        el.scrollTop = 0;
      });
      prevMessagesLenRef.current = messages.length;
      return;
    }

    const messagesGrew = messages.length > prevMessagesLenRef.current;
    prevMessagesLenRef.current = messages.length;
    const conciergeGrew = conciergeMessages.length > prevConciergeLenRef.current;
    prevConciergeLenRef.current = conciergeMessages.length;

    if (messagesGrew || conciergeGrew || isThinking || conciergeSending) {
      requestAnimationFrame(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    }
  }, [messages, isThinking, conciergeMessages.length, conciergeSending]);

  useEffect(() => {
    const hasPlanMessage = messages.some((message) => message.type === 'plan');
    if (!isThinking || step !== 'DONE' || hasPlanMessage) {
      setCuratingStepIndex(0);
      return;
    }

    setThinkingLabel(CURATING_STEP_KEYS[0]);
    const id = window.setInterval(() => {
      setCuratingStepIndex((prev) => {
        const next = (prev + 1) % CURATING_STEP_KEYS.length;
        setThinkingLabel(CURATING_STEP_KEYS[next]);
        return next;
      });
    }, 2800);

    return () => window.clearInterval(id);
  }, [isThinking, step, messages]);

  const getLocationContext = () => {
    const propertyDisplayName = getPropertyDisplayName();
    const address = property?.address || propertyType?.address || '';
    const cityArea = listingAreaCtx?.masterArea || '';
    const pc = property?.postalCode || property?.pc || property?.zip || propertyType?.postalCode || propertyType?.pc || propertyType?.zip || ''; 
    const country = propertyType?.country || property?.country || '';

    const coords = extractCoords(property) || extractCoords(propertyType);
    const gpsString = coords ? `GPS Coordinates: ${coords.lat}, ${coords.lng}` : '';

    const fullLocationContext = [propertyDisplayName, richLocationName, address, cityArea, pc, country, gpsString]
      .filter(Boolean)
      .join(', ');

    return { propName: propertyDisplayName, fullLocationContext, cityArea, country, coords };
  };

  const getStartCoords = () => {
    const { coords: propCoords } = getLocationContext();
    return locationCoordsRef.current ?? preferences.locationCoords ?? propCoords;
  };

  const getPropertyBookendContext = (): PropertyBookendContext => {
    const { coords: propCoords } = getLocationContext();
    const startCoords = getStartCoords();
    const { endMin, nextDay } = computeEndFromDuration(startTime, tripDurationHours ?? 6);
    return {
      propertyTitle: getPropertyDisplayName(),
      propertyPhotoUrl: propertyType?.photoUrl || property?.photoUrl || '',
      propertyCoords: startCoords || propCoords,
      locationLabel: preferences.location,
      defaultStartTime: formatTime12(parseTimeToMinutes(startTime)),
      defaultEndTime: formatTime12(endMin, nextDay),
    };
  };

  const applyTimelinePropertyBookends = (plan: AiExpertPlanData, isNearProperty: boolean) => {
    if (!isNearProperty || !plan || plan.type !== 'timeline') return plan;
    return ensureTimelinePropertyBookends(plan, getPropertyBookendContext()) as AiExpertPlanData;
  };

  const scheduleTimelineIfNeeded = (plan: AiExpertPlanData, hasTimedWindow: boolean) => {
    if (!hasTimedWindow || !plan || plan.type !== 'timeline') return plan;
    const { endMin } = computeEndFromDuration(startTime, tripDurationHours ?? 6);
    return scheduleTimelinePlan(plan, {
      startTime24: startTime,
      endMin,
    }) as AiExpertPlanData;
  };

  const getPlanPhotoContext = (): PlanPhotoContext => {
    const { cityArea, country } = getLocationContext();
    const activeArea = contentAreaCtx?.masterArea || cityArea;
    const areaName = [activeArea, country].filter(Boolean).join(', ');
    const areaId = contentAreaCtx?.areaId || listingAreaCtx?.areaId || areaNameToId(cityArea);
    const llal = llalContentRef.current;
    return {
      propertyPhotoUrl: propertyType?.photoUrl || property?.photoUrl || '',
      propertyName: getPropertyDisplayName(),
      locationLabel: preferences.location || '',
      usePropertyPhotoOnBookends:
        isNearPropertyLocation(preferences.location),
      areaName: areaName || country || 'Greece',
      country,
      areaId,
      gems: llal.mergedGems as PlanPhotoContext['gems'],
      features: llal.mergedFeatures as PlanPhotoContext['features'],
      discoveredPlaces: llal.discoveredPlaces.map((p) => ({
        name: p.name as string | undefined,
        photoUrl: p.photoUrl as string | undefined,
        googleMapsUrl: p.googleMapsUrl as string | undefined,
        googlePlaceId: p.googlePlaceId as string | undefined,
        latitude: p.latitude as number | undefined,
        longitude: p.longitude as number | undefined,
        alternateTitles: p.alternateTitles as string[] | undefined,
      })),
    };
  };

  const getMapEnrichmentContext = useCallback((): MapEnrichmentContext | undefined => {
    const ctx = contentAreaCtx ?? listingAreaCtx;
    if (!ctx?.areaId || !ctx?.country) return undefined;
    return {
      country: ctx.country,
      areaId: ctx.areaId,
      areaName: ctx.masterArea || getGeographicAreaHint(),
    };
  }, [contentAreaCtx, listingAreaCtx]);

  const persistPlanUnverifiedMentions = useCallback(
    (plan: Record<string, unknown> | null | undefined) => {
      const ctx = contentAreaCtx ?? listingAreaCtx;
      if (!ctx?.country || !ctx?.areaId || !plan) return;
      const mentions = collectUnverifiedMentionsFromPlan(plan);
      if (mentions.length === 0) return;
      void persistUnverifiedAiMentions(mentions, {
        country: ctx.country,
        areaId: ctx.areaId,
      });
    },
    [contentAreaCtx, listingAreaCtx]
  );

  /** Photos then re-sync map links from resolved Google Place IDs. */
  const enrichPhotosAndMapLinks = async (
    planData: AiExpertPlanData,
    mapAreaHint: string,
    startCoords: ReturnType<typeof getStartCoords>,
    photoExtras?: { guestMaxKm?: number; knowledgeByPrimary?: Record<string, string> }
  ) => {
    const photoCtx: PlanPhotoContext = {
      ...getPlanPhotoContext(),
      anchorCoords: startCoords ? { lat: startCoords.lat, lng: startCoords.lng } : null,
      guestMaxKm: photoExtras?.guestMaxKm,
      knowledgeByPrimary: photoExtras?.knowledgeByPrimary,
    };
    const withPhotos = await enrichPlanWithAllPhotos(planData, photoCtx);
    return enrichPlanWithMapLinks(
      withPhotos,
      mapAreaHint,
      startCoords,
      getMapEnrichmentContext()
    ) as Promise<AiExpertPlanData>;
  };

  const validateDrivingFromProperty = async (
    locLat: number,
    locLng: number,
    placeLabel: string
  ): Promise<{ ok: true } | { ok: false; message: string }> => {
    const { coords: propCoords } = getLocationContext();
    if (!propCoords) return { ok: true };

    let distance = calculateRealisticDrivingDistance(propCoords.lat, propCoords.lng, locLat, locLng);
    let isPossible = true;

    // Skip OSRM for nearby destinations — math is accurate enough and saves 1–3s per call.
    // Only verify routability for far destinations where math may misjudge.
    if (distance > 30) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000);
      try {
        const osrmRes = await fetch(
          `https://router.project-osrm.org/route/v1/driving/${propCoords.lng},${propCoords.lat};${locLng},${locLat}?overview=false`,
          { signal: controller.signal }
        );
        const osrmData = await osrmRes.json();
        if (osrmData.code === 'Ok') {
          distance = osrmData.routes[0].distance / 1000;
        } else if (osrmData.code === 'NoRoute') {
          isPossible = false;
        }
      } catch {
        // OSRM unavailable / timed out — keep math estimate.
      } finally {
        clearTimeout(timeoutId);
      }
    }

    if (!isPossible) {
      return {
        ok: false,
        message: tf('aiExpertErrorNoDrive', {
          place: placeLabel,
          property: getPropertyDisplayName(),
        }),
      };
    }

    if (distance > 120) {
      return {
        ok: false,
        message: tf('aiExpertErrorTooFarDayTrip', {
          place: placeLabel,
          km: Math.round(distance),
          property: getPropertyDisplayName(),
        }),
      };
    }

    return { ok: true };
  };

  const getPropertyAnchor = useCallback((): ConciergeAnchor | null => {
    if (!propertyCoords) return null;
    return {
      label: getNearPropertyLabel(),
      coords: propertyCoords,
      isProperty: true,
    };
  }, [propertyCoords, property, propertyType, locale]);

  const buildConciergeChatContext = useCallback(
    (searchAnchor: ConciergeSearchAnchor): ConciergeChatContext => {
      const llal = llalContentRef.current;
      const primary = contentSettings.primaryLocale;
      const reviewed = contentSettings.reviewedLocales;
      const localizeGem = (g: Record<string, unknown>) => ({
        name: resolveLocalizedString(g, 'name', locale, primary, reviewed),
        category: resolveLocalizedString(g, 'category', locale, primary, reviewed),
        description: resolveLocalizedString(g, 'description', locale, primary, reviewed),
      });
      const localizeFeature = (f: Record<string, unknown>) => ({
        name: resolveLocalizedString(f, 'name', locale, primary, reviewed) || f.businessName,
        category: (f.categories as string[])?.join(', ') || 'Local',
        description: resolveLocalizedString(f, 'description', locale, primary, reviewed),
      });

      const withCoords = <T extends Record<string, unknown>>(rows: T[]) =>
        rows.map((row) => {
          const coords = extractCoords(row);
          return {
            ...row,
            latitude: coords?.lat,
            longitude: coords?.lng,
          };
        });

      const poolOpts = {
        requireCoords: !searchAnchor.isProperty,
        strict: true as const,
      };
      const gemsInRange = filterCoordsWithinRadius(
        withCoords(llal.mergedGems),
        searchAnchor.coords,
        searchAnchor.radiusKm,
        poolOpts
      );
      const featuresInRange = filterCoordsWithinRadius(
        withCoords(llal.mergedFeatures),
        searchAnchor.coords,
        searchAnchor.radiusKm,
        poolOpts
      );

      const curatedPlaces = [
        ...gemsInRange.map((g) => {
          const lg = localizeGem(g);
          return {
            name: lg.name as string,
            category: lg.category,
            description: lg.description,
            scope: (g.curatedScope === 'neighbor'
              ? 'neighbor'
              : g.curatedScope === 'area'
                ? 'area'
                : 'property') as 'property' | 'area' | 'neighbor',
            sourceAreaLabel:
              typeof g.sourceAreaLabel === 'string' ? g.sourceAreaLabel : undefined,
          };
        }),
        ...featuresInRange.map((f) => {
          const lf = localizeFeature(f);
          return {
            name: lf.name as string,
            category: lf.category,
            description: lf.description,
            scope: (f.curatedScope === 'neighbor'
              ? 'neighbor'
              : f.curatedScope === 'area'
                ? 'area'
                : 'property') as 'property' | 'area' | 'neighbor',
            sourceAreaLabel:
              typeof f.sourceAreaLabel === 'string' ? f.sourceAreaLabel : undefined,
          };
        }),
      ].filter((p) => (p.name as string | undefined)?.trim());

      const activeArea = llal.contentAreaCtx ?? listingAreaCtx;

      return {
        propertyName: property?.propertyName || t('aiExpertYourStay'),
        propertyTypeName: getPropertyTypeName() || undefined,
        areaName:
          activeArea?.masterArea ||
          propertyType?.city ||
          property?.city ||
          t('aiExpertTheRegion'),
        country: activeArea?.country || propertyType?.country || property?.country || '',
        categories: llal.availableCategories.map((cat) => ({
          label: cat.label,
          knowledge: llal.categoryKnowledgeByPrimary[cat.primary],
        })),
        curatedPlaces,
        searchAnchor,
      };
    },
    [
      contentSettings.primaryLocale,
      contentSettings.reviewedLocales,
      listingAreaCtx,
      locale,
      property,
      propertyType,
      t,
    ]
  );

  const executeConciergeChatRequest = useCallback(
    async (
      userText: string,
      priorHistory: ConciergeChatMessage[],
      searchAnchor: ConciergeSearchAnchor
    ) => {
      const chatContext = buildConciergeChatContext(searchAnchor);
      const poolOpts = {
        requireCoords: !searchAnchor.isProperty,
        strict: true as const,
      };
      const filteredPool = filterConciergeMatchPool(
        conciergeMatchPool,
        searchAnchor.coords,
        searchAnchor.radiusKm,
        poolOpts
      );

      const structured = await Promise.race([
        sendConciergeChatMessage({
          locale,
          context: chatContext,
          history: priorHistory,
          userMessage: userText,
          propertyId: String(property?.id || '').trim(),
          typeId: String(typeId || '').trim(),
        }),
        new Promise<never>((_, reject) => {
          window.setTimeout(
            () => reject(new Error('concierge_ai_timeout')),
            CONCIERGE_AI_TIMEOUT_MS
          );
        }),
      ]);
      const processed = processConciergeRecommendations(structured, filteredPool);

      const curatedItems = finalizeConciergeCuratedItems(
        processed.curatedItems,
        searchAnchor.coords,
        searchAnchor.radiusKm
      );
      const messageId = `m-${Date.now()}`;
      logConciergeChatMessage('model', processed.replyText, {
        picksSummary:
          curatedItems.length > 0
            ? curatedItems
                .map((item) => item.title)
                .filter(Boolean)
                .slice(0, 12)
                .join(', ')
            : undefined,
      });

      setConciergeMessages((prev) => [
        ...prev,
        {
          id: messageId,
          role: 'model',
          text: processed.replyText,
          curatedPicks:
            curatedItems.length > 0
              ? {
                  categoryName: processed.categoryName,
                  items: curatedItems,
                  groups: processed.categoryGroups,
                }
              : undefined,
          textOnlyAppend: formatTextOnlyRecommendations(processed.textOnly) || undefined,
        },
      ]);

      if (processed.unverifiedMentions.length > 0) {
        const ctx = llalContentRef.current.contentAreaCtx ?? listingAreaCtx;
        void persistUnverifiedAiMentions(processed.unverifiedMentions, {
          country: ctx?.country || '',
          areaId: ctx?.areaId || '',
        });
      }

      if (curatedItems.length > 0) {
        const groups =
          processed.categoryGroups.length > 0
            ? processed.categoryGroups
            : [{ categoryName: processed.categoryName, items: curatedItems }];
        const miniPlan = {
          type: 'picks',
          categories: groups.map((group) => ({
            categoryName: group.categoryName,
            items: group.items.map((item) => ({
              ...item,
              title: item.title,
            })),
          })),
        };
        void enrichPhotosAndMapLinks(
          miniPlan,
          getGeographicAreaHint() ||
            locationFullNameRef.current ||
            preferences.locationFullName ||
            preferences.location ||
            richLocationName,
          searchAnchor.coords
        )
          .then((enriched) => {
            const enrichedGroups = ((enriched as AiExpertPlanData | undefined)?.categories ?? []).map(
              (category: { categoryName?: string; items?: unknown[] }) => ({
                categoryName: String(category.categoryName || processed.categoryName),
                items: finalizeConciergeCuratedItems(
                  (category.items ?? []) as typeof curatedItems,
                  searchAnchor.coords,
                  searchAnchor.radiusKm
                ),
              })
            ).filter((group: { items: unknown[] }) => group.items.length > 0);
            const enrichedItems = enrichedGroups.flatMap(
              (group: { items: typeof curatedItems }) => group.items
            );
            if (enrichedItems.length === 0) return;
            setConciergeMessages((prev) =>
              prev.map((msg) =>
                msg.id === messageId && msg.curatedPicks
                  ? {
                      ...msg,
                      curatedPicks: {
                        ...msg.curatedPicks,
                        items: enrichedItems,
                        groups: enrichedGroups,
                      },
                    }
                  : msg
              )
            );
          })
          .catch((enrichErr) => {
            console.warn('concierge pick enrichment failed:', enrichErr);
          });
      }
    },
    [
      buildConciergeChatContext,
      conciergeMatchPool,
      enrichPhotosAndMapLinks,
      listingAreaCtx,
      locale,
      logConciergeChatMessage,
      preferences.location,
      preferences.locationFullName,
      property?.id,
      richLocationName,
      typeId,
    ]
  );

  const confirmConciergeLocationChoice = async (place: GeocodedPlace) => {
    setConciergeSending(true);
    try {
      const check = await validateDrivingFromProperty(place.lat, place.lng, place.label);
      if (check.ok === false) {
        setConciergeMessages((prev) => [
          ...prev,
          {
            id: `loc-err-${Date.now()}`,
            role: 'model',
            text: check.message,
          },
        ]);
        return;
      }

      const anchor: ConciergeAnchor = {
        label: place.label,
        coords: { lat: place.lat, lng: place.lng },
        isProperty: false,
        placeKind: place.placeKind,
      };
      conciergeAnchorRef.current = anchor;
      setConciergeAnchorLabel(anchor.label);
      setConciergeLocationCandidates([]);

      const pending = conciergePendingMessageRef.current;
      conciergePendingMessageRef.current = null;
      if (!pending) return;

      await syncSearchAreaForPlace(place, pending, false);

      const searchAnchor: ConciergeSearchAnchor = {
        ...anchor,
        radiusKm: conciergeRadiusForAnchor(anchor, pending),
      };
      await executeConciergeChatRequest(pending, conciergeMessagesRef.current, searchAnchor);
    } catch (err) {
      console.error('concierge location confirm error:', err);
      setConciergeMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'model',
          text: t('aiExpertErrorConnect'),
        },
      ]);
    } finally {
      setConciergeSending(false);
    }
  };

  const engageWizard = useCallback(() => {
    setChatEnabled(false);
  }, []);

  const applyStartingLocation = async (place: GeocodedPlace, userLabel: string) => {
    locationCoordsRef.current = { lat: place.lat, lng: place.lng };
    locationFullNameRef.current = place.displayName;
    setPreferences((prev) => ({
      ...prev,
      location: userLabel,
      locationCoords: { lat: place.lat, lng: place.lng },
      locationFullName: place.displayName,
    }));
    setLocationCandidates([]);
    setCustomLoc('');
    await syncSearchAreaForPlace(place, userLabel, false);
    setStep('CATEGORIES');
  };

  const confirmLocationChoice = async (place: GeocodedPlace, userLabel: string) => {
    engageWizard();
    setIsThinking(true);
    setThinkingLabel('aiExpertVerifyingLocation');
    try {
      const check = await validateDrivingFromProperty(place.lat, place.lng, place.label);
      if (check.ok === false) {
        setMessages((prev) => [
          ...prev,
          { id: Date.now().toString(), role: 'ai', type: 'text', text: check.message },
        ]);
        return;
      }
      await applyStartingLocation(place, userLabel);
    } finally {
      setIsThinking(false);
      setThinkingLabel('aiExpertThinking');
    }
  };

  /**
   * Fair sort for the timeline DB summary — same logic as flexible picks:
   * legit picks first, fresh > recently-shown, distance band, then random tiebreaker.
   * The AI sees variety on every call without losing the "nearer first" intuition.
   */
  const fairSort = <T extends {
    calculatedKm: number | null;
    isLegitPick?: boolean;
    name?: string;
    businessName?: string;
    googlePlaceId?: string;
    googleMapsUrl?: string;
    latitude?: number;
    longitude?: number;
  }>(items: T[], recentlyShown: Set<string>): T[] => {
    return items
      .map((item) => ({
        item,
        key: pickKeyForItem({
          name: item.name ?? item.businessName,
          googlePlaceId: item.googlePlaceId,
          googleMapsUrl: item.googleMapsUrl,
          latitude: item.latitude,
          longitude: item.longitude,
        }),
        rng: Math.random(),
      }))
      .sort((a, b) => {
        const aLegit = a.item.isLegitPick ? 1 : 0;
        const bLegit = b.item.isLegitPick ? 1 : 0;
        if (aLegit !== bLegit) return bLegit - aLegit;
        const aStale = a.key && recentlyShown.has(a.key) ? 1 : 0;
        const bStale = b.key && recentlyShown.has(b.key) ? 1 : 0;
        if (aStale !== bStale) return aStale - bStale;
        const aBand = a.item.calculatedKm == null ? 9999 : Math.floor(a.item.calculatedKm / 3);
        const bBand = b.item.calculatedKm == null ? 9999 : Math.floor(b.item.calculatedKm / 3);
        if (aBand !== bBand) return aBand - bBand;
        return a.rng - b.rng;
      })
      .map((entry) => entry.item);
  };

  const getFilteredDbSummary = (
    maxKmLimit: number,
    startCoordsOverride?: { lat: number; lng: number } | null,
    recentlyShown: Set<string> = new Set()
  ) => {
    //const { coords: propCoords } = getLocationContext();
    const startCoords = startCoordsOverride ?? getStartCoords();

    const primary = contentSettings.primaryLocale;
    const reviewed = contentSettings.reviewedLocales;

    const localizeGem = (g: Record<string, unknown>) => ({
      ...g,
      name: resolveLocalizedString(g, 'name', locale, primary, reviewed),
      description: resolveLocalizedString(g, 'description', locale, primary, reviewed),
      category: resolveLocalizedString(g, 'category', locale, primary, reviewed),
    });
    const localizeFeature = (f: Record<string, unknown>) => ({
      ...f,
      name: resolveLocalizedString(f, 'name', locale, primary, reviewed) || f.businessName,
      description: resolveLocalizedString(f, 'description', locale, primary, reviewed),
    });

    if (!startCoords || isNaN(maxKmLimit)) {
      return {
        gems: mergedGems?.map((g) => {
          const lg = localizeGem(g);
          return { name: lg.name, category: lg.category, distance: g.distanceKm ? `${g.distanceKm}km` : 'Local', description: lg.description, photoUrl: g.photoUrl || '', googleMapsUrl: g.googleMapsUrl || '', curatedScope: g.curatedScope || 'property' };
        }) || [],
        features: mergedFeatures?.map((f) => {
          const lf = localizeFeature(f);
          return { name: lf.name, category: (f.categories as string[])?.join(', '), distance: 'Local', description: lf.description, photoUrl: f.photoUrl || '', googleMapsUrl: f.googleMapsUrl || '' };
        }) || []
      };
    }

    const hardCap = effectiveMaxDistanceKm(maxKmLimit);

    const filterItems = (items: Array<Record<string, unknown>>) => {
      return items?.map(item => {
        const coords = extractCoords(item);
        // Items without coordinates cannot be distance-checked from a custom
        // start — never assume they are at the property, as that would include
        // property-area gems in a completely different city's search.
        if (!coords) return null;
        return { ...item, calculatedKm: calculateRealisticDrivingDistance(startCoords!.lat, startCoords!.lng, coords.lat, coords.lng) };
      }).filter((item): item is Record<string, unknown> & { calculatedKm: number } => item !== null && item.calculatedKm <= hardCap) || [];
    };

    const filteredGems = fairSort(filterItems(mergedGems), recentlyShown);
    const filteredFeatures = fairSort(filterItems(mergedFeatures), recentlyShown);

    return {
      gems: filteredGems.map((g) => {
        const lg = localizeGem(g);
        return {
          name: lg.name,
          category: lg.category,
          distance: g.calculatedKm !== null ? `${g.calculatedKm.toFixed(1)}km` : (g.distanceKm ? `${g.distanceKm}km` : 'Local'),
          description: lg.description,
          photoUrl: g.photoUrl || '',
          googleMapsUrl: g.googleMapsUrl || '',
          curatedScope: g.curatedScope || 'property',
        };
      }),
      features: filteredFeatures.map((f) => {
        const lf = localizeFeature(f);
        return {
          name: lf.name,
          category: (f.categories as string[])?.join(', '),
          distance: f.calculatedKm !== null ? `${f.calculatedKm.toFixed(1)}km` : 'Local',
          description: lf.description,
          photoUrl: f.photoUrl || '',
          googleMapsUrl: f.googleMapsUrl || '',
          curatedScope: f.curatedScope || 'property',
        };
      }),
    };
  };

  const advanceStep = async (currentStep: Step, value: string | string[], displayText: string) => {
    engageWizard();
    logWizardMessage({ role: 'user', type: 'selection', text: displayText }, currentStep);
    setMessages(prev => [...prev, { id: Date.now().toString(), role: 'user', type: 'selection', text: displayText }]);

    if (currentStep === 'LOCATION') {
      const nearPropertyLabel = getNearPropertyLabel();
      const isNearProperty = value === nearPropertyLabel;
      let locCoords: { lat: number, lng: number } | null = null;
      let locFullName = '';
      let resolvedPlace: GeocodedPlace | null = null;
      
      if (!isNearProperty) {
        setIsThinking(true);
        setThinkingLabel('aiExpertFindingLocation');
        try {
          const { coords: propCoords, country, cityArea } = getLocationContext();
          const resolved = await resolveCustomLocation(value as string, { propCoords, country, cityArea }, locale);

          if (resolved.type === 'not_found') {
            const aiText = resolved.message;
            logWizardMessage({ role: 'ai', type: 'text', text: aiText }, currentStep);
            setMessages((prev) => [
              ...prev,
              { id: Date.now().toString(), role: 'ai', type: 'text', text: aiText },
            ]);
            return;
          }

          if (resolved.type === 'choose') {
            setLocationCandidates(resolved.candidates);
            const aiText = resolved.message;
            logWizardMessage({ role: 'ai', type: 'text', text: aiText }, currentStep);
            setMessages((prev) => [
              ...prev,
              { id: Date.now().toString(), role: 'ai', type: 'text', text: aiText },
            ]);
            return;
          }

          const check = await validateDrivingFromProperty(
            resolved.place.lat,
            resolved.place.lng,
            resolved.place.label
          );
          if (check.ok === false) {
            const nearby = await resolveCustomLocation(
              cityArea ? `${value as string}, ${cityArea}` : (value as string),
              { propCoords, country, cityArea },
              locale
            );
            if (nearby.type === 'choose' || nearby.type === 'single') {
              const candidates =
                nearby.type === 'choose'
                  ? nearby.candidates
                  : [nearby.place];
              setLocationCandidates(candidates);
              const aiText = `${check.message}\n\n${t('aiExpertDidYouMeanSuffix')}`;
              logWizardMessage({ role: 'ai', type: 'text', text: aiText }, currentStep);
              setMessages((prev) => [
                ...prev,
                {
                  id: Date.now().toString(),
                  role: 'ai',
                  type: 'text',
                  text: aiText,
                },
              ]);
              return;
            }
            logWizardMessage({ role: 'ai', type: 'text', text: check.message }, currentStep);
            setMessages((prev) => [
              ...prev,
              { id: Date.now().toString(), role: 'ai', type: 'text', text: check.message },
            ]);
            return;
          }

          locCoords = { lat: resolved.place.lat, lng: resolved.place.lng };
          locFullName = resolved.place.displayName;
          resolvedPlace = resolved.place;
        } catch (error) {
          console.error('Free Geocoding failed:', error);
          const aiText = t('aiExpertErrorVerifyFailed');
          logWizardMessage({ role: 'ai', type: 'text', text: aiText }, currentStep);
          setMessages((prev) => [
            ...prev,
            { id: Date.now().toString(), role: 'ai', type: 'text', text: aiText },
          ]);
          return;
        } finally {
          setIsThinking(false);
          setThinkingLabel('aiExpertThinking');
        }
      } else {
        const { coords: propCoords } = getLocationContext();
        locCoords = propCoords;
      }

      locationCoordsRef.current = locCoords;
      locationFullNameRef.current = locFullName;
      setPreferences((prev) => ({
        ...prev,
        location: value as string,
        locationCoords: locCoords,
        locationFullName: locFullName,
      }));
      setLocationCandidates([]);

      if (isNearProperty) {
        await syncSearchAreaForPlace(
          {
            lat: locCoords?.lat ?? 0,
            lng: locCoords?.lng ?? 0,
            displayName: nearPropertyLabel,
            label: nearPropertyLabel,
          },
          value as string,
          true
        );
      } else if (resolvedPlace) {
        await syncSearchAreaForPlace(resolvedPlace, value as string, false);
      }

      setStep('CATEGORIES');
    } else if (currentStep === 'CATEGORIES') {
      setPreferences(prev => ({ ...prev, categories: value as string[] }));
      setStep('DISTANCE');
      await generateCleverDistances(value as string[], getStartCoords());
    } else if (currentStep === 'DISTANCE') {
      setPreferences(prev => ({ ...prev, distance: value as string }));
      setStep('TIME');
    }
  };

  const generateCleverDistances = async (cats: string[], startCoords: { lat: number; lng: number } | null) => {
    setIsThinking(true);
    try {
      const primaryCats = normalizeCategorySelectionList(
        cats,
        categoryCatalogDocs,
        contentSettings.primaryLocale
      );

      const { options, perCategoryNearestKm } = buildWizardDistanceTiers(
        primaryCats,
        startCoords,
        {
          gems: mergedGems,
          features: mergedFeatures,
          discoveredPlaces: verifiedDiscoveredPlaces,
          trails: guestEligibleTrails,
          catalogDocs: categoryCatalogDocs,
          knowledgeByPrimary: categoryKnowledgeByPrimary,
          primaryLocale: contentSettings.primaryLocale,
          guestLocale: locale,
        }
      );

      setDynamicDistances(options);
      setDistanceNearestByCategory(perCategoryNearestKm);
    } catch {
      setDynamicDistances(['10km', '29km', '55km', '100km']);
      setDistanceNearestByCategory({});
    } finally {
      setIsThinking(false);
    }
  };

  const distanceNearestHint = useMemo(() => {
    const parts = Object.entries(distanceNearestByCategory).map(([primary, km]) => {
      const label =
        allCategoryOptions.find((c) => c.primary === primary)?.label ??
        availableCategories.find((c) => c.primary === primary)?.label ??
        primary;
      const mode = getCategoryKnowledgeMode(categoryKnowledgeByPrimary[primary] || '');
      if (km == null || !isFinite(km)) {
        if (mode === 'business' || mode === 'any') {
          return tf('aiExpertDistanceNoCuratedPicks', { category: label });
        }
        return null;
      }
      return tf('aiExpertDistanceNearestKm', { category: label, km: String(Math.ceil(km)) });
    });
    return parts.filter(Boolean).join(' · ');
  }, [distanceNearestByCategory, allCategoryOptions, availableCategories, categoryKnowledgeByPrimary, tf]);

  const runPlanGeneration = async (
    timeFrameStr: string,
    planPreferences: typeof preferences,
    options?: { requestedCount?: number }
  ) => {
    try {
      const aiTimeFrame = timeFrameStr
        ? (() => {
            const { end24 } = computeEndFromDuration(startTime, tripDurationHours ?? 6);
            return `${startTime} to ${end24}`;
          })()
        : '';

      const { fullLocationContext, coords: propCoords } = getLocationContext();
      const startCoords =
        locationCoordsRef.current ??
        planPreferences.locationCoords ??
        propCoords;
      const isNearProperty =
        !planPreferences.location || isNearPropertyLocation(planPreferences.location);
      const startLocationName = isNearProperty
        ? fullLocationContext
        : locationFullNameRef.current ||
          planPreferences.locationFullName ||
          planPreferences.location;
      const gpsString = startCoords ? `${startCoords.lat}, ${startCoords.lng}` : 'Unknown';

      let distanceLimitNum = 9999;
      if (planPreferences.distance) {
        const match = planPreferences.distance.match(/\d+(\.\d+)?/);
        if (match) {
          distanceLimitNum = parseFloat(match[0]);
        } else if (planPreferences.distance.toLowerCase().includes('walk')) {
          distanceLimitNum = 2;
        }
      }

      const liveLikeLocalCategories = filterPrimariesForLiveLikeLocal(
        planPreferences.categories,
        excludedLiveLikeLocalPrimaries
      );
      const hikingCategories = liveLikeLocalCategories.filter(isHikingTrailsCategory);
      const nonHikingCategories = liveLikeLocalCategories.filter((c) => !isHikingTrailsCategory(c));
      const trailCategoryBlocks =
        hikingCategories.length > 0
          ? buildHikingTrailCategories(
              hikingCategories,
              guestEligibleTrails,
              startCoords,
              distanceLimitNum,
              resolveCategoryDisplayLabel
            )
          : [];
      const trailsOnlySelection = hikingCategories.length > 0 && nonHikingCategories.length === 0;

      if (trailsOnlySelection) {
        const categories = trailCategoryBlocks;
        if (categories.length === 0) {
          const aiText = t('aiExpertNoTrailsInRange');
          logWizardMessage({ role: 'ai', type: 'text', text: aiText }, 'TIME');
          setMessages((prev) => [
            ...prev,
            { id: Date.now().toString(), role: 'ai', type: 'text', text: aiText },
          ]);
          setIsThinking(false);
          return;
        }

        const initialPlan = { type: 'picks', categories };
        const planMessageId = `${Date.now()}-plan`;
        const planMessage: Message = {
          id: planMessageId,
          role: 'ai',
          type: 'plan',
          data: initialPlan,
        };
        logWizardMessage(planMessage, 'TIME');
        setMessages((prev) => [...prev, planMessage]);
        setIsThinking(false);
        return;
      }

      if (liveLikeLocalCategories.length === 0) {
        const aiText = t('aiExpertErrorPlan');
        logWizardMessage({ role: 'ai', type: 'text', text: aiText }, 'TIME');
        setMessages((prev) => [
          ...prev,
          { id: Date.now().toString(), role: 'ai', type: 'text', text: aiText },
        ]);
        setIsThinking(false);
        return;
      }

      const isFlexiblePicks = !timeFrameStr;

      /** Wizard browse: instant curated cards; AI runs silently for discovered-places enrichment. */
      if (isFlexiblePicks) {
        const recentlyShown = getRecentlyShownKeys();
        const gemsPlan = buildWizardGemsOnlyPlan({
          categories: nonHikingCategories,
          maxKm: distanceLimitNum,
          startCoords,
          gems: mergedGems,
          features: mergedFeatures,
          discoveredPlaces: verifiedDiscoveredPlaces,
          recentlyShown,
          catalogDocs: categoryCatalogDocs,
          primaryLocale: contentSettings.primaryLocale,
          guestLocale: locale,
          knowledgeByPrimary: categoryKnowledgeByPrimary,
          resolveCategoryLabel: resolveCategoryDisplayLabel,
        });

        let initialPlan = mergeTrailCategoriesIntoPlan(
          {
            type: 'picks',
            categories: gemsPlan.categories || [],
          },
          trailCategoryBlocks
        );
        initialPlan =
          (stripExcludedCategoriesFromPlan(initialPlan as AiExpertPlanData, excludedLiveLikeLocalPrimaries) as AiExpertPlanData | undefined) ??
          (initialPlan as AiExpertPlanData);

        if (!Array.isArray(initialPlan.categories) || initialPlan.categories.length === 0) {
          const aiText = t('aiExpertErrorPlan');
          logWizardMessage({ role: 'ai', type: 'text', text: aiText }, 'TIME');
          setMessages((prev) => [
            ...prev,
            { id: Date.now().toString(), role: 'ai', type: 'text', text: aiText },
          ]);
          setIsThinking(false);
          return;
        }

        const planMessageId = `${Date.now()}-plan`;
        const planMessage: Message = {
          id: planMessageId,
          role: 'ai',
          type: 'plan',
          data: initialPlan,
        };
        logWizardMessage(planMessage, 'TIME');
        setMessages((prev) => [...prev, planMessage]);
        setIsThinking(false);
        markItemsShown(collectDbItemsFromPlan(initialPlan as AiExpertPlanData));

        if (nonHikingCategories.length > 0) {
          const activeArea = contentAreaCtx ?? listingAreaCtx;
          if (activeArea?.country && activeArea?.areaId) {
          const primary = contentSettings.primaryLocale;
          const reviewed = contentSettings.reviewedLocales;
          const knownGemNamesByCategory: Record<string, string[]> = {};
          for (const cat of nonHikingCategories) {
            const names: string[] = [];
            for (const gem of mergedGems) {
              if (
                !gemBelongsToCategory(
                  gem,
                  cat,
                  categoryCatalogDocs,
                  primary,
                  locale
                )
              ) {
                continue;
              }
              const name = resolveLocalizedString(gem, 'name', locale, primary, reviewed);
              if (name) names.push(name);
            }
            knownGemNamesByCategory[cat] = names;
          }

          void runSilentAiPlaceDiscovery({
            locale,
            categories: nonHikingCategories,
            categoryKnowledgeByPrimary,
            startLocationName,
            gpsString,
            distanceLimitKm: distanceLimitNum,
            areaCtx: {
              country: activeArea.country,
              areaId: activeArea.areaId,
              areaName: activeArea.masterArea || getGeographicAreaHint(),
            },
            startCoords,
            knownGems: mergedGems.map((g) => ({
              name: resolveLocalizedString(g, 'name', locale, primary, reviewed),
              alternateTitles: Array.isArray(g.alternateTitles)
                ? g.alternateTitles.map(String)
                : undefined,
              googlePlaceId: g.googlePlaceId as string | undefined,
            })),
            knownDiscovered: discoveredPlaces.map((p) => ({
              name: String(p.name || ''),
              alternateTitles: Array.isArray(p.alternateTitles)
                ? p.alternateTitles.map(String)
                : undefined,
              googlePlaceId: p.googlePlaceId as string | undefined,
            })),
            knownGemNamesByCategory,
          }).catch((err) => {
            console.warn('[Vailo silent AI] background task failed', err);
          });
          }
        }

        return;
      }

      const recentlyShown = getRecentlyShownKeys();
      const catalogTimeline = timeFrameStr
        ? buildWizardTimelinePlan({
            categories: nonHikingCategories,
            maxKm: distanceLimitNum,
            startCoords,
            gems: mergedGems,
            features: mergedFeatures,
            discoveredPlaces: verifiedDiscoveredPlaces,
            recentlyShown,
            catalogDocs: categoryCatalogDocs,
            primaryLocale: contentSettings.primaryLocale,
            guestLocale: locale,
            knowledgeByPrimary: categoryKnowledgeByPrimary,
            resolveCategoryLabel: resolveCategoryDisplayLabel,
            durationHours: tripDurationHours ?? 6,
          })
        : null;

      let parsedData: AiExpertPlanData | null =
        catalogTimeline && catalogTimeline.plan.length > 0 ? catalogTimeline as AiExpertPlanData : null;

      const aiCategories =
        nonHikingCategories.length > 0 ? nonHikingCategories : liveLikeLocalCategories;

      const picksDbContext = isFlexiblePicks
        ? buildFlexiblePicksDbContext(
            aiCategories,
            distanceLimitNum,
            startCoords,
            propCoords,
            mergedGems,
            mergedFeatures,
            verifiedDiscoveredPlaces,
            recentlyShown,
            categoryCatalogDocs,
            contentSettings.primaryLocale,
            locale,
            categoryKnowledgeByPrimary
          )
        : null;

      const requestedCount =
        options?.requestedCount && options.requestedCount > 0
          ? Math.min(options.requestedCount, 10)
          : undefined;
      const displayMax = requestedCount ?? maxPicksForRadius(distanceLimitNum);
      const poolSize = Math.min(Math.max(aiCandidatePoolSize(), displayMax * 2), 24);

      if (!parsedData) {
      const filteredDatabase = getFilteredDbSummary(distanceLimitNum, startCoords, recentlyShown);
      const hardCapKm = effectiveMaxDistanceKm(distanceLimitNum);

      const systemInstruction = `You are Vailo, an elite local concierge for this specific region. Reply only with a valid JSON object (no markdown, no prose outside JSON).

${guestAiLanguageBlock(locale)}

Core rules:
- AUTHENTIC PICKS: Prefer neighbourhood haunts residents use over tourist-trap lists, cruise-ship restaurants, and generic "top 10" roundups.
- TONE: Descriptions must be concrete and varied. Do not repeat "locals love/prefer" on every item.
- VERIFICATION: Every AI pick is checked against Google Maps after your response. Unverified titles are silently removed. Use exact official Google Maps names — invented or descriptive labels fail (e.g. "Phylaki" not "Filaki Village"; "Kalyvaki Beach" not "western river mouth").
- CANDIDATE POOL: Return up to ${poolSize} AI candidates per category, ordered best-first (most worth visiting), NOT by distance. Guests see up to ${displayMax} verified cards (Vailo curated + verified AI). Over-generate real names so enough survive verification.
- CURATED + AI: Up to 3 Vailo database picks (gems, features, verified discovered places) + up to 3 verified AI picks. Never duplicate a database business. Failed AI verifications become text-only — not cards. For [AREAS ONLY] categories, AI picks must be geographic places only — no beach bars, operators, or paid venues.
- NAMED PLACES ONLY: Each item must be a specific real place on Google Maps — never a generic area, "old town", or invented landmark. Skip if uncertain.
- TITLES: Use the venue's own name only — never append a town/village/area to it (no "Name, Town"). Do NOT state a specific town/village in the description unless you are certain it is correct; the verified map link already shows the exact location.
- AI pick fields: photoUrl and googleMapsUrl = empty string. googlePlaceId only if certain. distanceKm required and ≤ each category's hardCapKm (see pools below).
- Never suggest permanently closed businesses.`;

      const categoryKnowledgeBlock = buildCategoryKnowledgePromptSection(
        aiCategories,
        categoryKnowledgeByPrimary
      );

      let promptText = `Starting point: "${startLocationName}" (GPS: ${gpsString}). Radius: ${distanceLimitNum}km (hard cap ${hardCapKm.toFixed(0)}km). Categories: ${aiCategories.join(', ')}.
${categoryKnowledgeBlock}

${isNearProperty
  ? `Property context: ${fullLocationContext}`
  : `User is NOT at their accommodation. Focus strictly on places near "${startLocationName}". Do not suggest places near their accommodation.`}

${
  isFlexiblePicks
    ? ''
    : `VAILO DATABASE (already pre-filtered within ${distanceLimitNum}km of starting point — use roughly half of timeline stops from here, alternated with your own NAMED AI picks. Never repeat a database business):
${JSON.stringify(filteredDatabase)}`
}`;

      if (aiTimeFrame) {
        promptText += `

Timeframe: ${aiTimeFrame}. Stops must be ordered for a logical route starting and ending at the guest's starting point. We compute exact times and driving/walking legs from GPS — do NOT invent schedules or travel text.

Return JSON with this schema:
{
  "type": "timeline",
  "plan": [
    {
      "time": "",
      "title": "Specific place name",
      "description": "Engaging 2-sentence description.",
      "transportToNext": "",
      "source": "database" | "ai",
      "googlePlaceId": "Place ID if you know it (improves the map link). Empty string otherwise.",
      "photoUrl": "Exact URL from DB or empty string for AI picks",
      "googleMapsUrl": "Exact URL from DB or empty string for AI picks"
    }
  ]
}`;
      } else {
        promptText += buildFlexiblePicksPromptSection(
          aiCategories,
          distanceLimitNum,
          picksDbContext!,
          categoryKnowledgeByPrimary,
          displayMax,
          poolSize
        );
        promptText += `

Return JSON with this schema:
{
  "type": "picks",
  "categories": [
    {
      "categoryName": "Name of Category",
      "items": [
        {
          "title": "Specific business or place name",
          "description": "Two specific sentences — what to expect and one concrete reason to go. Vary the angle; avoid repeating the same framing on every pick.",
          "distanceKm": 12.4,
          "beyondRadius": false,
          "estimatedDistance": "12.4km — or 'Further · 18.0km' when beyondRadius is true",
          "source": "database" | "ai",
          "googlePlaceId": "Place ID if you know it (AI picks only — improves accuracy). Empty otherwise.",
          "photoUrl": "Exact URL from DB or empty string for AI picks",
          "googleMapsUrl": "Exact URL from DB or empty string for AI picks"
        }
      ]
    }
  ]
}
Return up to ${poolSize} AI candidates per category (source: "ai") plus database picks from the pools. After Google verification guests see the best ${displayMax} per category. Official Google Maps titles only. Treat anywhere within ${distanceLimitNum}km as equally valid; extended range uses beyondRadius: true. No duplicates. Order BEST-FIRST (most worth visiting), not by distance — we re-sort by distance for display.`;
      }

      const propertyId = String(property?.id || '').trim();
      if (!propertyId || !typeId) {
        throw new Error('Missing property context for Live like a local plan generation.');
      }

      const result = await generateGuestLiveLikeLocalPlanCallable({
        propertyId,
        typeId,
        systemInstruction,
        prompt: promptText,
      });
      const rawText = String(result.text || '');

      parsedData = parseAiJson(rawText) as AiExpertPlanData | null;
      if (!parsedData) {
        throw new Error('AI did not return a recognizable JSON object.');
      }
      }

      const mapAreaHint = getGeographicAreaHint() || startLocationName || planPreferences.location;
      let basePlan = applyTimelinePropertyBookends(parsedData, isNearProperty);
      basePlan = mergeTrailCategoriesIntoPlan(basePlan, trailCategoryBlocks);

      // Paint from the model's own data — no geocoding on the critical path.
      // Map links fall back to a name search and exact place links + photos
      // stream in from the background pass below, so the guest sees results
      // in seconds instead of waiting on ~24 place lookups.
      let candidatePlan = basePlan;
      let initialPlan = basePlan;
      if (isFlexiblePicks && picksDbContext) {
        candidatePlan = normalizeFlexiblePicksPlan(
          basePlan,
          distanceLimitNum,
          picksDbContext,
          startCoords,
          recentlyShown,
          categoryKnowledgeByPrimary,
          poolSize
        );
        initialPlan = trimFlexiblePicksToDisplayCap(candidatePlan, distanceLimitNum, displayMax);
      } else {
        initialPlan = filterTimelinePlanByDistance(basePlan, distanceLimitNum, startCoords, recentlyShown);
        initialPlan = scheduleTimelineIfNeeded(initialPlan, !!timeFrameStr);
      }

      initialPlan = (stripExcludedCategoriesFromPlan(initialPlan as AiExpertPlanData, excludedLiveLikeLocalPrimaries) as AiExpertPlanData | undefined) ?? (initialPlan as AiExpertPlanData);

      // Render the plan immediately — feels instant. Photos fill in next.
      const planMessageId = `${Date.now()}-plan`;
      const planMessage: Message = {
        id: planMessageId,
        role: 'ai',
        type: 'plan',
        data: initialPlan,
      };
      logWizardMessage(planMessage, 'TIME');
      setMessages((prev) => [...prev, planMessage]);
      setIsThinking(false);

      let lastPaintedPlan: unknown = initialPlan;
      logPlanStage('PAINT_0 — instant AI JSON on screen (unverified)', {
        path: 'wizard',
        planMessageId,
        isFlexiblePicks,
        distanceKm: distanceLimitNum,
        displayMax,
        poolSize,
      }, initialPlan);

      // Record which DB items we just showed so they get rotated out next time.
      markItemsShown(collectDbItemsFromPlan(initialPlan as AiExpertPlanData));

      const photoExtras = {
        guestMaxKm: distanceLimitNum,
        knowledgeByPrimary: categoryKnowledgeByPrimary,
      };

      // Stage 1 — resolve photos + exact maps for ONLY the visible picks first,
      // so images appear in a couple of seconds instead of waiting on the whole
      // candidate pool. We ALSO verify + filter this set here, so the first paint
      // is already final: picks that survive will never be removed by Stage 2
      // (which only re-ranks and back-fills). This stops the "appears then
      // disappears" flicker — guests never see a pick that later vanishes.
      enrichPhotosAndMapLinks(initialPlan, mapAreaHint, startCoords, photoExtras)
        .then((displayEnriched) => {
          logPickEvent('PIPELINE — stage 1 enrich complete', {
            path: 'wizard',
            planMessageId,
            scope: 'initialPlan (visible slice only)',
          });
          let shown = displayEnriched as Record<string, unknown>;
          if (isFlexiblePicks) {
            shown = applyPickVerificationToPlan(
              shown,
              distanceLimitNum,
              startCoords,
              categoryKnowledgeByPrimary
            ) as Record<string, unknown>;
            shown = trimFlexiblePicksToDisplayCap(shown, distanceLimitNum, displayMax);
            persistPlanUnverifiedMentions(shown);
          }
          shown = mergeTrailCategoriesIntoPlan(shown as AiExpertPlanData, trailCategoryBlocks);
          shown = cleanAiPickDisplayTitles(shown as AiExpertPlanData);
          shown =
            stripExcludedCategoriesFromPlan(
              shown as Record<string, unknown>,
              excludedLiveLikeLocalPrimaries
            ) ?? shown;
          lastPaintedPlan = shown;
          logPlanStage(
            'STAGE_1 — enriched + verified (items may disappear here)',
            { path: 'wizard', planMessageId },
            shown,
            initialPlan
          );
          setMessages(prev =>
            prev.map(m => (m.id === planMessageId ? { ...m, data: shown } : m))
          );
        })
        .catch((err) => {
          console.error('Display photo/map enrichment failed:', err);
        })
        // Stage 2 — refine against the full candidate pool: back-fill from spares
        // and re-rank by real distance. Runs after the fast paint above, so it
        // only ever improves what's already on screen.
        .finally(() => {
          logPickEvent('PIPELINE — stage 2 enrich start', {
            path: 'wizard',
            planMessageId,
            scope: 'candidatePlan (full AI pool + DB backfill)',
          });
          enrichPhotosAndMapLinks(candidatePlan, mapAreaHint, startCoords, photoExtras)
            .then((withPhotosAndMaps) => {
              let finalPlan = withPhotosAndMaps as AiExpertPlanData;
              finalPlan = mergeTrailCategoriesIntoPlan(finalPlan, trailCategoryBlocks);
              if (isFlexiblePicks && picksDbContext) {
                finalPlan = normalizeFlexiblePicksPlan(
                  finalPlan,
                  distanceLimitNum,
                  picksDbContext,
                  startCoords,
                  recentlyShown,
                  categoryKnowledgeByPrimary,
                  poolSize
                );
                finalPlan = applyPickVerificationToPlan(
                  finalPlan,
                  distanceLimitNum,
                  startCoords,
                  categoryKnowledgeByPrimary
                );
                finalPlan = trimFlexiblePicksToDisplayCap(finalPlan, distanceLimitNum, displayMax);
                persistPlanUnverifiedMentions(finalPlan as Record<string, unknown>);
              } else {
                finalPlan = filterTimelinePlanByDistance(finalPlan, distanceLimitNum, startCoords, recentlyShown);
                finalPlan = scheduleTimelineIfNeeded(finalPlan, !!timeFrameStr);
              }
              finalPlan = cleanAiPickDisplayTitles(finalPlan);
              finalPlan =
                stripExcludedCategoriesFromPlan(
                  finalPlan as Record<string, unknown>,
                  excludedLiveLikeLocalPrimaries
                ) ?? finalPlan;
              logPlanStage(
                'STAGE_2 — full pool re-normalized (items may appear/replace here)',
                { path: 'wizard', planMessageId },
                finalPlan,
                lastPaintedPlan
              );
              setMessages(prev =>
                prev.map(m => (m.id === planMessageId ? { ...m, data: finalPlan } : m))
              );
            })
            .catch((err) => {
              console.error('Background photo/map enrichment failed:', err);
            });
        });

    } catch (error: unknown) {
      console.error('Critical AI Itinerary Error:', error);
      const aiText = t('aiExpertErrorPlan');
      logWizardMessage({ role: 'ai', type: 'text', text: aiText }, 'TIME');
      setMessages(prev => [...prev, { id: Date.now().toString(), role: 'ai', type: 'text', text: aiText }]);
      setIsThinking(false);
      setChatEnabled(true);
      setInteractionMode('chat');
    } finally {
      setThinkingLabel('aiExpertThinking');
    }
  };

  const executePlan = async (timeFrameStr: string) => {
    engageWizard();
    const friendlySchedule = timeFrameStr
      ? formatTripWindow(startTime, tripDurationHours ?? 6)
      : 'flexible';
    const updatedPrefs = { ...preferences, timeFrame: friendlySchedule };
    setPreferences(updatedPrefs);
    const selectionLabel = timeFrameStr
      ? formatTripWindow(startTime, tripDurationHours ?? 6)
      : t('aiExpertBrowseOwnPace');
    logWizardMessage({ role: 'user', type: 'selection', text: selectionLabel }, 'TIME');
    setMessages((prev) => [
      ...prev,
      { id: Date.now().toString(), role: 'user', type: 'selection', text: selectionLabel },
    ]);

    setStep('DONE');
    if (timeFrameStr) {
      setIsThinking(true);
      setCuratingStepIndex(0);
      setThinkingLabel(CURATING_STEP_KEYS[0]);
    }

    try {
      await runPlanGeneration(timeFrameStr, updatedPrefs);
    } finally {
      setThinkingLabel('aiExpertThinking');
    }
  };

  const handoffStartedRef = useRef(false);
  const [handoffPlanPrefs, setHandoffPlanPrefs] = useState<typeof preferences | null>(null);
  const handoffPlanStartedRef = useRef(false);

  useEffect(() => {
    if (!startHandoff?.categories.length || handoffStartedRef.current) return;
    if (!propertyCoords || categoriesLoading) return;
    handoffStartedRef.current = true;

    void (async () => {
      engageWizard();
      setIsThinking(true);
      setThinkingLabel('aiExpertVerifyingLocation');
      try {
        const nearProperty = startHandoff.nearProperty !== false;
        const coords = startHandoff.locationCoords || propertyCoords;
        const locationLabel = nearProperty
          ? getNearPropertyLabel()
          : startHandoff.locationLabel?.trim() || 'Your location';
        const locationFullName = nearProperty ? '' : locationLabel;
        locationCoordsRef.current = coords;
        locationFullNameRef.current = locationFullName;

        if (nearProperty) {
          await syncSearchAreaForPlace(
            {
              lat: coords.lat,
              lng: coords.lng,
              displayName: locationLabel,
              label: locationLabel,
            },
            locationLabel,
            true
          );
        } else {
          await syncSearchAreaForPlace(
            {
              lat: coords.lat,
              lng: coords.lng,
              displayName: locationLabel,
              label: locationLabel,
            },
            locationLabel,
            false
          );
        }

        const distance =
          startHandoff.distanceKm != null && Number.isFinite(startHandoff.distanceKm)
            ? `${startHandoff.distanceKm}km`
            : '29km';
        const nextPrefs = {
          location: locationLabel,
          locationCoords: coords,
          locationFullName,
          categories: startHandoff.categories,
          distance,
          timeFrame: 'flexible',
        };
        setPreferences(nextPrefs);
        setHandoffPlanPrefs(nextPrefs);
      } catch (error) {
        console.error('Ask Vailo Live like a local handoff failed:', error);
        handoffStartedRef.current = false;
        setIsThinking(false);
        setThinkingLabel('aiExpertThinking');
      }
    })();
  }, [
    startHandoff,
    propertyCoords,
    categoriesLoading,
    engageWizard,
    syncSearchAreaForPlace,
  ]);

  useEffect(() => {
    if (!handoffPlanPrefs || handoffPlanStartedRef.current) return;
    if (categoriesLoading) return;
    handoffPlanStartedRef.current = true;
    setStep('DONE');
    void (async () => {
      try {
        await runPlanGeneration('', handoffPlanPrefs);
      } finally {
        setHandoffPlanPrefs(null);
        setIsThinking(false);
        setThinkingLabel('aiExpertThinking');
      }
    })();
  }, [handoffPlanPrefs, categoriesLoading, mergedGems, mergedFeatures, verifiedDiscoveredPlaces]);

  useLayoutEffect(() => {
    resizeChatTextarea();
  }, [chatInput, resizeChatTextarea]);

  useLayoutEffect(() => {
    resizeChatTextarea();
  }, [resizeChatTextarea]);

  const submitConciergeChat = async () => {
    if (!chatInput.trim() || conciergeSending || isThinking) return;
    if (interactionMode === 'wizard' && !chatEnabled) return;

    const userText = chatInput.trim();
    setChatInput('');
    setInteractionMode('chat');

    const userMessage: ConciergeChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: userText,
    };
    const priorHistory = conciergeMessages;
    setConciergeMessages((prev) => [...prev, userMessage]);
    logConciergeChatMessage('user', userText);
    setConciergeSending(true);
    setConciergeLocationCandidates([]);

    const { country, cityArea } = getLocationContext();
    const peekAnchor = peekConciergeAnchorFromText(userText, cityArea);
    if (peekAnchor) {
      setConciergeAnchorLabel(peekAnchor.label);
    }

    try {
      const { coords: propCoords } = getLocationContext();
      const locationResult = await resolveConciergeLocation({
        userText,
        sessionAnchor: conciergeAnchorRef.current,
        propertyAnchor: getPropertyAnchor(),
        propCoords,
        country,
        cityArea,
        locale,
        validateDayTrip: validateDrivingFromProperty,
      });

      if (locationResult.status === 'choose') {
        conciergePendingMessageRef.current = userText;
        setConciergeLocationCandidates(locationResult.candidates);
        logConciergeChatMessage('model', locationResult.message);
        setConciergeMessages((prev) => [
          ...prev,
          {
            id: `loc-${Date.now()}`,
            role: 'model',
            text: locationResult.message,
          },
        ]);
        return;
      }

      if (locationResult.status === 'declined' || locationResult.status === 'not_found') {
        logConciergeChatMessage('model', locationResult.message);
        setConciergeMessages((prev) => [
          ...prev,
          {
            id: `loc-${Date.now()}`,
            role: 'model',
            text: locationResult.message,
          },
        ]);
        return;
      }

      conciergeAnchorRef.current = locationResult.anchor;
      setConciergeAnchorLabel(locationResult.anchor.label);
      conciergePendingMessageRef.current = null;

      const anchorPlace: GeocodedPlace = {
        lat: locationResult.anchor.coords.lat,
        lng: locationResult.anchor.coords.lng,
        displayName: locationResult.anchor.label,
        label: locationResult.anchor.label,
        placeKind: locationResult.anchor.placeKind,
      };
      await syncSearchAreaForPlace(
        anchorPlace,
        userText,
        locationResult.anchor.isProperty
      );

      const searchAnchor: ConciergeSearchAnchor = {
        ...locationResult.anchor,
        radiusKm: locationResult.radiusKm,
      };
      await executeConciergeChatRequest(userText, priorHistory, searchAnchor);
    } catch (err) {
      console.error('concierge chat error:', err);
      setConciergeMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'model',
          text: t('aiExpertErrorConnect'),
        },
      ]);
    } finally {
      setConciergeSending(false);
    }
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitConciergeChat();
  };

  const handleChatKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey) return;
    e.preventDefault();
    void submitConciergeChat();
  };

  // Used for "View" / "Directions" buttons rendered after the plan returns. We
  // prefer a real geographic hint (e.g. "Chania, Greece") so Google Maps lands
  // on the place card, not a list of results that include the property name.
  const mapAreaHint =
    getGeographicAreaHint() ||
    locationFullNameRef.current ||
    preferences.locationFullName ||
    preferences.location ||
    richLocationName;

  const planAnotherDay = () => {
    setStep('LOCATION');
    setInteractionMode('wizard');
    setChatEnabled(true);
    setChatInput('');
    setConciergeMessages([]);
    setConciergeSending(false);
    setConciergeLocationCandidates([]);
    conciergePendingMessageRef.current = null;
    if (propertyCoords) {
      const anchor: ConciergeAnchor = {
        label: getNearPropertyLabel(),
        coords: propertyCoords,
        isProperty: true,
      };
      conciergeAnchorRef.current = anchor;
      setConciergeAnchorLabel(anchor.label);
    } else {
      conciergeAnchorRef.current = null;
      setConciergeAnchorLabel('');
    }
    setLocationCandidates([]);
    const nearLabel = propertyCoords ? getNearPropertyLabel() : '';
    locationCoordsRef.current = propertyCoords;
    locationFullNameRef.current = '';
    setPreferences({
      location: nearLabel,
      locationCoords: propertyCoords,
      locationFullName: '',
      categories: [],
      distance: '',
      timeFrame: '',
    });
    setWizardCategoryPicks({});
    setCustomLoc('');
    setActiveSearchAreaCtx(null);
    llalContentOverrideRef.current = null;
    setStartTime('09:00');
    setTripDurationHours(6);
    setTimeChoiceMode('choose');
    isFirstScrollRef.current = true;
    setMessages([
      { id: Date.now().toString(), role: 'ai', type: 'text', text: `welcome:${getPropertyDisplayName()}` },
    ]);
  };

  const renderMessage = (msg: Message) => {
    if (msg.role === 'user') {
      if (msg.type === 'selection') return null;
      return (
        <div key={msg.id} className="flex justify-end mb-5 animate-in fade-in duration-300">
          <div className="max-w-[85%] bg-gradient-to-br from-vailo-gold/30 to-vailo-gold/15 text-white px-4 py-3 rounded-2xl rounded-br-md border border-vailo-gold/35 shadow-[0_2px_12px_rgba(197,160,89,0.18)] text-base leading-relaxed whitespace-pre-wrap">
            {msg.text}
          </div>
        </div>
      );
    }

    const isWelcomeMessage =
      msg.type === 'text' && (msg.text?.startsWith('welcome:') || messages[0]?.id === msg.id);

    if (isWelcomeMessage) {
      const propertyNameOnly = property?.propertyName || t('aiExpertYourStay');
      const typeName = getPropertyTypeName();
      const areaName =
        listingAreaCtx?.masterArea || propertyType?.city || property?.city || 'the region';

      return (
        <div key={msg.id} className="mb-6 animate-in fade-in duration-300">
          <div className="rounded-3xl overflow-hidden border border-white/15 bg-white/10 backdrop-blur-sm shadow-[0_12px_40px_rgba(5,31,38,0.2)]">
            <div className="px-5 py-4">
              <p className="guest-eyebrow mb-1.5 text-white/45">
                {t('aiExpertYoureIn')}
              </p>
              <p className="font-luxury text-xl sm:text-2xl leading-snug text-white font-medium">
                {propertyNameOnly}
              </p>
              {typeName && (
                <p className="text-sm font-semibold text-white/55 tracking-[0.08em] uppercase mt-1">
                  {typeName}
                </p>
              )}
              <div className="flex items-center gap-2 my-3">
                <div className="h-px flex-1 bg-gradient-to-r from-vailo-gold/45 to-transparent" />
                <Sparkles size={11} className="text-vailo-gold/70 shrink-0" />
              </div>
              <p className="text-base font-medium text-white leading-relaxed">
                {tf('aiExpertWelcomeCta', { area: areaName })}
              </p>
            </div>
          </div>
        </div>
      );
    }

    if (msg.type === 'plan' && msg.data) {
      const isPicks = msg.data.type === 'picks';

      return (
        <div key={msg.id} data-ai-expert-plan className="mb-8 animate-in fade-in duration-300">
          <div className="bg-white/10 backdrop-blur-sm border border-white/15 rounded-3xl overflow-hidden shadow-[0_12px_40px_rgba(5,31,38,0.25)]">
            <div className="bg-gradient-to-r from-vailo-teal/80 to-vailo-teal-light/90 px-5 py-4 text-white border-b border-white/10">
              <div className="flex items-start gap-3">
                <div className="p-2 bg-white/10 rounded-xl shrink-0">
                  {isPicks ? <Heart size={18} className="text-vailo-gold" /> : <Compass size={18} className="text-vailo-gold" />}
                </div>
                <div>
                  <h3 className="font-semibold text-lg tracking-tight">
                    {isPicks ? t('aiExpertPlanPicksTitle') : t('aiExpertPlanTimelineTitle')}
                  </h3>
                  <p className="text-white/70 text-sm mt-1 leading-relaxed">
                    {isPicks ? t('aiExpertPlanPicksSub') : t('aiExpertPlanTimelineSub')}
                  </p>
                </div>
              </div>
            </div>

            <div className="p-5">
            {((msg.data.trailCategories as AiExpertPlanCategory[] | undefined)?.length as number) > 0 && (
              <div className="space-y-8 pt-1 mb-8">
                {(msg.data.trailCategories as AiExpertPlanCategory[]).map((cat, idx: number) => (
                  <TrailPickCarousel
                    key={`trail-${idx}`}
                    categoryName={cat.categoryName as string}
                    items={(cat.items || []) as TrailPickItem[]}
                    propertyId={property?.id}
                    typeId={typeId}
                    propertyCoords={propertyCoords}
                    viewMapLabel={t('aiExpertView')}
                    goMapLabel={t('aiExpertGo')}
                    emptyMessage={
                      !(cat.items?.length) ? t('aiExpertNoTrailsInRange') : undefined
                    }
                  />
                ))}
              </div>
            )}

            {msg.data.type === 'timeline' && (
              <div className="space-y-6 pt-1">
                {msg.data.plan?.map((item, idx: number) => (
                  <div key={idx} className="relative pl-6 pb-6 border-l-2 border-vailo-gold/30 last:border-0 last:pb-0">
                    <div className="absolute w-3 h-3 bg-vailo-gold rounded-full -left-[7px] top-1 ring-4 ring-vailo-gold/15" />
                    <p className="font-semibold text-vailo-gold text-base mb-2">{item.time}</p>
                    
                    <div className="bg-white/8 border border-white/10 rounded-2xl overflow-hidden">
                      <div className="relative">
                        <PlanImage
                          src={item.photoUrl}
                          alt={item.title}
                          className="w-full h-36 object-cover"
                          fallbackClassName="w-full h-36"
                        />
                        {item.previouslyShown && (
                          <span className="guest-badge absolute top-3 right-3 bg-vailo-teal/90 text-white px-2.5 py-1 shadow-sm border border-white/15 flex items-center gap-1">
                            <Eye size={11} strokeWidth={2.2} /> {t('aiExpertSeenBefore')}
                          </span>
                        )}
                      </div>
                      <div className="p-4">
                        <h4 className="font-semibold text-white text-base flex flex-wrap items-center gap-2 mb-2">
                          {item.title}
                          {(item.isProperty || item.source === 'property') ? (
                            <span className="guest-badge bg-white/12 text-white border border-white/15">
                              {t('aiExpertBadgeYourStay')}
                            </span>
                          ) : item.source === 'database' ? (
                            <span className="guest-badge bg-vailo-gold/20 text-vailo-gold border border-vailo-gold/25">
                              {t('aiExpertBadgeVailoPick')}
                            </span>
                          ) : null}
                        </h4>
                        <ExpandableDescription
                          text={item.description}
                          lines={3}
                          className="mb-4"
                          bodyClassName={AI_EXPERT_DESC_BODY}
                          toggleClassName={AI_EXPERT_DESC_TOGGLE}
                        />

                        {!(item.isProperty || item.source === 'property') && item.estimatedDistance && (
                          <div
                            className={`text-sm font-semibold flex items-center justify-between gap-2 mb-4 ${
                              item.beyondRadius ? 'text-amber-300' : 'text-white/65'
                            }`}
                          >
                            <span className="min-w-0">{item.estimatedDistance}</span>
                            <PickSaveButton
                              variant="results"
                              propertyId={property?.id}
                              typeId={typeId}
                              item={{
                                title: item.title as string,
                                description: item.description,
                                category: 'Timeline',
                                source: item.source,
                                photoUrl: item.photoUrl,
                                googleMapsUrl: item.googleMapsUrl,
                                googlePlaceId: item.googlePlaceId,
                                latitude: item.latitude,
                                longitude: item.longitude,
                                estimatedDistance: item.estimatedDistance,
                                beyondRadius: item.beyondRadius,
                              }}
                            />
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-2 pt-4 border-t border-white/10">
                          {!(item.isProperty || item.source === 'property') && (
                          <PickFeedbackButtons
                            propertyId={property?.id}
                            item={{
                              title: item.title as string,
                              source: item.source,
                              googlePlaceId: item.googlePlaceId,
                              googleMapsUrl: item.googleMapsUrl,
                              latitude: item.latitude,
                              longitude: item.longitude,
                              description: item.description,
                              category: 'Timeline',
                            }}
                          />
                          )}
                          <MapLinkButtons
                            item={item as Parameters<typeof MapLinkButtons>[0]['item']}
                            mapAreaHint={mapAreaHint}
                            viewLabel={t('aiExpertView')}
                            goLabel={t('aiExpertGo')}
                          />
                        </div>
                      </div>
                    </div>

                    {item.transportToNext && (
                      <div className="mt-3 inline-flex items-center text-sm font-medium text-white/70 bg-white/8 px-3 py-2 rounded-lg border border-white/10">
                        <Navigation size={12} className="mr-2 text-vailo-gold" /> {item.transportToNext}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {msg.data.type === 'picks' && (
              <div className="space-y-8 pt-1">
                {msg.data.categories?.map((cat, idx: number) =>
                  cat.isTrails || cat.items?.[0]?.itemType === 'trail' ? (
                    <TrailPickCarousel
                      key={idx}
                      categoryName={cat.categoryName as string}
                      items={(cat.items || []) as TrailPickItem[]}
                      propertyId={property?.id}
                      typeId={typeId}
                      propertyCoords={propertyCoords}
                      viewMapLabel={t('aiExpertView')}
                      goMapLabel={t('aiExpertGo')}
                      emptyMessage={
                        !(cat.items?.length) ? t('aiExpertNoTrailsInRange') : undefined
                      }
                    />
                  ) : (
                    <CategoryPickCarousel
                      key={idx}
                      categoryName={cat.categoryName as string}
                      items={(cat.items || []) as Array<{
                        title: string;
                        description?: string;
                        estimatedDistance?: string;
                        beyondRadius?: boolean;
                        previouslyShown?: boolean;
                        source?: string;
                        photoUrl?: string;
                        googleMapsUrl?: string;
                        googlePlaceId?: string;
                        latitude?: number;
                        longitude?: number;
                        navigateUrl?: string;
                        sourceAreaLabel?: string;
                      }>}
                      unverifiedMentions={cat.unverifiedMentions}
                      mapAreaHint={mapAreaHint}
                      propertyId={property?.id}
                      typeId={typeId}
                      viewMapLabel={t('aiExpertView')}
                      goMapLabel={t('aiExpertGo')}
                      rangeSuffix={
                        preferences.distance
                          ? tf('aiExpertBestWithin', { distance: preferences.distance })
                          : undefined
                      }
                      emptyMessage={
                        !(cat.items?.length)
                          ? tf('aiExpertNoPicksInRange', { category: cat.categoryName as string })
                          : undefined
                      }
                    />
                  )
                )}
              </div>
            )}

            <button
              onClick={planAnotherDay}
              className="w-full mt-6 py-4 min-h-[48px] rounded-2xl text-base transition-all border border-vailo-gold/45 bg-vailo-gold/15 text-white font-semibold hover:bg-vailo-gold/25 hover:border-vailo-gold/65 shadow-[0_2px_12px_rgba(197,160,89,0.2)]"
            >
              {t('aiExpertPlanAnotherDay')}
            </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div key={msg.id} className="mb-5 flex items-end gap-2.5 animate-in fade-in duration-300">
        <div className="h-8 w-8 rounded-full bg-gradient-to-br from-vailo-gold/35 to-vailo-gold/10 border border-vailo-gold/30 flex items-center justify-center shrink-0 shadow-inner p-1">
          <VailoMark alt="" className="w-full h-full object-contain" />
        </div>
        <div className="max-w-[85%] bg-white/[0.16] border border-white/20 text-white px-4 py-3 rounded-2xl rounded-bl-md shadow-sm text-base leading-relaxed whitespace-pre-wrap">
          {msg.text}
        </div>
      </div>
    );
  };

  const wizardStepIndex = step === 'DONE' ? -1 : wizardSteps.findIndex((s) => s.key === step);

  const renderWizardProgress = () => {
    if (wizardStepIndex < 0) return null;
    return (
      <div className="mb-5 px-1">
        <div className="flex items-center justify-between mb-2">
          {wizardSteps.map((s, i) => (
            <div key={s.key} className="flex flex-col items-center flex-1">
              <div
                className={`w-2 h-2 rounded-full transition-colors ${
                  i <= wizardStepIndex ? 'bg-vailo-gold' : 'bg-white/20'
                }`}
              />
              <span
                className={`text-[10px] sm:text-xs mt-1.5 text-center leading-tight ${
                  i === wizardStepIndex ? 'text-white font-semibold' : 'text-white/40'
                }`}
              >
                {s.label}
              </span>
            </div>
          ))}
        </div>
        <div className="h-0.5 bg-white/15 rounded-full overflow-hidden">
          <div
            className="h-full bg-vailo-gold transition-all duration-500 rounded-full"
            style={{ width: `${((wizardStepIndex + 1) / wizardSteps.length) * 100}%` }}
          />
        </div>
      </div>
    );
  };

  const renderThinkingLoader = () => {
    if (!isThinking) return null;

    const isInitialCurating =
      step === 'DONE' && !messages.some((message) => message.type === 'plan');

    if (isInitialCurating) {
      const steps = CURATING_STEP_KEYS.map((key) => ({ key, label: t(key) }));
      return (
        <AiExpertCuratingLoader
          headline={t(thinkingLabel)}
          hint={t('aiExpertCuratingHint')}
          steps={steps}
          activeStepIndex={curatingStepIndex}
        />
      );
    }

    return <AiExpertCuratingLoader headline={t(thinkingLabel)} compact />;
  };

  return (
    <div
      className={`guest-mobile ${guestSubviewPositionClass(isMobileFramePreview)} flex flex-col overflow-hidden bg-gradient-to-b from-vailo-teal to-vailo-teal-hover pb-[calc(4.75rem+env(safe-area-inset-bottom,0px))] ${
        isMobileFramePreview
          ? ''
          : 'md:relative md:h-[800px] md:rounded-3xl md:shadow-[4px_0_48px_-8px_rgba(5,31,38,0.45)] md:border md:border-white/10'
      }`}
    >
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Lora:ital,wght@0,400;0,500;0,600;1,400;1,500&display=swap');
        .font-luxury { font-family: 'Lora', serif; }
        @keyframes ai-expert-shimmer {
          0% { transform: translateX(-120%); }
          100% { transform: translateX(320%); }
        }
        .ai-expert-shimmer-bar {
          animation: ai-expert-shimmer 1.8s ease-in-out infinite;
        }
        .ai-expert-scroll {
          scrollbar-width: thin;
          scrollbar-color: rgba(197, 160, 89, 0.45) rgba(255, 255, 255, 0.08);
        }
        .ai-expert-scroll::-webkit-scrollbar {
          width: 6px;
        }
        .ai-expert-scroll::-webkit-scrollbar-track {
          background: rgba(255, 255, 255, 0.06);
          border-radius: 9999px;
        }
        .ai-expert-scroll::-webkit-scrollbar-thumb {
          background: rgba(197, 160, 89, 0.45);
          border-radius: 9999px;
        }
        .ai-expert-scroll::-webkit-scrollbar-thumb:hover {
          background: rgba(197, 160, 89, 0.65);
        }
      `}</style>

      <div className="relative shrink-0 z-30 border-b border-white/10 isolate">
        <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden>
          <div className="absolute -top-12 -right-8 w-44 h-44 bg-vailo-gold/10 blur-3xl rounded-full" />
          <div className="absolute -bottom-10 -left-10 w-36 h-36 bg-white/5 blur-3xl rounded-full" />
        </div>

        <div className="relative z-10 px-4 py-3.5 flex items-center gap-2.5 sm:gap-3">
          <button
            onClick={onClose}
            className="h-11 w-11 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-white/10 border border-white/15 text-white hover:bg-white/15 transition-all"
            aria-label={t('aiExpertBackAria')}
          >
            <ArrowLeft size={20} />
          </button>

          <div className="flex-1 min-w-0">
            <p className="guest-eyebrow text-[10px] sm:text-xs text-white/45">
              {t('aiExpertConcierge')}
            </p>
            <h2 className="font-luxury text-lg sm:text-xl leading-tight text-white font-medium mt-0.5">
              {t('aiExpertTitle')}
            </h2>
          </div>

          <GuestLanguageMenu
            variant="hero"
            locale={locale}
            onChange={setLocale}
            options={localeOptions}
          />
          <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-vailo-gold/30 to-vailo-gold/10 border border-vailo-gold/25 flex items-center justify-center shrink-0 shadow-inner hidden sm:flex p-1">
            <VailoMark alt="Vailo" className="w-full h-full object-contain" />
          </div>
        </div>
      </div>

      <div
        ref={scrollContainerRef}
        className="relative z-0 flex-1 min-h-0 overflow-y-auto overflow-x-hidden ai-expert-scroll p-4 md:p-6 flex flex-col"
      >
        {messages.map(renderMessage)}

        {interactionMode === 'chat' &&
          conciergeMessages.map((msg) =>
            msg.role === 'user' ? (
              <div key={msg.id} className="flex justify-end mb-5 animate-in fade-in duration-300">
                <div className="max-w-[85%] bg-gradient-to-br from-vailo-gold/30 to-vailo-gold/15 text-white px-4 py-3 rounded-2xl rounded-br-md border border-vailo-gold/35 shadow-[0_2px_12px_rgba(197,160,89,0.18)] text-base leading-relaxed whitespace-pre-wrap">
                  {msg.text}
                </div>
              </div>
            ) : (
              <div key={msg.id} className="mb-6 animate-in fade-in duration-300">
                {msg.text ? (
                  <div className="mb-5 flex items-end gap-2.5">
                    <div className="h-8 w-8 rounded-full bg-gradient-to-br from-vailo-gold/35 to-vailo-gold/10 border border-vailo-gold/30 flex items-center justify-center shrink-0 shadow-inner p-1">
                      <VailoMark alt="" className="w-full h-full object-contain" />
                    </div>
                    <div className="max-w-[85%] bg-white/[0.16] border border-white/20 text-white px-4 py-3 rounded-2xl rounded-bl-md shadow-sm text-base leading-relaxed whitespace-pre-wrap">
                      {msg.text}
                    </div>
                  </div>
                ) : null}

                {msg.curatedPicks && msg.curatedPicks.items.length > 0 && (
                  <div className="mb-4 pl-0 sm:pl-10 space-y-6">
                    {(msg.curatedPicks.groups?.length
                      ? msg.curatedPicks.groups
                      : [{ categoryName: msg.curatedPicks.categoryName, items: msg.curatedPicks.items }]
                    ).map((group) => (
                      <CategoryPickCarousel
                        key={`${msg.id}-${group.categoryName}`}
                        categoryName={group.categoryName}
                        items={group.items}
                        mapAreaHint={mapAreaHint}
                        propertyId={property?.id}
                        typeId={typeId}
                        viewMapLabel={t('aiExpertView')}
                        goMapLabel={t('aiExpertGo')}
                      />
                    ))}
                  </div>
                )}

                {msg.textOnlyAppend ? (
                  <div className="flex items-end gap-2.5">
                    <div className="h-8 w-8 rounded-full bg-gradient-to-br from-vailo-gold/35 to-vailo-gold/10 border border-vailo-gold/30 flex items-center justify-center shrink-0 shadow-inner p-1 invisible sm:visible">
                      <VailoMark alt="" className="w-full h-full object-contain" />
                    </div>
                    <div className="max-w-[85%] sm:max-w-none flex-1 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm text-white/70 leading-relaxed whitespace-pre-wrap">
                      <p className="text-xs font-semibold uppercase tracking-wide text-white/45 mb-2">
                        Also suggested
                      </p>
                      {msg.textOnlyAppend}
                    </div>
                  </div>
                ) : null}
              </div>
            )
          )}

        {interactionMode === 'chat' && conciergeAnchorLabel && (
          <div className="mb-4 flex items-center gap-2 rounded-xl bg-white/8 border border-white/12 px-3.5 py-2.5">
            <MapPin size={14} className="text-vailo-gold shrink-0" />
            <span className="guest-eyebrow text-[10px] text-white/45 shrink-0">
              {t('aiExpertStartingFrom')}
            </span>
            <span className="text-sm text-white/85 font-medium truncate">
              {conciergeAnchorLabel}
            </span>
          </div>
        )}

        {interactionMode === 'chat' && conciergeLocationCandidates.length > 0 && (
          <div className={`${AI_EXPERT_PANEL} mb-4`}>
            <p className="text-sm text-white/60 mb-2">{t('aiExpertWhichLocation')}</p>
            <div className="flex flex-col gap-2.5">
              {conciergeLocationCandidates.map((place) => (
                <button
                  key={`chat-loc-${place.lat}-${place.lng}`}
                  type="button"
                  disabled={conciergeSending}
                  onClick={() => void confirmConciergeLocationChoice(place)}
                  className="group flex items-start gap-3 bg-white/8 border border-white/15 text-white px-4 py-4 min-h-[48px] rounded-xl text-base font-medium text-left hover:border-vailo-gold/40 hover:bg-vailo-gold/10 transition-all disabled:opacity-50"
                >
                  <MapPin size={16} className="text-vailo-gold shrink-0 mt-0.5" />
                  <span>
                    {place.label}
                    {place.distanceFromPropertyKm != null && (
                      <span className="block text-sm font-normal text-white/55 mt-0.5">
                        {tf('aiExpertKmFromProperty', {
                          km: Math.round(place.distanceFromPropertyKm),
                          name: getPropertyDisplayName(),
                        })}
                      </span>
                    )}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {conciergeSending && interactionMode === 'chat' && (
          <div className="mb-5 flex items-end gap-2.5">
            <div className="h-8 w-8 rounded-full bg-gradient-to-br from-vailo-gold/35 to-vailo-gold/10 border border-vailo-gold/30 flex items-center justify-center shrink-0 p-1">
              <VailoMark alt="" className="w-full h-full object-contain" />
            </div>
            <div className="bg-white/[0.16] border border-white/20 text-white/70 px-4 py-3 rounded-2xl rounded-bl-md text-sm flex items-center gap-2">
              <Loader2 size={14} className="animate-spin text-vailo-gold" />
              {t('aiExpertConciergeThinking')}
            </div>
          </div>
        )}

        {!isThinking && interactionMode === 'wizard' && step !== 'DONE' && (
          <div className="animate-in fade-in mt-1 w-full min-w-0 max-w-full">
            {renderWizardProgress()}

            {step !== 'LOCATION' && getStartingPointLabel() && (
              <div className="mb-4 flex items-center gap-2 rounded-xl bg-white/8 border border-white/12 px-3.5 py-2.5">
                <MapPin size={14} className="text-vailo-gold shrink-0" />
                <span className="guest-eyebrow text-[10px] text-white/45 shrink-0">
                  {t('aiExpertStartingFrom')}
                </span>
                <span className="text-sm text-white/85 font-medium truncate">
                  {getStartingPointLabel()}
                </span>
              </div>
            )}

            {step === 'LOCATION' && (
              <div className={AI_EXPERT_PANEL}>
                <p className={AI_EXPERT_PANEL_TITLE}>{t('aiExpertLocationTitle')}</p>
                <p className={AI_EXPERT_PANEL_SUB}>{t('aiExpertLocationSub')}</p>
                {locationCandidates.length > 0 ? (
                  <div className="flex flex-col gap-2.5">
                    <p className="text-sm text-white/60 mb-1">{t('aiExpertWhichLocation')}</p>
                    {locationCandidates.map((place) => (
                      <button
                        key={`${place.lat}-${place.lng}`}
                        onClick={() => confirmLocationChoice(place, place.label)}
                        className="group flex items-start gap-3 bg-white/8 border border-white/15 text-white px-4 py-4 min-h-[48px] rounded-xl text-base font-medium text-left hover:border-vailo-gold/40 hover:bg-vailo-gold/10 transition-all"
                      >
                        <MapPin size={16} className="text-vailo-gold shrink-0 mt-0.5" />
                        <span>
                          {place.label}
                          {place.distanceFromPropertyKm != null && (
                            <span className="block text-sm font-normal text-white/55 mt-0.5">
                              {tf('aiExpertKmFromProperty', {
                                km: Math.round(place.distanceFromPropertyKm),
                                name: getPropertyDisplayName(),
                              })}
                            </span>
                          )}
                        </span>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setLocationCandidates([])}
                      className="text-sm text-white/55 hover:text-white mt-1 text-left transition-colors min-h-[44px]"
                    >
                      {t('aiExpertTryDifferentSpelling')}
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    <button
                      onClick={() => advanceStep('LOCATION', getNearPropertyLabel(), getNearPropertyLabel())}
                      className="group flex items-center gap-3 bg-white/8 border border-white/15 text-white px-4 py-4 min-h-[48px] rounded-xl text-base font-medium text-left hover:border-vailo-gold/40 hover:bg-vailo-gold/10 transition-all"
                    >
                      <MapPin size={16} className="text-vailo-gold shrink-0" />
                      {getPropertyDisplayName()}
                    </button>
                    <div className="relative">
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={customLoc}
                          onChange={(e) => setCustomLoc(e.target.value)}
                          placeholder={t('aiExpertLocationPlaceholder')}
                          className="guest-input flex-1 bg-white/8 border border-white/15 text-white placeholder:text-white/40 focus:border-vailo-gold/50 focus:ring-2 focus:ring-vailo-gold/15 transition-shadow"
                        />
                        <button
                          disabled={!customLoc.trim()}
                          onClick={() => advanceStep('LOCATION', customLoc, customLoc)}
                          className={`px-5 min-h-[48px] rounded-xl text-base ${AI_EXPERT_BTN_PRIMARY}`}
                        >
                          {t('aiExpertSet')}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {step === 'CATEGORIES' && (
              <div className={AI_EXPERT_PANEL}>
                <p className={AI_EXPERT_PANEL_TITLE}>{t('aiExpertCategoriesTitle')}</p>
                <p className={AI_EXPERT_PANEL_SUB}>{t('aiExpertCategoriesSub')}</p>
                <div className="space-y-3 mb-4">
                  {categoriesLoading && parentCategories.length === 0 ? (
                    <p className="text-sm text-white/50 flex items-center gap-2">
                      <Loader2 size={14} className="animate-spin text-vailo-gold" /> {t('aiExpertLoadingCategories')}
                    </p>
                  ) : parentCategories.length > 0 ? (
                    <>
                      {(() => {
                        const parentOnly = parentCategories.filter(
                          (cat) => (subcategoriesByParentPrimary[cat.primary] || []).length === 0
                        );
                        const withSubs = parentCategories.filter(
                          (cat) => (subcategoriesByParentPrimary[cat.primary] || []).length > 0
                        );
                        return (
                          <>
                            {parentOnly.length > 0 && (
                              <div className="flex flex-wrap gap-2">
                                {parentOnly.map((cat) => {
                                  const active = wizardCategoryPicks[cat.primary] === cat.primary;
                                  const blocked = !canSelectWizardGroup(cat.primary) && !active;
                                  return (
                                    <button
                                      key={cat.primary}
                                      type="button"
                                      disabled={blocked}
                                      onClick={() => {
                                        engageWizard();
                                        selectWizardCategoryItem(cat.primary, cat.primary);
                                      }}
                                      className={wizardCategoryPillClass(active, false, blocked)}
                                    >
                                      {cat.label}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                            {withSubs.map((cat) => {
                              const subs = subcategoriesByParentPrimary[cat.primary] || [];
                              const groupPick = wizardCategoryPicks[cat.primary];
                              const groupSelectable = canSelectWizardGroup(cat.primary);

                              return (
                                <div
                                  key={cat.primary}
                                  className="rounded-xl border border-white/10 bg-white/5 p-3"
                                >
                                  <div className="flex flex-wrap gap-2">
                                    {[cat, ...subs].map((item) => {
                                      const isParent = item.primary === cat.primary;
                                      const active = groupPick === item.primary;
                                      const deactivated =
                                        groupPick !== undefined && groupPick !== item.primary;
                                      const blocked = !groupSelectable && !active;
                                      return (
                                        <button
                                          key={item.primary}
                                          type="button"
                                          disabled={blocked}
                                          onClick={() => {
                                            engageWizard();
                                            selectWizardCategoryItem(cat.primary, item.primary);
                                          }}
                                          className={wizardCategoryPillClass(
                                            active,
                                            deactivated,
                                            blocked,
                                            isParent ? 'md' : 'sm'
                                          )}
                                        >
                                          {item.label}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            })}
                          </>
                        );
                      })()}
                    </>
                  ) : (
                    <p className="text-sm text-white/60 leading-relaxed">
                      {areaConfigIssue === 'invalid-master' ? (
                        tf('aiExpertAreaInvalidMaster', { area: invalidMasterAreaRaw })
                      ) : areaConfigIssue === 'missing' ? (
                        t('aiExpertAreaMissing')
                      ) : listingAreaCtx ? (
                        tf('aiExpertAreaNoCategories', {
                          masterArea: listingAreaCtx.masterArea,
                          country: listingAreaCtx.country,
                        })
                      ) : null}
                    </p>
                  )}
                </div>

                {wizardCategoryGroupCount > 0 && (
                  <button
                    type="button"
                    onClick={resetWizardCategories}
                    className={`w-full py-3 min-h-[44px] rounded-xl text-sm mb-3 ${AI_EXPERT_BTN_SECONDARY}`}
                  >
                    {t('aiExpertResetCategories')}
                  </button>
                )}

                <button
                  disabled={wizardCategoryGroupCount === 0}
                  onClick={() =>
                    advanceStep(
                      'CATEGORIES',
                      effectiveWizardCategories,
                      wizardCategoriesDisplayText
                    )
                  }
                  className={`w-full py-4 min-h-[48px] rounded-xl text-base disabled:opacity-40 ${AI_EXPERT_BTN_PRIMARY}`}
                >
                  {tf('aiExpertContinueSelected', { count: wizardCategoryGroupCount })}
                </button>
              </div>
            )}

            {step === 'DISTANCE' && (
              <div className={AI_EXPERT_PANEL}>
                <p className={AI_EXPERT_PANEL_TITLE}>{t('aiExpertDistanceTitle')}</p>
                <p className={AI_EXPERT_PANEL_SUB}>
                  {tf('aiExpertDistanceSub', {
                    location:
                      locationFullNameRef.current ||
                      preferences.locationFullName ||
                      preferences.location,
                  })}
                </p>
                {distanceNearestHint ? (
                  <p className="text-xs text-white/50 mb-3 leading-relaxed">
                    {tf('aiExpertDistanceNearestLine', { hints: distanceNearestHint })}
                  </p>
                ) : null}
                <div className="flex flex-col gap-2.5">
                  {dynamicDistances.length > 0 ? (
                    dynamicDistances.map((dist, i) => (
                      <button
                        key={i}
                        onClick={() => advanceStep('DISTANCE', dist, dist)}
                        className="flex items-center gap-3 bg-white/8 border border-white/15 text-white px-4 py-4 min-h-[48px] rounded-xl text-base font-medium text-left hover:border-vailo-gold/40 hover:bg-vailo-gold/10 transition-all"
                      >
                        <Compass size={16} className="text-vailo-gold shrink-0" />
                        {tf('aiExpertWithinDistance', { distance: dist })}
                      </button>
                    ))
                  ) : (
                    <div className="flex items-center text-sm text-white/60 py-4 px-2">
                      <Loader2 size={16} className="animate-spin mr-2 text-vailo-gold" />
                      {t('aiExpertMappingDistances')}
                    </div>
                  )}
                </div>
              </div>
            )}

            {step === 'TIME' && (
              <div className={AI_EXPERT_PANEL}>
                <p className={AI_EXPERT_PANEL_TITLE}>{t('aiExpertTimeTitle')}</p>

                {timeChoiceMode === 'choose' ? (
                  <div className="flex flex-col gap-2.5 mt-4">
                    <button
                      type="button"
                      onClick={() => executePlan('')}
                      className={`w-full py-4 min-h-[48px] rounded-xl text-base flex items-center justify-center gap-2 ${AI_EXPERT_BTN_PRIMARY}`}
                    >
                      <Heart size={16} className="text-white shrink-0" />
                      {t('aiExpertBrowseFavoritesBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        engageWizard();
                        setTimeChoiceMode('timeline');
                      }}
                      className={`w-full py-4 min-h-[48px] rounded-xl text-base flex items-center justify-center gap-2 ${AI_EXPERT_BTN_SECONDARY}`}
                    >
                      <Clock size={16} className="text-vailo-gold shrink-0" />
                      {t('aiExpertPlanTimelineBtn')}
                    </button>
                  </div>
                ) : (
                  <>
                    <p className={AI_EXPERT_PANEL_SUB}>{t('aiExpertTimeSub')}</p>

                    <p className="guest-eyebrow text-white/45 mb-2">
                      {t('aiExpertStartDay')}
                    </p>
                    <div className="grid grid-cols-3 gap-2 mb-5">
                      {START_TIME_OPTIONS.map((timeOption) => (
                        <button
                          key={timeOption}
                          type="button"
                          onClick={() => {
                            setStartTime(timeOption);
                            if (tripDurationHours == null) setTripDurationHours(6);
                          }}
                          className={`w-full px-2 py-2.5 min-h-[40px] rounded-xl text-sm font-semibold transition-all border ${
                            startTime === timeOption
                              ? AI_EXPERT_BTN_PRIMARY_PILL
                              : 'bg-white/8 text-white/80 border-white/15 hover:border-vailo-gold/40'
                          }`}
                        >
                          {formatTime12(parseTimeToMinutes(timeOption))}
                        </button>
                      ))}
                    </div>

                    {startTime && (
                      <>
                        <p className="guest-eyebrow text-white/45 mb-2">
                          {t('aiExpertHowLongOut')}
                        </p>
                        <div className="grid grid-cols-3 gap-2 mb-4">
                          {getReturnDurationOptions(startTime).map((opt) => (
                            <button
                              key={opt.hours}
                              type="button"
                              onClick={() => setTripDurationHours(opt.hours)}
                              className={`w-full px-2 py-2.5 min-h-[40px] rounded-xl text-sm font-semibold transition-all border ${
                                tripDurationHours === opt.hours
                                  ? AI_EXPERT_BTN_PRIMARY_PILL
                                  : 'bg-white/8 text-white/80 border-white/15 hover:border-vailo-gold/40'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                        {tripDurationHours != null && (
                          <p className="text-sm text-white/75 mb-4 px-3 py-2.5 rounded-xl bg-white/8 border border-white/10 leading-relaxed">
                            {formatTripWindow(startTime, tripDurationHours)}
                          </p>
                        )}
                      </>
                    )}

                    <div className="flex flex-col gap-2.5 pt-4 border-t border-white/10">
                      <button
                        type="button"
                        disabled={!startTime || tripDurationHours == null}
                        onClick={() => executePlan('timeline')}
                        className={`w-full py-4 min-h-[48px] rounded-xl text-base disabled:opacity-40 flex items-center justify-center gap-2 ${AI_EXPERT_BTN_PRIMARY}`}
                      >
                        <Clock size={16} className="text-white shrink-0" />
                        {t('aiExpertPlanTimelineBtn')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setTimeChoiceMode('choose')}
                        className="w-full py-3 min-h-[44px] rounded-xl text-sm font-semibold text-white/70 hover:text-white transition-colors"
                      >
                        {t('aiExpertBackAria')}
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
            
          </div>
        )}

        {renderThinkingLoader()}
        
        <div ref={messagesEndRef} />
      </div>

      {(chatEnabled || interactionMode === 'chat') && (
        <div className="bg-vailo-teal-hover/95 backdrop-blur-sm p-3 md:p-4 shrink-0 border-t border-white/10 z-20 relative">
          <form onSubmit={handleChatSubmit} className="flex gap-2 items-end">
            <textarea
              ref={chatTextareaRef}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onInput={resizeChatTextarea}
              onKeyDown={handleChatKeyDown}
              disabled={conciergeSending || isThinking}
              rows={1}
              placeholder={t('aiExpertChatPlaceholder')}
              aria-label={t('aiExpertChatAria')}
              className="flex-1 text-base leading-normal px-4 py-2.5 rounded-xl outline-none bg-white/10 border border-white/15 text-white placeholder:text-white/40 focus:ring-2 focus:ring-vailo-gold/25 focus:border-vailo-gold/40 transition-[height,box-shadow] disabled:opacity-50 resize-none overflow-y-auto max-h-32"
            />
            <button
              type="submit"
              disabled={!chatInput.trim() || conciergeSending || isThinking}
              className={`min-h-[48px] min-w-[48px] p-3 rounded-xl flex items-center justify-center shrink-0 self-end ${AI_EXPERT_BTN_PRIMARY}`}
              aria-label={t('aiExpertSendAria')}
            >
              <Send size={20} />
            </button>
          </form>
          <p className="text-center text-xs text-white/40 leading-relaxed mt-2.5">
            {t('aiExpertChatDisclaimer')}
          </p>
        </div>
      )}

    </div>
  );
}