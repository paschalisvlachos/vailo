import { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense } from 'react';
import { useParams, useNavigate, useSearchParams, Navigate } from 'react-router-dom';
import { collection, query, where, getDocs, doc, getDoc, updateDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
const AiExpertView = lazy(() => import('./AiExpertView'));
const GuestPropertyAssistant = lazy(() => import('../../components/guest/GuestPropertyAssistant'));
const GuestAskVailo = lazy(() => import('../../components/guest/GuestAskVailo'));
const GuestExcursions = lazy(() => import('../../components/guest/GuestExcursions'));
const GuestSavedLocalGems = lazy(() => import('../../components/guest/GuestSavedLocalGems'));
const GuestExplore = lazy(() => import('../../components/guest/GuestExplore'));
const GuestBookArrange = lazy(() => import('../../components/guest/GuestBookArrange'));
const GuestStay = lazy(() => import('../../components/guest/GuestStay'));
import LegalDocumentModal from '../../components/guest/LegalDocumentModal';
import GuestLegalFooter from '../../components/guest/GuestLegalFooter';
import GuestFloatingActions from '../../components/guest/GuestFloatingActions';
import GuestReportIssueSheet from '../../components/guest/GuestReportIssueSheet';
import GuestPropertyMapSheet from '../../components/guest/GuestPropertyMapSheet';
import GuestExcursionsPromoCard from '../../components/guest/GuestExcursionsPromoCard';
import GuestAddToHomeBanner from '../../components/guest/GuestAddToHomeBanner';
import GuestPortalHome from '../../components/guest/GuestPortalHome';
import GuestPortalBottomNav from '../../components/guest/GuestPortalBottomNav';
import GuestPortalAccessGate from '../../components/guest/GuestPortalAccessGate';
import GuestOpenPreArrivalFlow from '../../components/guest/GuestOpenPreArrivalFlow';
import GuestPortalLoadingScreen from '../../components/guest/GuestPortalLoadingScreen';
import GemImpressionTracker from '../../components/guest/GemImpressionTracker';
import MirroredPhotoImg from '../../components/shared/MirroredPhotoImg';
import { GuestAnalyticsProvider, useGuestAnalytics } from '../../context/GuestAnalyticsContext';
import { GUEST_PORTAL_Z } from '../../lib/guestPortalLayers';
import {
  getFeaturedConfig,
  PORTAL_FEATURED_CAP,
  type FeaturedKey,
  type FeaturedPreviewsMap,
} from '../../lib/houseGuidePortal';
import { usePlatformLegal } from '../../hooks/usePlatformLegal';
import { GuestLocaleProvider, useGuestLocale } from '../../context/GuestLocaleContext';
import { guestUiTFormat } from '../../lib/guestLocaleUi';
import { buildGoogleMapsEmbedUrl, getItemMapLinks, openExternalUrl } from '../../lib/geocoding';
import GuestLocalizedText from '../../components/guest/GuestLocalizedText';
import ExpandableDescription from '../../components/guest/ExpandableDescription';
import {
  clampContentLocalesToPlatform,
  parsePropertyContentLocaleSettings,
  resolveLocalizedString,
  type PropertyContentLocaleSettings,
} from '../../lib/propertyContentLocales';
import { usePlatformLanguages } from '../../hooks/usePlatformLanguages';
import { usePwaInstall } from '../../hooks/usePwaInstall';
import { useGuestPwaManifest } from '../../hooks/useGuestPwaManifest';
import { buildGuestWhatsAppLink } from '../../lib/whatsappLink';
import type { AskVailoBookHandoff, AskVailoLocalHandoff } from '../../lib/guestAskVailoHandoff';
import { isGuestPortalAccessRequired, readGuestPortalSession, writeGuestPortalSession, clearGuestPortalSession, sessionMatchesOpenPreArrivalContext, type GuestPortalSession } from '../../lib/guestAccess';
import { isPreArrivalPortalView, clearPreArrivalViewIntent } from '../../lib/guestPreArrival';
import { isPreArrivalCheckInEnabled } from '../../lib/preArrivalSettings';
import { isCalendarSyncEnabled } from '../../lib/icalSync';
import { isListingBillingActive } from '../../lib/listingBilling';
import {
  resetGuestPreArrivalCheckInCallable,
  validateGuestPortalSession,
} from '../../lib/guestPortalCallables';
import { formatBookingDateRange } from '../../lib/syncedBooking';
import {
  resolveCheckInStayLabel,
  resolveGuestCheckInPromoState,
} from '../../lib/guestCheckInPromo';
import { buildGoogleReviewUrl } from '../../lib/googleReviewUrl';
import {
  GuestAreaPrefetcher,
  useGuestAreaData,
} from '../../lib/guestAreaDataStore';
import {
  formatGuestSlug,
  getTypePublicSlug,
  resolvePropertyTypeFromUrl,
} from '../../lib/guestPortalSlug';
import { adminPath } from '../../lib/adminRoutes';
import { gemCategoryPrimaries } from '../../lib/categoryLocale';

const RESERVED_PORTAL_SLUGS = new Set(['admin', 'app', 'website']);
import { 
  MapPin, Navigation, 
  Star, Map, Clock, Award
} from 'lucide-react';

const GEMS_PAGE_SIZE = 5;

function GuestSubviewFallback() {
  return <GuestPortalLoadingScreen status="Loading…" />;
}

function GemDescription({
  gemId,
  gemName,
  gem,
}: {
  gemId: string;
  gemName?: string;
  gem: GuestGem;
}) {
  const { track } = useGuestAnalytics();
  return (
    <ExpandableDescription
      doc={gem}
      field="description"
      lines={2}
      className="mb-3"
      bodyClassName="guest-body-sm"
      toggleClassName="text-[#C5A059] text-sm font-bold normal-case mt-1 hover:underline tracking-wide min-h-[44px]"
      onExpand={() => track('gem_description_expand', { gemId, gemName })}
    />
  );
}

type GuestPortalListingDoc = {
  id?: string;
  propertyName?: string;
  propertyTypeName?: string;
  urlSlug?: string;
  country?: string;
  city?: string;
  area?: string;
  addressLine?: string;
  latitude?: unknown;
  longitude?: unknown;
  photoUrl?: string;
  listingUrl?: string;
  wifiName?: string;
  wifiPassword?: string;
  whatsapp?: string;
  googleRating?: unknown;
  googlePlaceId?: string;
  googleMapsUrl?: string;
  syncedBookings?: unknown;
  billingStatus?: unknown;
  guestPortalAccessRequired?: boolean;
  calendarSyncEnabled?: boolean;
  preArrivalCheckInEnabled?: boolean;
  preArrivalTransferOffer?: unknown;
  typeSlug?: string;
  [key: string]: unknown;
};

type GuestGem = {
  id: string;
  name?: string;
  description?: string;
  nameByLocale?: Record<string, string>;
  descriptionByLocale?: Record<string, string>;
  categoryByLocale?: Record<string, string>;
  photoUrl?: string;
  category?: string;
  rating?: number;
  distanceKm?: number;
  latitude?: number;
  longitude?: number;
  googleMapsUrl?: string;
  googlePlaceId?: string;
  isLegitPick?: boolean;
  isDailyTrip?: boolean;
  [key: string]: unknown;
};

/** Paginated gem cards — state stays here so "Load more" does not re-render the whole portal. */
function GuestGemsGrid({
  gems,
  listKey,
  mapAreaHint,
  propertyId,
  typeId,
}: {
  gems: GuestGem[];
  listKey: string;
  mapAreaHint: string;
  propertyId: string;
  typeId: string;
}) {
  const { locale, contentPrimaryLocale, contentReviewedLocales } = useGuestLocale();
  const [visibleCount, setVisibleCount] = useState(GEMS_PAGE_SIZE);
  const [activeGemMap, setActiveGemMap] = useState<string | null>(null);

  useEffect(() => {
    setVisibleCount(GEMS_PAGE_SIZE);
    setActiveGemMap(null);
  }, [listKey]);

  const visibleGems = gems.slice(0, visibleCount);
  const hasMore = visibleGems.length < gems.length;

  const handleLoadMore = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setVisibleCount((n) => Math.min(n + GEMS_PAGE_SIZE, gems.length));
  };

  return (
    <>
      <div className="grid grid-cols-1 gap-4">
        {visibleGems.map((gem) => {
          const gemName =
            resolveLocalizedString(gem, 'name', locale, contentPrimaryLocale, contentReviewedLocales) ||
            gem.name ||
            '';
          const gemCategory = gemCategoryPrimaries(
            gem,
            [],
            contentPrimaryLocale,
            locale
          ).join(' · ');
          const mapLinks = getItemMapLinks(
            {
              title: gemName,
              googleMapsUrl: gem.googleMapsUrl,
              googlePlaceId: gem.googlePlaceId,
              latitude: gem.latitude,
              longitude: gem.longitude,
            },
            mapAreaHint
          );
          const gemEmbedSrc = buildGoogleMapsEmbedUrl({
            title: gemName,
            areaHint: mapAreaHint,
            latitude: gem.latitude,
            longitude: gem.longitude,
            googlePlaceId: gem.googlePlaceId,
            googleMapsUrl: gem.googleMapsUrl,
            zoom: 14,
          });
          return (
          <div
            key={gem.id}
            data-gem-id={gem.id}
            data-gem-name={gemName}
            className="bg-white rounded-xl shadow-[0_4px_24px_-8px_rgba(11,79,92,0.1)] border border-gray-100/80 overflow-hidden flex flex-col group hover:shadow-[0_8px_32px_-8px_rgba(11,79,92,0.15)] transition-shadow duration-300"
          >
            <div className="relative bg-gray-100 overflow-hidden shrink-0 h-36 sm:h-40">
              {gem.photoUrl ? (
                <MirroredPhotoImg
                  src={gem.photoUrl}
                  alt={gemName}
                  className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                  mirrorContext={{
                    docId: gem.id,
                    googlePlaceId:
                      typeof gem.googlePlaceId === 'string' ? gem.googlePlaceId : null,
                    propertyId,
                    propertyTypeId: typeId,
                    propertyGemId: gem.id,
                  }}
                  onMirrored={(firebaseUrl) => {
                    void updateDoc(
                      doc(db, 'properties', propertyId, 'propertyTypes', typeId, 'localGems', gem.id),
                      { photoUrl: firebaseUrl, updatedAt: new Date().toISOString() }
                    ).catch(() => {});
                  }}
                  fallback={
                    <div className="w-full h-full flex items-center justify-center text-[#C5A059]">
                      <MapPin size={32} />
                    </div>
                  }
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[#C5A059]">
                  <MapPin size={32} />
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#051F26]/70 via-transparent to-transparent" />

              <div className="absolute top-2 left-2 flex flex-col gap-1 z-10 max-w-[85%]">
                {gem.isLegitPick && (
                  <span className="guest-badge bg-white/95 text-[#0B4F5C] border border-white/50 shadow-sm flex items-center w-fit">
                    <Award size={10} className="mr-1 text-[#C5A059]" /> Pick
                  </span>
                )}
                {gem.isDailyTrip && (
                  <span className="guest-badge bg-[#0B4F5C]/95 text-white shadow-sm flex items-center w-fit">
                    <Clock size={10} className="mr-1 text-[#C5A059]" /> Trip
                  </span>
                )}
              </div>

              <div className="absolute bottom-2 left-2 right-2 z-10 flex justify-between items-end gap-1">
                {gem.rating ? (
                  <span className="guest-badge bg-white text-gray-900 shadow-md flex items-center">
                    <Star size={11} className="mr-0.5 text-amber-400 fill-current" /> {gem.rating}
                  </span>
                ) : (
                  <div />
                )}
                {gem.distanceKm != null && (
                  <span className="guest-badge bg-[#C5A059] text-white shadow-md flex items-center shrink-0">
                    <Navigation size={10} className="mr-0.5" /> {gem.distanceKm}km
                  </span>
                )}
              </div>
            </div>

            {activeGemMap === gem.id && (
              <div className="w-full bg-gray-100 border-b border-gray-200 h-48 sm:h-52">
                <iframe
                  title={`Map — ${gemName || 'location'}`}
                  width="100%"
                  height="100%"
                  frameBorder="0"
                  scrolling="no"
                  src={gemEmbedSrc}
                />
              </div>
            )}

            <div className="p-4 flex-1 flex flex-col min-w-0">
              <p className="text-sm text-[#C5A059] font-bold uppercase tracking-wider mb-1 truncate">
                {gemCategory || 'Location'}
              </p>
              <h3 className="guest-card-title mb-2 line-clamp-2">
                <GuestLocalizedText
                  doc={gem}
                  field="name"
                  locale={locale}
                  primaryLocale={contentPrimaryLocale}
                  reviewedLocales={contentReviewedLocales}
                />
              </h3>

              {(gem.description || gem.descriptionByLocale) && (
                <GemDescription gemId={gem.id} gemName={gemName} gem={gem} />
              )}

              <div className="mt-auto pt-3 border-t border-gray-100 flex gap-2">
                <button
                  type="button"
                  onClick={() => setActiveGemMap(activeGemMap === gem.id ? null : gem.id)}
                  className="guest-btn-action flex-1 bg-gray-100 hover:bg-gray-200 text-[#0B4F5C] border border-gray-200"
                >
                  <Map size={14} className="shrink-0" /> Map
                </button>
                <button
                  type="button"
                  onClick={() => openExternalUrl(mapLinks.navigateUrl)}
                  className="guest-btn-action flex-1 bg-[#0B4F5C] hover:bg-[#C5A059] text-white shadow-sm"
                >
                  <Navigation size={14} className="shrink-0" /> Route
                </button>
              </div>
            </div>
          </div>
        );
        })}
      </div>
      {hasMore && (
        <button
          type="button"
          onClick={handleLoadMore}
          className="guest-btn-action mt-4 w-full py-4 rounded-xl border border-[#0B4F5C]/20 bg-white text-[#0B4F5C] hover:bg-[#0B4F5C]/5 transition-colors shadow-sm"
        >
          {guestUiTFormat(locale, 'loadMoreLeft', { count: gems.length - visibleGems.length })}
        </button>
      )}
    </>
  );
}

function GuestPortalPage({
  onSessionLocale,
  onContentLocaleSettings,
}: {
  onSessionLocale?: (locale: string | null) => void;
  onContentLocaleSettings?: (settings: PropertyContentLocaleSettings) => void;
}) {
  const { languages } = usePlatformLanguages();
  const platformCodes = useMemo(() => languages.map((l) => l.shortName), [languages]);
  const { propertySlug, typeSlug } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  if (propertySlug && RESERVED_PORTAL_SLUGS.has(propertySlug.toLowerCase())) {
    if (typeSlug?.toLowerCase() === 'area') {
      return <Navigate to={adminPath('/area')} replace />;
    }
    return <Navigate to={adminPath()} replace />;
  }
  const typeIdFromQuery = searchParams.get('typeId') || searchParams.get('type');
  const inviteTokenFromQuery = searchParams.get('invite');
  const adminPreviewFromQuery = searchParams.get('adminPreview') === '1';
  const brochureCaptureFromQuery =
    adminPreviewFromQuery && searchParams.get('brochureCapture') === '1';
  const isMobileFramePreview =
    adminPreviewFromQuery && searchParams.get('previewFrame') === 'mobile';
  // Admin phone popup embeds the portal in a narrow iframe — never apply the
  // decorative desktop phone shell there (real guest phones are unaffected).
  const isEmbeddedAdminPreview =
    adminPreviewFromQuery && typeof window !== 'undefined' && window.self !== window.top;

  const [property, setProperty] = useState<GuestPortalListingDoc | null>(null);
  const [propertyId, setPropertyId] = useState<string | null>(null);
  const [typeId, setTypeId] = useState<string | null>(null);
  const [typeData, setTypeData] = useState<GuestPortalListingDoc | null>(null);
  const [guide, setGuide] = useState<{
    wifiName?: string;
    wifiPassword?: string;
    featuredOnPortal?: unknown;
    previews?: unknown;
  } & Record<string, unknown> | null>(null);
  
  const [gems, setGems] = useState<Array<{ id: string } & Record<string, unknown>>>([]);
  const [features, setFeatures] = useState<Array<{ id: string } & Record<string, unknown>>>([]);
  
  const [resolving, setResolving] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeView, setActiveView] = useState<
    | 'portal'
    | 'aiExpert'
    | 'assistant'
    | 'askVailo'
    | 'excursions'
    | 'explore'
    | 'savedGems'
    | 'book'
    | 'stay'
  >('portal');
  const [copiedWifi, setCopiedWifi] = useState(false);
  const [propertyMapOpen, setPropertyMapOpen] = useState(false);
  const { locale, setLocale, t, localeOptions, contentPrimaryLocale } = useGuestLocale();
  const { resolved: platformLegalResolved } = usePlatformLegal(locale);
  const pwaInstall = usePwaInstall();
  
  const [gemFilters, setGemFilters] = useState<string[]>([]);
  const [legalModal, setLegalModal] = useState<'privacy' | 'terms' | null>(null);
  const [reportSheetOpen, setReportSheetOpen] = useState(false);
  const [serviceDetailOpen, setServiceDetailOpen] = useState(false);
  const [excursionOverlayOpen, setExcursionOverlayOpen] = useState(false);
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [checkInCompleteLocal, setCheckInCompleteLocal] = useState(false);
  const [restartingCheckIn, setRestartingCheckIn] = useState(false);
  const {
    excursionListings,
    excursionsLoading,
    bookArrangeCategoryIds,
    bookArrangeCategoriesLoading,
    listingAreaCtx,
    parentCategories,
    subcategoriesByParentPrimary,
    categoryCatalogDocs,
    viatorDestinationId,
  } = useGuestAreaData();

  const exploreCategoryOptions = useMemo(() => {
    const options = [];
    for (const parent of parentCategories) {
      options.push(parent);
      const subs = subcategoriesByParentPrimary[parent.primary] || [];
      options.push(...subs);
    }
    return options;
  }, [parentCategories, subcategoriesByParentPrimary]);
  const guestLoadKeyRef = useRef<string | null>(null);
  const [guestSession, setGuestSession] = useState<GuestPortalSession | null>(() =>
    readGuestPortalSession()
  );

  const handleSessionGranted = useCallback(
    (session: GuestPortalSession) => {
      writeGuestPortalSession(session);
      setGuestSession(session);
      if (session.preArrivalComplete) {
        setCheckInCompleteLocal(true);
      }
      onSessionLocale?.(session.guestLocale?.trim() || null);
    },
    [onSessionLocale]
  );

  const handleSessionCleared = useCallback(() => {
    setGuestSession(null);
    setCheckInCompleteLocal(false);
  }, []);

  const markCheckInComplete = useCallback((stay?: { start?: string; end?: string }) => {
    setCheckInCompleteLocal(true);
    const stored = readGuestPortalSession();
    if (!stored) return;
    const next = {
      ...stored,
      preArrivalComplete: true,
      checkIn: stay?.start || stored.checkIn || null,
      checkOut: stay?.end || stored.checkOut || null,
    };
    writeGuestPortalSession(next);
    setGuestSession(next);
  }, []);

  const activeGuestSession = guestSession ?? readGuestPortalSession();

  const preArrivalCheckInEnabled = isPreArrivalCheckInEnabled(property);

  /** Keep stay dates available even when portal typeData is stale or booking is on another unit. */
  useEffect(() => {
    const session = guestSession ?? readGuestPortalSession();
    if (!propertyId || !session?.bookingId) return;
    if (session.checkIn && session.checkOut) return;

    const sessionTypeId = session.typeId || typeId;
    if (!sessionTypeId) return;

    const fromPortalType =
      sessionTypeId === typeId && Array.isArray(typeData?.syncedBookings)
        ? (typeData.syncedBookings as Array<{ id?: string; start?: string; end?: string }>).find(
            (b) => b.id === session.bookingId
          )
        : null;
    if (fromPortalType?.start && fromPortalType?.end) {
      const next = {
        ...session,
        checkIn: fromPortalType.start,
        checkOut: fromPortalType.end,
      };
      writeGuestPortalSession(next);
      setGuestSession(next);
      return;
    }

    let cancelled = false;
    void getDoc(doc(db, 'properties', propertyId, 'propertyTypes', sessionTypeId))
      .then((snap) => {
        if (cancelled || !snap.exists()) return;
        const bookings = Array.isArray(snap.data()?.syncedBookings)
          ? (snap.data()!.syncedBookings as Array<{ id?: string; start?: string; end?: string }>)
          : [];
        const match = bookings.find((b) => b.id === session.bookingId);
        if (!match?.start || !match?.end) return;
        const latest = readGuestPortalSession();
        if (!latest || latest.sessionId !== session.sessionId) return;
        const next = {
          ...latest,
          checkIn: match.start,
          checkOut: match.end,
        };
        writeGuestPortalSession(next);
        setGuestSession(next);
        if (sessionTypeId === typeId) {
          setTypeData((prev: Record<string, unknown> | null) =>
            prev ? { ...prev, syncedBookings: bookings } : prev
          );
        }
      })
      .catch(() => {
        /* keep whatever dates we already have */
      });

    return () => {
      cancelled = true;
    };
  }, [
    propertyId,
    typeId,
    typeData?.syncedBookings,
    guestSession?.sessionId,
    guestSession?.bookingId,
    guestSession?.typeId,
    guestSession?.checkIn,
    guestSession?.checkOut,
  ]);

  useEffect(() => {
    if (!propertyId || !typeId || resolving) return;
    if (!isPreArrivalPortalView(searchParams.get('view'))) return;
    clearPreArrivalViewIntent(propertyId, typeId);
    const next = new URLSearchParams(searchParams);
    next.delete('view');
    navigate({ search: next.toString() ? `?${next.toString()}` : '' }, { replace: true });
    if (preArrivalCheckInEnabled) {
      setCheckInOpen(true);
    }
  }, [
    propertyId,
    typeId,
    resolving,
    searchParams,
    navigate,
    preArrivalCheckInEnabled,
  ]);

  useEffect(() => {
    if (!propertyId || resolving) return;
    const stored = guestSession ?? readGuestPortalSession();
    if (!stored?.sessionId || stored.propertyId !== propertyId) return;
    if (!sessionMatchesOpenPreArrivalContext(stored, propertyId, typeId || stored.typeId)) {
      return;
    }
    if (stored.preArrivalComplete) {
      setCheckInCompleteLocal(true);
      // Still validate so stay dates can be enriched from the booking when missing.
      if (stored.checkIn && stored.checkOut) return;
    }

    let cancelled = false;
    void validateGuestPortalSession(propertyId, stored.typeId, stored.sessionId)
      .then((result) => {
        if (cancelled || !result.valid) return;
        if (result.session) {
          const merged = {
            ...stored,
            ...result.session,
            checkIn: result.session.checkIn || stored.checkIn || null,
            checkOut: result.session.checkOut || stored.checkOut || null,
            preArrivalComplete:
              result.preArrivalComplete === true ||
              result.session.preArrivalComplete === true ||
              stored.preArrivalComplete === true,
          };
          writeGuestPortalSession(merged);
          setGuestSession(merged);
        }
        if (result.preArrivalComplete || result.session?.preArrivalComplete || stored.preArrivalComplete) {
          setCheckInCompleteLocal(true);
        }
      })
      .catch(() => {
        /* keep Check in visible until we know */
      });

    return () => {
      cancelled = true;
    };
  }, [propertyId, typeId, resolving, guestSession?.sessionId, guestSession?.preArrivalComplete, guestSession?.checkIn, guestSession?.checkOut]);

  const preArrivalBooking = useMemo(() => {
    const bookingId = activeGuestSession?.bookingId;
    if (!bookingId || !typeData?.syncedBookings) return null;
    const list = typeData.syncedBookings as Array<{
      id?: string;
      start?: string;
      end?: string;
      guestName?: string;
      summary?: string;
      guestCountry?: string;
      guestPhone?: string;
      guestWhatsapp?: string;
      guestEmail?: string;
      preArrivalComplete?: boolean;
      preArrivalSubmission?: import('../../lib/syncedBooking').PreArrivalSubmission;
    }>;
    const match = list.find((b) => b.id === bookingId);
    if (!match) return null;
    return {
      start: match.start,
      end: match.end,
      guestName: match.guestName,
      summary: match.summary,
      guestCountry: match.guestCountry,
      guestPhone: match.guestPhone,
      guestWhatsapp: match.guestWhatsapp,
      guestEmail: match.guestEmail,
      preArrivalComplete: match.preArrivalComplete,
      preArrivalSubmission: match.preArrivalSubmission,
    };
  }, [activeGuestSession?.bookingId, typeData?.syncedBookings]);

  const checkInPromo = useMemo(
    () =>
      resolveGuestCheckInPromoState({
        preArrivalCheckInEnabled,
        checkInCompleteLocal,
        sessionPreArrivalComplete: activeGuestSession?.preArrivalComplete === true,
        bookingPreArrivalComplete: preArrivalBooking?.preArrivalComplete === true,
        sessionBookingId: activeGuestSession?.bookingId,
        sessionSource: activeGuestSession?.source,
        sessionId: activeGuestSession?.sessionId,
      }),
    [
      preArrivalCheckInEnabled,
      checkInCompleteLocal,
      activeGuestSession?.preArrivalComplete,
      activeGuestSession?.bookingId,
      activeGuestSession?.source,
      activeGuestSession?.sessionId,
      preArrivalBooking?.preArrivalComplete,
    ]
  );
  const {
    showCheckInPromo,
    checkInComplete,
    checkInContinue,
    canRestartCheckInDates,
  } = checkInPromo;
  const checkInStayLabel = useMemo(
    () =>
      resolveCheckInStayLabel({
        bookingStart: preArrivalBooking?.start,
        bookingEnd: preArrivalBooking?.end,
        sessionCheckIn: activeGuestSession?.checkIn,
        sessionCheckOut: activeGuestSession?.checkOut,
        formatRange: formatBookingDateRange,
      }),
    [
      preArrivalBooking?.start,
      preArrivalBooking?.end,
      activeGuestSession?.checkIn,
      activeGuestSession?.checkOut,
    ]
  );

  const handleRestartCheckIn = useCallback(async () => {
    if (restartingCheckIn) return;
    const stored = readGuestPortalSession();
    if (!stored?.sessionId || !propertyId) {
      clearGuestPortalSession();
      handleSessionCleared();
      setCheckInOpen(true);
      return;
    }

    setRestartingCheckIn(true);
    try {
      await resetGuestPreArrivalCheckInCallable({
        propertyId,
        typeId: stored.typeId || typeId || '',
        sessionId: stored.sessionId,
      });
    } catch {
      /* Still restart locally so the guest can re-enter dates. */
    } finally {
      clearGuestPortalSession();
      handleSessionCleared();
      setRestartingCheckIn(false);
      setCheckInOpen(true);
    }
  }, [restartingCheckIn, propertyId, typeId, handleSessionCleared]);

  const { track } = useGuestAnalytics();
  const [liveLikeLocalHandoff, setLiveLikeLocalHandoff] = useState<AskVailoLocalHandoff | null>(null);
  const openLiveLikeLocal = useCallback((handoff?: AskVailoLocalHandoff) => {
    track('live_like_local_open');
    setLiveLikeLocalHandoff(handoff?.categories?.length ? handoff : null);
    setActiveView('aiExpert');
  }, [track]);
  const openAssistant = useCallback(() => setActiveView('assistant'), []);
  const openAskVailo = useCallback(() => setActiveView('askVailo'), []);
  const openExplore = useCallback(() => setActiveView('explore'), []);
  const openSavedGems = useCallback(() => setActiveView('savedGems'), []);
  const [bookCategoryId, setBookCategoryId] = useState('');
  const [bookHandoff, setBookHandoff] = useState<AskVailoBookHandoff | null>(null);
  const openBook = useCallback((categoryId?: string) => {
    track('book_arrange_open');
    setBookHandoff(null);
    setBookCategoryId(typeof categoryId === 'string' ? categoryId.trim() : '');
    setActiveView('book');
  }, [track]);
  const openBookFromAskVailo = useCallback((handoff?: AskVailoBookHandoff) => {
    track('book_arrange_open');
    setBookCategoryId('');
    setBookHandoff(handoff?.listingKeys?.length ? handoff : null);
    setActiveView('book');
  }, [track]);
  const openStay = useCallback(() => {
    setActiveView('stay');
  }, []);

  useEffect(() => {
    const fetchGuestData = async () => {
      if (!propertySlug || !typeSlug) return;
      const loadKey = `${formatGuestSlug(propertySlug)}|${typeSlug}|${typeIdFromQuery ?? ''}`;
      const isNewTarget = guestLoadKeyRef.current !== loadKey;
      if (!isNewTarget && propertyId) return;
      guestLoadKeyRef.current = loadKey;
      setResolving(true);
      setError(null);
      if (isNewTarget) {
        setGems([]);
        setFeatures([]);
      }
      try {
        const slugParam = formatGuestSlug(propertySlug);
        let propDoc = null;

        const propSnap = await getDocs(
          query(collection(db, 'properties'), where('urlSlug', '==', slugParam))
        );
        if (!propSnap.empty) {
          propDoc = propSnap.docs[0];
        } else {
          const legacyPropSnap = await getDocs(
            query(collection(db, 'properties'), where('previousUrlSlugs', 'array-contains', slugParam))
          );
          if (!legacyPropSnap.empty) propDoc = legacyPropSnap.docs[0];
        }

        if (!propDoc) {
          setError('Property not found.');
          setResolving(false);
          return;
        }

        const resolvedPropertyId = propDoc.id;
        const propData = propDoc.data();
        setPropertyId(resolvedPropertyId);
        setProperty({ id: resolvedPropertyId, ...propData } as GuestPortalListingDoc);
        onContentLocaleSettings?.(
          clampContentLocalesToPlatform(
            parsePropertyContentLocaleSettings(propData),
            platformCodes
          )
        );

        let targetTypeId: string | null = null;
        let targetTypeData: Record<string, unknown> | null = null;
        const preferredTypeId = String(typeIdFromQuery || '').trim();

        if (preferredTypeId) {
          const typeDocSnap = await getDoc(
            doc(db, 'properties', resolvedPropertyId, 'propertyTypes', preferredTypeId)
          );
          if (typeDocSnap.exists()) {
            targetTypeId = typeDocSnap.id;
            targetTypeData = typeDocSnap.data();
          }
        }

        if (!targetTypeId) {
          const typesSnap = await getDocs(
            collection(db, 'properties', resolvedPropertyId, 'propertyTypes')
          );
          const typeMatch = resolvePropertyTypeFromUrl(
            typesSnap.docs,
            typeSlug || '',
            typeIdFromQuery
          );
          if (!typeMatch) {
            setError('Unit not found.');
            setResolving(false);
            return;
          }
          targetTypeId = typeMatch.id;
          targetTypeData = typeMatch.data;
        }

        if (
          !isListingBillingActive(
            targetTypeData?.billingStatus,
            typeof propData.listingCapacityExpiresAt === 'string'
              ? propData.listingCapacityExpiresAt
              : null
          )
        ) {
          setError('This listing is not active. Payment is required or the paid year has ended.');
          setResolving(false);
          return;
        }

        setTypeId(targetTypeId);
        setTypeData(targetTypeData as GuestPortalListingDoc | null);
        setResolving(false);

        const guideRef = doc(
          db,
          'properties',
          resolvedPropertyId,
          'propertyTypes',
          targetTypeId,
          'houseGuide',
          'data'
        );
        const gemsRef = collection(
          db,
          'properties',
          resolvedPropertyId,
          'propertyTypes',
          targetTypeId,
          'localGems'
        );
        const featuresRef = collection(
          db,
          'properties',
          resolvedPropertyId,
          'propertyTypes',
          targetTypeId,
          'features'
        );

        const guidePromise = getDoc(guideRef);
        const gemsPromise = getDocs(gemsRef);
        const featuresPromise = getDocs(featuresRef);

        const guideDoc = await guidePromise;
        if (guideDoc.exists()) setGuide(guideDoc.data() as Record<string, unknown>);

        const [gemsSnap, featuresSnap] = await Promise.all([gemsPromise, featuresPromise]);
        setGems(gemsSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as { id: string } & Record<string, unknown>));
        setFeatures(featuresSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as { id: string } & Record<string, unknown>));
      } catch (err) {
        console.error("Error loading guest portal:", err);
        setError("Failed to load property data.");
        setResolving(false);
      }
    };
    fetchGuestData();
  }, [propertySlug, typeSlug, typeIdFromQuery]);

  useEffect(() => {
    if (!isMobileFramePreview) return;
    const html = document.documentElement;
    const body = document.body;
    html.classList.add('guest-mobile-frame');
    body.classList.add('guest-mobile-frame');
    return () => {
      html.classList.remove('guest-mobile-frame');
      body.classList.remove('guest-mobile-frame');
    };
  }, [isMobileFramePreview]);

  useEffect(() => {
    if (resolving || error || !property || !typeData) return;
    const canonicalProperty = formatGuestSlug(property.urlSlug);
    const canonicalType = getTypePublicSlug(typeData);
    if (!canonicalProperty || !canonicalType) return;
    if (propertySlug !== canonicalProperty || typeSlug !== canonicalType) {
      const qs = new URLSearchParams(searchParams);
      if (typeId && !qs.has('typeId') && !qs.has('type')) {
        qs.set('typeId', typeId);
      }
      const qsString = qs.toString();
      navigate(
        `/${canonicalProperty}/${canonicalType}${qsString ? `?${qsString}` : ''}`,
        { replace: true }
      );
    }
  }, [
    resolving,
    error,
    property,
    typeData,
    propertySlug,
    typeSlug,
    typeId,
    navigate,
    searchParams,
  ]);

  const showExcursionsPromo = Boolean(listingAreaCtx?.areaId);

  const wifiName = typeData?.wifiName || guide?.wifiName || property?.wifiName;
  const wifiPassword = typeData?.wifiPassword || guide?.wifiPassword || property?.wifiPassword;

  const whatsappHref = useMemo(
    () =>
      buildGuestWhatsAppLink(
        typeData?.whatsapp,
        String(typeData?.propertyTypeName || '').trim() ||
          property?.propertyName ||
          'your stay',
        typeData?.propertyTypeName
      ),
    [typeData?.whatsapp, typeData?.propertyTypeName, property?.propertyName]
  );

  const featuredOnPortal: FeaturedKey[] = Array.isArray(guide?.featuredOnPortal)
    ? (guide.featuredOnPortal as unknown[])
        .filter((k): k is string => typeof k === 'string')
        .filter((k): k is FeaturedKey => !!getFeaturedConfig(k))
        .slice(0, PORTAL_FEATURED_CAP)
    : [];
  const featuredPreviews: FeaturedPreviewsMap =
    guide && typeof guide.previews === 'object' && guide.previews !== null
      ? (guide.previews as FeaturedPreviewsMap)
      : {};
  const heroPhoto = typeData?.photoUrl || property?.photoUrl || '';
  const heroLocation = typeData?.city || typeData?.area || property?.city || property?.area || '';

  const propertyLat = typeData?.latitude ?? property?.latitude;
  const propertyLng = typeData?.longitude ?? property?.longitude;
  const hasPropertyCoords =
    propertyLat != null &&
    propertyLng != null &&
    !Number.isNaN(parseFloat(String(propertyLat))) &&
    !Number.isNaN(parseFloat(String(propertyLng)));

  const googleRating = parseFloat(String(typeData?.googleRating ?? ''));
  const showGoogleRating = !Number.isNaN(googleRating) && googleRating > 0;
  const googleReviewUrl = useMemo(
    () =>
      buildGoogleReviewUrl({
        googlePlaceId: typeData?.googlePlaceId,
        googleMapsUrl: typeData?.googleMapsUrl,
        latitude: propertyLat as string | number | null | undefined,
        longitude: propertyLng as string | number | null | undefined,
        propertyTypeName: typeData?.propertyTypeName,
      }),
    [typeData, propertyLat, propertyLng]
  );

  const mapAreaHint = useMemo(() => {
    const parts = [typeData?.area, typeData?.city, typeData?.country].filter(Boolean);
    return parts.join(', ');
  }, [typeData]);

  const portalDisplayName =
    String(typeData?.propertyTypeName || '').trim() ||
    String(property?.propertyName || '').trim() ||
    'your stay';

  const websiteUrl = useMemo(() => {
    const raw = String(typeData?.listingUrl || property?.listingUrl || '').trim();
    if (!raw) return null;
    return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  }, [typeData?.listingUrl, property?.listingUrl]);

  useGuestPwaManifest(property?.propertyName, typeData?.propertyTypeName);

  const copyWifi = () => {
    if (wifiPassword) {
      navigator.clipboard.writeText(wifiPassword as string);
      setCopiedWifi(true);
      setTimeout(() => setCopiedWifi(false), 2000);
    }
  };

  const gemCategories = Array.from(
    new Set(gems.flatMap((g) => gemCategoryPrimaries(g, [], contentPrimaryLocale, locale)))
  );
  const allGemFilterOptions = ['All', "Host's Picks", '< 5km', 'Day Trips', ...gemCategories];

  const handleGemFilterClick = (filter: string) => {
    if (filter === 'All') {
      setGemFilters(['All']);
      return;
    }
    setGemFilters((prev) => {
      const base = prev.includes('All') ? [] : prev.filter((f) => f !== 'All');
      if (base.includes(filter)) {
        const next = base.filter((f) => f !== filter);
        return next;
      }
      return [...base, filter];
    });
  };

  const filteredGems = useMemo(() => {
    if (gemFilters.length === 0 || gemFilters.includes('All')) return gems;
    return gems.filter((gem) => {
      let matches = false;
      if (gemFilters.includes("Host's Picks") && gem.isLegitPick) matches = true;
      if (gemFilters.includes('< 5km') && Number(gem.distanceKm) < 5) matches = true;
      if (gemFilters.includes('Day Trips') && gem.isDailyTrip) matches = true;
      if (
        gemCategoryPrimaries(gem, [], contentPrimaryLocale, locale).some((cat) =>
          gemFilters.includes(cat)
        )
      ) {
        matches = true;
      }
      return matches;
    });
  }, [gems, gemFilters, contentPrimaryLocale, locale]);

  const gemFilterKey = gemFilters.join('\u0001');

  /** Partner offers always appear on the guest portal home (Local Services). */
  const portalFeatures = useMemo(() => features, [features]);

  const checkoutDateLabel = useMemo(() => {
    const end = preArrivalBooking?.end;
    if (!end) return null;
    const iso = String(end).slice(0, 10);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00`) : new Date(end);
    if (Number.isNaN(date.getTime())) return null;
    return date.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
  }, [preArrivalBooking?.end, locale]);

  const liveLikeLocalHeroUrl = useMemo(() => {
    const scenic = gems.find((gem) => {
      const search = [
        gem.name,
        gem.category,
        ...(Array.isArray(gem.categories) ? gem.categories : []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return (
        gem.photoUrl &&
        /\b(village|harbour|harbor|old town|coast|viewpoint|scenic|landmark|beach)\b/.test(search)
      );
    });
    const picked =
      scenic ||
      gems.find((gem) => gem.isLegitPick && gem.photoUrl) ||
      gems.find((gem) => gem.photoUrl);
    return typeof picked?.photoUrl === 'string' ? picked.photoUrl : undefined;
  }, [gems]);

  const showHomeLocalGems = false;
  const showHomeFloatingActions = false;

  if (resolving) return <GuestPortalLoadingScreen status={t('preparingStay')} />;
  if (error) return (
    <div className="min-h-screen flex items-center justify-center bg-[#F3F4F6] px-6 font-sans">
      <div className="text-center max-w-sm">
        <p className="font-luxury text-xl text-[#051F26] mb-2">Something went wrong</p>
        <p className="text-red-500/90 text-sm">{error}</p>
      </div>
    </div>
  );

  const portalMain = (
    <>
      {typeData ? (
        <GuestAreaPrefetcher
          property={property}
          propertyType={typeData}
          propertyGems={gems}
          propertyFeatures={features}
        />
      ) : null}
    <div className={`${
      isMobileFramePreview ? 'h-[100dvh] max-h-[100dvh] overflow-hidden' : 'min-h-screen'
    } bg-[#F7F7F5] flex flex-col items-center justify-start transition-all duration-500 relative overflow-x-clip font-sans`}>
      <style>
        {`
          .font-luxury { font-family: 'Playfair Display', Georgia, serif; }
          .font-sans { font-family: 'Montserrat', Arial, sans-serif; }
          .hero-text-shadow { text-shadow: 0 2px 28px rgba(0,0,0,0.45); }
        `}
      </style>

      <div className={`guest-mobile w-full transition-all duration-700 ease-in-out bg-[#F7F7F5] overflow-x-clip flex flex-col relative ${
        isMobileFramePreview
          ? // Viewport-sized phone shell: content scrolls inside, nav stays on the visible bottom edge.
            'h-[100dvh] max-h-[100dvh] min-h-0 max-w-none overflow-hidden'
          : isEmbeddedAdminPreview
          ? 'max-w-none min-h-screen'
          : 'max-w-none min-h-screen'
      }`}>
        <div
          className={
            isMobileFramePreview
              ? 'guest-mobile-frame-scroll min-h-0 flex-1 overflow-x-clip overflow-y-auto'
              : 'contents'
          }
        >
        {activeView === 'portal' ? (
          <>
            <GuestPortalHome
              t={t}
              locale={locale}
              setLocale={setLocale}
              localeOptions={localeOptions}
              isMobileFramePreview={isMobileFramePreview}
              propertyName={portalDisplayName}
              propertyTypeName={typeData?.propertyTypeName}
              heroPhoto={heroPhoto}
              heroLocation={heroLocation}
              propertyId={propertyId}
              typeId={typeId}
              googlePlaceId={typeData?.googlePlaceId}
              featuredOnPortal={featuredOnPortal}
              featuredPreviews={featuredPreviews}
              onLiveLikeLocal={openLiveLikeLocal}
              onAssistant={openAssistant}
              showExcursions={showExcursionsPromo}
              onBookArrange={openBook}
              bookArrangeListings={excursionListings}
              bookArrangeCategoryIds={bookArrangeCategoryIds}
              bookArrangeCategoriesLoading={bookArrangeCategoriesLoading}
              liveLikeLocalHeroUrl={liveLikeLocalHeroUrl}
              hasPropertyCoords={hasPropertyCoords}
              onOpenMap={() => setPropertyMapOpen(true)}
              websiteUrl={websiteUrl}
              googleRating={showGoogleRating ? googleRating : undefined}
              googleReviewUrl={googleReviewUrl}
              pwaBanner={
                pwaInstall.showBanner ? (
                  <GuestAddToHomeBanner
                    t={t}
                    canPromptNative={pwaInstall.canPromptNative}
                    onDismiss={pwaInstall.dismiss}
                    onInstall={pwaInstall.promptInstall}
                    propertyLabel={
                      property?.propertyName && typeData?.propertyTypeName
                        ? `${property.propertyName} · ${typeData.propertyTypeName}`
                        : portalDisplayName
                    }
                  />
                ) : null
              }
              showCheckInPromo={showCheckInPromo}
              checkInComplete={checkInComplete}
              checkInContinue={checkInContinue}
              checkInStayLabel={checkInStayLabel}
              onOpenCheckIn={() => setCheckInOpen(true)}
              onRestartCheckIn={canRestartCheckInDates ? handleRestartCheckIn : undefined}
              restartingCheckIn={restartingCheckIn}
              wifiName={brochureCaptureFromQuery ? undefined : (wifiName as string | undefined)}
              wifiPassword={brochureCaptureFromQuery ? undefined : (wifiPassword as string | undefined)}
              copiedWifi={copiedWifi}
              onCopyWifi={copyWifi}
              guide={guide && typeof guide === 'object' ? (guide as Record<string, unknown>) : null}
              checkoutDateLabel={checkoutDateLabel}
              portalFeatures={portalFeatures}
              onServiceDetailOpenChange={setServiceDetailOpen}
              legalFooter={
                <GuestLegalFooter
                  onPrivacyClick={() => setLegalModal('privacy')}
                  onTermsClick={() => setLegalModal('terms')}
                />
              }
            />

            {hasPropertyCoords && (
              <GuestPropertyMapSheet
                open={propertyMapOpen}
                onClose={() => setPropertyMapOpen(false)}
                title={typeData?.propertyTypeName || property?.propertyName || t('mapTitle')}
                subtitle={t('mapSubtitle')}
                addressLine={
                  [typeData?.addressLine, typeData?.area, typeData?.city].filter(Boolean).join(', ') ||
                  undefined
                }
                latitude={propertyLat as string | number}
                longitude={propertyLng as string | number}
                googleMapsUrl={typeData?.googleMapsUrl}
                googlePlaceId={typeData?.googlePlaceId}
                areaHint={mapAreaHint}
                t={t}
              />
            )}

            {showHomeLocalGems && showExcursionsPromo && (
              <GuestExcursionsPromoCard
                locale={locale}
                listings={excursionListings}
                loading={excursionsLoading && excursionListings.length === 0}
                onOpen={() => openBook()}
                t={t}
              />
            )}

            {showHomeLocalGems && gems.length > 0 && (
              <div className={`mx-auto px-5 mt-6 space-y-6 pb-28 relative z-10 ${
                isEmbeddedAdminPreview || isMobileFramePreview ? 'max-w-md' : 'max-w-4xl'
              }`}>
                <div className="flex flex-wrap gap-1.5 pb-4">
                  {allGemFilterOptions.map((filter) => {
                    const isActive =
                      filter === 'All'
                        ? gemFilters.includes('All')
                        : gemFilters.includes(filter);
                    return (
                      <button
                        type="button"
                        key={filter}
                        onClick={() => handleGemFilterClick(filter)}
                        className={`guest-pill whitespace-nowrap transition-all ${
                          isActive
                            ? 'bg-[#0B4F5C] text-white shadow-md'
                            : 'bg-white text-gray-500 border border-gray-200/80 hover:border-[#C5A059]/50 hover:text-[#0B4F5C]'
                        }`}
                      >
                        {filter}
                      </button>
                    );
                  })}
                </div>
                {propertyId && typeId ? (
                  <GuestGemsGrid
                    gems={filteredGems}
                    listKey={gemFilterKey}
                    mapAreaHint={mapAreaHint}
                    propertyId={propertyId}
                    typeId={typeId}
                  />
                ) : null}
              </div>
            )}
          </>
        ) : activeView === 'aiExpert' ? (
          <Suspense fallback={<GuestSubviewFallback />}>
            <AiExpertView
              key={
                liveLikeLocalHandoff
                  ? `llal-${liveLikeLocalHandoff.categories.join(',')}-${liveLikeLocalHandoff.distanceKm ?? ''}-${liveLikeLocalHandoff.locationLabel || ''}`
                  : 'llal-wizard'
              }
              onClose={() => {
                setLiveLikeLocalHandoff(null);
                setActiveView('portal');
              }}
              property={property}
              propertyType={typeData}
              features={features}
              gems={gems}
              locale={locale}
              setLocale={setLocale}
              localeOptions={localeOptions}
              isMobileFramePreview={isMobileFramePreview}
              startHandoff={liveLikeLocalHandoff}
            />
          </Suspense>
        ) : activeView === 'explore' ? (
          <Suspense fallback={<GuestSubviewFallback />}>
            <GuestExplore
              gems={gems}
              categoryOptions={exploreCategoryOptions}
              categoryCatalogDocs={categoryCatalogDocs}
              locationLabel={heroLocation}
              mapAreaHint={mapAreaHint}
              propertyName={portalDisplayName}
              propertyId={propertyId || ''}
              typeId={typeId || ''}
              googlePlaceId={typeData?.googlePlaceId}
              locale={locale}
              setLocale={setLocale}
              localeOptions={localeOptions}
              hasPropertyCoords={hasPropertyCoords}
              onOpenMap={() => setPropertyMapOpen(true)}
              websiteUrl={websiteUrl}
              googleRating={showGoogleRating ? googleRating : undefined}
              googleReviewUrl={googleReviewUrl}
              onOpenSaved={openSavedGems}
              isMobileFramePreview={isMobileFramePreview}
            />
          </Suspense>
        ) : activeView === 'book' ? (
          <Suspense fallback={<GuestSubviewFallback />}>
            <GuestBookArrange
              key={`${bookCategoryId || 'book-all'}:${(bookHandoff?.listingKeys || []).join(',')}:${bookHandoff?.openListingKey || ''}`}
              listings={excursionListings}
              listingsLoading={excursionsLoading}
              propertyId={propertyId || ''}
              typeId={typeId || ''}
              googlePlaceId={typeData?.googlePlaceId}
              locale={locale}
              setLocale={setLocale}
              localeOptions={localeOptions}
              hasPropertyCoords={hasPropertyCoords}
              onOpenMap={() => setPropertyMapOpen(true)}
              websiteUrl={websiteUrl}
              propertyName={portalDisplayName}
              propertyTypeName={typeData?.propertyTypeName}
              whatsappRaw={typeData?.whatsapp}
              locationLabel={heroLocation}
              googleRating={showGoogleRating ? googleRating : undefined}
              googleReviewUrl={googleReviewUrl}
              initialCategoryId={bookCategoryId}
              initialListingKeys={bookHandoff?.listingKeys}
              initialOpenListingKey={bookHandoff?.openListingKey}
              onOverlayOpenChange={setExcursionOverlayOpen}
              isMobileFramePreview={isMobileFramePreview}
              viatorDestinationId={viatorDestinationId}
            />
          </Suspense>
        ) : activeView === 'stay' ? (
          <Suspense fallback={<GuestSubviewFallback />}>
            <GuestStay
              heroPhoto={heroPhoto}
              propertyId={propertyId || ''}
              typeId={typeId || ''}
              googlePlaceId={typeData?.googlePlaceId}
              locale={locale}
              setLocale={setLocale}
              localeOptions={localeOptions}
              hasPropertyCoords={hasPropertyCoords}
              onOpenMap={() => setPropertyMapOpen(true)}
              websiteUrl={websiteUrl}
              googleRating={showGoogleRating ? googleRating : undefined}
              googleReviewUrl={googleReviewUrl}
              wifiName={wifiName as string | undefined}
              wifiPassword={wifiPassword as string | undefined}
              copiedWifi={copiedWifi}
              onCopyWifi={copyWifi}
              guide={guide && typeof guide === 'object' ? (guide as Record<string, unknown>) : null}
              checkoutDateLabel={checkoutDateLabel}
              featuredPreviews={featuredPreviews}
              whatsappHref={whatsappHref}
              onAssistant={openAssistant}
              onOverlayOpenChange={setExcursionOverlayOpen}
              isMobileFramePreview={isMobileFramePreview}
            />
          </Suspense>
        ) : activeView === 'excursions' ? (
          <Suspense fallback={<GuestSubviewFallback />}>
            <GuestExcursions
              propertyId={propertyId}
              typeId={typeId}
              propertyType={(typeData as { country?: string; city?: string } | null) ?? undefined}
              prefetchedListings={excursionListings}
              prefetchedLoading={excursionsLoading}
              onClose={() => setActiveView('portal')}
              onOverlayOpenChange={setExcursionOverlayOpen}
              isMobileFramePreview={isMobileFramePreview}
            />
          </Suspense>
        ) : activeView === 'savedGems' && propertyId && typeId ? (
          <Suspense fallback={<GuestSubviewFallback />}>
            <GuestSavedLocalGems
              propertyId={propertyId}
              typeId={typeId}
              mapAreaHint={mapAreaHint}
              onClose={() => setActiveView('explore')}
              isMobileFramePreview={isMobileFramePreview}
            />
          </Suspense>
        ) : activeView === 'askVailo' ? (
          <Suspense fallback={<GuestSubviewFallback />}>
            <GuestAskVailo
              propertyId={propertyId}
              typeId={typeId}
              property={property}
              propertyType={typeData}
              guide={guide}
              onClose={() => setActiveView('portal')}
              onOpenPrivacy={() => setLegalModal('privacy')}
              onOpenTerms={() => setLegalModal('terms')}
              onOpenReport={() => {
                setActiveView('portal');
                setReportSheetOpen(true);
              }}
              onOpenBookArrange={openBookFromAskVailo}
              onOpenLiveLikeLocal={openLiveLikeLocal}
              mapAreaHint={mapAreaHint}
              isMobileFramePreview={isMobileFramePreview}
            />
          </Suspense>
        ) : (
          <Suspense fallback={<GuestSubviewFallback />}>
            <GuestPropertyAssistant
              propertyId={propertyId}
              typeId={typeId}
              property={property}
              propertyType={typeData}
              guide={guide}
              onClose={() => setActiveView('portal')}
              onOpenPrivacy={() => setLegalModal('privacy')}
              onOpenTerms={() => setLegalModal('terms')}
              onOpenReport={() => {
                setActiveView('portal');
                setReportSheetOpen(true);
              }}
              isMobileFramePreview={isMobileFramePreview}
            />
          </Suspense>
        )}
        </div>

        {!checkInOpen && (
          <GuestPortalBottomNav
            activeTab={
              activeView === 'askVailo'
                ? 'assistant'
                : activeView === 'explore' || activeView === 'savedGems'
                  ? 'explore'
                  : activeView === 'book' || activeView === 'excursions'
                    ? 'book'
                    : activeView === 'stay'
                      ? 'stay'
                      : 'home'
            }
            isMobileFramePreview={isMobileFramePreview}
            onHome={() => {
              setBookCategoryId('');
              setBookHandoff(null);
              setLiveLikeLocalHandoff(null);
              setActiveView('portal');
            }}
            onAssistant={openAskVailo}
            onBook={() => openBook()}
            onExplore={openExplore}
            onStay={openStay}
          />
        )}

        {checkInOpen && propertyId && typeId && property && (
          <div
            className={`${
              isMobileFramePreview ? 'absolute' : 'fixed'
            } inset-0 z-[90] overflow-y-auto bg-[#F8FAFA]`}
          >
            <GuestOpenPreArrivalFlow
              propertyId={propertyId}
              typeId={typeId}
              propertyName={property?.propertyName || 'Property'}
              unitName={typeData?.propertyTypeName || 'Unit'}
              guide={guide && typeof guide === 'object' ? (guide as Record<string, unknown>) : null}
              locale={locale}
              contentPrimaryLocale={contentPrimaryLocale}
              transferOffer={property?.preArrivalTransferOffer as import('../../lib/preArrivalSettings').PreArrivalTransferOffer | null | undefined}
              syncedBookings={
                Array.isArray(typeData?.syncedBookings)
                  ? (typeData.syncedBookings as Array<{
                      id?: string;
                      start?: string;
                      end?: string;
                      guestName?: string;
                      guestPhone?: string;
                      guestWhatsapp?: string;
                      guestEmail?: string;
                      preArrivalComplete?: boolean;
                      preArrivalSubmission?: import('../../lib/syncedBooking').PreArrivalSubmission;
                    }>)
                  : null
              }
              guestSession={guestSession}
              verifyReservationDates={isCalendarSyncEnabled(property)}
              onSessionGranted={handleSessionGranted}
              onSessionCleared={handleSessionCleared}
              onBackToPortal={() => setCheckInOpen(false)}
              backToPortalLabel={t('checkInBackToPortal')}
              onCheckInComplete={markCheckInComplete}
            />
          </div>
        )}
      </div>

      {activeView === 'portal' &&
        whatsappHref &&
        !checkInOpen &&
        !serviceDetailOpen &&
        !excursionOverlayOpen &&
        !propertyMapOpen &&
        !reportSheetOpen &&
        !legalModal && (
        <div
          className={
            isMobileFramePreview
              ? `pointer-events-none fixed ${GUEST_PORTAL_Z.fab} bottom-[calc(5.15rem+env(safe-area-inset-bottom,0px))] right-3 max-md:right-3 md:right-[max(0.75rem,calc((100vw-400px)/2+0.75rem))]`
              : `pointer-events-none fixed bottom-[calc(5.15rem+env(safe-area-inset-bottom,0px))] right-3 ${GUEST_PORTAL_Z.fab}`
          }
        >
          <button
            type="button"
            onClick={() => openExternalUrl(whatsappHref)}
            className="pointer-events-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#25D366] text-white shadow-[0_8px_22px_rgba(37,211,102,0.45)] border border-[#1da851]/45 hover:bg-[#20bd5a] transition-all active:scale-[0.97]"
            aria-label="Contact host on WhatsApp"
          >
            <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
              <path d="M12.04 2C6.58 2 2.15 6.4 2.15 11.83c0 1.99.58 3.85 1.59 5.43L2 22l4.9-1.68A9.86 9.86 0 0 0 12.04 21.7c5.46 0 9.89-4.4 9.89-9.87C21.93 6.4 17.5 2 12.04 2Zm5.5 13.84c-.23.65-1.34 1.2-1.86 1.28-.48.07-1.1.1-1.77-.11-.41-.13-.93-.3-1.6-.59-2.82-1.22-4.66-4.06-4.8-4.25-.14-.19-1.13-1.5-1.13-2.86 0-1.36.71-2.03.96-2.31.25-.28.55-.35.73-.35h.53c.17 0 .4-.06.62.47.23.54.77 1.88.84 2.02.07.14.11.3.02.48-.09.19-.14.3-.27.46-.14.16-.29.35-.41.47-.14.14-.28.29-.12.57.16.28.7 1.15 1.5 1.86 1.03.92 1.9 1.2 2.17 1.34.27.14.43.12.59-.07.16-.19.68-.79.86-1.06.18-.28.36-.23.61-.14.25.09 1.58.75 1.85.88.27.14.45.2.52.31.07.11.07.65-.16 1.3Z" />
            </svg>
          </button>
        </div>
      )}

      {showHomeFloatingActions &&
        activeView === 'portal' &&
        !checkInOpen &&
        !serviceDetailOpen &&
        !excursionOverlayOpen &&
        !propertyMapOpen &&
        !reportSheetOpen &&
        !legalModal && (
        <GuestFloatingActions
          mobileFramePreview={isMobileFramePreview}
          onOpenAssistant={() => setActiveView('assistant')}
          onOpenReport={() => setReportSheetOpen(true)}
          whatsappHref={whatsappHref}
        />
      )}

      {legalModal === 'privacy' && (
        <LegalDocumentModal
          title={t('privacyPolicy')}
          body={platformLegalResolved.privacyPolicy}
          onClose={() => setLegalModal(null)}
        />
      )}
      {legalModal === 'terms' && (
        <LegalDocumentModal
          title={t('termsOfUse')}
          body={platformLegalResolved.termsOfUse}
          onClose={() => setLegalModal(null)}
        />
      )}

      {reportSheetOpen && activeView === 'portal' && propertyId && typeId && (
        <GuestReportIssueSheet
          propertyId={propertyId}
          propertyTypeId={typeId}
          propertyName={property?.propertyName || 'Property'}
          propertyTypeName={typeData?.propertyTypeName || 'Unit'}
          guide={guide as { checkIn?: string; rules?: string; technical?: string; daily?: string; emergency?: string } | null}
          onClose={() => setReportSheetOpen(false)}
        />
      )}
    </div>
    </>
  );

  const portalContent =
    propertyId && typeId ? (
      <GuestAnalyticsProvider propertyId={propertyId} typeId={typeId}>
        <GemImpressionTracker gems={gems}>{portalMain}</GemImpressionTracker>
      </GuestAnalyticsProvider>
    ) : (
      portalMain
    );

  if (isGuestPortalAccessRequired(property) && propertyId && typeId) {
    return (
      <GuestPortalAccessGate
        propertyId={propertyId}
        typeId={typeId}
        inviteToken={inviteTokenFromQuery}
        adminPreview={adminPreviewFromQuery}
        onSessionGranted={handleSessionGranted}
      >
        {portalContent}
      </GuestPortalAccessGate>
    );
  }

  return portalContent;
}

export default function GuestPortal() {
  const [searchParams] = useSearchParams();
  const langFromUrl = searchParams.get('lang');
  const [sessionLocale, setSessionLocale] = useState<string | null>(langFromUrl);
  const [contentLocaleSettings, setContentLocaleSettings] =
    useState<PropertyContentLocaleSettings | null>(null);

  return (
    <GuestLocaleProvider
      sessionGuestLocale={sessionLocale ?? langFromUrl}
      contentEnabledLocales={contentLocaleSettings?.enabledLocales}
      contentPrimaryLocale={contentLocaleSettings?.primaryLocale}
      contentReviewedLocales={contentLocaleSettings?.reviewedLocales}
    >
      <GuestPortalPage
        onSessionLocale={setSessionLocale}
        onContentLocaleSettings={setContentLocaleSettings}
      />
    </GuestLocaleProvider>
  );
}