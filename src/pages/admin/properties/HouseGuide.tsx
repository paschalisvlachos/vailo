import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import type { PropertyOutletContext } from './PropertyLayout';
import { collection, doc, onSnapshot, setDoc } from 'firebase/firestore';
import type { LucideIcon } from 'lucide-react';
import { db } from '../../../lib/firebase';
import { 
  Building, BookOpen, Key, ScrollText, Zap, Lightbulb, Thermometer, 
  Droplets, BedDouble, ChefHat, Flame, Waves, Wifi, WashingMachine, 
  Trash2, ShieldAlert, Sparkles, Box, Wrench, MessageCircleQuestion,
  Loader2, Save, Plus, MapPin, CheckCircle2, Circle, ArrowRight, X, Edit3,
  Star, Link2, ShoppingBag, Car, Info,
} from 'lucide-react';
import {
  PORTAL_FEATURED_CAP,
  buildSourceTextForFeaturedKey,
  featuredKeyForPrimaryCategory,
  featuredKeyHasPortalContent,
  getFeaturedConfig,
  normalizeFeaturedOnPortal,
  pairedFeaturedKeyForCategory,
  shortContentHash,
  type FeaturedKey,
  resolveFeaturedDigestForPortal,
  type FeaturedPreviewRecord,
  type FeaturedPreviewsMap,
} from '../../../lib/houseGuidePortal';
import { generateFeaturedPreview } from '../../../lib/houseGuidePreviewAi';
import { useToast } from '../../../context/ToastContext';
import ContentLocaleTabs from '../../../components/admin/ContentLocaleTabs';
import { usePlatformLanguages } from '../../../hooks/usePlatformLanguages';
import { translateContentFields } from '../../../lib/adminContentTranslate';
import { usePropertyContentLocaleSettings } from '../../../hooks/usePropertyContentLocaleSettings';
import { usePropertyListingQuery } from '../../../hooks/usePropertyListingQuery';
import {
  resolveFeaturedPreviewLine,
  normalizeLocaleCode,
} from '../../../lib/propertyContentLocales';
import {
  getGuideTextValue,
  hydrateGuideFormDataFromFirestore,
  serializeGuideCategoryForSave,
  serializeGuideFormDataForSave,
  setGuideTextInFormData,
} from '../../../lib/houseGuideLocales';
import {
  HOUSE_GUIDE_CATEGORIES,
  fieldsForHouseGuideCategoryId,
} from '../../../lib/houseGuideCategories';
import {
  emptyGuideEmergencyPin,
  emptyGuidePlacePin,
  type GuideEmergencyPin,
  type GuidePlacePin,
} from '../../../lib/houseGuidePlacePins';
import MirroredPhotoImg from '../../../components/shared/MirroredPhotoImg';
import { Languages } from 'lucide-react';
import AdminPageHeader, {
  AdminBadge,
  AdminButton,
  AdminCard,
  AdminEmptyState,
  AdminInput,
  AdminLabel,
  AdminSelect,
} from '../../../components/admin/AdminPageHeader';
import HouseGuideImportPanel from '../../../components/admin/HouseGuideImportPanel';
import {
  buildListingOnboardingSeedText,
  takeWizardOnboardingSeed,
  type WizardListingDraft,
} from '../../../lib/wizardListingOnboarding';

// --- TYPE DEFINITIONS ---
type Device = { room: string; device: string; brand: string; model: string };
type FAQ = { question: string; answer: string };
type ArrayItem = Device | GuidePlacePin | GuideEmergencyPin | FAQ;

type FormData = Record<string, string | ArrayItem[] | undefined>;

type PropertyType = {
  id: string;
  propertyTypeName?: string;
  urlSlug?: string;
  googleMapsUrl?: string;
  listingUrl?: string;
  airbnbUrl?: string;
  bookingUrl?: string;
  iCalUrl?: string;
  addressLine?: string;
  country?: string;
  city?: string;
  area?: string;
  postCode?: string;
  onboardingNotes?: string;
  latitude?: string | number;
  longitude?: string | number;
  googlePlaceId?: string;
  googleRating?: string | number;
  photoUrl?: string;
  wifiName?: string;
  wifiPassword?: string;
  whatsapp?: string;
  phone?: string;
  internalRefCode?: string;
};

type FieldDef = {
  id: string;
  label: string;
  type: 'textarea' | 'array_devices' | 'array_maps' | 'array_emergencies' | 'array_faqs';
  placeholder?: string;
  options?: string[]; // For dropdowns in arrays
};

type CategoryDef = {
  id: string;
  title: string;
  icon: LucideIcon;
  description: string;
  fields: FieldDef[];
};

type SaveGuideOptions = {
  featuredOverride?: FeaturedKey[];
  /** Quick-edit modal: upload only this section's fields. */
  category?: CategoryDef;
  forcePreviewKeys?: FeaturedKey[];
  /** Use when saving immediately after a local form merge (e.g. AI import). */
  formDataOverride?: FormData;
  /** Skip the default success toast when the caller shows its own. */
  quietSuccess?: boolean;
};

// --- CONSTANTS & OPTIONS ---
const ROOM_OPTIONS = ["Kitchen", "Living Room", "Dining Room", "Master Bedroom", "Bedroom 1", "Bedroom 2", "Bedroom 3", "Bathroom", "Master Bathroom", "Balcony", "Pool Area", "Laundry Room", "Garage", "Other"];

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  Key,
  ArrowRight,
  Zap,
  Lightbulb,
  Thermometer,
  Droplets,
  BedDouble,
  ChefHat,
  Flame,
  Waves,
  Wifi,
  WashingMachine,
  ScrollText,
  Trash2,
  ShieldAlert,
  Sparkles,
  Box,
  Wrench,
  MessageCircleQuestion,
  ShoppingBag,
  Car,
  Info,
};

const CATEGORIES: CategoryDef[] = HOUSE_GUIDE_CATEGORIES.map((cat) => ({
  ...cat,
  icon: CATEGORY_ICONS[cat.iconName] || BookOpen,
}));

