import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  BookOpen,
  Baby,
  CalendarDays,
  Car,
  Check,
  ChevronRight,
  Clock,
  Compass,
  Copy,
  Eye,
  EyeOff,
  Flower2,
  Globe,
  List,
  LayoutGrid,
  MapPin,
  PartyPopper,
  Shield,
  ShoppingBag,
  Sparkles,
  Star,
  Trophy,
  UtensilsCrossed,
  Wifi,
  type LucideIcon,
} from 'lucide-react';
import GuestLanguageMenu from './GuestLanguageMenu';
import PropertyEssentials from './PropertyEssentials';
import GuestWrongDatesConfirmDialog from './GuestWrongDatesConfirmDialog';
import GuestLocalServices, { type GuestPortalFeature } from './GuestLocalServices';
import MirroredPhotoImg from '../shared/MirroredPhotoImg';
import { openExternalUrl } from '../../lib/geocoding';
import { getGuideTextValue } from '../../lib/houseGuideLocales';
import { useGuestLocale } from '../../context/GuestLocaleContext';
import { ARRANGE_AND_BOOK_CATEGORIES } from '../../lib/arrangeAndBook';
import { offeringMatchesArrangeAndBook } from '../../lib/excursionCategories';
import type { GuestExcursionListing } from '../../lib/guestExcursions';
import type { FeaturedKey, FeaturedPreviewsMap } from '../../lib/houseGuidePortal';
import type { GuestLocale, GuestLocaleKey } from '../../lib/guestLocale';
import { sharedGuestHomeTileHeight } from '../../lib/guestHomeTiles';

type LocaleOption = { code: string; label: string; nativeLabel: string };

type Props = {
  t: (key: GuestLocaleKey) => string;
  locale: GuestLocale;
  setLocale: (locale: GuestLocale) => void;
  localeOptions: LocaleOption[];
  isMobileFramePreview: boolean;
  propertyName?: string;
  propertyTypeName?: string;
  heroPhoto: string;
  heroLocation: string;
  propertyId: string | null;
  typeId: string | null;
  googlePlaceId?: string;
  featuredOnPortal: FeaturedKey[];
  featuredPreviews: FeaturedPreviewsMap;
  onLiveLikeLocal: () => void;
  onAssistant: () => void;
  showExcursions: boolean;
  onBookArrange: (categoryId?: string) => void;
  bookArrangeListings?: GuestExcursionListing[];
  /** Pre-resolved category ids (cache / summary / home listings). */
  bookArrangeCategoryIds?: string[];
  bookArrangeCategoriesLoading?: boolean;
  liveLikeLocalHeroUrl?: string;
  hasPropertyCoords: boolean;
  onOpenMap: () => void;
  websiteUrl: string | null;
  googleRating?: number;
  googleReviewUrl?: string | null;
  pwaBanner: ReactNode;
  showCheckInPromo: boolean;
  checkInComplete: boolean;
  checkInContinue: boolean;
  /** Stay range shown after check-in, e.g. 15/06/2026 → 22/06/2026 */
  checkInStayLabel?: string | null;
  onOpenCheckIn: () => void;
  /** Restart from date lookup (wrong dates) — clears admin guest-created stay when applicable. */
  onRestartCheckIn?: () => void;
  restartingCheckIn?: boolean;
  wifiName?: string;
  wifiPassword?: string;
  copiedWifi: boolean;
  onCopyWifi: () => void;
  guide?: Record<string, unknown> | null;
  checkoutDateLabel?: string | null;
  portalFeatures: GuestPortalFeature[];
  onServiceDetailOpenChange: (open: boolean) => void;
  legalFooter?: ReactNode;
  areaCountry?: string | null;
  areaId?: string | null;
};

