import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  AlertTriangle,
  Image as ImageIcon,
  Loader2,
  MessageCircle,
  Send,
  ShieldCheck,
  Sparkles,
  X,
  Bot,
} from 'lucide-react';
import { openExternalUrl, resolveCustomLocation, type GeocodedPlace } from '../../lib/geocoding';
import {
  buildGeocodeQueryVariants,
  extractLocationQuery,
} from '../../lib/conciergeChatLocation';
import { useGuestAnalytics } from '../../context/GuestAnalyticsContext';
import { useGuestLocale } from '../../context/GuestLocaleContext';
import { assistantReplyNeedsEscalation } from '../../lib/guestAssistantEscalation';
import { useGuestAreaData } from '../../lib/guestAreaDataStore';
import { buildAskVailoSystemPrompt } from '../../lib/guestAskVailoPrompt';
import { buildUnifiedAssistantKnowledge } from '../../lib/guestUnifiedAssistantKnowledge';
import {
  askGuestPropertyAssistantCallable,
  escalateAssistantQuestionCallable,
  type GuestPropertyAssistantChatPart,
} from '../../lib/guestPortalCallables';
import { httpsCallableMessage } from '../../lib/callableError';
import { buildGuestWhatsAppLink } from '../../lib/whatsappLink';
import {
  buildApplianceReferenceUserBlock,
  fetchGuestApplianceGuide,
} from '../../lib/guestApplianceGuide';
import {
  hostNotesForDevice,
  isApplianceOperationQuestion,
  matchDeviceForGuestQuestion,
} from '../../lib/houseGuideAssistantContext';
import { readGuestPortalSession } from '../../lib/guestAccess';
import GuestLanguageMenu from './GuestLanguageMenu';
import GuestAskVailoMessage from './GuestAskVailoMessage';
import { guestSubviewPositionClass } from '../../lib/guestPortalLayers';
import { guestUiTFormat } from '../../lib/guestLocaleUi';
import { buildWizardDistanceTiers } from '../../lib/categoryCoverageDistances';
import {
  askVailoDistanceKm,
  categoryLabelsForPrimaries,
  collectAskVailoClosestPlaces,
  collectAskVailoExcursions,
  collectAskVailoLocalPlaces,
  flattenAskVailoCategoryOptions,
  inferAskVailoLocalCategories,
  isAskVailoExcursionQuestion,
  isAskVailoLocalQuestion,
  isAskVailoNearbyLocationQuestion,
  nextAskVailoLocalStep,
  type AskVailoExcursionCard,
  type AskVailoLocalPending,
  type AskVailoLocalPlace,
  type AskVailoLocalSession,
  type AskVailoLocalStep,
} from '../../lib/guestAskVailoLocal';
import {
  listingKeysFromExcursionCards,
  type AskVailoBookHandoff,
  type AskVailoLocalHandoff,
} from '../../lib/guestAskVailoHandoff';

const CONSENT_KEY = 'vailo:ask-vailo-consent:v1';
const MAX_USER_INPUT = 1000;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB
const FAR_FROM_STAY_KM = 50;

type GuestCoords = { lat: number; lng: number };
type PlaceAnchor = { label: string; lat: number; lng: number };

function shortPlaceLabel(label: string, fallback: string): string {
  const clean = (label || fallback).split('·')[0].split(',')[0].replace(/\(town\)|\(village\)|\(city\)/gi, '').trim();
  return clean || fallback;
}

function readBestGuestPosition(): Promise<GuestCoords | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve(null);
      return;
    }
    let best: (GuestCoords & { accuracy: number }) | null = null;
    let settled = false;
    let watchId: number | null = null;
    const finish = (coords: GuestCoords | null) => {
      if (settled) return;
      settled = true;
      if (watchId != null) navigator.geolocation.clearWatch(watchId);
      resolve(coords);
    };
    watchId = navigator.geolocation.watchPosition(
      (position) => {
        const next = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : 10_000,
        };
        if (!best || next.accuracy < best.accuracy) best = next;
        if (next.accuracy <= 100) finish({ lat: next.lat, lng: next.lng });
      },
      () => {
        if (best) finish({ lat: best.lat, lng: best.lng });
        else finish(null);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
    window.setTimeout(() => {
      finish(best ? { lat: best.lat, lng: best.lng } : null);
    }, 8000);
  });
}

type EscalationState = {
  status: 'pending' | 'done' | 'error';
  hostEmailSent?: boolean;
  deduped?: boolean;
};

type ChatMessage = {
  id: string;
  role: 'user' | 'model';
  text: string;
  imageDataUrl?: string;
  /** Guest question that triggered this reply (for escalation + WhatsApp). */
  guestQuestion?: string;
  /** Show report / WhatsApp actions when the model could not answer from the guide. */
  showEscalation?: boolean;
  escalation?: EscalationState;
  places?: AskVailoLocalPlace[];
  excursions?: AskVailoExcursionCard[];
  bookHandoff?: AskVailoBookHandoff;
  localHandoff?: AskVailoLocalHandoff;
  localAsk?: 'category' | 'distance' | 'location' | 'place';
  placeChoices?: GeocodedPlace[];
};

type GuestListingDoc = {
  propertyName?: string;
  propertyTypeName?: string;
  country?: string;
  city?: string;
  area?: string;
  latitude?: unknown;
  longitude?: unknown;
  whatsapp?: string;
};