export default function HouseGuide() {
  const { propertyId, property, propertyAccess, lockedListingId } =
    useOutletContext<PropertyOutletContext>();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const fromWizard = searchParams.get('fromWizard') === '1';
  const isListingOnly = propertyAccess.level === 'listing_only';
  const localeSettings = usePropertyContentLocaleSettings(property as Record<string, unknown>);
  const { languages } = usePlatformLanguages();
  const languageOptions = useMemo(
    () => languages.map((l) => ({ code: l.shortName, label: l.title })),
    [languages]
  );
  const [contentLocale, setContentLocale] = useState(localeSettings.primaryLocale);
  const [isLocaleTranslating, setIsLocaleTranslating] = useState(false);
  const [wizardImportSeed, setWizardImportSeed] = useState('');
  const [wizardHandoff, setWizardHandoff] = useState(fromWizard);
  const wizardSeedLoadedFor = useRef<string>('');

  const [propertyTypes, setPropertyTypes] = useState<PropertyType[]>([]);

  useEffect(() => {
    setContentLocale(localeSettings.primaryLocale);
  }, [localeSettings.primaryLocale]);
  
  // --- STATE MANAGEMENT ---
  const [formData, setFormData] = useState<FormData>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [featuredOnPortal, setFeaturedOnPortal] = useState<FeaturedKey[]>([]);
  const [featuredPreviews, setFeaturedPreviews] = useState<FeaturedPreviewsMap>({});

  // Wizard State
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [wizardStepIndex, setWizardStepIndex] = useState(0);
  const [showIncompleteOnly, setShowIncompleteOnly] = useState(false);

  // Quick Edit Modal State (Dashboard)
  const [quickEditCategory, setQuickEditCategory] = useState<CategoryDef | null>(null);

  const allowedPropertyTypes = useMemo(() => {
    if (!isListingOnly) return propertyTypes;
    return propertyTypes.filter((t) => propertyAccess.typeIds.includes(t.id));
  }, [propertyTypes, isListingOnly, propertyAccess]);

  const allowedTypeIds = useMemo(
    () => allowedPropertyTypes.map((type) => type.id),
    [allowedPropertyTypes]
  );
  const { listingId: selectedTypeId, setListingId: setSelectedTypeId } = usePropertyListingQuery({
    validTypeIds: allowedTypeIds,
    lockedListingId,
  });

  const selectedListing = useMemo(
    () => propertyTypes.find((t) => t.id === selectedTypeId) || null,
    [propertyTypes, selectedTypeId]
  );

  // 1. Fetch Property Types
  useEffect(() => {
    if (!propertyId) return;
    const unsubscribe = onSnapshot(collection(db, 'properties', propertyId, 'propertyTypes'), (snapshot) => {
      const typesData = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as PropertyType));
      setPropertyTypes(typesData);
    });
    return () => unsubscribe();
  }, [propertyId]);

  // Prefill AI Import only on explicit wizard handoff (?fromWizard=1).
  // Discard leftover session seeds so opening House Guide later does not re-run collect.
  useEffect(() => {
    if (!propertyId || !selectedTypeId || !selectedListing) return;
    const loadKey = `${propertyId}:${selectedTypeId}`;
    if (wizardSeedLoadedFor.current === loadKey) return;

    const fromSession = takeWizardOnboardingSeed(propertyId, selectedTypeId);
    if (!fromWizard) {
      // Stale seed from an earlier in-wizard import — consume and ignore.
      wizardSeedLoadedFor.current = loadKey;
      return;
    }

    wizardSeedLoadedFor.current = loadKey;
    if (fromSession.trim()) {
      setWizardImportSeed(fromSession);
      setWizardHandoff(true);
      return;
    }

    const listingRecord = selectedListing as {
      referenceUrls?: string[];
      listingUrl?: string;
      airbnbUrl?: string;
      bookingUrl?: string;
    };
    const legacyUrls = [
      ...(Array.isArray(listingRecord.referenceUrls) ? listingRecord.referenceUrls : []),
      listingRecord.listingUrl || '',
      listingRecord.airbnbUrl || '',
      listingRecord.bookingUrl || '',
    ]
      .map((u) => String(u || '').trim())
      .filter(Boolean);
    const draft: WizardListingDraft = {
      propertyTypeName: selectedListing.propertyTypeName || '',
      urlSlug: selectedListing.urlSlug || '',
      googleMapsUrl: selectedListing.googleMapsUrl || '',
      listingUrl: listingRecord.listingUrl || '',
      referenceUrls: legacyUrls.length ? legacyUrls : [''],
      iCalUrl: selectedListing.iCalUrl || '',
      addressLine: selectedListing.addressLine || '',
      country: selectedListing.country || '',
      city: selectedListing.city || '',
      area: selectedListing.area || '',
      postCode: selectedListing.postCode || '',
      latitude: String(selectedListing.latitude || ''),
      longitude: String(selectedListing.longitude || ''),
      googlePlaceId: selectedListing.googlePlaceId || '',
      googleRating: String(selectedListing.googleRating || ''),
      photoUrl: selectedListing.photoUrl || '',
      onboardingNotes: selectedListing.onboardingNotes || '',
      wifiName: selectedListing.wifiName || '',
      wifiPassword: selectedListing.wifiPassword || '',
      whatsapp: selectedListing.whatsapp || '',
      phone: selectedListing.phone || '',
      internalRefCode: selectedListing.internalRefCode || '',
    };
    setWizardImportSeed(buildListingOnboardingSeedText(draft));
    setWizardHandoff(true);
  }, [propertyId, selectedTypeId, selectedListing, fromWizard]);

  useEffect(() => {
    if (!fromWizard) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('fromWizard');
        return next;
      },
      { replace: true }
    );
  }, [fromWizard, setSearchParams]);

  // 2. Fetch Data
  useEffect(() => {
    if (!propertyId || !selectedTypeId) return;
    const docRef = doc(db, 'properties', propertyId, 'propertyTypes', selectedTypeId, 'houseGuide', 'data');
    const unsubscribe = onSnapshot(docRef, (docSnap) => {
      if (docSnap.exists()) {
        const raw = (docSnap.data() as Record<string, unknown>) || {};
        const { featuredOnPortal: featuredRaw, previews: previewsRaw, ...rest } = raw as {
          featuredOnPortal?: unknown;
          previews?: unknown;
        } & Record<string, unknown>;

        const guideRecord = hydrateGuideFormDataFromFirestore(
          rest as Record<string, unknown>,
          localeSettings.primaryLocale
        );
        setFormData(guideRecord as FormData);
        setFeaturedOnPortal(
          normalizeFeaturedOnPortal(
            featuredRaw,
            guideRecord as Record<string, unknown>,
            localeSettings.primaryLocale
          )
        );
        setFeaturedPreviews(
          previewsRaw && typeof previewsRaw === 'object'
            ? (previewsRaw as FeaturedPreviewsMap)
            : {}
        );
      } else {
        setFormData({});
        setFeaturedOnPortal([]);
        setFeaturedPreviews({});
      }
    });
    return () => unsubscribe();
  }, [propertyId, selectedTypeId, localeSettings.primaryLocale]);

  // --- LOGIC HELPERS ---
  const fieldHasContent = useCallback(
    (field: FieldDef) => {
      const guideRecord = formData as Record<string, unknown>;
      const primary = localeSettings.primaryLocale;
      if (field.type === 'textarea') {
        return Boolean(getGuideTextValue(guideRecord, field.id, primary, primary).trim());
      }
      const val = formData[field.id];
      if (!Array.isArray(val) || val.length === 0) return false;
      return val.some((entry) => {
        if (!entry || typeof entry !== 'object') return false;
        return Object.values(entry as Record<string, unknown>).some(
          (v) => typeof v === 'string' && v.trim().length > 0
        );
      });
    },
    [formData, localeSettings.primaryLocale]
  );

  const checkIsComplete = useCallback(
    (category: CategoryDef) => category.fields.every(fieldHasContent),
    [fieldHasContent]
  );

  const getCategoryCompletion = useCallback(
    (category: CategoryDef): 'complete' | 'partial' | 'empty' => {
      const filledCount = category.fields.filter(fieldHasContent).length;
      if (filledCount === 0) return 'empty';
      if (filledCount === category.fields.length) return 'complete';
      return 'partial';
    },
    [fieldHasContent]
  );

  const getWizardSteps = useMemo(() => {
    if (!showIncompleteOnly) return CATEGORIES;
    return CATEGORIES.filter((cat) => !checkIsComplete(cat));
  }, [showIncompleteOnly, checkIsComplete]);

  const progressPercentage = Math.round((CATEGORIES.filter(checkIsComplete).length / CATEGORIES.length) * 100);

  // --- FEATURED PORTAL HELPERS ---
  const fieldsForCategoryId = useCallback(
    (categoryId: string) => fieldsForHouseGuideCategoryId(categoryId),
    []
  );

  const hasFeaturedContent = useCallback(
    (key: FeaturedKey) =>
      featuredKeyHasPortalContent(
        key,
        formData as Record<string, unknown>,
        localeSettings.primaryLocale
      ),
    [formData, localeSettings.primaryLocale]
  );

  // Drop featured keys locally when their source content is cleared (star stays hidden).
  useEffect(() => {
    if (!selectedTypeId) return;
    setFeaturedOnPortal((prev) => {
      const next = prev.filter((k) => hasFeaturedContent(k));
      return next.length === prev.length ? prev : next;
    });
  }, [formData, hasFeaturedContent, selectedTypeId]);

  const isFeaturedToggled = useCallback(
    (key: FeaturedKey) => featuredOnPortal.includes(key),
    [featuredOnPortal]
  );

  const featuredCount = featuredOnPortal.length;
  const featuredCapReached = featuredCount >= PORTAL_FEATURED_CAP;

  const computeNextFeatured = useCallback(
    (key: FeaturedKey, prev: FeaturedKey[]): FeaturedKey[] | null => {
      if (prev.includes(key)) return prev.filter((k) => k !== key);
      if (!hasFeaturedContent(key)) {
        toast.warning('Add content to this section before featuring it on the guest portal.');
        return null;
      }
      if (prev.length >= PORTAL_FEATURED_CAP) {
        toast.warning(
          `Up to ${PORTAL_FEATURED_CAP} sections can be featured. Deselect one first.`
        );
        return null;
      }
      return [...prev, key];
    },
    [toast, hasFeaturedContent]
  );

  const updateCustomPreview = useCallback(
    (key: FeaturedKey, value: string) => {
      setFeaturedPreviews((prev) => ({
        ...prev,
        [key]: {
          ...(prev[key] || {}),
          customPreviewLine: value,
        },
      }));
    },
    []
  );

  // --- SAVE ACTIONS ---
  const isFeaturedPreviewStale = useCallback(
    async (
      key: FeaturedKey,
      data: FormData,
      previews: FeaturedPreviewsMap
    ): Promise<boolean> => {
      const guideRecord = data as Record<string, unknown>;
      const primary = localeSettings.primaryLocale;
      const locales = localeSettings.enabledLocales;
      const sourcePrimary = buildSourceTextForFeaturedKey(
        key,
        guideRecord,
        fieldsForCategoryId,
        primary,
        primary
      );
      if (!sourcePrimary.trim()) return false;

      const hash = await shortContentHash(sourcePrimary);
      const cached = previews[key];
      const digestByLocale: Record<string, string> = { ...(cached?.digestByLocale || {}) };
      const contentHashByLocale: Record<string, string> = { ...(cached?.contentHashByLocale || {}) };
      const hasFreshPrimary =
        cached &&
        contentHashByLocale[primary] === hash &&
        ((cached.digest && cached.digest.trim()) ||
          (digestByLocale[primary] && digestByLocale[primary].trim()));

      if (!hasFreshPrimary) return true;

      for (const loc of locales) {
        if (loc === primary) continue;
        const sourceLoc = buildSourceTextForFeaturedKey(
          key,
          guideRecord,
          fieldsForCategoryId,
          loc,
          primary
        );
        if (!sourceLoc.trim()) continue;
        const locHash = await shortContentHash(sourceLoc);
        if (!digestByLocale[loc]?.trim() || contentHashByLocale[loc] !== locHash) return true;
      }
      return false;
    },
    [fieldsForCategoryId, localeSettings.enabledLocales, localeSettings.primaryLocale]
  );

  const getStaleFeaturedKeys = useCallback(
    async (featured: FeaturedKey[], data: FormData, previews: FeaturedPreviewsMap) => {
      const stale: FeaturedKey[] = [];
      for (const key of featured) {
        if (await isFeaturedPreviewStale(key, data, previews)) stale.push(key);
      }
      return stale;
    },
    [isFeaturedPreviewStale]
  );

  const regeneratePreviewsForKeys = useCallback(
    async (
      data: FormData,
      keys: FeaturedKey[],
      previews: FeaturedPreviewsMap
    ): Promise<FeaturedPreviewsMap> => {
      const next: FeaturedPreviewsMap = { ...previews };
      const guideRecord = data as Record<string, unknown>;
      const locales = localeSettings.enabledLocales;

      for (const key of keys) {
        const cfg = getFeaturedConfig(key);
        if (!cfg) continue;

        const primary = localeSettings.primaryLocale;
        const sourcePrimary = buildSourceTextForFeaturedKey(
          key,
          guideRecord,
          fieldsForCategoryId,
          primary,
          primary
        );
        const hash = await shortContentHash(sourcePrimary);

        const cached = next[key];
        const digestByLocale: Record<string, string> = {
          ...(cached?.digestByLocale || {}),
        };
        const previewLineByLocale: Record<string, string> = {
          ...(cached?.previewLineByLocale || {}),
        };
        const contentHashByLocale: Record<string, string> = {
          ...(cached?.contentHashByLocale || {}),
        };
        const hasFreshPrimary =
          cached &&
          contentHashByLocale[primary] === hash &&
          ((cached.digest && cached.digest.trim()) ||
            (digestByLocale[primary] && digestByLocale[primary].trim()));

        if (sourcePrimary.trim() && !hasFreshPrimary) {
          try {
            const result = await generateFeaturedPreview(cfg.title, sourcePrimary);
            digestByLocale[primary] = result.digest;
            previewLineByLocale[primary] = result.previewLine;
            contentHashByLocale[primary] = hash;
            next[key] = {
              ...(cached || {}),
              previewLine: result.previewLine,
              digest: result.digest,
              digestByLocale,
              previewLineByLocale,
              contentHashByLocale,
              contentHash: hash,
              generatedAt: new Date().toISOString(),
            };
          } catch (err) {
            console.error('generateFeaturedPreview failed for', key, err);
          }
        } else if (!sourcePrimary.trim()) {
          next[key] = {
            ...(cached || {}),
            previewLine: '',
            digest: '',
            digestByLocale: {},
            previewLineByLocale: {},
            contentHashByLocale: {},
            contentHash: hash,
            generatedAt: cached?.generatedAt,
          };
          continue;
        } else {
          contentHashByLocale[primary] = hash;
          next[key] = {
            ...(cached || {}),
            digestByLocale,
            previewLineByLocale,
            contentHashByLocale,
            contentHash: hash,
          };
        }

        for (const loc of locales) {
          if (loc === primary) continue;
          const sourceLoc = buildSourceTextForFeaturedKey(
            key,
            guideRecord,
            fieldsForCategoryId,
            loc,
            primary
          );
          if (!sourceLoc.trim()) continue;
          const locHash = await shortContentHash(sourceLoc);
          if (digestByLocale[loc]?.trim() && contentHashByLocale[loc] === locHash) continue;
          try {
            const result = await generateFeaturedPreview(cfg.title, sourceLoc);
            digestByLocale[loc] = result.digest;
            previewLineByLocale[loc] = result.previewLine;
            contentHashByLocale[loc] = locHash;
            next[key] = {
              ...(next[key] || cached || {}),
              digestByLocale: { ...digestByLocale },
              previewLineByLocale: { ...previewLineByLocale },
              contentHashByLocale: { ...contentHashByLocale },
              generatedAt: new Date().toISOString(),
            };
          } catch (err) {
            console.error('generateFeaturedPreview failed for', key, loc, err);
          }
        }
      }

      return next;
    },
    [fieldsForCategoryId, localeSettings.enabledLocales, localeSettings.primaryLocale]
  );

  const saveToFirebase = async (opts?: FeaturedKey[] | SaveGuideOptions) => {
    if (!propertyId || !selectedTypeId) return;
    const options: SaveGuideOptions = Array.isArray(opts) ? { featuredOverride: opts } : opts ?? {};
    const dataToSave = options.formDataOverride ?? formData;
    setIsSubmitting(true);
    try {
      const requested = (options.featuredOverride ?? featuredOnPortal).filter(
        (k): k is FeaturedKey => !!getFeaturedConfig(k)
      );
      const featured = options.featuredOverride
        ? requested.slice(0, PORTAL_FEATURED_CAP)
        : requested
            .filter((k) =>
              featuredKeyHasPortalContent(
                k,
                dataToSave as Record<string, unknown>,
                localeSettings.primaryLocale
              )
            )
            .slice(0, PORTAL_FEATURED_CAP);

      const serialized = options.category
        ? serializeGuideCategoryForSave(
            dataToSave as Record<string, string | unknown[] | undefined>,
            options.category.fields,
            localeSettings.primaryLocale
          )
        : serializeGuideFormDataForSave(dataToSave, localeSettings.primaryLocale);

      const docRef = doc(db, 'properties', propertyId, 'propertyTypes', selectedTypeId, 'houseGuide', 'data');
      const updatedAt = new Date().toISOString();

      await setDoc(
        docRef,
        {
          ...serialized,
          featuredOnPortal: featured,
          previews: featuredPreviews,
          updatedAt,
        },
        { merge: true }
      );

      setFeaturedOnPortal(featured);
      if (options.formDataOverride) {
        setFormData(options.formDataOverride);
      }
      if (!options.quietSuccess) {
        toast.success(options.category ? 'Section saved.' : 'House guide saved.');
      }

      const staleKeys = await getStaleFeaturedKeys(featured, dataToSave, featuredPreviews);
      const forceKeys = (options.forcePreviewKeys ?? []).filter((k) => featured.includes(k));
      const keysToRegen = [...new Set([...staleKeys, ...forceKeys])];

      if (keysToRegen.length > 0) {
        toast.info(
          keysToRegen.length === 1
            ? 'Updating guest portal preview (AI)…'
            : `Updating ${keysToRegen.length} guest portal previews (AI)…`
        );
        const updatedPreviews = await regeneratePreviewsForKeys(dataToSave, keysToRegen, featuredPreviews);
        setFeaturedPreviews(updatedPreviews);
        await setDoc(docRef, { previews: updatedPreviews, updatedAt: new Date().toISOString() }, { merge: true });
      }
    } catch (error) {
      console.error('Error saving:', error);
      toast.error('Could not save. Please try again.');
      throw error;
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFeaturedToggleAndSave = async (key: FeaturedKey) => {
    if (isSubmitting) return;
    const next = computeNextFeatured(key, featuredOnPortal);
    if (!next) return;
    const adding = !featuredOnPortal.includes(key);
    setFeaturedOnPortal(next);
    await saveToFirebase({
      featuredOverride: next,
      forcePreviewKeys: adding ? [key] : undefined,
    });
  };

  const handleWizardSaveAndNext = async () => {
    await saveToFirebase();
    if (wizardStepIndex < getWizardSteps.length - 1) {
      setWizardStepIndex(prev => prev + 1);
    } else {
      setIsWizardOpen(false);
    }
  };

  const handleWizardSkip = () => {
    if (wizardStepIndex < getWizardSteps.length - 1) {
      setWizardStepIndex(prev => prev + 1);
    } else {
      setIsWizardOpen(false);
    }
  };

  // --- FORM FIELD RENDERING ---
  const renderField = (field: FieldDef) => {
    const value = formData[field.id];

    if (field.type === 'textarea') {
      const textValue = getGuideTextValue(
        formData as Record<string, unknown>,
        field.id,
        contentLocale,
        localeSettings.primaryLocale
      );
      return (
        <div key={field.id} className="mb-6">
          <label className="admin-label">{field.label}</label>
          <textarea
            value={textValue}
            onChange={(e) =>
              setFormData(
                setGuideTextInFormData(
                  formData,
                  field.id,
                  contentLocale,
                  e.target.value,
                  localeSettings.primaryLocale
                ) as FormData
              )
            }
            onKeyDown={(e) => {
              if (e.key === ' ') e.stopPropagation();
            }}
            placeholder={field.placeholder || ''}
            rows={4}
            className="admin-textarea"
          />
        </div>
      );
    }

    // Dynamic Array Rendering
    const items: ArrayItem[] = Array.isArray(value) ? value : [];
    const handleAdd = (emptyObj: ArrayItem) => setFormData({ ...formData, [field.id]: [...items, emptyObj] });
    const handleUpdate = (index: number, key: string, val: string | number | null) => {
      const newItems = [...items];
      newItems[index] = { ...newItems[index], [key]: val };
      setFormData({ ...formData, [field.id]: newItems });
    };
    const handleRemove = (index: number) => {
      const newItems = [...items];
      newItems.splice(index, 1);
      setFormData({ ...formData, [field.id]: newItems });
    };

    return (
      <div key={field.id} className="mb-8">
        <label className="block text-sm font-bold text-gray-700 mb-3">{field.label}</label>
        <div className="space-y-3">
          {items.map((item, idx) => (
            <div key={idx} className="bg-gray-50 border border-gray-200 rounded-xl p-3 flex flex-col gap-3 relative group">
              <button type="button" onClick={() => handleRemove(idx)} className="absolute -top-2 -right-2 bg-red-100 text-red-600 p-1.5 rounded-full opacity-0 group-hover:opacity-100 transition-opacity shadow-sm hover:bg-red-200"><X size={14}/></button>
              
              {field.type === 'array_maps' && (() => {
                const pin = item as GuidePlacePin;
                return (
                  <div className="flex flex-col sm:flex-row gap-3">
                    <div className="h-16 w-16 rounded-lg overflow-hidden bg-slate-100 border border-slate-200 shrink-0">
                      {pin.photoUrl ? (
                        <MirroredPhotoImg
                          src={pin.photoUrl}
                          alt=""
                          className="h-full w-full object-cover"
                          mirrorContext={{ googlePlaceId: pin.googlePlaceId }}
                          fallback={
                            <div className="h-full w-full flex items-center justify-center text-slate-300">
                              <MapPin size={18} />
                            </div>
                          }
                        />
                      ) : (
                        <div className="h-full w-full flex items-center justify-center text-slate-300">
                          <MapPin size={18} />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {field.options && field.options.length > 0 ? (
                        <>
                          <select
                            value={pin.title}
                            onChange={(e) => handleUpdate(idx, 'title', e.target.value)}
                            className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#0B4F5C]"
                          >
                            <option value="" disabled>
                              Select type…
                            </option>
                            {field.options.map((o) => (
                              <option key={o} value={o}>
                                {o}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            placeholder="Place name"
                            value={pin.placeName || ''}
                            onChange={(e) => handleUpdate(idx, 'placeName', e.target.value)}
                            className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#0B4F5C]"
                          />
                        </>
                      ) : (
                        <input
                          type="text"
                          placeholder="Name / title"
                          value={pin.title}
                          onChange={(e) => handleUpdate(idx, 'title', e.target.value)}
                          className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#0B4F5C]"
                        />
                      )}
                      <input
                        type="tel"
                        placeholder="Phone (optional)"
                        value={pin.phone || ''}
                        onChange={(e) => handleUpdate(idx, 'phone', e.target.value)}
                        className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#0B4F5C]"
                      />
                      <input
                        type="text"
                        placeholder="Address (optional)"
                        value={pin.address || ''}
                        onChange={(e) => handleUpdate(idx, 'address', e.target.value)}
                        className="w-full sm:col-span-2 text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#0B4F5C]"
                      />
                      <div className="relative sm:col-span-2">
                        <MapPin size={16} className="absolute left-3 top-2.5 text-gray-400" />
                        <input
                          type="url"
                          placeholder="Google Maps URL"
                          value={pin.mapsLink}
                          onChange={(e) => handleUpdate(idx, 'mapsLink', e.target.value)}
                          className="w-full pl-9 pr-3 py-2 text-sm border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#0B4F5C]"
                        />
                      </div>
                      <div className="sm:col-span-2 grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="Latitude (optional)"
                          value={pin.latitude != null ? String(pin.latitude) : ''}
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            if (!raw) {
                              handleUpdate(idx, 'latitude', null);
                              return;
                            }
                            const n = Number(raw);
                            handleUpdate(idx, 'latitude', Number.isFinite(n) ? n : raw);
                          }}
                          className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#0B4F5C] font-mono"
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="Longitude (optional)"
                          value={pin.longitude != null ? String(pin.longitude) : ''}
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            if (!raw) {
                              handleUpdate(idx, 'longitude', null);
                              return;
                            }
                            const n = Number(raw);
                            handleUpdate(idx, 'longitude', Number.isFinite(n) ? n : raw);
                          }}
                          className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#0B4F5C] font-mono"
                        />
                      </div>
                      <input
                        type="url"
                        placeholder="Photo URL (optional)"
                        value={pin.photoUrl || ''}
                        onChange={(e) => handleUpdate(idx, 'photoUrl', e.target.value)}
                        className="w-full sm:col-span-2 text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#0B4F5C]"
                      />
                    </div>
                  </div>
                );
              })()}

              {field.type === 'array_emergencies' && (() => {
                const pin = item as GuideEmergencyPin;
                return (
                  <div className="flex flex-col sm:flex-row gap-3">
                    <div className="h-16 w-16 rounded-lg overflow-hidden bg-slate-100 border border-slate-200 shrink-0">
                      {pin.photoUrl ? (
                        <MirroredPhotoImg
                          src={pin.photoUrl}
                          alt=""
                          className="h-full w-full object-cover"
                          mirrorContext={{ googlePlaceId: pin.googlePlaceId }}
                          fallback={
                            <div className="h-full w-full flex items-center justify-center text-slate-300">
                              <ShieldAlert size={18} />
                            </div>
                          }
                        />
                      ) : (
                        <div className="h-full w-full flex items-center justify-center text-slate-300">
                          <ShieldAlert size={18} />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <select
                        value={pin.category}
                        onChange={(e) => handleUpdate(idx, 'category', e.target.value)}
                        className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#0B4F5C]"
                      >
                        <option value="" disabled>
                          Category
                        </option>
                        {(field.options || []).map((o) => (
                          <option key={o} value={o}>
                            {o}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        placeholder="Name / title"
                        value={pin.title}
                        onChange={(e) => handleUpdate(idx, 'title', e.target.value)}
                        className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#0B4F5C]"
                      />
                      <input
                        type="tel"
                        placeholder="Phone number"
                        value={pin.phone || ''}
                        onChange={(e) => handleUpdate(idx, 'phone', e.target.value)}
                        className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#0B4F5C]"
                      />
                      <input
                        type="text"
                        placeholder="Address (optional)"
                        value={pin.address || ''}
                        onChange={(e) => handleUpdate(idx, 'address', e.target.value)}
                        className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#0B4F5C]"
                      />
                      <input
                        type="url"
                        placeholder="Google Maps URL (optional)"
                        value={pin.mapsLink}
                        onChange={(e) => handleUpdate(idx, 'mapsLink', e.target.value)}
                        className="w-full sm:col-span-2 text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#0B4F5C]"
                      />
                      <input
                        type="url"
                        placeholder="Photo URL (optional)"
                        value={pin.photoUrl || ''}
                        onChange={(e) => handleUpdate(idx, 'photoUrl', e.target.value)}
                        className="w-full sm:col-span-2 text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#0B4F5C]"
                      />
                    </div>
                  </div>
                );
              })()}

              {field.type === 'array_devices' && (
                <>
                  <select value={(item as Device).room} onChange={e => handleUpdate(idx, 'room', e.target.value)} className="w-full sm:w-36 text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#0B4F5C]">
                    <option value="" disabled>Room</option>
                    {ROOM_OPTIONS.map(o => <option key={o} value={o}>{o}</option>)}
                  </select>
                  <input type="text" placeholder="Device (e.g. Oven)" value={(item as Device).device} onChange={e => handleUpdate(idx, 'device', e.target.value)} className="flex-[1.5] text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#0B4F5C]" />
                  <input type="text" placeholder="Brand" value={(item as Device).brand} onChange={e => handleUpdate(idx, 'brand', e.target.value)} className="flex-1 text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#0B4F5C]" />
                  <input type="text" placeholder="Model Number" value={(item as Device).model} onChange={e => handleUpdate(idx, 'model', e.target.value)} className="flex-1 text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#0B4F5C]" />
                </>
              )}

              {field.type === 'array_faqs' && (
                <div className="flex flex-col w-full gap-2">
                  <input type="text" placeholder="Question?" value={(item as FAQ).question} onChange={e => handleUpdate(idx, 'question', e.target.value)} className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#0B4F5C] font-medium" />
                  <textarea placeholder="Answer..." value={(item as FAQ).answer} onChange={e => handleUpdate(idx, 'answer', e.target.value)} rows={2} className="admin-textarea min-h-[4.5rem]" />
                </div>
              )}
            </div>
          ))}
          <button type="button" onClick={() => {
            if (field.type === 'array_maps') handleAdd(emptyGuidePlacePin());
            if (field.type === 'array_emergencies') handleAdd(emptyGuideEmergencyPin());
            if (field.type === 'array_devices') handleAdd({ room: '', device: '', brand: '', model: '' });
            if (field.type === 'array_faqs') handleAdd({ question: '', answer: '' });
          }} className="flex items-center text-sm font-bold text-vailo-teal hover:text-vailo-gold bg-white px-4 py-2 rounded-lg border border-dashed border-vailo-teal/30 hover:border-[#C5A059] transition-colors shadow-sm">
            <Plus size={16} className="mr-1.5" /> Add New Entry
          </button>
        </div>
      </div>
    );
  };

  const handleAutoTranslateGuideLocale = async () => {
    const target = contentLocale;
    const primary = localeSettings.primaryLocale;
    if (target === primary) {
      toast.warning('Switch to a non-primary language tab to auto-translate.');
      return;
    }
    const fields: Record<string, string> = {};
    for (const fieldId of ['arrivalInfo', 'checkoutInfo', 'wifiInfo', 'houseRules'] as const) {
      const v = getGuideTextValue(formData as Record<string, unknown>, fieldId, primary, primary);
      if (v) fields[fieldId] = v;
    }
    const allFields = Object.keys(formData).filter((k) => !k.endsWith('ByLocale') && typeof formData[k] === 'string');
    for (const fieldId of allFields) {
      if (fields[fieldId]) continue;
      const v = getGuideTextValue(formData as Record<string, unknown>, fieldId, primary, primary);
      if (v.trim()) fields[fieldId] = v;
    }
    if (Object.keys(fields).length === 0) {
      toast.warning('Add primary-language content first.');
      return;
    }
    setIsLocaleTranslating(true);
    try {
      const translated = await translateContentFields(fields, primary, target);
      let next = formData;
      for (const [fieldId, value] of Object.entries(translated)) {
        next = setGuideTextInFormData(next, fieldId, target, value, primary) as FormData;
      }
      setFormData(next);
      toast.success(`Draft translation added for ${target.toUpperCase()}. Review before saving.`);
    } catch {
      toast.error('Auto-translate failed.');
    } finally {
      setIsLocaleTranslating(false);
    }
  };

  // --- RENDERERS ---
  if (allowedPropertyTypes.length === 0) {
    return (
      <div>
        <AdminEmptyState
          icon={<Building size={28} />}
          title="No Property Listings"
          description="Create a listing first, then add house guide details for guests and the AI Concierge."
        />
      </div>
    );
  }

  return (
    <div>
      <AdminPageHeader
        title="House Guide"
        description="Provide detailed, structured information about your property. The AI Concierge uses this data to instantly answer guest questions."
        icon={<BookOpen size={24} />}
        action={
          <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
            <div className="min-w-[200px]">
              <AdminLabel htmlFor="house-guide-listing">Listing</AdminLabel>
              {isListingOnly && allowedPropertyTypes.length === 1 ? (
                <p className="admin-input flex items-center font-semibold">
                  {allowedPropertyTypes[0].propertyTypeName || 'Your listing'}
                </p>
              ) : (
                <AdminSelect
                  id="house-guide-listing"
                  value={selectedTypeId}
                  onChange={(e) => setSelectedTypeId(e.target.value)}
                >
                  {allowedPropertyTypes.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.propertyTypeName}
                    </option>
                  ))}
                </AdminSelect>
              )}
            </div>
            <AdminButton
              type="button"
              variant="accent"
              onClick={() => {
                setWizardStepIndex(0);
                setIsWizardOpen(true);
              }}
            >
              <Sparkles size={16} />
              Run Setup Wizard
            </AdminButton>
          </div>
        }
      />

      {localeSettings.enabledLocales.length > 1 ? (
        <AdminCard className="p-4 mb-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-3">
            <div>
              <p className="text-sm font-bold text-vailo-dark flex items-center gap-2">
                <Languages size={16} className="text-[#2ec4b6]" /> Guide content language
              </p>
              <p className="text-xs text-gray-500 mt-1">
                Edit each enabled language. Portal previews generate per language on save.
              </p>
            </div>
            {contentLocale !== localeSettings.primaryLocale && (
              <AdminButton
                type="button"
                variant="secondary"
                onClick={handleAutoTranslateGuideLocale}
                disabled={isLocaleTranslating}
              >
                {isLocaleTranslating ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
                Auto-translate from {localeSettings.primaryLocale.toUpperCase()}
              </AdminButton>
            )}
          </div>
          <ContentLocaleTabs
            enabledLocales={localeSettings.enabledLocales}
            primaryLocale={localeSettings.primaryLocale}
            activeLocale={contentLocale}
            onChange={setContentLocale}
            languageOptions={languageOptions}
          />
        </AdminCard>
      ) : null}

      <AdminCard className="p-4 sm:p-5 mb-5">
        <div className="flex justify-between items-end mb-2">
          <span className="text-sm font-bold text-vailo-dark">Guide completion</span>
          <span className="text-sm font-bold text-[#2ec4b6] tabular-nums">{progressPercentage}%</span>
        </div>
        <div className="w-full bg-gray-100 rounded-full h-2.5 overflow-hidden mb-4">
          <div
            className="bg-[#2ec4b6] h-2.5 rounded-full transition-all duration-700 ease-out"
            style={{ width: `${progressPercentage}%` }}
          />
        </div>
        <div className="flex items-start gap-3">
          <Star size={16} className="text-vailo-gold shrink-0 mt-0.5" strokeWidth={2.4} />
          <p className="text-sm text-gray-600 leading-snug">
            <span className="font-bold text-vailo-dark">
              Featured on guest portal · {featuredCount} of {PORTAL_FEATURED_CAP}
            </span>
            <span>
              {' '}
              — pick the sections you want as preview cards on the guest portal. When featured content
              changes, save may take a few extra seconds while AI refreshes the{' '}
              <em>card preview only</em>. Full text is always what the 24/7 Assistant uses.
            </span>
          </p>
        </div>
      </AdminCard>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4 mb-5">
        {CATEGORIES.map((cat) => {
          const completion = getCategoryCompletion(cat);
          const Icon = cat.icon;
          const primaryFeaturedKey = featuredKeyForPrimaryCategory(cat.id);
          const pairedFeaturedKey = pairedFeaturedKeyForCategory(cat.id);
          const featured = !!(primaryFeaturedKey && isFeaturedToggled(primaryFeaturedKey));
          const featuredViaPair = !!(pairedFeaturedKey && isFeaturedToggled(pairedFeaturedKey));
          const canFeature =
            !!primaryFeaturedKey && hasFeaturedContent(primaryFeaturedKey);
          const toggleDisabled =
            !canFeature || (!featured && featuredCapReached);

          return (
            <AdminCard
              key={cat.id}
              className="p-4 sm:p-5 group relative overflow-hidden flex flex-col h-full hover:border-[#2ec4b6]/40 transition-colors"
            >
              <div className="flex justify-between items-start mb-4">
                <div
                  className={`p-2.5 rounded-md transition-colors ${
                    completion === 'complete'
                      ? 'bg-emerald-50 text-emerald-600'
                      : completion === 'partial'
                        ? 'bg-amber-50 text-amber-600'
                        : 'bg-[#2ec4b6]/15 text-[#2ec4b6]'
                  }`}
                >
                  <Icon size={20} />
                </div>
                <div className="flex items-center gap-2">
                  {canFeature && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (toggleDisabled) {
                          toast.warning(
                            `Up to ${PORTAL_FEATURED_CAP} sections can be featured. Deselect one first.`
                          );
                          return;
                        }
                        void handleFeaturedToggleAndSave(primaryFeaturedKey!);
                      }}
                      aria-pressed={featured}
                      disabled={isSubmitting || (toggleDisabled && !featured)}
                      title={
                        featured
                          ? 'Featured on guest portal — click to remove'
                          : toggleDisabled
                            ? `Max ${PORTAL_FEATURED_CAP} featured. Deselect one to swap.`
                            : 'Feature on guest portal'
                      }
                      className={`h-8 w-8 rounded-md flex items-center justify-center border transition-colors ${
                        featured
                          ? 'bg-vailo-gold text-vailo-dark border-vailo-gold/70'
                          : toggleDisabled
                            ? 'bg-gray-50 text-gray-300 border-gray-100 cursor-not-allowed'
                            : 'bg-white text-gray-400 border-[#e1e1e1] hover:text-vailo-gold hover:border-vailo-gold/40'
                      }`}
                    >
                      <Star
                        size={16}
                        strokeWidth={2}
                        fill={featured ? 'currentColor' : 'none'}
                      />
                    </button>
                  )}
                  {completion === 'complete' ? (
                    <CheckCircle2 size={18} className="text-emerald-500" />
                  ) : completion === 'partial' ? (
                    <CheckCircle2 size={18} className="text-amber-500" />
                  ) : (
                    <Circle size={18} className="text-gray-300" />
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQuickEditCategory(cat)}
                className="text-left flex-1 flex flex-col"
              >
                <h3 className="text-base font-bold text-vailo-dark mb-1">{cat.title}</h3>
                <p className="text-xs text-gray-500 line-clamp-2 flex-1">{cat.description}</p>
              </button>
              {featuredViaPair && (
                <div className="mt-3 self-start">
                  <AdminBadge variant="gold">
                    <Link2 size={11} className="mr-1" /> Featured with Arrival
                  </AdminBadge>
                </div>
              )}
              <div className="mt-4 pt-3 border-t border-[#e1e1e1] flex items-center text-[10px] font-bold uppercase tracking-wider text-[#2ec4b6] opacity-0 group-hover:opacity-100 transition-opacity">
                <Edit3 size={12} className="mr-1" /> Edit section
              </div>
            </AdminCard>
          );
        })}
      </div>

      <HouseGuideImportPanel
        formData={formData as Record<string, string | unknown[] | undefined>}
        contentLocale={contentLocale}
        primaryLocale={localeSettings.primaryLocale}
        initialImportText={wizardImportSeed}
        fromWizard={wizardHandoff}
        autoAnalyze={wizardHandoff}
        onApply={async (next) => {
          await saveToFirebase({
            formDataOverride: next as FormData,
            quietSuccess: true,
          });
        }}
        disabled={isSubmitting}
      />

      {/* --- QUICK EDIT MODAL (DASHBOARD) --- */}
      {quickEditCategory && (() => {
        const QuickEditIcon = quickEditCategory.icon;
        const primaryFeaturedKey = featuredKeyForPrimaryCategory(quickEditCategory.id);
        const pairedFeaturedKey = pairedFeaturedKeyForCategory(quickEditCategory.id);
        const featuredKey = primaryFeaturedKey || null;
        const isFeatured = !!(featuredKey && isFeaturedToggled(featuredKey));
        const isFeaturedViaPair = !!(pairedFeaturedKey && isFeaturedToggled(pairedFeaturedKey));
        const toggleDisabled = !featuredKey || (!isFeatured && featuredCapReached);
        const featuredCfg = featuredKey ? getFeaturedConfig(featuredKey) : null;
        const previewRecord: FeaturedPreviewRecord = (featuredKey && featuredPreviews[featuredKey]) || {};
        const previewCode =
          normalizeLocaleCode(contentLocale) || normalizeLocaleCode(localeSettings.primaryLocale);
        const primaryCode = normalizeLocaleCode(localeSettings.primaryLocale);
        const isPrimaryContentTab = previewCode === primaryCode;
        const localeChipDirect = (previewRecord.previewLineByLocale?.[previewCode] || '').trim();
        const localePreviewDigest = featuredKey
          ? resolveFeaturedDigestForPortal(
              featuredKey,
              previewRecord,
              formData as Record<string, unknown>,
              contentLocale,
              localeSettings.primaryLocale
            )
          : '';
        const localePreviewChip = isPrimaryContentTab
          ? resolveFeaturedPreviewLine(previewRecord, contentLocale, localeSettings.primaryLocale)
          : localeChipDirect;
        return (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg w-full max-w-2xl max-h-[90vh] flex flex-col shadow-[0_10px_10px_0_rgba(0,0,0,0.08)] border border-[#e1e1e1] animate-in fade-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center p-5 sm:p-6 border-b border-[#e1e1e1]">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 bg-[#2ec4b6]/15 text-[#2ec4b6] rounded-md shrink-0">
                  <QuickEditIcon size={20} />
                </div>
                <h2 className="text-xl font-bold text-vailo-dark truncate">{quickEditCategory.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setQuickEditCategory(null)}
                className="p-2 text-gray-400 hover:bg-black/[0.03] hover:text-vailo-dark rounded-md transition-colors"
              >
                <X size={20} />
              </button>
            </div>
            <div className="p-5 sm:p-6 overflow-y-auto custom-scrollbar flex-1 bg-gray-50/40 space-y-5">
              {/* Feature-on-portal block */}
              {featuredKey && featuredCfg && hasFeaturedContent(featuredKey) && (
                <AdminCard className="p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        if (toggleDisabled && !isFeatured) {
                          toast.warning(
                            `Up to ${PORTAL_FEATURED_CAP} sections can be featured. Deselect one first.`
                          );
                          return;
                        }
                        void handleFeaturedToggleAndSave(featuredKey);
                      }}
                      disabled={isSubmitting || (toggleDisabled && !isFeatured)}
                      className={`h-10 w-10 shrink-0 rounded-md flex items-center justify-center border transition-colors ${
                        isFeatured
                          ? 'bg-vailo-gold text-vailo-dark border-vailo-gold/70'
                          : toggleDisabled
                            ? 'bg-gray-50 text-gray-300 border-gray-100 cursor-not-allowed'
                            : 'bg-white text-gray-500 border-[#e1e1e1] hover:text-vailo-gold hover:border-vailo-gold/40'
                      }`}
                      aria-pressed={isFeatured}
                    >
                      <Star size={18} strokeWidth={2} fill={isFeatured ? 'currentColor' : 'none'} />
                    </button>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-vailo-dark">Feature on guest portal</p>
                      <p className="text-xs text-gray-500 leading-relaxed mt-0.5">
                        Adds this section as a preview card on the guest portal. AI writes a short summary
                        for the chip and accordion only — your full text stays untouched and is used by the
                        24/7 Assistant. {isFeatured ? '' : `${featuredCount} of ${PORTAL_FEATURED_CAP} featured.`}
                      </p>
                    </div>
                  </div>

                  {isFeatured && (
                    <>
                      {isPrimaryContentTab && (
                        <div>
                          <AdminLabel htmlFor="house-guide-custom-preview">
                            Custom preview line (optional)
                          </AdminLabel>
                          <AdminInput
                            id="house-guide-custom-preview"
                            type="text"
                            maxLength={120}
                            value={previewRecord.customPreviewLine || ''}
                            onChange={(e) => updateCustomPreview(featuredKey, e.target.value)}
                            placeholder={localePreviewChip || 'AI will summarise this section when you save.'}
                          />
                          <p className="text-[10px] text-gray-400 mt-1">
                            Leave blank to use the AI-generated preview. Max 120 characters. Primary language only.
                          </p>
                        </div>
                      )}

                      {(localePreviewChip || localePreviewDigest) && (
                        <div className="text-xs text-gray-500 bg-gray-50 border border-[#e1e1e1] rounded-md p-3 leading-relaxed">
                          <p className="font-bold text-gray-600 mb-1">
                            AI preview ({contentLocale.toUpperCase()}){' '}
                            <span className="font-normal text-gray-400">· shown on guest portal card only</span>
                          </p>
                          {localePreviewChip && (
                            <p className="mb-1.5">
                              <span className="font-semibold text-vailo-dark">Chip:</span> {localePreviewChip}
                            </p>
                          )}
                          {localePreviewDigest && (
                            <p className="whitespace-pre-wrap">
                              <span className="font-semibold text-vailo-dark">Digest:</span>{' '}
                              {localePreviewDigest}
                            </p>
                          )}
                          {previewRecord.generatedAt && (
                            <p className="text-[10px] text-gray-400 mt-2">
                              Last regenerated {new Date(previewRecord.generatedAt).toLocaleString()}
                            </p>
                          )}
                        </div>
                      )}
                      {!localePreviewChip && !localePreviewDigest && !isPrimaryContentTab && (
                        <p className="text-xs text-gray-500 italic">
                          Save this section to generate the {contentLocale.toUpperCase()} portal preview from your
                          translated text.
                        </p>
                      )}
                    </>
                  )}
                </AdminCard>
              )}

              {isFeaturedViaPair && (
                <div className="bg-vailo-gold/10 border border-vailo-gold/30 rounded-lg p-4 flex items-start gap-3">
                  <Link2 size={18} className="text-vailo-gold mt-0.5 shrink-0" />
                  <p className="text-xs text-vailo-dark leading-relaxed">
                    This category is featured on the guest portal together with{' '}
                    <span className="font-semibold">Arrival & Check-in</span>. Manage the toggle from the
                    Arrival card.
                  </p>
                </div>
              )}

              {quickEditCategory.fields.map(renderField)}
            </div>
            <div className="p-5 sm:p-6 border-t border-[#e1e1e1] bg-white flex flex-col sm:flex-row sm:items-center gap-3">
              <p className="text-[11px] text-gray-500 leading-relaxed sm:flex-1 sm:max-w-md">
                Saves this section only (fast). If other sections are <strong>Featured on guest portal</strong>,
                you may see a short follow-up while AI refreshes those preview cards — not this section unless
                it is featured.
              </p>
              <div className="flex justify-end gap-3 shrink-0">
                <AdminButton type="button" variant="secondary" onClick={() => setQuickEditCategory(null)}>
                  Close
                </AdminButton>
                <AdminButton
                  type="button"
                  onClick={async () => {
                    // Keep the editor open after save — featured AI preview refresh can take
                    // several seconds and auto-close felt like the modal "closed by itself".
                    await saveToFirebase({ category: quickEditCategory });
                  }}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                  Save Changes
                </AdminButton>
              </div>
            </div>
          </div>
        </div>
        );
      })()}

      {/* --- SETUP WIZARD FULLSCREEN --- */}
      {isWizardOpen && (
        <div className="fixed inset-0 z-[60] bg-gray-50 flex flex-col animate-in slide-in-from-bottom-4 duration-300">
          
          {/* Wizard Header */}
          <div className="bg-white border-b border-gray-200 px-4 py-3 sm:px-8 sm:py-4 flex justify-between items-center shrink-0 shadow-sm z-10 relative">
            <div className="flex items-center">
              <button onClick={() => setIsWizardOpen(false)} className="mr-4 p-2 text-gray-500 hover:bg-gray-100 rounded-full transition-colors"><X size={20}/></button>
              <div>
                <h2 className="text-lg sm:text-xl font-bold text-gray-900">Setup Wizard</h2>
                <p className="text-xs text-gray-500 hidden sm:block">Complete the guide step-by-step.</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <label className="flex items-center cursor-pointer">
                <div className="relative">
                  <input type="checkbox" className="sr-only" checked={showIncompleteOnly} onChange={(e) => { setShowIncompleteOnly(e.target.checked); setWizardStepIndex(0); }}/>
                  <div className={`block w-10 h-6 rounded-full transition-colors ${showIncompleteOnly ? 'bg-[#C5A059]' : 'bg-gray-300'}`}></div>
                  <div className={`dot absolute left-1 top-1 bg-white w-4 h-4 rounded-full transition-transform ${showIncompleteOnly ? 'transform translate-x-4' : ''}`}></div>
                </div>
                <span className="ml-3 text-xs font-bold text-gray-700 hidden sm:block">Only show uncompleted</span>
              </label>
            </div>
          </div>

          <div className="flex flex-1 overflow-hidden">
            {/* Wizard Sidebar (Desktop) */}
            <div className="hidden lg:flex w-72 bg-white border-r border-gray-200 flex-col overflow-y-auto custom-scrollbar">
              {getWizardSteps.map((cat, idx) => (
                <button key={cat.id} onClick={() => setWizardStepIndex(idx)} className={`text-left px-6 py-4 flex items-center border-l-4 transition-colors ${wizardStepIndex === idx ? 'border-[#2ec4b6] bg-[#2ec4b6]/10' : 'border-transparent hover:bg-gray-50'}`}>
                  {checkIsComplete(cat) ? <CheckCircle2 size={16} className="text-emerald-500 shrink-0 mr-3"/> : <Circle size={16} className="text-gray-300 shrink-0 mr-3"/>}
                  <span className={`text-sm ${wizardStepIndex === idx ? 'font-bold text-[#2ec4b6]' : 'font-medium text-gray-600'} truncate`}>{cat.title}</span>
                </button>
              ))}
            </div>

            {/* Wizard Content Area */}
            <div className="flex-1 flex flex-col bg-gray-50/50 overflow-hidden relative">
              {getWizardSteps.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                  <div className="w-20 h-20 bg-emerald-100 text-emerald-500 rounded-full flex items-center justify-center mb-6 shadow-sm"><CheckCircle2 size={40}/></div>
                  <h2 className="text-2xl font-bold text-gray-900 mb-2">All Caught Up!</h2>
                  <p className="text-gray-500 mb-8 max-w-md">You have completely filled out the House Guide. The AI Concierge now has maximum context.</p>
                  <AdminButton type="button" onClick={() => setIsWizardOpen(false)}>
                    Return to Dashboard
                  </AdminButton>
                </div>
              ) : (
                <>
                  {/* Progress Header (Mobile) */}
                  <div className="lg:hidden bg-white border-b border-gray-200 px-4 py-3 shrink-0 flex justify-between items-center shadow-sm">
                    <span className="text-xs font-bold text-gray-500">Step {wizardStepIndex + 1} of {getWizardSteps.length}</span>
                    <span className="text-sm font-bold text-[#2ec4b6] truncate max-w-[200px]">{getWizardSteps[wizardStepIndex].title}</span>
                  </div>

                  {/* Form Container */}
                  <div className="flex-1 overflow-y-auto p-4 sm:p-8 custom-scrollbar pb-32">
                    <div className="w-full">
                      <div className="mb-8">
                        <div className="inline-flex items-center justify-center p-3 bg-[#2ec4b6]/15 text-[#2ec4b6] rounded-md mb-4">
                          {(() => { const Icon = getWizardSteps[wizardStepIndex].icon; return <Icon size={28}/> })()}
                        </div>
                        <h1 className="text-3xl font-extrabold text-gray-900 mb-2">{getWizardSteps[wizardStepIndex].title}</h1>
                        <p className="text-gray-600">{getWizardSteps[wizardStepIndex].description}</p>
                      </div>

                      <AdminCard className="p-5 sm:p-8">
                        {getWizardSteps[wizardStepIndex].fields.map(renderField)}
                      </AdminCard>
                    </div>
                  </div>

                  {/* Wizard Footer / Actions */}
                  <div className="absolute bottom-0 left-0 right-0 bg-white border-t border-[#e1e1e1] p-4 sm:p-6 shadow-[0_-10px_30px_rgba(0,0,0,0.03)] z-20">
                    <div className="w-full flex flex-col-reverse sm:flex-row justify-between items-center gap-4">
                      <AdminButton type="button" variant="ghost" onClick={handleWizardSkip} className="w-full sm:w-auto">
                        Skip for now
                      </AdminButton>
                      <AdminButton
                        type="button"
                        onClick={handleWizardSaveAndNext}
                        disabled={isSubmitting}
                        className="w-full sm:w-auto"
                      >
                        {isSubmitting ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
                        Save & Continue
                        <ArrowRight size={18} />
                      </AdminButton>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}