function extractTimeFromText(text: string, allowBareHour = false): string | null {
  const time = String.raw`\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?`;
  const range = text.match(new RegExp(`(${time})\\s*(?:[-–—]|to|until)\\s*(${time})`, 'i'));
  if (range) return `${range[1].trim()} – ${range[2].trim()}`;

  const single = text.match(
    /\b(\d{1,2}:\d{2}\s*(?:[ap]\.?m\.?)?|\d{1,2}\s*(?:[ap]\.?m\.?))\b/i
  );
  if (single?.[1]) return single[1].trim();

  if (allowBareHour) {
    const bare = text.match(/\b([01]?\d|2[0-3])\b/);
    if (bare?.[1]) return bare[1];
  }
  return null;
}

function extractCheckoutTime(text: string, allowUnlabelled: boolean): string | null {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return null;

  const checkoutContext = clean.match(
    /(?:check\s*[- ]?\s*out|departure|departing|vacate|leaving|abreise|auschecken|départ|partenza|salida|αναχώρηση)[^.!?]{0,100}/gi
  );
  for (const segment of checkoutContext || []) {
    const value = extractTimeFromText(segment, true);
    if (value) return value;
  }

  return allowUnlabelled ? extractTimeFromText(clean) : null;
}

const GLASS =
  'relative z-30 flex items-center justify-center h-10 w-10 min-h-[40px] min-w-[40px] rounded-full bg-[#0A2F32]/45 backdrop-blur-md border border-[#D4B57A]/35 ring-1 ring-inset ring-white/10 text-white shadow-[0_4px_14px_rgba(0,0,0,0.18)] hover:bg-[#0A2F32]/60 transition-all';

function bookArrangeCategoryIcon(id: string): LucideIcon {
  switch (id) {
    case 'experiences':
      return Compass;
    case 'transport':
      return Car;
    case 'food_dining':
      return UtensilsCrossed;
    case 'wellness':
      return Flower2;
    case 'at_the_villa':
      return Sparkles;
    case 'family':
      return Baby;
    case 'celebrations':
      return PartyPopper;
    case 'vip_luxury':
      return Star;
    case 'everyday_needs':
      return ShoppingBag;
    default:
      return Compass;
  }
}