type Props = {
  propertyId: string | null;
  typeId: string | null;
  property: GuestListingDoc | null;
  propertyType: GuestListingDoc | null;
  guide: Record<string, unknown> | null;
  onClose: () => void;
  onOpenPrivacy: () => void;
  onOpenTerms: () => void;
  onOpenReport: () => void;
  onOpenBookArrange?: (handoff?: AskVailoBookHandoff) => void;
  onOpenLiveLikeLocal?: (handoff?: AskVailoLocalHandoff) => void;
  mapAreaHint?: string;
  isMobileFramePreview?: boolean;
};
function EscalationHelp({
  guestQuestion,
  propertyName,
  propertyTypeName,
  whatsappRaw,
  escalation,
  onOpenReport,
}: {
  guestQuestion?: string;
  propertyName: string;
  propertyTypeName: string;
  whatsappRaw?: string;
  escalation?: EscalationState;
  onOpenReport: () => void;
}) {
  const whatsappHref = buildGuestWhatsAppLink(
    whatsappRaw,
    propertyName,
    propertyTypeName,
    guestQuestion
  );

  const hostNotified =
    escalation?.status === 'done' && escalation.hostEmailSent && !escalation.deduped;
  const savedForHost = escalation?.status === 'done';

  return (
    <div className="mt-3 pt-3 border-t border-[#0B4F5C]/10">
      {escalation?.status === 'pending' ? (
        <div className="flex items-center gap-2 text-sm text-gray-500 mb-3">
          <Loader2 size={14} className="animate-spin text-[#0B4F5C] shrink-0" />
          Notifying your host…
        </div>
      ) : hostNotified ? (
        <div className="mb-3 rounded-xl border border-emerald-100 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800 leading-relaxed">
          We&apos;ve emailed your host about this question. For a faster reply, you can also
          message them on WhatsApp below.
        </div>
      ) : savedForHost ? (
        <div className="mb-3 rounded-xl border border-[#0B4F5C]/10 bg-[#0B4F5C]/5 px-3 py-2.5 text-sm text-gray-700 leading-relaxed">
          We&apos;ve saved this for your host. If you need help right away, use WhatsApp below or
          report the issue with more detail.
        </div>
      ) : (
        <p className="text-sm text-gray-600 leading-relaxed mb-3">
          I couldn&apos;t confirm that stay detail from the house information. Your host can help —
          use WhatsApp for the quickest reply, or report the issue so they can follow up.
        </p>
      )}

      <div className="flex flex-col gap-2">
        {whatsappHref ? (
          <button
            type="button"
            onClick={() => openExternalUrl(whatsappHref)}
            className="guest-btn-action w-full flex items-center justify-center gap-2 py-3.5 rounded-xl bg-[#25D366] text-white hover:bg-[#20bd5a] transition-colors shadow-sm"
          >
            <MessageCircle size={16} />
            WhatsApp host
          </button>
        ) : null}
        <button
          type="button"
          onClick={onOpenReport}
          className="guest-btn-action w-full flex items-center justify-center gap-2 py-3.5 rounded-xl border border-[#0B4F5C]/15 bg-white text-[#0B4F5C] hover:bg-[#0B4F5C]/5 transition-colors"
        >
          <AlertTriangle size={14} />
          Report issue with details
        </button>
      </div>
    </div>
  );
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function stripDataUrlPrefix(dataUrl: string): { mimeType: string; data: string } | null {
  const match = dataUrl.match(/^data:(.+?);base64,(.+)$/);
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

export default function GuestAskVailo({
  propertyId,
  typeId,
  property,
  propertyType,
  guide,
  onClose,
  onOpenPrivacy,
  onOpenTerms,
  onOpenReport,
  onOpenBookArrange,
  onOpenLiveLikeLocal,
  mapAreaHint = '',
  isMobileFramePreview = false,
}: Props) {
  const { locale, setLocale, t, localeOptions, contentPrimaryLocale, contentReviewedLocales } =
    useGuestLocale();
  const {
    mergedGems,
    mergedFeatures,
    guestEligibleTrails,
    verifiedDiscoveredPlaces,
    excursionListings,
    categoryKnowledgeByPrimary,
    listingAreaCtx,
    categoriesLoading,
    excursionsLoading,
    parentCategories,
    subcategoriesByParentPrimary,
    categoryCatalogDocs,
  } = useGuestAreaData();
  const escalatingRef = useRef<Set<string>>(new Set());

  const suggestedPrompts = useMemo(
    () => [
      t('assistantSuggestedWifi'),
      t('assistantSuggestedCheckout'),
      t('assistantSuggestedRestaurant'),
      t('assistantSuggestedExcursion'),
      t('assistantSuggestedToday'),
    ],
    [t]
  );

  const [hasConsented, setHasConsented] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem(CONSENT_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [pendingImage, setPendingImage] = useState<{ dataUrl: string; name: string } | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localSession, setLocalSession] = useState<AskVailoLocalSession>({
    categories: [],
    distanceKm: null,
  });
  const [localPending, setLocalPending] = useState<AskVailoLocalPending | null>(null);
  const [guestCoords, setGuestCoords] = useState<GuestCoords | null>(null);
  const guestCoordsRef = useRef<GuestCoords | null>(null);
  const [placeAnchor, setPlaceAnchor] = useState<PlaceAnchor | null>(null);
  const placeAnchorRef = useRef<PlaceAnchor | null>(null);
  const pendingPlaceQuestionRef = useRef<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { track } = useGuestAnalytics();

  const categoryOptions = useMemo(
    () => flattenAskVailoCategoryOptions(parentCategories, subcategoriesByParentPrimary),
    [parentCategories, subcategoriesByParentPrimary]
  );

  const startCoords = useMemo(() => {
    const lat = parseFloat(String(propertyType?.latitude ?? property?.latitude ?? ''));
    const lng = parseFloat(String(propertyType?.longitude ?? property?.longitude ?? ''));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return { lat, lng };
  }, [property, propertyType]);

  const distanceOptions = useMemo(() => {
    const categories = localPending?.categories.length
      ? localPending.categories
      : localSession.categories;
    const origin = placeAnchor
      ? { lat: placeAnchor.lat, lng: placeAnchor.lng }
      : localPending?.useGuestLocation && guestCoords
        ? guestCoords
        : startCoords;
    return buildWizardDistanceTiers(categories, origin, {
      gems: mergedGems,
      features: mergedFeatures,
      discoveredPlaces: verifiedDiscoveredPlaces,
      trails: guestEligibleTrails,
      catalogDocs: categoryCatalogDocs,
      knowledgeByPrimary: categoryKnowledgeByPrimary,
      primaryLocale: contentPrimaryLocale,
      guestLocale: locale,
    }).options;
  }, [
    localPending,
    localSession.categories,
    startCoords,
    guestCoords,
    placeAnchor,
    mergedGems,
    mergedFeatures,
    verifiedDiscoveredPlaces,
    guestEligibleTrails,
    categoryCatalogDocs,
    categoryKnowledgeByPrimary,
    contentPrimaryLocale,
    locale,
  ]);

  const propertyName = property?.propertyName || 'your property';
  const propertyTypeName = propertyType?.propertyTypeName || 'your unit';
  const latestLocalAskId = [...messages]
    .reverse()
    .find((msg) => msg.localAsk && msg.localAsk === localPending?.awaiting)?.id;

  const welcomeText = useMemo(
    () =>
      `${t('welcomeTo')} ${propertyName} — ${propertyTypeName}! ${t('askVailoWelcomeBody')}`,
    [propertyName, propertyTypeName, t]
  );

  const knowledge = useMemo(
    () =>
      buildUnifiedAssistantKnowledge({
        locale,
        primaryLocale: contentPrimaryLocale,
        reviewedLocales: contentReviewedLocales,
        gems: mergedGems,
        features: mergedFeatures,
        trails: guestEligibleTrails,
        discoveredPlaces: verifiedDiscoveredPlaces,
        excursions: excursionListings,
        categoryKnowledgeByPrimary,
        catalogsLoading: categoriesLoading || excursionsLoading,
      }),
    [
      locale,
      contentPrimaryLocale,
      contentReviewedLocales,
      mergedGems,
      mergedFeatures,
      guestEligibleTrails,
      verifiedDiscoveredPlaces,
      excursionListings,
      categoryKnowledgeByPrimary,
      categoriesLoading,
      excursionsLoading,
    ]
  );

  const systemPrompt = useMemo(
    () =>
      buildAskVailoSystemPrompt(
        property as Record<string, unknown> | null,
        propertyType as Record<string, unknown> | null,
        guide as Record<string, unknown> | null,
        locale,
        {
          knowledge,
          areaLabel:
            listingAreaCtx?.masterArea ||
            propertyType?.city ||
            propertyType?.area ||
            undefined,
        }
      ),
    [property, propertyType, guide, locale, knowledge, listingAreaCtx]
  );

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages.length, isSending]);

  const acceptConsent = () => {
    try {
      localStorage.setItem(CONSENT_KEY, 'true');
    } catch {
      // Ignore storage write errors (e.g. private mode) and proceed for this session
    }
    setHasConsented(true);
  };

  const handleAttachClick = () => {
    fileInputRef.current?.click();
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setError('Please pick an image file.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError('Images must be under 4 MB.');
      return;
    }

    try {
      const dataUrl = await readFileAsDataUrl(file);
      setPendingImage({ dataUrl, name: file.name });
      setError(null);
    } catch (err) {
      console.error('image read failed:', err);
      setError('Could not read that image. Please try another.');
    }
  };

  const buildHistoryContents = (history: ChatMessage[]) =>
    history.map((msg) => ({
      role: (msg.role === 'model' ? 'model' : 'user') as 'user' | 'model',
      parts: [{ text: msg.text || '' }] as GuestPropertyAssistantChatPart[],
    }));

  const triggerEscalation = async (
    messageId: string,
    guestQuestion: string,
    aiResponse: string
  ) => {
    if (escalatingRef.current.has(messageId)) return;
    escalatingRef.current.add(messageId);

    if (!propertyId || !typeId) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId ? { ...m, escalation: { status: 'error' as const } } : m
        )
      );
      return;
    }

    const session = readGuestPortalSession();
    if (
      !session?.sessionId ||
      session.propertyId !== propertyId ||
      session.typeId !== typeId
    ) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? { ...m, escalation: { status: 'done' as const, hostEmailSent: false } }
            : m
        )
      );
      return;
    }

    try {
      const result = await escalateAssistantQuestionCallable({
        propertyId,
        typeId,
        sessionId: session.sessionId,
        guestQuestion,
        aiResponse,
      });
      track('assistant_escalation', {
        hostEmailSent: result.hostEmailSent,
        deduped: Boolean(result.deduped),
      });
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? {
                ...m,
                escalation: {
                  status: 'done' as const,
                  hostEmailSent: result.hostEmailSent,
                  deduped: result.deduped,
                },
              }
            : m
        )
      );
    } catch (err) {
      console.error('assistant escalation failed:', err);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId ? { ...m, escalation: { status: 'error' as const } } : m
        )
      );
    }
  };

  const appendModelMessage = (message: Omit<ChatMessage, 'id' | 'role'>) => {
    setMessages((prev) => [
      ...prev,
      {
        id: `m-${Date.now()}`,
        role: 'model',
        ...message,
      },
    ]);
  };

  const localCatalog = {
    locale,
    primaryLocale: contentPrimaryLocale,
    reviewedLocales: contentReviewedLocales,
    gems: mergedGems,
    features: mergedFeatures,
    discoveredPlaces: verifiedDiscoveredPlaces,
    trails: guestEligibleTrails,
    catalogDocs: categoryCatalogDocs,
    subcategoriesByParentPrimary,
    startCoords,
  };

  const buildLocalHandoff = (
    categories: string[],
    distanceKm: number | null,
    usingGuestLocation: boolean
  ): AskVailoLocalHandoff | undefined => {
    if (!categories.length) return undefined;
    const namedPlace = placeAnchorRef.current;
    const guestOrigin = guestCoordsRef.current || guestCoords;
    if (namedPlace) {
      return {
        categories,
        distanceKm,
        locationLabel: namedPlace.label,
        locationCoords: { lat: namedPlace.lat, lng: namedPlace.lng },
        nearProperty: false,
      };
    }
    if (usingGuestLocation && guestOrigin) {
      return {
        categories,
        distanceKm,
        locationLabel: 'Your location',
        locationCoords: guestOrigin,
        nearProperty: false,
      };
    }
    return {
      categories,
      distanceKm,
      locationCoords: startCoords,
      nearProperty: true,
    };
  };

  const buildBookHandoff = (
    excursions: AskVailoExcursionCard[],
    openListingKey?: string
  ): AskVailoBookHandoff | undefined => {
    const listingKeys = listingKeysFromExcursionCards(excursions);
    if (!listingKeys.length) return undefined;
    return openListingKey ? { listingKeys, openListingKey } : { listingKeys };
  };

  const handoffFromQuestion = (question: string) => {
    const excursions = collectAskVailoExcursions(excursionListings, question);
    const bookHandoff = isAskVailoExcursionQuestion(question)
      ? buildBookHandoff(excursions)
      : undefined;
    const inferredCategories = inferAskVailoLocalCategories(
      question,
      categoryOptions,
      parentCategories.map((cat) => cat.primary)
    );
    const categories = inferredCategories.length
      ? inferredCategories
      : localSession.categories;
    const localHandoff =
      categories.length && (isAskVailoLocalQuestion(question, categoryOptions) || localSession.categories.length)
        ? buildLocalHandoff(
            categories,
            localSession.distanceKm,
            Boolean(
              localPending?.useGuestLocation || isAskVailoNearbyLocationQuestion(question)
            )
          )
        : undefined;
    return { bookHandoff, localHandoff };
  };

  const applyLocalStep = (
    step: AskVailoLocalStep,
    originOverride?: { lat: number; lng: number } | null
  ): 'handled' | 'llm-fallback' => {
    if (step.type === 'not-local') return 'llm-fallback';

    if (step.type === 'ask-category') {
      setLocalPending({
        originalQuestion: step.originalQuestion,
        categories: step.categories,
        distanceKm: step.distanceKm,
        awaiting: 'category',
        useGuestLocation: step.useGuestLocation,
        locationResolved: Boolean(localPending?.locationResolved),
      });
      appendModelMessage({
        text: t('askVailoAskCategory'),
        localAsk: 'category',
      });
      return 'handled';
    }

    if (step.type === 'ask-location') {
      setLocalPending({
        originalQuestion: step.originalQuestion,
        categories: step.categories,
        distanceKm: step.distanceKm,
        awaiting: 'location',
        useGuestLocation: true,
        locationResolved: false,
      });
      appendModelMessage({
        text: t('askVailoAskLocation'),
        localAsk: 'location',
      });
      return 'handled';
    }

    if (step.type === 'ask-distance') {
      setLocalPending({
        originalQuestion: step.originalQuestion,
        categories: step.categories,
        distanceKm: null,
        awaiting: 'distance',
        useGuestLocation: step.useGuestLocation,
        locationResolved: Boolean(
          localPending?.locationResolved ||
            localPending?.awaiting === 'location' ||
            guestCoords
        ),
      });
      appendModelMessage({
        text: t('askVailoAskDistance'),
        localAsk: 'distance',
      });
      return 'handled';
    }

    const namedPlace = placeAnchorRef.current;
    const guestOrigin = originOverride || guestCoordsRef.current || guestCoords;
    const usingNamedPlace = Boolean(namedPlace);
    const usingGuestLocation = Boolean(!usingNamedPlace && step.useGuestLocation && guestOrigin);
    const origin = usingNamedPlace
      ? { lat: namedPlace!.lat, lng: namedPlace!.lng }
      : usingGuestLocation
        ? guestOrigin
        : startCoords;
    const categoryLabel = categoryLabelsForPrimaries(step.categories, categoryOptions);
    const catalogForOrigin = {
      ...localCatalog,
      startCoords: origin,
      requirePlaceCoords: usingGuestLocation || usingNamedPlace,
    };
    const labelPlaces = (places: AskVailoLocalPlace[]) =>
      places.map((place) => ({
        ...place,
        category: categoryLabelsForPrimaries([place.category], categoryOptions) || place.category,
      }));
    let places = labelPlaces(
      collectAskVailoLocalPlaces(step.categories, step.distanceKm, catalogForOrigin)
    );
    let introKey:
      | 'askVailoLocalIntro'
      | 'askVailoLocalIntroNearYou'
      | 'askVailoLocalIntroNearPlace'
      | 'askVailoLocalClosestNearYou'
      | 'askVailoLocalClosestNearPlace' = usingNamedPlace
      ? 'askVailoLocalIntroNearPlace'
      : usingGuestLocation
        ? 'askVailoLocalIntroNearYou'
        : 'askVailoLocalIntro';
    if (!places.length && (usingGuestLocation || usingNamedPlace)) {
      places = labelPlaces(collectAskVailoClosestPlaces(step.categories, catalogForOrigin));
      introKey = usingNamedPlace ? 'askVailoLocalClosestNearPlace' : 'askVailoLocalClosestNearYou';
    }
    setLocalSession({ categories: step.categories, distanceKm: step.distanceKm });
    setLocalPending(null);

    const localHandoff = buildLocalHandoff(
      step.categories,
      step.distanceKm,
      usingGuestLocation
    );

    if (!places.length) {
      appendModelMessage({
        text: guestUiTFormat(locale, 'askVailoLocalEmpty', {
          category: categoryLabel || 'local',
          km: step.distanceKm,
        }),
        localHandoff,
      });
      return 'handled';
    }

    const farFromStay =
      usingGuestLocation &&
      origin &&
      startCoords &&
      askVailoDistanceKm(origin, startCoords) > FAR_FROM_STAY_KM;
    appendModelMessage({
      text: [
        guestUiTFormat(locale, introKey, {
          category: categoryLabel,
          km: step.distanceKm,
          place: namedPlace?.label || '',
        }),
        farFromStay ? t('askVailoLocationFarFromStay') : '',
      ]
        .filter(Boolean)
        .join(' '),
      places,
      localHandoff,
    });
    return 'handled';
  };

  const rememberGuestCoords = (coords: GuestCoords | null) => {
    guestCoordsRef.current = coords;
    setGuestCoords(coords);
  };

  const rememberPlaceAnchor = (anchor: PlaceAnchor | null) => {
    placeAnchorRef.current = anchor;
    setPlaceAnchor(anchor);
  };

  const resolveNamedPlace = async (query: string) => {
    const country = String(
      propertyType?.country || property?.country || listingAreaCtx?.country || ''
    ).trim();
    const cityArea = String(
      listingAreaCtx?.masterArea || propertyType?.city || propertyType?.area || property?.city || ''
    ).trim();
    const queries = [
      query,
      country ? `${query}, ${country}` : '',
      ...buildGeocodeQueryVariants(query, cityArea, country),
    ].filter((value, index, list) => value && list.indexOf(value) === index);
    let lastNotFound: Awaited<ReturnType<typeof resolveCustomLocation>> | null = null;
    for (const candidate of queries.slice(0, 4)) {
      const resolved = await resolveCustomLocation(
        candidate,
        { propCoords: startCoords, country, cityArea },
        locale
      );
      if (resolved.type === 'single' || resolved.type === 'choose') return resolved;
      lastNotFound = resolved;
    }
    return lastNotFound;
  };

  const continueLocalQuestion = (text: string) => {
    const step = nextAskVailoLocalStep({
      text,
      pending: localPending,
      session: localSession,
      categoryOptions,
      parentPrimaries: parentCategories.map((cat) => cat.primary),
      hasGuestLocation: Boolean(guestCoordsRef.current || guestCoords),
      locationResolved: Boolean(
        localPending?.locationResolved ||
          guestCoordsRef.current ||
          guestCoords ||
          placeAnchorRef.current
      ),
    });
    if (step.type !== 'not-local') {
      applyLocalStep(step);
      return true;
    }
    return false;
  };

  const continueLocalAfterLocation = (
    coords: { lat: number; lng: number } | null,
    pending: AskVailoLocalPending
  ) => {
    if (coords) rememberGuestCoords(coords);
    else rememberGuestCoords(null);
    const step = nextAskVailoLocalStep({
      text: pending.originalQuestion,
      pending: { ...pending, awaiting: 'location' },
      session: localSession,
      categoryOptions,
      parentPrimaries: parentCategories.map((cat) => cat.primary),
      hasGuestLocation: Boolean(coords),
      locationResolved: true,
    });
    if (step.type === 'not-local') return;
    const result = applyLocalStep(step, coords);
    if (result === 'llm-fallback') {
      appendModelMessage({
        text: guestUiTFormat(locale, 'askVailoLocalEmpty', {
          category: categoryLabelsForPrimaries(pending.categories, categoryOptions) || 'local',
          km: pending.distanceKm ?? '',
        }),
      });
    }
  };

  const enableGuestLocation = () => {
    const pending = localPending;
    if (!pending || pending.awaiting !== 'location' || isSending) return;
    setIsSending(true);
    void readBestGuestPosition().then((coords) => {
      setIsSending(false);
      if (!coords) {
        appendModelMessage({ text: t('askVailoLocationDenied') });
        continueLocalAfterLocation(null, pending);
        return;
      }
      continueLocalAfterLocation(coords, pending);
    });
  };

  const useVillaLocation = () => {
    const pending = localPending;
    if (!pending || pending.awaiting !== 'location' || isSending) return;
    continueLocalAfterLocation(null, pending);
  };

  const sendMessage = async (overrideText?: string) => {
    const trimmed = (typeof overrideText === 'string' ? overrideText : input).trim();
    if (!trimmed && !pendingImage) return;
    if (isSending) return;

    setError(null);

    const userMessage: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
      imageDataUrl: pendingImage?.dataUrl,
    };

    const nextMessages = [...messages, userMessage];
    setMessages(nextMessages);
    track('assistant_user_message', {
      text: trimmed || '(image)',
    });
    setInput('');
    const pendingImageSnapshot = pendingImage;
    setPendingImage(null);

    if (!pendingImageSnapshot && trimmed) {
      const localish =
        Boolean(localPending) || isAskVailoLocalQuestion(trimmed, categoryOptions);
      const placeQuery = localish ? extractLocationQuery(trimmed) : null;
      if (placeQuery) {
        setIsSending(true);
        try {
          const resolved = await resolveNamedPlace(placeQuery);
          if (!resolved || resolved.type === 'not_found') {
            rememberPlaceAnchor(null);
            appendModelMessage({
              text:
                resolved?.message ||
                guestUiTFormat(locale, 'askVailoPlaceNotFound', { place: placeQuery }),
            });
            return;
          }
          if (resolved.type === 'choose') {
            pendingPlaceQuestionRef.current = trimmed;
            appendModelMessage({
              text: resolved.message,
              localAsk: 'place',
              placeChoices: resolved.candidates,
            });
            return;
          }
          rememberPlaceAnchor({
            label: shortPlaceLabel(resolved.place.label, placeQuery),
            lat: resolved.place.lat,
            lng: resolved.place.lng,
          });
        } catch (err) {
          console.error('place lookup failed:', err);
          rememberPlaceAnchor(null);
          appendModelMessage({
            text: guestUiTFormat(locale, 'askVailoPlaceNotFound', { place: placeQuery }),
          });
          return;
        } finally {
          setIsSending(false);
        }
      } else if (isAskVailoNearbyLocationQuestion(trimmed)) {
        rememberPlaceAnchor(null);
      }
      if (continueLocalQuestion(trimmed)) return;
      if (isAskVailoExcursionQuestion(trimmed)) {
        const excursions = collectAskVailoExcursions(excursionListings, trimmed);
        if (excursions.length) {
          appendModelMessage({
            text: t('askVailoExcursionIntro'),
            excursions,
            bookHandoff: buildBookHandoff(excursions),
          });
          return;
        }
      }
      setLocalPending(null);
    }

    setIsSending(true);

    try {
      if (!propertyId || !typeId) {
        throw new Error('Missing property context for assistant.');
      }

      const parts: GuestPropertyAssistantChatPart[] = [];
      if (pendingImageSnapshot?.dataUrl) {
        const inline = stripDataUrlPrefix(pendingImageSnapshot.dataUrl);
        if (inline) {
          parts.push({ inlineData: { mimeType: inline.mimeType, data: inline.data } });
        }
      }
      let userText =
        trimmed || 'Please review this image and help me with my property.';

      if (trimmed) {
        const guideRecord =
          guide && typeof guide === 'object'
            ? (guide as Record<string, unknown>)
            : null;
        const device =
          guideRecord && isApplianceOperationQuestion(trimmed)
            ? matchDeviceForGuestQuestion(trimmed, guideRecord)
            : null;

        if (device && (device.brand || device.model)) {
          const session = readGuestPortalSession();
          if (
            session?.sessionId &&
            session.propertyId === propertyId &&
            session.typeId === typeId
          ) {
            const lookup = await fetchGuestApplianceGuide({
              propertyId,
              typeId,
              sessionId: session.sessionId,
              question: trimmed,
              locale,
              brand: device.brand,
              model: device.model,
              device: device.device,
              room: device.room,
              hostNotes: hostNotesForDevice(guideRecord, device),
            });
            if (lookup?.guideText) {
              userText = buildApplianceReferenceUserBlock(
                trimmed,
                device,
                lookup.guideText
              );
            }
          }
        }
      }

      parts.push({ text: userText });

      const result = await askGuestPropertyAssistantCallable({
        propertyId,
        typeId,
        systemInstruction: systemPrompt,
        contents: [...buildHistoryContents(messages), { role: 'user', parts }],
      });
      const responseText = (result.text || '').trim();
      const showEscalation = assistantReplyNeedsEscalation(responseText);

      const replyText =
        responseText ||
        "I don't have that detail on file yet. I can still help with general guidance, or your host can confirm the stay-specific facts.";
      track('assistant_reply', { text: replyText });

      const modelMessageId = `m-${Date.now()}`;
      const needsEscalation = showEscalation || !responseText;
      const guestQuestionForEscalation =
        trimmed ||
        (pendingImageSnapshot ? 'Guest sent a photo and needs help with their stay.' : '');
      const questionHandoff = trimmed
        ? handoffFromQuestion(trimmed)
        : { bookHandoff: undefined, localHandoff: undefined };

      setMessages((prev) => [
        ...prev,
        {
          id: modelMessageId,
          role: 'model',
          text: replyText,
          guestQuestion: guestQuestionForEscalation || undefined,
          showEscalation: needsEscalation,
          bookHandoff: questionHandoff.bookHandoff,
          localHandoff: questionHandoff.localHandoff,
          escalation:
            needsEscalation && guestQuestionForEscalation
              ? { status: 'pending' as const }
              : undefined,
        },
      ]);

      if (needsEscalation && guestQuestionForEscalation) {
        void triggerEscalation(modelMessageId, guestQuestionForEscalation, replyText);
      }
    } catch (err) {
      console.error('assistant error:', err);
      setError(
        httpsCallableMessage(err, 'Something went wrong. Please try again in a moment.')
      );
      setMessages((prev) => prev.slice(0, -1));
      setInput(trimmed);
      setPendingImage(pendingImageSnapshot);
    } finally {
      setIsSending(false);
    }
  };

  const handleSuggestionClick = (text: string) => {
    if (isSending) return;
    setInput(text);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
    }
  };

  return (
    <div
      className={`guest-mobile ${guestSubviewPositionClass(isMobileFramePreview)} flex flex-col bg-gradient-to-b from-[#f4f7f6] to-[#eef2f1] pb-[calc(4.75rem+env(safe-area-inset-bottom,0px))] ${
        isMobileFramePreview
          ? ''
          : 'md:relative md:h-[800px] md:rounded-3xl md:overflow-hidden md:shadow-2xl md:border md:border-[#0B4F5C]/5'
      }`}
    >
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Lora:ital,wght@0,400;0,500;0,600;1,400;1,500&display=swap');
        .font-luxury { font-family: 'Lora', serif; }
      `}</style>

      <header className="relative shrink-0 overflow-hidden border-b border-[#0B4F5C]/8">
        <div className="absolute inset-0 bg-gradient-to-br from-[#EAF2F2] via-white to-[#FDF9F3]" />
        <div className="absolute -top-12 -right-8 w-44 h-44 bg-[#C5A059]/14 blur-3xl rounded-full pointer-events-none" />
        <div className="absolute -bottom-10 -left-10 w-36 h-36 bg-[#0B4F5C]/10 blur-3xl rounded-full pointer-events-none" />

        <div className="relative px-4 py-3 flex items-center gap-2.5">
          <button
            onClick={onClose}
            className="h-11 w-11 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-white/90 border border-[#0B4F5C]/10 text-[#0B4F5C] shadow-[0_2px_12px_rgba(11,79,92,0.08)] hover:border-[#C5A059]/35 transition-all"
            aria-label="Close Ask Vailo"
          >
            <ArrowLeft size={20} />
          </button>

          <div className="flex-1 min-w-0">
            <p className="guest-eyebrow">
              24/7 Assistant
            </p>
            <h2 className="font-luxury text-lg sm:text-xl leading-tight text-[#051F26] font-medium mt-0.5 truncate">
              Ask Vailo
            </h2>
          </div>

          <GuestLanguageMenu locale={locale} onChange={setLocale} options={localeOptions} />
          <div className="h-9 w-9 rounded-full bg-gradient-to-br from-[#C5A059] to-[#a88648] flex items-center justify-center shadow-lg shrink-0">
            <Bot size={18} className="text-white" />
          </div>
        </div>
      </header>

      {!hasConsented ? (
        <div className="flex-1 overflow-y-auto px-5 py-6">
          <div className="max-w-md mx-auto">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0B4F5C]/8 text-[#0B4F5C] mb-4">
              <ShieldCheck size={22} />
            </div>
            <h3 className="font-luxury text-xl text-[#051F26] font-medium mb-2">
              Before we start
            </h3>
            <p className="text-base text-gray-600 leading-relaxed">
              This is an AI assistant. Information is provided for convenience and may not always
              be accurate. No confidential data is stored. For emergencies, please call your host
              or local emergency services directly.
            </p>

            <div className="mt-4 bg-white border border-gray-100 rounded-2xl p-4 text-base text-gray-600 leading-relaxed">
              <p className="font-semibold text-[#051F26] mb-1.5">Scope</p>
              <p>
                Ask about your stay at{' '}
                <span className="font-semibold text-[#0B4F5C]">{propertyName}</span> —{' '}
                <span className="font-semibold text-[#0B4F5C]">{propertyTypeName}</span>, the house
                guide, local places, and experiences. If something is not in our records, I will
                still reply with helpful general guidance. Sensitive personal questions will be
                politely declined.
              </p>
            </div>

            <p className="text-sm text-gray-500 mt-5 leading-relaxed">
              By continuing you accept our{' '}
              <button
                type="button"
                onClick={onOpenPrivacy}
                className="text-[#0B4F5C] font-semibold underline underline-offset-2 hover:text-[#C5A059]"
              >
                Privacy Policy
              </button>{' '}
              and{' '}
              <button
                type="button"
                onClick={onOpenTerms}
                className="text-[#0B4F5C] font-semibold underline underline-offset-2 hover:text-[#C5A059]"
              >
                Terms of Use
              </button>
              .
            </p>

            <div className="flex gap-3 mt-6">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 py-4 min-h-[48px] rounded-xl border border-gray-200 text-base font-semibold text-gray-600 bg-white hover:bg-gray-50 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={acceptConsent}
                className="flex-1 py-4 min-h-[48px] rounded-xl bg-[#0B4F5C] text-[#C5A059] text-base font-bold hover:bg-[#083a43] transition-colors"
              >
                Accept &amp; Continue
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 md:p-5 [scrollbar-width:thin] flex flex-col gap-3">
            <div className="bg-white border border-[#0B4F5C]/8 rounded-2xl p-4 shadow-[0_8px_24px_rgba(11,79,92,0.06)]">
              <div className="flex items-start gap-3">
                <div className="h-9 w-9 rounded-full bg-gradient-to-br from-[#0B4F5C] to-[#083a43] flex items-center justify-center shrink-0">
                  <Sparkles size={15} className="text-[#C5A059]" />
                </div>
                <p className="text-base text-gray-700 leading-relaxed whitespace-pre-line">
                  {welcomeText}
                </p>
              </div>

              {messages.length === 0 && (
                <div className="mt-4 pt-4 border-t border-gray-100">
                  <p className="guest-eyebrow text-gray-400 mb-2">
                    Try asking
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {suggestedPrompts.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => handleSuggestionClick(prompt)}
                        className="guest-pill px-4 py-2.5 rounded-full text-sm font-medium text-[#0B4F5C] bg-[#0B4F5C]/5 border border-[#0B4F5C]/10 hover:bg-[#C5A059]/10 hover:border-[#C5A059]/30 transition-colors"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {messages.map((msg) =>
              msg.role === 'user' ? (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[85%] bg-[#0B4F5C] text-white rounded-2xl rounded-tr-md px-4 py-3 shadow-sm">
                    {msg.imageDataUrl && (
                      <img
                        src={msg.imageDataUrl}
                        alt=""
                        className="rounded-xl mb-2 max-h-48 w-auto object-cover"
                      />
                    )}
                    {msg.text && (
                      <p className="text-base leading-relaxed whitespace-pre-wrap">{msg.text}</p>
                    )}
                  </div>
                </div>
              ) : (
                <div key={msg.id} className="flex items-start gap-2.5">
                  <div className="h-8 w-8 rounded-full bg-gradient-to-br from-[#C5A059] to-[#a88648] flex items-center justify-center shrink-0 mt-0.5">
                    <Bot size={14} className="text-white" />
                  </div>
                  <div
                    className={`${
                      msg.places?.length || msg.excursions?.length
                        ? 'max-w-[calc(100%-2.6rem)] overflow-hidden'
                        : 'max-w-[92%]'
                    } bg-white border border-gray-100 text-gray-800 rounded-2xl rounded-tl-md px-4 py-3 shadow-sm`}
                  >
                    <GuestAskVailoMessage
                      text={msg.text}
                      bookLabel={t('askVailoOpenBook')}
                      localLabel={t('askVailoOpenLocal')}
                      places={msg.places}
                      excursions={msg.excursions}
                      bookHandoff={msg.bookHandoff}
                      localHandoff={msg.localHandoff}
                      propertyId={propertyId}
                      typeId={typeId}
                      mapAreaHint={mapAreaHint}
                      onOpenBookArrange={onOpenBookArrange}
                      onOpenLiveLikeLocal={onOpenLiveLikeLocal}
                    />
                    {(msg.localAsk === 'place' && msg.placeChoices?.length) ||
                    (msg.localAsk && msg.id === latestLocalAskId && localPending?.awaiting === msg.localAsk) ? (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {msg.localAsk === 'place' ? (
                          (msg.placeChoices || []).map((place) => (
                            <button
                              key={`${place.label}-${place.lat}-${place.lng}`}
                              type="button"
                              onClick={() => {
                                rememberPlaceAnchor({
                                  label: shortPlaceLabel(place.label, place.label),
                                  lat: place.lat,
                                  lng: place.lng,
                                });
                                continueLocalQuestion(
                                  pendingPlaceQuestionRef.current || place.label
                                );
                              }}
                              className="guest-pill px-3.5 py-2 rounded-full text-sm font-medium text-[#0B4F5C] bg-[#0B4F5C]/5 border border-[#0B4F5C]/10 hover:bg-[#C5A059]/10 hover:border-[#C5A059]/30 transition-colors"
                            >
                              {place.label}
                            </button>
                          ))
                        ) : msg.localAsk === 'location' ? (
                          <>
                            <button
                              type="button"
                              onClick={enableGuestLocation}
                              className="guest-pill px-3.5 py-2 rounded-full text-sm font-medium text-white bg-[#0B4F5C] hover:bg-[#083a43] transition-colors"
                            >
                              {t('askVailoEnableLocation')}
                            </button>
                            <button
                              type="button"
                              onClick={useVillaLocation}
                              className="guest-pill px-3.5 py-2 rounded-full text-sm font-medium text-[#0B4F5C] bg-[#0B4F5C]/5 border border-[#0B4F5C]/10 hover:bg-[#C5A059]/10 hover:border-[#C5A059]/30 transition-colors"
                            >
                              {t('askVailoUseVillaLocation')}
                            </button>
                          </>
                        ) : (
                          (msg.localAsk === 'category' ? parentCategories : distanceOptions.map((km) => ({
                            primary: km,
                            label: km,
                          }))).map((option) => (
                            <button
                              key={option.primary}
                              type="button"
                              onClick={() =>
                                void sendMessage(
                                  msg.localAsk === 'distance'
                                    ? option.primary
                                    : option.label
                                )
                              }
                              className="guest-pill px-3.5 py-2 rounded-full text-sm font-medium text-[#0B4F5C] bg-[#0B4F5C]/5 border border-[#0B4F5C]/10 hover:bg-[#C5A059]/10 hover:border-[#C5A059]/30 transition-colors"
                            >
                              {option.label}
                            </button>
                          ))
                        )}
                      </div>
                    ) : null}
                    {(msg.showEscalation ?? assistantReplyNeedsEscalation(msg.text)) &&
                      !msg.localAsk &&
                      !msg.places?.length &&
                      !msg.excursions?.length && (
                      <EscalationHelp
                        guestQuestion={msg.guestQuestion}
                        propertyName={propertyName}
                        propertyTypeName={propertyTypeName}
                        whatsappRaw={propertyType?.whatsapp}
                        escalation={msg.escalation}
                        onOpenReport={onOpenReport}
                      />
                    )}
                  </div>
                </div>
              )
            )}

            {isSending && (
              <div className="flex items-start gap-2.5">
                <div className="h-8 w-8 rounded-full bg-gradient-to-br from-[#C5A059] to-[#a88648] flex items-center justify-center shrink-0 mt-0.5">
                  <Bot size={14} className="text-white" />
                </div>
                <div className="bg-white border border-gray-100 rounded-2xl rounded-tl-md px-4 py-3 shadow-sm flex items-center gap-2 text-base text-gray-500">
                  <Loader2 size={14} className="animate-spin text-[#0B4F5C]" />
                  Thinking…
                </div>
              </div>
            )}
          </div>

          <div className="shrink-0 border-t border-gray-100 bg-white/95 backdrop-blur px-3 pt-3 pb-3">
            {error && (
              <p className="text-sm text-red-600 mb-2 px-1" role="alert">
                {error}
              </p>
            )}

            {pendingImage && (
              <div className="flex items-center gap-2 mb-2 bg-[#0B4F5C]/5 border border-[#0B4F5C]/10 rounded-xl px-2.5 py-2">
                <img
                  src={pendingImage.dataUrl}
                  alt=""
                  className="h-10 w-10 rounded-lg object-cover shrink-0"
                />
                <span className="flex-1 text-xs text-gray-600 truncate">{pendingImage.name}</span>
                <button
                  type="button"
                  onClick={() => setPendingImage(null)}
                  className="p-1.5 rounded-lg text-gray-500 hover:text-[#0B4F5C] hover:bg-white"
                  aria-label="Remove image"
                >
                  <X size={14} />
                </button>
              </div>
            )}

            <div className="flex items-end gap-2">
              <button
                type="button"
                onClick={handleAttachClick}
                disabled={isSending}
                className="h-11 w-11 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full border border-gray-200 bg-white text-[#0B4F5C] hover:border-[#C5A059]/40 hover:text-[#C5A059] disabled:opacity-50 transition-colors shrink-0"
                aria-label="Attach image"
              >
                <ImageIcon size={20} />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFilePick}
                className="hidden"
              />

              <div className="flex-1 bg-white border border-gray-200 rounded-2xl px-3 py-2 focus-within:border-[#0B4F5C]/40 focus-within:ring-2 focus-within:ring-[#0B4F5C]/10 transition-shadow">
                <textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value.slice(0, MAX_USER_INPUT))}
                  onKeyDown={handleKeyDown}
                  placeholder={t('askVailoPlaceholder')}
                  rows={2}
                  disabled={isSending}
                  className="w-full text-base text-gray-800 placeholder:text-gray-400 outline-none resize-none bg-transparent max-h-32 leading-relaxed"
                />
              </div>

              <button
                type="button"
                onClick={() => void sendMessage()}
                disabled={isSending || (!input.trim() && !pendingImage)}
                className="h-11 w-11 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-[#0B4F5C] text-[#C5A059] shadow-[0_4px_16px_rgba(11,79,92,0.3)] hover:bg-[#083a43] disabled:opacity-50 disabled:cursor-not-allowed transition-colors shrink-0"
                aria-label="Send"
              >
                {isSending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
              </button>
            </div>

            <p className="text-xs text-gray-400 text-center mt-2 leading-relaxed px-3">
              You are chatting with an AI. Ask about the stay, local area, and experiences. Do not
              share sensitive personal data.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