export default function GuestPortalHome(props: Props) {
  const {
    t,
    locale,
    setLocale,
    localeOptions,
    isMobileFramePreview,
    propertyName,
    propertyTypeName,
    heroPhoto,
    heroLocation,
    propertyId,
    typeId,
    googlePlaceId,
    featuredOnPortal,
    featuredPreviews,
    onLiveLikeLocal,
    onAssistant,
    onBookArrange,
    bookArrangeListings = [],
    bookArrangeCategoryIds,
    bookArrangeCategoriesLoading = false,
    liveLikeLocalHeroUrl,
    hasPropertyCoords,
    onOpenMap,
    websiteUrl,
    googleRating,
    googleReviewUrl,
    pwaBanner,
    showCheckInPromo,
    checkInComplete,
    checkInContinue,
    checkInStayLabel,
    onOpenCheckIn,
    onRestartCheckIn,
    restartingCheckIn,
    wifiName,
    wifiPassword,
    copiedWifi,
    onCopyWifi,
    guide,
    checkoutDateLabel,
    portalFeatures,
    onServiceDetailOpenChange,
    legalFooter,
    areaCountry,
    areaId,
  } = props;

  const { contentPrimaryLocale } = useGuestLocale();
  const [wifiVisible, setWifiVisible] = useState(false);
  const [thingsOpen, setThingsOpen] = useState(false);
  const [featuresExpanded, setFeaturesExpanded] = useState(false);
  const [wrongDatesConfirmOpen, setWrongDatesConfirmOpen] = useState(false);
  const column = 'w-full max-w-[576px]';
  const contentPadding = 'px-[clamp(18px,6.6vw,38px)]';

  const checkoutWindow = useMemo(() => {
    if (!guide) return null;
    const checkoutTexts = [
      getGuideTextValue(guide, 'checkoutInfo', locale, contentPrimaryLocale),
      getGuideTextValue(guide, 'checkoutInfo', contentPrimaryLocale, contentPrimaryLocale),
    ];
    const arrivalTexts = [
      getGuideTextValue(guide, 'arrivalInfo', locale, contentPrimaryLocale),
      getGuideTextValue(guide, 'arrivalInfo', contentPrimaryLocale, contentPrimaryLocale),
    ];

    for (const text of checkoutTexts) {
      const value = extractCheckoutTime(text, true);
      if (value) return value;
    }
    for (const text of arrivalTexts) {
      const value = extractCheckoutTime(text, false);
      if (value) return value;
    }
    return null;
  }, [guide, locale, contentPrimaryLocale]);

  const bookArrangeCategories = useMemo(() => {
    if (bookArrangeCategoryIds?.length) {
      const idSet = new Set(bookArrangeCategoryIds);
      return ARRANGE_AND_BOOK_CATEGORIES.filter((cat) => idSet.has(cat.id));
    }
    return ARRANGE_AND_BOOK_CATEGORIES.filter((cat) =>
      bookArrangeListings.some((listing) =>
        offeringMatchesArrangeAndBook(listing.excursion.categories, cat.id)
      )
    );
  }, [bookArrangeCategoryIds, bookArrangeListings]);

  const showBookArrangeSection =
    bookArrangeCategories.length > 0 || bookArrangeCategoriesLoading;

  const showLanguage = localeOptions.length > 1;
  const tilesRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const grid = tilesRef.current;
    if (!grid) return;

    let applying = false;
    const apply = () => {
      if (applying) return;
      applying = true;
      const tiles = Array.from(grid.querySelectorAll<HTMLElement>(':scope > [data-guest-home-tile]'));
      tiles.forEach((tile) => {
        tile.style.height = 'auto';
        tile.style.minHeight = '0px';
      });
      const nextHeight = sharedGuestHomeTileHeight(
        tiles.map((tile) => tile.getBoundingClientRect().height)
      );
      const next = `${nextHeight}px`;
      tiles.forEach((tile) => {
        tile.style.height = next;
        tile.style.minHeight = next;
      });
      applying = false;
    };

    apply();
    const observer = new ResizeObserver(() => apply());
    observer.observe(grid);
    window.addEventListener('resize', apply);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', apply);
    };
  }, [
    showCheckInPromo,
    checkInComplete,
    checkInContinue,
    locale,
    liveLikeLocalHeroUrl,
    heroPhoto,
    checkInStayLabel,
  ]);

  const checkInCardSubtitle = checkInComplete
    ? checkInStayLabel || t('checkInPromoDoneTitle')
    : checkInContinue
      ? t('checkInPromoContinue')
      : t('checkInHomeSub');

  return (
    <>
      <section
        className="relative z-10 mx-auto w-full max-w-[576px]"
        data-guest-portal-home="1"
      >
        <div
          className={`relative bg-[#F7F7F5] ${
            isMobileFramePreview ? 'md:rounded-t-[30px] overflow-hidden' : ''
          }`}
        >
          <div className="absolute inset-0 z-0 min-h-[212px] overflow-hidden">
            {heroPhoto ? (
              <MirroredPhotoImg
                src={heroPhoto}
                alt={propertyTypeName || propertyName || 'Your stay'}
                className="w-full h-full object-cover object-[center_32%]"
                mirrorContext={
                  propertyId && typeId
                    ? { propertyId, propertyTypeId: typeId, googlePlaceId }
                    : undefined
                }
                fallback={<div className="w-full h-full bg-gradient-to-br from-[#0A3D3A] via-[#08332F] to-[#041C1E]" />}
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-[#0A3D3A] via-[#08332F] to-[#041C1E]" />
            )}
            <div className="absolute inset-0 bg-gradient-to-b from-[#041C1E]/50 via-[#041C1E]/5 to-[#041C1E]/20" />
          </div>

          <div className={`relative z-10 mx-auto min-h-[212px] px-3 pt-3 pb-4 flex flex-col ${column}`}>
            <div className="hidden">{pwaBanner}</div>

            <div className="grid grid-cols-[1fr_auto_1fr] items-center">
              <div className="justify-self-start">
                {googleReviewUrl && googleRating != null && googleRating > 0 && (
                  <GoogleRatingButton rating={googleRating} reviewUrl={googleReviewUrl} />
                )}
              </div>
              <img
                src="/vailoLogo.png"
                alt="Vailo"
                className="h-9 w-[5.5rem] object-contain drop-shadow-[0_2px_8px_rgba(0,0,0,0.35)]"
              />
              <div className="justify-self-end flex items-center gap-1.5">
                {showLanguage && (
                  <GuestLanguageMenu
                    locale={locale}
                    onChange={setLocale}
                    options={localeOptions}
                    compact
                  />
                )}
                <button
                  type="button"
                  onClick={() => hasPropertyCoords && onOpenMap()}
                  disabled={!hasPropertyCoords}
                  className={`${GLASS} disabled:opacity-40 disabled:pointer-events-none`}
                  aria-label={t('map')}
                >
                  <MapPin size={15} className="text-[#E8D5A8]" />
                </button>
                {websiteUrl && (
                  <button
                    type="button"
                    onClick={() => openExternalUrl(websiteUrl)}
                    className={GLASS}
                    aria-label="Website"
                  >
                    <Globe size={15} className="text-[#E8D5A8]" />
                  </button>
                )}
              </div>
            </div>

            <div className="mt-5 mb-5 text-center hero-text-shadow">
              <p className="text-[12px] font-semibold uppercase tracking-[0.28em] text-[#D4B57A] mb-1.5">
                {t('welcomeTo')}
              </p>
              <h1 className="font-luxury text-[2.35rem] text-white leading-[0.95] font-medium tracking-[-0.025em]">
                {propertyName}
              </h1>
              {heroLocation && (
                <p className="text-white/90 text-[14px] mt-2 flex items-center justify-center gap-1.5">
                  <MapPin size={14} className="text-[#D4B57A] shrink-0" /> {heroLocation}
                </p>
              )}
            </div>
          </div>
        </div>
      </section>

      <div className={`mx-auto relative z-20 -mt-5 flex flex-col gap-3 pb-[calc(5rem+env(safe-area-inset-bottom,0px))] ${column} ${contentPadding}`}>
        <div
          ref={tilesRef}
          data-guest-home-tiles="1"
          className="grid grid-cols-2 gap-3 items-stretch [&>*]:min-w-0"
        >
          {showCheckInPromo && (
            <CheckInPromoCard
              title={t('checkInHomeTitle')}
              cta={checkInCardSubtitle}
              unlock={checkInComplete ? t('checkInPromoDoneSub') : t('checkInHomeUnlock')}
              trust={t('checkInHomeTrust')}
              photoUrl={heroPhoto}
              onClick={onOpenCheckIn}
            />
          )}
          <DestinationCard
            title={t('liveLikeLocalHero')}
            subtitle={t('liveLikeLocalHomeSub')}
            photoUrl={liveLikeLocalHeroUrl || heroPhoto}
            onClick={() => onLiveLikeLocal()}
            tileId="live-like-local"
          />
          <DestinationCard
            title={t('bookArrangeHomeTitle')}
            subtitle={t('bookArrangeHomeSub')}
            photoUrl="/portal-book-arrange-hero.png"
            onClick={() => onBookArrange()}
            tileId="experiences"
          />
          <DestinationCard
            title={t('assistantProperty')}
            subtitle={t('assistantPropertySub')}
            photoUrl="/portal-ai-chatbot-hero.png"
            onClick={onAssistant}
            tileId="ai-assistant"
          />
        </div>

        {showCheckInPromo && checkInComplete && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border border-white/15 bg-[#004845]/88 px-3.5 py-2.5 text-[13px] text-white/90 shadow-[0_8px_18px_-12px_rgba(4,28,30,0.5)]">
            <span className="inline-flex min-w-0 items-center gap-2 font-medium">
              <CalendarDays size={14} className="shrink-0 text-[#D4B57A]" />
              <span className="shrink-0 text-white/75">{t('checkInPromoTitle')}</span>
              {checkInStayLabel && (
                <>
                  <span className="text-[#D4B57A]/65" aria-hidden>
                    ·
                  </span>
                  <span className="truncate tabular-nums text-white/90">{checkInStayLabel}</span>
                </>
              )}
            </span>
            {onRestartCheckIn && (
              <button
                type="button"
                onClick={() => setWrongDatesConfirmOpen(true)}
                disabled={restartingCheckIn}
                className="shrink-0 text-[12px] font-semibold text-[#D4B57A] underline underline-offset-2 hover:text-[#E7C46F] disabled:opacity-60"
              >
                {restartingCheckIn ? '…' : t('checkInWrongDates')}
              </button>
            )}
          </div>
        )}

        <section className="pt-3">
          <p className="text-[12px] font-semibold uppercase tracking-[0.22em] text-[#C4A574] mb-3">
            Your stay
          </p>
          <div className="grid grid-cols-1 gap-3">
            {wifiName && (
              <div className="min-h-[80px] rounded-[0.9rem] border border-[#EEEAE3] bg-white px-2.5 py-2.5 flex items-center gap-2.5 shadow-[0_8px_22px_-15px_rgba(10,47,50,0.28)]">
                <span className="h-10 w-10 rounded-full bg-[#F1EDE5] text-[#0A3330] flex items-center justify-center shrink-0">
                  <Wifi size={18} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold text-[#0A2F32] leading-tight whitespace-nowrap">Wi-Fi</p>
                  <p className="text-[12px] text-[#5F5B54] truncate mt-0.5">{wifiName}</p>
                  {wifiPassword && (
                    <p className="text-[12px] tracking-[0.18em] text-[#0A2F32] truncate mt-0.5">
                      {wifiVisible ? wifiPassword : '••••••••'}
                    </p>
                  )}
                </div>
                {wifiPassword && (
                  <div className="flex items-center gap-0">
                    <button
                      type="button"
                      onClick={() => setWifiVisible((v) => !v)}
                      className="p-1 rounded-lg text-[#0A3330] hover:bg-[#0A3330]/5"
                      aria-label={wifiVisible ? 'Hide password' : 'Show password'}
                    >
                      {wifiVisible ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                    <button
                      type="button"
                      onClick={onCopyWifi}
                      className={`p-1 rounded-lg ${copiedWifi ? 'text-emerald-600' : 'text-[#0A3330] hover:bg-[#0A3330]/5'}`}
                      aria-label="Copy Wi-Fi password"
                    >
                      {copiedWifi ? <Check size={14} /> : <Copy size={14} />}
                    </button>
                  </div>
                )}
              </div>
            )}
            {checkoutWindow && (
              <div className="min-h-[80px] rounded-[0.9rem] border border-[#EEEAE3] bg-white px-2.5 py-2.5 flex items-center gap-2.5 shadow-[0_8px_22px_-15px_rgba(10,47,50,0.28)]">
                <span className="h-10 w-10 rounded-full bg-[#F1EDE5] text-[#0A3330] flex items-center justify-center shrink-0">
                  <Clock size={18} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold text-[#0A2F32] leading-tight whitespace-nowrap">Check-out</p>
                  <p className="text-[12px] text-[#0A2F32] truncate mt-1">
                    {checkoutWindow}
                  </p>
                  {checkoutDateLabel && (
                    <p className="text-[11px] text-[#9A968E] mt-0.5">{checkoutDateLabel}</p>
                  )}
                </div>
                <ChevronRight size={14} className="text-[#AAA69F] shrink-0" />
              </div>
            )}
          </div>
          {featuredOnPortal.length > 0 && (
            <div className="mt-3 rounded-[1rem] border border-[#EEEAE3] bg-white shadow-[0_8px_22px_-14px_rgba(10,47,50,0.28)] overflow-hidden">
              <button
                type="button"
                onClick={() => setThingsOpen((open) => !open)}
                className="w-full flex items-center gap-3 px-3 py-3 text-left"
                aria-expanded={thingsOpen}
              >
                <span className="h-10 w-10 rounded-xl bg-[#F7F3EC] text-[#0A3330] flex items-center justify-center shrink-0">
                  <BookOpen size={17} />
                </span>
                <span className="min-w-0 flex-1">
                  <p className="text-[15px] font-semibold text-[#0A2F32]">{t('thingsToKnow')}</p>
                  <p className="text-[13px] text-[#7A7266] leading-snug">
                    Check-in, Supermarkets, Bakeries, House rules and more.
                  </p>
                </span>
                <ChevronRight
                  size={16}
                  className={`text-[#9A968E] transition-transform ${thingsOpen ? 'rotate-90' : ''}`}
                />
              </button>
              {thingsOpen && (
                <div className="border-t border-[#EEE9E0] px-3 pb-1">
                  <PropertyEssentials
                    hideHeader
                    featuredOnPortal={featuredOnPortal}
                    previews={featuredPreviews}
                    guideData={guide || undefined}
                    onAskAssistant={onAssistant}
                  />
                </div>
              )}
            </div>
          )}
        </section>

        {portalFeatures.length > 0 && (
          <section className="pt-2">
            <div className="flex items-end justify-between gap-3 mb-3">
              <p className="text-[12px] font-semibold uppercase tracking-[0.22em] text-[#C4A574]">
                Host&apos;s Features
              </p>
              {portalFeatures.length > 2 && (
                <button
                  type="button"
                  onClick={() => setFeaturesExpanded((v) => !v)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#EEEAE3] bg-white text-[#0A3330] shadow-[0_4px_12px_-8px_rgba(10,47,50,0.28)] hover:border-[#C5A059]/40 hover:text-[#0A2F32] transition-colors"
                  aria-expanded={featuresExpanded}
                  aria-label={featuresExpanded ? 'Show feature cards' : 'Show feature list'}
                  title={featuresExpanded ? 'Show cards' : 'Show list'}
                >
                  {featuresExpanded ? (
                    <LayoutGrid size={18} strokeWidth={1.9} />
                  ) : (
                    <List size={18} strokeWidth={1.9} />
                  )}
                </button>
              )}
            </div>
            <GuestLocalServices
              layout="carousel"
              carouselExpanded={featuresExpanded}
              features={portalFeatures}
              propertyName={propertyName || 'your stay'}
              propertyTypeName={propertyTypeName}
              onDetailOpenChange={onServiceDetailOpenChange}
              mirrorContext={{
                country: areaCountry,
                areaId,
                propertyId,
                propertyTypeId: typeId,
              }}
            />
          </section>
        )}

        {showBookArrangeSection && (
          <section className="pt-2">
            <p className="text-[12px] font-semibold uppercase tracking-[0.22em] text-[#C4A574] mb-3">
              Book & Arrange
            </p>
            <div className="grid grid-cols-5 gap-x-1.5 gap-y-3 px-0.5">
              {bookArrangeCategoriesLoading && bookArrangeCategories.length === 0
                ? [0, 1, 2, 3].map((i) => (
                    <div key={i} className="min-w-0 flex flex-col items-center gap-1.5" aria-hidden>
                      <span className="flex h-12 w-12 shrink-0 animate-pulse rounded-full bg-[#E8E4DC]" />
                      <span className="h-2.5 w-10 animate-pulse rounded bg-[#E8E4DC]" />
                    </div>
                  ))
                : bookArrangeCategories.map((cat) => {
                    const Icon = bookArrangeCategoryIcon(cat.id);
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => onBookArrange(cat.id)}
                        className="min-w-0 flex flex-col items-center gap-1.5"
                      >
                        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#EEEAE3] bg-white text-[#0A3330] shadow-[0_4px_14px_rgba(0,0,0,0.12)]">
                          <Icon size={18} strokeWidth={1.6} />
                        </span>
                        <span className="w-full px-0.5 text-[10px] font-semibold text-[#0A2F32] text-center leading-[1.15] line-clamp-2 break-words hyphens-auto">
                          {cat.label}
                        </span>
                      </button>
                    );
                  })}
            </div>
          </section>
        )}

        {legalFooter}
      </div>

      <GuestWrongDatesConfirmDialog
        open={wrongDatesConfirmOpen}
        busy={restartingCheckIn}
        t={t}
        onCancel={() => setWrongDatesConfirmOpen(false)}
        onConfirm={() => {
          setWrongDatesConfirmOpen(false);
          onRestartCheckIn?.();
        }}
      />
    </>
  );
}

function GoogleRatingButton({
  rating,
  reviewUrl,
}: {
  rating: number;
  reviewUrl: string;
}) {
  return (
    <button
      type="button"
      onClick={() => openExternalUrl(reviewUrl)}
      className="relative z-30 flex h-10 min-h-[40px] items-center gap-1.5 rounded-full border border-[#D4B57A]/35 bg-[#0A2F32]/55 px-2.5 text-white shadow-[0_4px_14px_rgba(0,0,0,0.18)] ring-1 ring-inset ring-white/10 backdrop-blur-md transition-all hover:bg-[#0A2F32]/70"
      aria-label={`Google rating ${rating.toFixed(1)}. Open Google reviews`}
    >
      <GoogleMark />
      <span className="text-[13px] font-semibold tabular-nums">{rating.toFixed(1)}</span>
      <Star size={10} className="fill-[#E7C46F] text-[#E7C46F]" />
    </button>
  );
}

function GoogleMark() {
  return (
    <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" aria-hidden>
      <path fill="#4285F4" d="M22.6 12.3c0-.8-.1-1.5-.2-2.3H12v4.3h5.9a5 5 0 0 1-2.2 3.3v2.8h3.6c2.1-2 3.3-4.8 3.3-8.1Z" />
      <path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.6l-3.6-2.8c-1 .7-2.2 1.1-3.7 1.1a6.5 6.5 0 0 1-6.2-4.5H2.2V17A11 11 0 0 0 12 23Z" />
      <path fill="#FBBC05" d="M5.8 14.2a6.5 6.5 0 0 1 0-4.2V7.1H2.2A11 11 0 0 0 1 12c0 1.8.4 3.5 1.2 5l3.6-2.8Z" />
      <path fill="#EA4335" d="M12 5.4c1.6 0 3.1.5 4.2 1.6l3.2-3.1A10.7 10.7 0 0 0 2.2 7.1L5.8 10A6.5 6.5 0 0 1 12 5.4Z" />
    </svg>
  );
}

function CheckInPromoCard({
  title,
  cta,
  unlock,
  trust,
  photoUrl,
  onClick,
}: {
  title: string;
  cta: string;
  unlock: string;
  trust: string;
  photoUrl?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-guest-home-tile="check-in"
      aria-label={`${title}. ${cta}. ${unlock}`}
      className="relative isolate h-full w-full min-h-[140px] min-w-0 overflow-hidden rounded-[0.7rem] border border-[#C5A059]/45 bg-[#004845] px-2.5 py-2 text-left shadow-[0_10px_24px_-14px_rgba(4,28,30,0.5)]"
    >
      {photoUrl ? (
        <img
          src={photoUrl}
          alt=""
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-20 h-full w-full object-cover object-center opacity-[0.16] mix-blend-luminosity"
        />
      ) : null}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 bg-[linear-gradient(105deg,rgba(0,72,69,0.98)_0%,rgba(0,72,69,0.9)_52%,rgba(0,54,53,0.82)_100%)]"
      />
      <span className="relative z-10 flex h-full flex-col">
        <span className="flex items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#C5A059] text-white">
            <Trophy size={14} />
          </span>
          <span className="min-w-0 text-[13px] font-semibold leading-tight text-[#D4B57A]">
            {title}
          </span>
        </span>
        <span className="mt-2 flex w-full items-center justify-center rounded-lg bg-[#E7C46F] px-1.5 py-2 text-center text-[12px] font-medium leading-tight text-[#0A2F32]">
          <span>{cta.replace(/-/g, '\u2011')}</span>
          <ChevronRight size={13} className="ml-0.5 shrink-0" />
        </span>
        <span className="sr-only">{unlock.replace(/-/g, '\u2011')}</span>
        <span className="mt-auto pt-1.5">
          <span className="inline-flex items-start gap-1 text-[11px] font-medium leading-tight text-white/60">
            <Shield size={11} className="mt-px shrink-0 text-[#7FC3BD]" />
            <span>{trust.replace(/-/g, '\u2011')}</span>
          </span>
        </span>
      </span>
    </button>
  );
}

function DestinationCard({
  title,
  subtitle,
  detail,
  photoUrl,
  icon,
  onClick,
  tileId,
}: {
  title: string;
  subtitle: string;
  detail?: string;
  photoUrl?: string;
  icon?: ReactNode;
  onClick: () => void;
  tileId: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-guest-home-tile={tileId}
      className="relative h-full w-full min-h-[140px] min-w-0 rounded-[0.7rem] overflow-hidden border border-white/60 text-left shadow-[0_10px_24px_-14px_rgba(4,28,30,0.5)]"
    >
      {photoUrl ? (
        <img src={photoUrl} alt="" className="absolute inset-0 w-full h-full object-cover" />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-[#0A3D3A] to-[#041C1E]" />
      )}
      {/* Darker full-card mask + top veil for readable title/subtitle */}
      <div aria-hidden className="absolute inset-0 bg-[#041C1E]/38" />
      <div
        aria-hidden
        className="absolute inset-0 bg-[linear-gradient(180deg,rgba(0,0,0,0.78)_0%,rgba(0,0,0,0.45)_28%,rgba(4,20,22,0.18)_58%,rgba(4,20,22,0.28)_100%)]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[58%] bg-[radial-gradient(120%_90%_at_50%_0%,rgba(0,0,0,0.72)_0%,rgba(0,0,0,0.35)_48%,transparent_78%)]"
      />
      {icon ? (
        <span className="absolute top-2.5 left-2.5 h-[22px] w-[22px] rounded-[0.55rem] bg-[#C5A059] text-white flex items-center justify-center shadow-[0_4px_12px_rgba(197,160,89,0.35)]">
          {icon}
        </span>
      ) : null}
      <span className="absolute top-2.5 left-2.5 right-2.5 drop-shadow-[0_2px_10px_rgba(0,0,0,0.55)]">
        <span className="block font-luxury text-white text-[16px] leading-tight break-words [text-shadow:0_1px_2px_rgba(0,0,0,0.55)]">
          {title}
        </span>
        <span className="mt-0.5 line-clamp-2 text-white/92 text-[12px] leading-snug break-words [text-shadow:0_1px_2px_rgba(0,0,0,0.5)]">
          {subtitle}
        </span>
        {detail ? (
          <span className="block text-white/92 text-[12px] leading-snug [text-shadow:0_1px_2px_rgba(0,0,0,0.5)]">
            {detail}
          </span>
        ) : null}
      </span>
      <span className="absolute bottom-2.5 right-2.5 h-7 w-7 rounded-full border border-[#D9B459] bg-[#073D3B]/45 text-[#E5BD62] flex items-center justify-center backdrop-blur-sm">
        <ChevronRight size={15} />
      </span>
    </button>
  );
}
