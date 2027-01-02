import { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import {
  collection,
  addDoc,
  updateDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  where,
  writeBatch,
} from 'firebase/firestore';
import { getStorage, ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, cloudFunctions } from '../../../lib/firebase';
import {
  formatGuestSlug,
  getTypePublicSlug,
  mergePreviousSlugs,
  slugFromPropertyTypeName,
} from '../../../lib/guestPortalSlug';
import { buildAdminGuestPortalPreviewUrl } from '../../../lib/guestAccess';
import { buildGuestPortalPublicListingUrl } from '../../../lib/guestPortalQrCode';
import { downloadListingBrochure } from '../../../lib/listingBrochure';
import type { BrochureFormat } from '../../../lib/listingBrochureLayout';
import { useToast } from '../../../context/ToastContext';
import { AdminButton, AdminCard } from '../../../components/admin/AdminPageHeader';
import AddListingModeMenu from '../../../components/admin/AddListingModeMenu';
import GuestPortalPhonePreviewModal from '../../../components/admin/GuestPortalPhonePreviewModal';
import ListingBrochureActions from '../../../components/admin/ListingBrochureActions';
import { ensurePersistablePhotoUrl } from '../../../lib/adminPhotoUrl';
import { adminPath } from '../../../lib/adminRoutes';
import { httpsCallable } from 'firebase/functions';
import { httpsCallableMessage } from '../../../lib/callableError';
import {
  ArrowLeft,
  Link2,
  Building,
  Building2,
  Pencil,
  Trash2,
  User,
  CalendarSync,
  Image as ImageIcon,
  LayoutGrid,
  Loader2,
  Rows3,
  Smartphone,
  Copy,
  Check,
  ClipboardCopy,
  ClipboardPaste,
  CreditCard,
  X,
} from 'lucide-react';
import type { PropertyOutletContext } from './PropertyLayout';
import type { OwnerCrmRow } from '../../../lib/agentOwners';
import { LISTING_ALLOCATION_ROLES } from '../../../lib/adminAccess';
import {
  isAllocatedOwnerIdAllowed,
  ownersForAllocatedOwnerPicker,
} from '../../../lib/agentOwners';
import {
  countAllocatedListingsForOwner,
  countListingsTowardCapacity,
  creatorListingQuotaMessage,
  formatMaxListingsLabel,
  hasConfiguredListingCapacity,
  listingQuotaExceededMessage,
  summarizeListingCapacity,
} from '../../../lib/ownerListingQuota';
import {
  checkoutBillableSlots,
  FLAT_PRICE_EUR,
  hasPendingListingPayment,
  isListingBillingLocked,
  listingBillingBadge,
  listingPaymentReminder,
  listingYearProgress,
  parseFreeListings,
  parseListingBillingStatus,
  parsePaidBillableSlots,
  planListingBillingMarks,
  withUnpaidBillableCapacity,
} from '../../../lib/listingBilling';
import { useAdminSession } from '../../../context/AdminSessionContext';
import { isCalendarSyncEnabled } from '../../../lib/icalSync';
import { clonePropertyListing } from '../../../lib/clonePropertyListing';
import { deletePropertyListing } from '../../../lib/deletePropertyListing';
import {
  capturePropertyListingForCopy,
  clearCopiedListing,
  copiedListingSummary,
  pasteCopiedPropertyListing,
  readCopiedListing,
  type CopiedPropertyListing,
} from '../../../lib/propertyListingCopy';
import { ensureAreaDocument } from '../../../lib/ensureAreaDocument';
import PropertyWizardListingStep from '../../../components/admin/PropertyWizardListingStep';
import AddPropertyGuestPortalPreview from '../../../components/admin/AddPropertyGuestPortalPreview';
import {
  EMPTY_WIZARD_LISTING,
  firstWizardListingErrorKey,
  getWizardListingFieldErrors,
  scrollToWizardListingField,
  type WizardListingDraft,
  type WizardListingFieldErrors,
  type WizardListingFieldKey,
} from '../../../lib/wizardListingOnboarding';

type ListingLayoutMode = 'rows' | 'boxes';
const LISTING_LAYOUT_KEY = 'vailo_property_listings_layout';

export default function PropertyTypes() {
  const { property, propertyId, propertyAccess, lockedListingId } =
    useOutletContext<PropertyOutletContext>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { isPlatformAdmin, isAgent, profile, portfolioProperties, portfolioTypes } =
    useAdminSession();
  const isEndOwner = profile?.role === 'owner';

  const isListingOnly = propertyAccess.level === 'listing_only';
  const calendarSyncEnabled = isCalendarSyncEnabled(property);
  const canAssignAllocatedOwner = isPlatformAdmin || isAgent;
  const canEditUrlSlug = isPlatformAdmin;
  const allowedTypeIds = isListingOnly ? propertyAccess.typeIds : null;
  const listingOnlyAutoOpened = useRef(false);
  
  const [propertyTypes, setPropertyTypes] = useState<Array<{
    id: string;
    propertyTypeName?: string;
    ownerId?: string;
    billingStatus?: unknown;
    urlSlug?: string;
    typeSlug?: string;
    photoUrl?: string;
    internalRefCode?: string;
    iCalUrl?: string;
    createdAt?: string;
    previousUrlSlugs?: string[];
  } & Record<string, unknown>>>([]);
  const [owners, setOwners] = useState<Array<OwnerCrmRow & { maxListings?: number }>>([]);
  /** Assigned agency agent/owner — loaded separately (allocation picker only has role=owner). */
  const [assignedManager, setAssignedManager] = useState<{
    id: string;
    maxListings?: number;
  } | null>(null);
  const [layoutMode, setLayoutMode] = useState<ListingLayoutMode>(() => {
    try {
      return localStorage.getItem(LISTING_LAYOUT_KEY) === 'boxes' ? 'boxes' : 'rows';
    } catch {
      return 'rows';
    }
  });
  const [phonePreview, setPhonePreview] = useState<{
    listingKey: string;
    title: string;
    url: string;
  } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(LISTING_LAYOUT_KEY, layoutMode);
    } catch {
      /* ignore */
    }
  }, [layoutMode]);

  useEffect(() => {
    if (!phonePreview) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPhonePreview(null);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [phonePreview]);

  const allocatableOwners = useMemo(
    () => ownersForAllocatedOwnerPicker(profile, owners),
    [profile, owners]
  );
  
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingTypeId, setEditingTypeId] = useState<string | null>(null);
  const [isSubmittingType, setIsSubmittingType] = useState(false);
  const [isSlugManuallyEdited, setIsSlugManuallyEdited] = useState(false);
  const [slugBeforeEdit, setSlugBeforeEdit] = useState('');
  
  // Photo upload state
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [brochureBusy, setBrochureBusy] = useState<{
    listingId: string;
    format: BrochureFormat;
  } | null>(null);
  const brochureInFlightRef = useRef(new Set<string>());
  const [copiedUrlTypeId, setCopiedUrlTypeId] = useState<string | null>(null);
  const [cloningTypeId, setCloningTypeId] = useState<string | null>(null);
  const [copyingListingId, setCopyingListingId] = useState<string | null>(null);
  const [isPastingListing, setIsPastingListing] = useState(false);
  const [copiedListingClip, setCopiedListingClip] = useState<CopiedPropertyListing | null>(() =>
    readCopiedListing()
  );
  const [isPayingCapacity, setIsPayingCapacity] = useState(false);
  const [buyMoreSlots, setBuyMoreSlots] = useState(1);
  const [paymentHistory, setPaymentHistory] = useState<
    Array<{
      id: string;
      paidAt?: string;
      expiresAt?: string;
      billableSlots?: number;
      annualTotalEur?: number;
      checkoutMode?: string;
    }>
  >([]);

  /** Add-listing wizard (same UX as Add Property → First listing). */
  const [listingDraft, setListingDraft] = useState<WizardListingDraft>(EMPTY_WIZARD_LISTING);
  const [listingFieldErrors, setListingFieldErrors] = useState<WizardListingFieldErrors>({});

  const initialFormState = {
    listingUrl: '',
    airbnbUrl: '',
    bookingUrl: '',
    googleMapsUrl: '',
    propertyTypeName: '',
    urlSlug: '',
    latitude: '',
    longitude: '',
    wifiName: '',
    wifiPassword: '',
    whatsapp: '',
    internalRefCode: '',
    googleRating: '',
    googlePlaceId: '',
    ownerId: '',
    iCalUrl: '',
    photoUrl: '',
    addressLine: '',
    area: '',
    city: '',
    postCode: '',
    country: '',
    onboardingNotes: '',
  };
  const [typeFormData, setTypeFormData] = useState(initialFormState);

  useEffect(() => {
    if (!propertyId) return;
    const unsubscribe = onSnapshot(collection(db, 'properties', propertyId, 'propertyTypes'), (snapshot) => {
      const typesData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setPropertyTypes(typesData);
    });
    return () => unsubscribe();
  }, [propertyId]);

  useEffect(() => {
    if (!propertyId) {
      setPaymentHistory([]);
      return;
    }
    const paymentsQuery = query(
      collection(db, 'properties', propertyId, 'listingPayments'),
      orderBy('paidAt', 'desc')
    );
    const unsubscribe = onSnapshot(
      paymentsQuery,
      (snapshot) => {
        setPaymentHistory(
          snapshot.docs.map((paymentDoc) => {
            const data = paymentDoc.data();
            return {
              id: paymentDoc.id,
              paidAt: typeof data.paidAt === 'string' ? data.paidAt : undefined,
              expiresAt: typeof data.expiresAt === 'string' ? data.expiresAt : undefined,
              billableSlots:
                typeof data.billableSlots === 'number' ? data.billableSlots : undefined,
              annualTotalEur:
                typeof data.annualTotalEur === 'number' ? data.annualTotalEur : undefined,
              checkoutMode:
                typeof data.checkoutMode === 'string' ? data.checkoutMode : undefined,
            };
          })
        );
      },
      () => setPaymentHistory([])
    );
    return () => unsubscribe();
  }, [propertyId]);

  useEffect(() => {
    const q = query(collection(db, 'owners'), where('role', 'in', [...LISTING_ALLOCATION_ROLES]));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const ownersData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setOwners(ownersData);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const ownerId = String(property?.ownerId || '').trim();
    if (!ownerId) {
      setAssignedManager(null);
      return;
    }
    let cancelled = false;
    getDoc(doc(db, 'owners', ownerId))
      .then((snap) => {
        if (cancelled) return;
        if (!snap.exists()) {
          setAssignedManager(null);
          return;
        }
        const data = snap.data() as { maxListings?: number };
        setAssignedManager({ id: snap.id, maxListings: data.maxListings });
      })
      .catch(() => {
        if (!cancelled) setAssignedManager(null);
      });
    return () => {
      cancelled = true;
    };
  }, [property?.ownerId]);

  useEffect(() => {
    if (isFormOpen && !editingTypeId && !typeFormData.internalRefCode) {
      setTypeFormData(prev => ({ ...prev, internalRefCode: `TYP-${Math.random().toString(36).substring(2, 8).toUpperCase()}` }));
    }
  }, [isFormOpen, editingTypeId]);

  const visiblePropertyTypes = useMemo(() => {
    if (!allowedTypeIds) return propertyTypes;
    return propertyTypes.filter((t) => allowedTypeIds.includes(t.id));
  }, [propertyTypes, allowedTypeIds]);

  /** Agency portfolio capacity for this property shell (admin + assigned agent view). */
  const agencyCapacity = useMemo(() => {
    const maxRaw =
      property?.maxListings != null && hasConfiguredListingCapacity(property.maxListings)
        ? property.maxListings
        : assignedManager?.maxListings;
    const used = propertyTypes.length;
    const paidBillableSlots = property?.paidBillableSlots;
    const billingPlan = planListingBillingMarks(
      propertyTypes,
      property?.freeListings,
      paidBillableSlots
    );
    // Use effective free allowance (floors at sticky free forever).
    const freeAllowance = billingPlan.freeAllowance;
    const billing = withUnpaidBillableCapacity(billingPlan, maxRaw, freeAllowance);
    const checkout = checkoutBillableSlots({
      maxListings: maxRaw,
      freeListings: freeAllowance,
      paidBillableSlots,
      pendingPaymentCount: billing.pendingPayment,
    });
    const billingFields = {
      freeAllowance,
      freeForever: billing.freeForever,
      pendingPayment: billing.pendingPayment,
      paid: billing.paid,
      paidBillableSlots: parsePaidBillableSlots(paidBillableSlots),
      payableCount: billing.payableCount,
      unpaidBillableCapacity: billing.unpaidBillableCapacity,
      checkoutSlots: checkout.slots,
      checkoutAnnualEur: checkout.annualEur,
    };
    if (!hasConfiguredListingCapacity(maxRaw)) {
      // Still expose billing marks so agencies with pending/unpaid slots are blocked
      // (platform admins stay able to add regardless).
      return {
        max: null as number | null,
        unlimited: false,
        used,
        remaining: null as number | null,
        canCreate: isPlatformAdmin,
        configured: false,
        ...billingFields,
      };
    }
    return {
      ...summarizeListingCapacity(maxRaw, used, property?.listingCapacityExpiresAt),
      configured: true,
      ...billingFields,
    };
  }, [
    property?.maxListings,
    property?.freeListings,
    property?.paidBillableSlots,
    property?.listingCapacityExpiresAt,
    assignedManager?.maxListings,
    propertyTypes,
    isPlatformAdmin,
  ]);

  /** Agency clients (agent/owner managing this portfolio) can pay; listing-only users cannot. */
  const isAgencyBillingPayer = useMemo(() => {
    if (isPlatformAdmin) return true;
    if (isListingOnly || !profile?.id || !propertyId) return false;
    if (profile.role !== 'agent' && profile.role !== 'owner') return false;
    if (property?.ownerId && property.ownerId === profile.id) return true;
    if (assignedManager?.id && assignedManager.id === profile.id) return true;
    // Portfolio access: agent/owner session already scoped to agencies they manage.
    return portfolioProperties.some((p) => p.id === propertyId);
  }, [
    isPlatformAdmin,
    isListingOnly,
    profile?.id,
    profile?.role,
    propertyId,
    property?.ownerId,
    assignedManager?.id,
    portfolioProperties,
  ]);

  const canPayListingCapacity = useMemo(() => {
    if (!agencyCapacity || !isAgencyBillingPayer) return false;
    return (
      agencyCapacity.checkoutSlots > 0 ||
      agencyCapacity.pendingPayment > 0 ||
      agencyCapacity.payableCount > 0
    );
  }, [agencyCapacity, isAgencyBillingPayer]);

  const canBuyMoreListings = useMemo(() => {
    if (!isAgencyBillingPayer) return false;
    if (!agencyCapacity?.configured || agencyCapacity.unlimited) return false;
    if (agencyCapacity.max == null || agencyCapacity.max < 1) return false;
    return true;
  }, [agencyCapacity, isAgencyBillingPayer]);

  const yearProgress = useMemo(
    () =>
      listingYearProgress(
        property?.listingCapacityPaidAt,
        property?.listingCapacityExpiresAt
      ),
    [property?.listingCapacityPaidAt, property?.listingCapacityExpiresAt]
  );
  const paymentReminder = useMemo(
    () => listingPaymentReminder(yearProgress, 30),
    [yearProgress]
  );
  const listingPeriodActive = yearProgress ? !yearProgress.expired : true;

  const listingBillingById = useMemo(
    () =>
      planListingBillingMarks(
        propertyTypes,
        property?.freeListings,
        property?.paidBillableSlots
      ).statusById,
    [propertyTypes, property?.freeListings, property?.paidBillableSlots]
  );

  // Keep listing billing marks in sync with freeListings + prepaid billable capacity.
  // Also raise freeListings when sticky free-forever listings exceed the stored allowance.
  useEffect(() => {
    if (!propertyId || propertyTypes.length === 0) return;
    const plan = planListingBillingMarks(
      propertyTypes,
      property?.freeListings,
      property?.paidBillableSlots
    );
    const storedFree = parseFreeListings(property?.freeListings);
    const needsFreeSync = plan.freeForever > storedFree;
    if (plan.updates.length === 0 && !needsFreeSync) return;

    let cancelled = false;
    const run = async () => {
      try {
        if (needsFreeSync) {
          await updateDoc(doc(db, 'properties', propertyId), {
            freeListings: plan.freeForever,
          });
        }
        // Firestore batches cap at 500 writes.
        for (let i = 0; i < plan.updates.length; i += 400) {
          if (cancelled) return;
          const chunk = plan.updates.slice(i, i + 400);
          const batch = writeBatch(db);
          for (const update of chunk) {
            batch.update(
              doc(db, 'properties', propertyId, 'propertyTypes', update.id),
              {
                billingStatus: update.billingStatus,
                billingStatusUpdatedAt: new Date().toISOString(),
              }
            );
          }
          await batch.commit();
        }
      } catch (err) {
        console.warn('Could not sync listing billing marks:', err);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [propertyId, property?.freeListings, property?.paidBillableSlots, propertyTypes]);

  useEffect(() => {
    const billing = searchParams.get('billing');
    const checkoutId = String(searchParams.get('checkout') || '').trim();
    if (!billing) return;
    let cancelled = false;
    const clearBillingParams = () => {
      const next = new URLSearchParams(searchParams);
      next.delete('billing');
      next.delete('checkout');
      setSearchParams(next, { replace: true });
    };
    if (billing === 'cancelled') {
      toast.info('Payment cancelled.');
      clearBillingParams();
      return;
    }
    if (billing !== 'success') {
      clearBillingParams();
      return;
    }
    toast.success('Payment received. Unlocking listing capacity…');
    void (async () => {
      try {
        const confirmCheckout = httpsCallable<
          { checkoutId?: string; propertyId?: string },
          { ok?: boolean; fulfilled?: boolean; duplicate?: boolean }
        >(cloudFunctions, 'confirmAgencyListingCheckout', { timeout: 60000 });
        await confirmCheckout(
          checkoutId ? { checkoutId } : propertyId ? { propertyId } : {}
        );
        if (!cancelled) {
          toast.success('Listing capacity is ready. You can add properties now.');
        }
      } catch (err) {
        if (!cancelled) {
          toast.error(
            httpsCallableMessage(
              err,
              'Payment received, but listing unlock is still updating. Refresh in a minute.'
            )
          );
        }
      } finally {
        if (!cancelled) clearBillingParams();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [propertyId, searchParams, setSearchParams, toast]);

  const startListingCapacityCheckout = async (input: {
    mode?: 'settle' | 'buy_more';
    extraSlots?: number;
  }) => {
    if (!propertyId || isPayingCapacity) return;
    setIsPayingCapacity(true);
    try {
      const createCheckout = httpsCallable<
        { propertyId: string; mode?: string; extraSlots?: number },
        {
          ok?: boolean;
          checkoutUrl?: string;
          billableSlots?: number;
          annualTotalEur?: number;
        }
      >(cloudFunctions, 'createAgencyListingCheckout', { timeout: 60000 });
      const res = await createCheckout({
        propertyId,
        mode: input.mode || 'settle',
        ...(input.extraSlots != null ? { extraSlots: input.extraSlots } : {}),
      });
      const url = String(res.data?.checkoutUrl || '').trim();
      if (!url) {
        throw new Error('Checkout URL missing');
      }
      window.location.assign(url);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: string }).code || '')
          : '';
      toast.error(
        httpsCallableMessage(
          err,
          code === 'functions/not-found'
            ? 'Listing payment is not deployed yet. Deploy createAgencyListingCheckout and try again.'
            : 'Could not start payment. Please try again.'
        )
      );
      setIsPayingCapacity(false);
    }
  };

  const handlePayListingCapacity = async () => {
    if (!canPayListingCapacity) return;
    await startListingCapacityCheckout({ mode: 'settle' });
  };

  const handleBuyMoreListings = async () => {
    if (!canBuyMoreListings) return;
    const slots = Math.max(1, Math.min(50, Math.floor(buyMoreSlots) || 1));
    await startListingCapacityCheckout({ mode: 'buy_more', extraSlots: slots });
  };

  const openTypeEditor = (typeData: (typeof propertyTypes)[0]) => {
    if (isListingOnly && !propertyAccess.typeIds.includes(typeData.id)) {
      toast.error('You can only edit your assigned listing.');
      return;
    }
    if (
      isListingBillingLocked(
        typeData.billingStatus,
        property?.listingCapacityExpiresAt,
        listingBillingById[typeData.id] || null
      )
    ) {
      toast.error(
        listingPeriodActive
          ? 'Pay outstanding listing capacity before opening this listing.'
          : 'Paid year ended. Renew to reactivate this listing.'
      );
      return;
    }

    let cleanSlug = typeData.urlSlug || '';
    if (property?.urlSlug && cleanSlug.startsWith(`${property.urlSlug}/`)) {
      cleanSlug = cleanSlug.replace(`${property.urlSlug}/`, '');
    }

    setTypeFormData({ ...initialFormState, ...typeData, urlSlug: cleanSlug });
    setSlugBeforeEdit(formatGuestSlug(cleanSlug));
    setEditingTypeId(typeData.id);
    setIsSlugManuallyEdited(true);
    setPhotoFile(null);
    setPhotoPreview(typeData.photoUrl || null);
    const existingListingUrl = String(typeData.listingUrl || '').trim();
    const existingReferenceUrls = Array.isArray(typeData.referenceUrls)
      ? typeData.referenceUrls.map((u: unknown) => String(u || '').trim()).filter(Boolean)
      : [];
    setListingDraft({
      ...EMPTY_WIZARD_LISTING,
      propertyTypeName: String(typeData.propertyTypeName || ''),
      urlSlug: cleanSlug,
      googleMapsUrl: String(typeData.googleMapsUrl || ''),
      listingUrl: existingListingUrl,
      referenceUrls: existingReferenceUrls.length
        ? existingReferenceUrls
        : existingListingUrl
          ? [existingListingUrl]
          : [''],
      iCalUrl: '',
      addressLine: String(typeData.addressLine || ''),
      country: String(typeData.country || ''),
      city: String(typeData.city || ''),
      area: String(typeData.area || ''),
      postCode: String(typeData.postCode || ''),
      latitude: String(typeData.latitude || ''),
      longitude: String(typeData.longitude || ''),
      googlePlaceId: String(typeData.googlePlaceId || ''),
      googleRating: String(typeData.googleRating || ''),
      photoUrl: String(typeData.photoUrl || ''),
      onboardingNotes: '',
      wifiName: String(typeData.wifiName || ''),
      wifiPassword: String(typeData.wifiPassword || ''),
      whatsapp: String(typeData.whatsapp || ''),
      phone: String(typeData.phone || ''),
      internalRefCode: String(typeData.internalRefCode || ''),
    });
    setListingFieldErrors({});
    setIsFormOpen(true);

    const next = new URLSearchParams(searchParams);
    next.set('listing', typeData.id);
    setSearchParams(next, { replace: true });
  };

  const syncEditDraftToTypeForm = (next: WizardListingDraft) => {
    setListingDraft(next);
    setTypeFormData((prev) => ({
      ...prev,
      propertyTypeName: next.propertyTypeName,
      urlSlug: next.urlSlug,
      googleMapsUrl: next.googleMapsUrl,
      addressLine: next.addressLine,
      country: next.country,
      city: next.city,
      area: next.area,
      postCode: next.postCode,
      latitude: next.latitude,
      longitude: next.longitude,
      googlePlaceId: next.googlePlaceId,
      googleRating: next.googleRating,
      photoUrl: next.photoUrl || prev.photoUrl,
      wifiName: next.wifiName,
      wifiPassword: next.wifiPassword,
      whatsapp: next.whatsapp,
      phone: next.phone,
      internalRefCode: next.internalRefCode,
      listingUrl: String(next.listingUrl || '').trim(),
      // Kept off the edit UI — do not clear existing values on save unless rewritten elsewhere.
      airbnbUrl: prev.airbnbUrl,
      bookingUrl: prev.bookingUrl,
      onboardingNotes: prev.onboardingNotes,
      iCalUrl: prev.iCalUrl,
      ownerId: prev.ownerId,
    }));
  };

  useEffect(() => {
    if (listingOnlyAutoOpened.current || isFormOpen) return;
    const listingFromQuery = searchParams.get('listing');
    const targetId =
      listingFromQuery ||
      (isListingOnly &&
      lockedListingId &&
      !(propertyAccess.level === 'listing_only' && propertyAccess.typeIds.length > 1)
        ? lockedListingId
        : null);
    if (!targetId) return;
    const type = propertyTypes.find((t) => t.id === targetId);
    if (!type) return;
    if (isListingOnly && !propertyAccess.typeIds.includes(type.id)) return;
    if (
      isListingBillingLocked(
        type.billingStatus,
        property?.listingCapacityExpiresAt,
        planListingBillingMarks(
          propertyTypes,
          property?.freeListings,
          property?.paidBillableSlots
        ).statusById[type.id] || null
      )
    ) {
      return;
    }
    listingOnlyAutoOpened.current = true;
    openTypeEditor(type);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open once from ?listing= or single assigned listing
  }, [isListingOnly, lockedListingId, propertyTypes, propertyAccess, searchParams, isFormOpen]);

  const handleTypeChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    if (e.target.name === 'urlSlug' && canEditUrlSlug) setIsSlugManuallyEdited(true);

    setTypeFormData(prev => {
      const newData = { ...prev, [e.target.name]: e.target.value };

      // Force city reset if country changes
      if (e.target.name === 'country') {
        newData.city = '';
      }

      // Auto-generate slug from name only when creating a listing (admins may override manually)
      if (
        e.target.name === 'propertyTypeName' &&
        !isSlugManuallyEdited &&
        (!editingTypeId || canEditUrlSlug)
      ) {
        newData.urlSlug = slugFromPropertyTypeName(e.target.value);
      }

      return newData;
    });
  };

  // --- CRUD OPERATIONS --- //
  const handleEditClick = (typeData: (typeof propertyTypes)[0]) => {
    openTypeEditor(typeData);
  };

  const typePendingLocked = (type: (typeof propertyTypes)[0]) => {
    const billingStatus =
      parseListingBillingStatus(type.billingStatus) || listingBillingById[type.id] || null;
    return isListingBillingLocked(
      type.billingStatus,
      property?.listingCapacityExpiresAt,
      billingStatus
    );
  };

  const handleDeleteClick = async (typeId: string, typeName: string) => {
    if (isListingOnly) {
      toast.error('You cannot delete property listings.');
      return;
    }
    const isLastListing = propertyTypes.length <= 1;
    const confirmMessage = isLastListing
      ? `Delete "${typeName}"? This is the only listing here, so the property will also be removed from Your Portfolio → Properties.`
      : `Delete listing "${typeName}"? This cannot be undone.`;
    if (!window.confirm(confirmMessage)) return;
    try {
      const { deletedProperty } = await deletePropertyListing({
        propertyId,
        listingId: typeId,
      });
      if (deletedProperty) {
        toast.success('Listing and property removed.');
        navigate(adminPath('/properties'));
      } else {
        toast.success('Listing deleted.');
      }
    } catch {
      toast.error('Failed to delete property listing.');
    }
  };

  const handleCloneClick = async (type: (typeof propertyTypes)[0]) => {
    if (isListingOnly) {
      toast.error('You cannot create new property listings.');
      return;
    }
    if (typePendingLocked(type)) return;
    if (
      !isPlatformAdmin &&
      hasPendingListingPayment(
        propertyTypes,
        property?.freeListings,
        property?.paidBillableSlots
      )
    ) {
      toast.error('Pay outstanding listing capacity before adding listings.');
      return;
    }
    if (
      !window.confirm(
        `Clone "${type.propertyTypeName}"? A new listing will be created in this property with the same settings, local gems, and house guide. Reservations and analytics are not copied.`
      )
    ) {
      return;
    }

    setCloningTypeId(type.id);
    try {
      const result = await clonePropertyListing({
        propertyId,
        sourceTypeId: type.id,
        sourceData: type,
        existingTypes: propertyTypes,
        propertyName: property?.propertyName,
      });

      const parts = [
        'Listing cloned.',
        result.gemsCopied > 0 ? `${result.gemsCopied} local gem${result.gemsCopied === 1 ? '' : 's'}` : null,
        result.featuresCopied > 0 ? `${result.featuresCopied} feature${result.featuresCopied === 1 ? '' : 's'}` : null,
        result.houseGuideCopied ? 'house guide' : null,
      ].filter(Boolean);

      toast.success(parts.length > 1 ? parts.join(' · ') : 'Listing cloned.');
      openTypeEditor({ id: result.newTypeId, ...result.listingData });
    } catch (error) {
      console.error('Clone listing failed:', error);
      toast.error('Failed to clone property listing.');
    } finally {
      setCloningTypeId(null);
    }
  };

  const handleCopyListingForPaste = async (type: (typeof propertyTypes)[0]) => {
    if (!isPlatformAdmin) return;
    if (typePendingLocked(type)) return;
    setCopyingListingId(type.id);
    try {
      const clip = await capturePropertyListingForCopy({
        propertyId,
        typeId: type.id,
        typeData: type,
        propertyName: property?.propertyName,
      });
      setCopiedListingClip(clip);
      toast.success(
        `Copied "${type.propertyTypeName}" — open another property and click Paste listing.`
      );
    } catch (error) {
      console.error('Copy listing failed:', error);
      toast.error('Failed to copy property listing.');
    } finally {
      setCopyingListingId(null);
    }
  };

  const handlePasteCopiedListing = async () => {
    if (!isPlatformAdmin || !copiedListingClip || !propertyId) return;
    if (isListingOnly) {
      toast.error('You cannot create new property listings.');
      return;
    }
    if (
      !window.confirm(
        `Paste "${copiedListingClip.sourceListingName || 'listing'}" into ${property?.propertyName || 'this property'}? A new listing will be created with settings, local gems, and house guide. Reservations and analytics are not copied.`
      )
    ) {
      return;
    }

    setIsPastingListing(true);
    try {
      const result = await pasteCopiedPropertyListing({
        propertyId,
        clip: copiedListingClip,
        existingTypes: propertyTypes,
        propertyName: property?.propertyName,
      });

      const parts = [
        'Listing pasted.',
        result.gemsCopied > 0 ? `${result.gemsCopied} local gem${result.gemsCopied === 1 ? '' : 's'}` : null,
        result.featuresCopied > 0 ? `${result.featuresCopied} feature${result.featuresCopied === 1 ? '' : 's'}` : null,
        result.houseGuideCopied ? 'house guide' : null,
      ].filter(Boolean);

      toast.success(parts.length > 1 ? parts.join(' · ') : 'Listing pasted.');
      openTypeEditor({ id: result.newTypeId, ...result.listingData });
    } catch (error) {
      console.error('Paste listing failed:', error);
      toast.error('Failed to paste property listing.');
    } finally {
      setIsPastingListing(false);
    }
  };

  const submitPropertyType = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!propertyId) return;
    if (isListingOnly && editingTypeId && !propertyAccess.typeIds.includes(editingTypeId)) {
      toast.error('You can only edit your assigned listing.');
      return;
    }
    if (isListingOnly && !editingTypeId) {
      toast.error('You cannot create new property listings.');
      return;
    }
    if (
      !editingTypeId &&
      !isPlatformAdmin &&
      hasPendingListingPayment(
        propertyTypes,
        property?.freeListings,
        property?.paidBillableSlots
      )
    ) {
      toast.error('Pay outstanding listing capacity before adding listings.');
      return;
    }

    if (editingTypeId) {
      const errors = getWizardListingFieldErrors(listingDraft);
      setListingFieldErrors(errors);
      const firstKey = firstWizardListingErrorKey(errors);
      if (firstKey) {
        toast.warning('Please complete the highlighted listing fields.');
        window.setTimeout(() => scrollToWizardListingField(firstKey), 50);
        return;
      }
    }

    const formForSave = editingTypeId
      ? {
          ...typeFormData,
          propertyTypeName: listingDraft.propertyTypeName,
          urlSlug: listingDraft.urlSlug,
          googleMapsUrl: listingDraft.googleMapsUrl,
          addressLine: listingDraft.addressLine,
          country: listingDraft.country,
          city: listingDraft.city,
          area: listingDraft.area,
          postCode: listingDraft.postCode,
          latitude: listingDraft.latitude,
          longitude: listingDraft.longitude,
          googlePlaceId: listingDraft.googlePlaceId,
          googleRating: listingDraft.googleRating,
          photoUrl: listingDraft.photoUrl || typeFormData.photoUrl,
          wifiName: listingDraft.wifiName,
          wifiPassword: listingDraft.wifiPassword,
          whatsapp: listingDraft.whatsapp,
          internalRefCode: listingDraft.internalRefCode,
        }
      : typeFormData;

    if (!formForSave.country?.trim() || !formForSave.city?.trim()) {
      toast.warning('Please set country and city / master area for this listing.');
      return;
    }

    setIsSubmittingType(true);
    
    try {
      const ensuredArea = await ensureAreaDocument({
        country: formForSave.country,
        areaName: formForSave.city,
      });

      let finalPhotoUrl = formForSave.photoUrl;

      if (photoFile) {
        const storage = getStorage();
        const fileRef = ref(storage, `propertyTypes/${propertyId}/${Date.now()}_${photoFile.name}`);
        await uploadBytes(fileRef, photoFile);
        finalPhotoUrl = await getDownloadURL(fileRef);
      } else if (finalPhotoUrl) {
        finalPhotoUrl = await ensurePersistablePhotoUrl(finalPhotoUrl, {
          googlePlaceId: formForSave.googlePlaceId,
          docId: editingTypeId || undefined,
        });
      }

      const existingType = editingTypeId
        ? propertyTypes.find((t) => t.id === editingTypeId)
        : null;
      const newSlug = canEditUrlSlug
        ? formatGuestSlug(formForSave.urlSlug)
        : editingTypeId && existingType
          ? getTypePublicSlug(existingType)
          : formatGuestSlug(formForSave.urlSlug) ||
            slugFromPropertyTypeName(formForSave.propertyTypeName);
      const slugChanged = canEditUrlSlug && newSlug !== getTypePublicSlug(existingType ?? {});
      const payload: Record<string, unknown> = {
        ...formForSave,
        country: formForSave.country.trim(),
        city: ensuredArea.areaName,
        urlSlug: newSlug,
        typeSlug: newSlug,
        photoUrl: finalPhotoUrl,
        previousUrlSlugs: slugChanged
          ? mergePreviousSlugs(
              existingType?.previousUrlSlugs as string[] | undefined,
              editingTypeId ? slugBeforeEdit : undefined,
              newSlug
            )
          : existingType?.previousUrlSlugs ?? [],
      };

      if (isEndOwner) {
        if (editingTypeId && existingType) {
          payload.ownerId = existingType.ownerId ?? '';
        } else {
          delete payload.ownerId;
        }
      } else if (
        isAgent &&
        payload.ownerId &&
        !isAllocatedOwnerIdAllowed(profile, String(payload.ownerId), owners)
      ) {
        toast.error('You can only assign owners from your list.');
        setIsSubmittingType(false);
        return;
      }

      const nextOwnerId = String(payload.ownerId || '');
      const previousOwnerId = existingType?.ownerId ? String(existingType.ownerId) : '';
      if (nextOwnerId && nextOwnerId !== previousOwnerId) {
        const owner = owners.find((o) => o.id === nextOwnerId);
        const already = await countAllocatedListingsForOwner(db, nextOwnerId, editingTypeId);
        const quotaError = listingQuotaExceededMessage(owner, already);
        if (quotaError) {
          toast.error(quotaError);
          setIsSubmittingType(false);
          return;
        }
      }

      if (!editingTypeId && profile && (profile.role === 'agent' || profile.role === 'owner')) {
        const used = countListingsTowardCapacity(profile, portfolioProperties, portfolioTypes);
        const creatorQuotaError = creatorListingQuotaMessage(profile, used);
        if (creatorQuotaError) {
          toast.error(creatorQuotaError);
          setIsSubmittingType(false);
          return;
        }
      }

      if (editingTypeId) {
        const typeRef = doc(db, 'properties', propertyId, 'propertyTypes', editingTypeId);
        await updateDoc(typeRef, { ...payload, updatedAt: new Date().toISOString() });
      } else {
        const createdAt = new Date().toISOString();
        const billingPlan = planListingBillingMarks(
          [
            ...propertyTypes.map((t) => ({
              id: t.id,
              createdAt: t.createdAt as string | undefined,
              billingStatus: t.billingStatus as string | null | undefined,
            })),
            { id: '__new__', createdAt, billingStatus: null },
          ],
          property?.freeListings,
          property?.paidBillableSlots
        );
        await addDoc(collection(db, 'properties', propertyId, 'propertyTypes'), {
          ...payload,
          createdAt,
          billingStatus: billingPlan.statusById.__new__ || 'pending_payment',
          billingStatusUpdatedAt: createdAt,
        });
      }

      // Keep property-level location in sync for portfolio list / fallbacks.
      await updateDoc(doc(db, 'properties', propertyId), {
        country: formForSave.country.trim(),
        area: ensuredArea.areaName,
        city: ensuredArea.areaName,
        updatedAt: new Date().toISOString(),
      });
      
      cancelForm();
    } catch (error) {
      console.error(error);
      toast.error("Failed to save property listing.");
    } finally {
      setIsSubmittingType(false);
    }
  };

  const cancelForm = () => {
    setIsFormOpen(false);
    setEditingTypeId(null);
    setSlugBeforeEdit('');
    setTypeFormData(initialFormState);
    setPhotoFile(null);
    setPhotoPreview(null);
    setIsSlugManuallyEdited(false);
    setListingDraft(EMPTY_WIZARD_LISTING);
    setListingFieldErrors({});
    if (!isListingOnly && searchParams.get('listing')) {
      const next = new URLSearchParams(searchParams);
      next.delete('listing');
      setSearchParams(next, { replace: true });
    }
  };

  const handleDownloadBrochure = async (
    type: (typeof propertyTypes)[0],
    format: BrochureFormat
  ) => {
    const url = buildGuestPortalPublicListingUrl(property, type);
    if (!url) {
      toast.warning('Set property and unit URL slugs before downloading a brochure.');
      return;
    }
    if (typePendingLocked(type)) return;
    if (brochureInFlightRef.current.has(type.id)) return;
    brochureInFlightRef.current.add(type.id);
    setBrochureBusy({ listingId: type.id, format });
    try {
      await downloadListingBrochure({
        propertyId,
        listingId: type.id,
        propertySlug: property.urlSlug,
        listing: {
          urlSlug: type.urlSlug,
          typeSlug: type.typeSlug,
          propertyTypeName: type.propertyTypeName,
        },
        publicGuestUrl: url,
        format,
      });
      toast.success(`${format} brochure downloaded.`);
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Failed to download brochure.';
      toast.error(message);
    } finally {
      brochureInFlightRef.current.delete(type.id);
      setBrochureBusy((current) => (current?.listingId === type.id ? null : current));
    }
  };

  const copyListingUrl = (type: (typeof propertyTypes)[0]) => {
    const url = buildGuestPortalPublicListingUrl(property, type);
    if (!url) {
      toast.warning('Set property and unit URL slugs before copying the guest portal link.');
      return;
    }
    navigator.clipboard.writeText(url);
    setCopiedUrlTypeId(type.id);
    setTimeout(() => setCopiedUrlTypeId(null), 2000);
    toast.success('Guest portal URL copied.');
  };

  const openPhonePreview = (type: (typeof propertyTypes)[0]) => {
    if (typePendingLocked(type)) return;
    const propSlug = formatGuestSlug(property.urlSlug);
    const unitSlug = getTypePublicSlug(type);
    if (!propSlug || !unitSlug) {
      toast.warning('Set property and unit URL slugs before opening the portal.');
      return;
    }
    const url = buildAdminGuestPortalPreviewUrl(
      window.location.origin,
      propSlug,
      unitSlug,
      type.id,
      { mobileFrame: true }
    );
    setPhonePreview({
      listingKey: `${propertyId}-${type.id}`,
      title: type.propertyTypeName || 'Listing',
      url,
    });
  };

  const pendingPaymentBlocksAdd = (agencyCapacity?.pendingPayment ?? 0) > 0;
  const paidYearExpired = Boolean(yearProgress?.expired);
  // Agencies: block on pending payment, expired paid year, or full capacity.
  // Platform admins: never blocked by billing (can still add listings).
  const addListingBlocked =
    !isPlatformAdmin &&
    (pendingPaymentBlocksAdd ||
      paidYearExpired ||
      (agencyCapacity != null &&
        agencyCapacity.configured &&
        !agencyCapacity.canCreate));
  const addListingDisabledTitle = pendingPaymentBlocksAdd
    ? 'Pay outstanding listing capacity before adding listings'
    : paidYearExpired
      ? 'Paid year ended. Renew before adding listings'
      : 'Listing capacity reached for this agency';
  const addListingHref = adminPath(`/add-property?parent=${encodeURIComponent(propertyId)}`);
  const addListingAiHref = adminPath(
    `/listing-import?parent=${encodeURIComponent(propertyId)}`
  );

  // --- RENDER LIST VIEW --- //
  if (!isFormOpen || !editingTypeId) {
    return (
      <div>
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 mb-6">
          <div>
            <h3 className="text-lg font-bold text-gray-900">Property Listings</h3>
            <p className="text-sm text-gray-500">Manage rentable property listings and guest portals</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {visiblePropertyTypes.length > 0 ? (
              <div className="inline-flex rounded-xl border border-gray-200 bg-white p-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setLayoutMode('rows')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    layoutMode === 'rows'
                      ? 'bg-vailo-teal text-white'
                      : 'text-gray-600 hover:bg-gray-50'
                  }`}
                  title="List as rows"
                >
                  <Rows3 size={14} />
                  Rows
                </button>
                <button
                  type="button"
                  onClick={() => setLayoutMode('boxes')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    layoutMode === 'boxes'
                      ? 'bg-vailo-teal text-white'
                      : 'text-gray-600 hover:bg-gray-50'
                  }`}
                  title="List as boxes"
                >
                  <LayoutGrid size={14} />
                  Boxes
                </button>
              </div>
            ) : null}
            {isPlatformAdmin && copiedListingClip && !isListingOnly && (
              <AdminButton
                type="button"
                variant="accent"
                onClick={() => void handlePasteCopiedListing()}
                disabled={isPastingListing}
              >
                {isPastingListing ? (
                  <Loader2 size={18} className="animate-spin" />
                ) : (
                  <ClipboardPaste size={18} />
                )}
                Paste listing
              </AdminButton>
            )}
            {!isListingOnly && (
              <AddListingModeMenu
                guidedHref={addListingHref}
                aiHref={addListingAiHref}
                disabled={addListingBlocked}
                disabledTitle={addListingDisabledTitle}
              />
            )}
          </div>
        </div>

        {agencyCapacity && (
          <AdminCard className="p-4 sm:p-5 mb-6">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-1">
                  Capacity
                </p>
                <p className="text-xl font-bold text-vailo-dark">
                  {!agencyCapacity.configured
                    ? 'Not set'
                    : agencyCapacity.unlimited
                      ? 'Unlimited'
                      : formatMaxListingsLabel(agencyCapacity.max)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-1">
                  Listings used
                </p>
                <p className="text-xl font-bold text-vailo-dark tabular-nums">
                  {agencyCapacity.used}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-1">
                  Remaining
                </p>
                <p className="text-xl font-bold text-vailo-dark tabular-nums">
                  {!agencyCapacity.configured
                    ? '—'
                    : agencyCapacity.unlimited
                      ? 'Unlimited'
                      : agencyCapacity.remaining}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-1">
                  Free forever
                </p>
                <p className="text-xl font-bold text-emerald-700 tabular-nums">
                  {agencyCapacity.freeForever}
                  <span className="text-sm font-semibold text-gray-400">
                    /{agencyCapacity.freeAllowance}
                  </span>
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-1">
                  Pending payment
                </p>
                <p className="text-xl font-bold text-amber-700 tabular-nums">
                  {agencyCapacity.pendingPayment}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-1">
                  Paid
                </p>
                <p className="text-xl font-bold text-vailo-teal tabular-nums">
                  {agencyCapacity.paid}
                  <span className="text-sm font-semibold text-gray-400">
                    /{agencyCapacity.paidBillableSlots}
                  </span>
                </p>
              </div>
            </div>
            {yearProgress ? (
              <div className="mt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-t border-gray-100 pt-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-1">
                    Paid year
                  </p>
                  <p className="text-lg font-bold text-vailo-dark tabular-nums">
                    {yearProgress.counterLabel}
                  </p>
                  <p className="text-xs text-gray-600 mt-0.5">
                    {yearProgress.expired
                      ? 'Paid year ended'
                      : `${yearProgress.daysRemaining} day${
                          yearProgress.daysRemaining === 1 ? '' : 's'
                        } remaining`}
                    {yearProgress.expiresAt
                      ? ` · ends ${new Date(yearProgress.expiresAt).toLocaleDateString()}`
                      : ''}
                  </p>
                </div>
                <div className="h-2 w-full sm:w-48 rounded-full bg-gray-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      yearProgress.expired ? 'bg-amber-500' : 'bg-vailo-teal'
                    }`}
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round((yearProgress.dayOfYear / yearProgress.totalDays) * 100)
                      )}%`,
                    }}
                  />
                </div>
              </div>
            ) : null}
            {paymentReminder ? (
              <p
                className={`mt-3 text-xs font-medium ${
                  paymentReminder.tone === 'expired' ? 'text-amber-900' : 'text-amber-800'
                }`}
              >
                {paymentReminder.message}
              </p>
            ) : null}
            {canPayListingCapacity || agencyCapacity.checkoutSlots > 0 || agencyCapacity.payableCount > 0 ? (
              <div className="mt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-gray-100 pt-4">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-amber-900">
                    {agencyCapacity.checkoutSlots > 0
                      ? `Pay for ${agencyCapacity.checkoutSlots} billable listing${
                          agencyCapacity.checkoutSlots === 1 ? '' : 's'
                        } · €${agencyCapacity.checkoutAnnualEur}/year`
                      : `${agencyCapacity.payableCount} listing${
                          agencyCapacity.payableCount === 1 ? '' : 's'
                        } need payment`}
                  </p>
                  <p className="text-xs text-gray-600 mt-0.5">
                    €{FLAT_PRICE_EUR} per listing / year. Free slots (
                    {agencyCapacity.freeAllowance}) are never billed
                    {agencyCapacity.pendingPayment > 0
                      ? ` · ${agencyCapacity.pendingPayment} listing${
                          agencyCapacity.pendingPayment === 1 ? '' : 's'
                        } pending`
                      : ''}
                    .
                  </p>
                </div>
                {canPayListingCapacity ? (
                  <AdminButton
                    type="button"
                    variant="accent"
                    onClick={() => void handlePayListingCapacity()}
                    disabled={isPayingCapacity}
                  >
                    {isPayingCapacity ? (
                      <Loader2 size={18} className="animate-spin" />
                    ) : (
                      <CreditCard size={18} />
                    )}
                    Pay now
                  </AdminButton>
                ) : isPlatformAdmin ? null : (
                  <p className="text-xs text-amber-800 shrink-0">
                    Ask your agency manager to complete payment.
                  </p>
                )}
              </div>
            ) : null}
            {canBuyMoreListings ? (
              <div className="mt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-vailo-teal/20 bg-vailo-teal/5 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-vailo-dark">+ Add more properties</p>
                  <p className="text-xs text-gray-600 mt-0.5">
                    Add paid capacity at €{FLAT_PRICE_EUR}/listing/year. Free slots stay free.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <label className="sr-only" htmlFor="buy-more-listings-count">
                    Extra listings
                  </label>
                  <input
                    id="buy-more-listings-count"
                    type="number"
                    min={1}
                    max={50}
                    value={buyMoreSlots}
                    onChange={(e) => {
                      const n = Math.floor(Number(e.target.value) || 1);
                      setBuyMoreSlots(Math.max(1, Math.min(50, n)));
                    }}
                    className="w-16 rounded-lg border border-gray-200 bg-white px-2 py-2 text-sm font-semibold text-vailo-dark tabular-nums"
                  />
                  <span className="text-xs text-gray-500">
                    · €{FLAT_PRICE_EUR * Math.max(1, Math.min(50, buyMoreSlots || 1))}/year
                  </span>
                  <AdminButton
                    type="button"
                    variant="accent"
                    onClick={() => void handleBuyMoreListings()}
                    disabled={isPayingCapacity}
                  >
                    {isPayingCapacity ? (
                      <Loader2 size={18} className="animate-spin" />
                    ) : (
                      <CreditCard size={18} />
                    )}
                    + Add more properties
                  </AdminButton>
                </div>
              </div>
            ) : null}
            {!agencyCapacity.configured && isPlatformAdmin ? (
              <p className="text-xs text-gray-500 mt-3">
                Set listing capacity and free listings in Agency overview / Edit settings.
              </p>
            ) : null}
            {paymentHistory.length > 0 ? (
              <div className="mt-4 border-t border-gray-100 pt-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-2">
                  Payment history
                </p>
                <ul className="space-y-2">
                  {paymentHistory.slice(0, 8).map((payment) => {
                    const paidLabel = payment.paidAt
                      ? new Date(payment.paidAt).toLocaleDateString()
                      : '—';
                    const slots = payment.billableSlots ?? 0;
                    const eur = payment.annualTotalEur ?? slots * FLAT_PRICE_EUR;
                    const modeLabel =
                      payment.checkoutMode === 'buy_more' ? 'Add more' : 'Capacity';
                    return (
                      <li
                        key={payment.id}
                        className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-700"
                      >
                        <span className="font-medium text-vailo-dark">{paidLabel}</span>
                        <span className="text-xs text-gray-500">{modeLabel}</span>
                        <span className="tabular-nums">
                          {slots} listing{slots === 1 ? '' : 's'} · €{eur}/year
                        </span>
                        {payment.expiresAt ? (
                          <span className="text-xs text-gray-500">
                            until {new Date(payment.expiresAt).toLocaleDateString()}
                          </span>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </AdminCard>
        )}

        {isPlatformAdmin && copiedListingClip && (
          <div className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-vailo-teal/20 bg-vailo-teal/5 px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-vailo-teal">Listing ready to paste</p>
              <p className="text-xs text-gray-600 truncate">{copiedListingSummary(copiedListingClip)}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {!isListingOnly && (
                <button
                  type="button"
                  onClick={() => void handlePasteCopiedListing()}
                  disabled={isPastingListing}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-vailo-teal text-white hover:bg-vailo-teal-hover disabled:opacity-50"
                >
                  {isPastingListing ? <Loader2 size={14} className="animate-spin" /> : <ClipboardPaste size={14} />}
                  Paste here
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  clearCopiedListing();
                  setCopiedListingClip(null);
                  toast.success('Copied listing cleared.');
                }}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium text-gray-500 hover:text-gray-700 hover:bg-white/80"
                title="Clear copied listing"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        {visiblePropertyTypes.length === 0 ? (
          <div className="text-center py-16 bg-gray-50 rounded-xl border border-dashed border-gray-200">
            <Building size={32} className="mx-auto text-gray-400 mb-3" />
            <p className="text-gray-900 font-medium">No listings yet</p>
            <p className="text-gray-500 text-sm mt-1">
              Add a property listing to set up guest portals, local gems, and house guides.
            </p>
            {!isListingOnly ? (
              <div className="mt-4 flex justify-center">
                <AddListingModeMenu
                  guidedHref={addListingHref}
                  aiHref={addListingAiHref}
                  disabled={addListingBlocked}
                  disabledTitle={addListingDisabledTitle}
                />
              </div>
            ) : null}
          </div>
        ) : layoutMode === 'rows' ? (
          <div className="grid gap-3">
            {visiblePropertyTypes.map((type) => {
              const assignedOwner = owners.find((o) => o.id === type.ownerId);
              const portalUrl = buildGuestPortalPublicListingUrl(property, type);
              const billingStatus =
                parseListingBillingStatus(type.billingStatus) ||
                listingBillingById[type.id] ||
                null;
              const billingBadge = listingBillingBadge(billingStatus, {
                periodActive: listingPeriodActive,
              });
              const pendingLocked = isListingBillingLocked(
                type.billingStatus,
                property?.listingCapacityExpiresAt,
                billingStatus
              );
              const pendingLockTitle = listingPeriodActive
                ? 'Pay outstanding listing capacity before opening this listing'
                : 'Paid year ended. Renew to reactivate this listing';

              return (
                <AdminCard
                  key={type.id}
                  className={`overflow-hidden ${pendingLocked ? 'opacity-70' : ''}`}
                >
                  <div className="flex">
                    <div
                      className={`w-1.5 shrink-0 ${pendingLocked ? 'bg-amber-400' : 'bg-vailo-teal'}`}
                      aria-hidden
                    />
                    <div className="flex-1 min-w-0 p-4 flex flex-col lg:flex-row lg:items-center gap-4">
                      {type.photoUrl ? (
                        <img
                          src={type.photoUrl}
                          alt=""
                          className="h-14 w-20 rounded-lg object-cover shrink-0 border border-gray-100"
                        />
                      ) : (
                        <div className="h-14 w-20 rounded-lg bg-gray-50 border border-gray-100 flex items-center justify-center shrink-0">
                          <Building2 size={18} className="text-gray-300" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {pendingLocked ? (
                            <span
                              className="font-semibold text-gray-500 text-left cursor-not-allowed"
                              title={pendingLockTitle}
                            >
                              {type.propertyTypeName}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleEditClick(type)}
                              className="font-semibold text-vailo-teal hover:underline text-left"
                            >
                              {type.propertyTypeName}
                            </button>
                          )}
                          {type.internalRefCode ? (
                            <span className="text-xs font-mono text-gray-500 bg-gray-100 px-2 py-0.5 rounded-md">
                              {type.internalRefCode}
                            </span>
                          ) : null}
                          {billingBadge ? (
                            <span
                              className={`inline-flex items-center text-xs font-semibold px-2 py-0.5 rounded border ${billingBadge.className}`}
                            >
                              {billingBadge.label}
                            </span>
                          ) : null}
                          {type.iCalUrl ? (
                            <span
                              className={`inline-flex items-center text-xs font-medium px-2 py-0.5 rounded border ${
                                calendarSyncEnabled
                                  ? 'text-green-700 bg-green-50 border-green-100'
                                  : 'text-gray-500 bg-gray-50 border-gray-200 opacity-60'
                              }`}
                            >
                              <CalendarSync size={11} className="mr-1" />
                              {calendarSyncEnabled ? 'iCal' : 'iCal off'}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-1 mt-1 min-w-0">
                          <p className="text-sm text-gray-500 truncate flex-1">
                            {portalUrl || 'Set property and unit URL slugs'}
                          </p>
                          <button
                            type="button"
                            onClick={() => copyListingUrl(type)}
                            className="p-1 text-gray-400 hover:text-vailo-teal shrink-0"
                            title="Copy guest portal URL"
                          >
                            {copiedUrlTypeId === type.id ? (
                              <Check size={14} className="text-emerald-600" />
                            ) : (
                              <Copy size={14} />
                            )}
                          </button>
                        </div>
                        <div className="mt-1 text-xs text-gray-500">
                          {assignedOwner ? (
                            <span className="inline-flex items-center gap-1">
                              <User size={11} />
                              {assignedOwner.fullName}
                            </span>
                          ) : (
                            <span className="italic text-gray-400">No owner assigned</span>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleEditClick(type)}
                          disabled={pendingLocked}
                          title={pendingLocked ? pendingLockTitle : undefined}
                          className="flex items-center text-sm font-medium text-vailo-teal hover:text-vailo-dark cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:text-vailo-teal"
                        >
                          <Pencil size={14} className="mr-1.5" /> Edit
                        </button>
                        {!isListingOnly && (
                          <button
                            type="button"
                            onClick={() => void handleCloneClick(type)}
                            disabled={
                              cloningTypeId === type.id ||
                              addListingBlocked ||
                              pendingLocked
                            }
                            title={
                              pendingLocked
                                ? pendingLockTitle
                                : addListingBlocked
                                  ? addListingDisabledTitle
                                  : undefined
                            }
                            className="flex items-center text-sm font-medium text-vailo-teal hover:text-vailo-dark cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:text-vailo-teal"
                          >
                            {cloningTypeId === type.id ? (
                              <Loader2 size={14} className="mr-1.5 animate-spin" />
                            ) : (
                              <Copy size={14} className="mr-1.5" />
                            )}
                            Clone
                          </button>
                        )}
                        {isPlatformAdmin && (
                          <button
                            type="button"
                            onClick={() => void handleCopyListingForPaste(type)}
                            disabled={copyingListingId === type.id || pendingLocked}
                            className="flex items-center text-sm font-medium text-vailo-teal hover:text-vailo-dark cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:text-vailo-teal"
                            title={
                              pendingLocked
                                ? pendingLockTitle
                                : 'Copy entire listing to paste into another property'
                            }
                          >
                            {copyingListingId === type.id ? (
                              <Loader2 size={14} className="mr-1.5 animate-spin" />
                            ) : (
                              <ClipboardCopy size={14} className="mr-1.5" />
                            )}
                            Copy listing
                          </button>
                        )}
                        <ListingBrochureActions
                          listingName={type.propertyTypeName as string}
                          busyFormat={
                            brochureBusy && brochureBusy.listingId === type.id
                              ? brochureBusy.format
                              : null
                          }
                          disabled={pendingLocked}
                          title={pendingLocked ? pendingLockTitle : undefined}
                          onDownload={(format) => void handleDownloadBrochure(type, format)}
                        />
                        <button
                          type="button"
                          onClick={() => openPhonePreview(type)}
                          disabled={pendingLocked}
                          className={`p-2 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed ${
                            pendingLocked
                              ? 'text-vailo-teal'
                              : phonePreview?.listingKey === `${propertyId}-${type.id}`
                                ? 'text-vailo-teal bg-vailo-teal/10 cursor-pointer'
                                : 'text-vailo-teal hover:bg-vailo-teal/5 cursor-pointer'
                          }`}
                          title={pendingLocked ? pendingLockTitle : 'Guest portal preview'}
                        >
                          <Smartphone size={18} />
                        </button>
                        {!isListingOnly && (
                          <button
                            type="button"
                            onClick={() => handleDeleteClick(type.id, type.propertyTypeName as string)}
                            className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                            title="Delete listing"
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </AdminCard>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {visiblePropertyTypes.map((type) => {
              const assignedOwner = owners.find((o) => o.id === type.ownerId);
              const billingStatus =
                parseListingBillingStatus(type.billingStatus) ||
                listingBillingById[type.id] ||
                null;
              const billingBadge = listingBillingBadge(billingStatus, {
                periodActive: listingPeriodActive,
              });
              const pendingLocked = isListingBillingLocked(
                type.billingStatus,
                property?.listingCapacityExpiresAt,
                billingStatus
              );
              const pendingLockTitle = listingPeriodActive
                ? 'Pay outstanding listing capacity before opening this listing'
                : 'Paid year ended. Renew to reactivate this listing';

              return (
                <div
                  key={type.id}
                  className={`border rounded-xl overflow-hidden group bg-white flex flex-col ${
                    pendingLocked
                      ? 'border-amber-200 opacity-70'
                      : 'border-gray-200 hover:shadow-md transition-shadow'
                  }`}
                >
                  {type.photoUrl ? (
                    <div className="h-32 w-full bg-gray-100 relative">
                      <img
                        src={type.photoUrl}
                        alt={type.propertyTypeName}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : (
                    <div className="h-16 w-full bg-gray-50 flex items-center justify-center border-b border-gray-100">
                      <ImageIcon size={24} className="text-gray-300" />
                    </div>
                  )}

                  <div className="p-5 flex flex-col flex-1">
                    <div className="flex justify-between items-start mb-3 gap-2">
                      <div className="min-w-0">
                        <h4 className="font-bold text-gray-900">{type.propertyTypeName}</h4>
                        {billingBadge ? (
                          <span
                            className={`inline-flex items-center mt-1.5 text-[11px] font-semibold px-2 py-0.5 rounded border ${billingBadge.className}`}
                          >
                            {billingBadge.label}
                          </span>
                        ) : null}
                      </div>
                      <span className="text-xs font-semibold bg-gray-100 text-gray-600 px-2 py-1 rounded-md shrink-0">
                        {type.internalRefCode}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 mb-3 min-w-0">
                      <p className="text-sm text-gray-500 truncate flex-1">
                        {buildGuestPortalPublicListingUrl(property, type) ||
                          'Set property and unit URL slugs'}
                      </p>
                      <button
                        type="button"
                        onClick={() => copyListingUrl(type)}
                        className="p-1.5 text-gray-400 hover:text-vailo-teal shrink-0"
                        title="Copy guest portal URL"
                        aria-label={`Copy portal URL for ${type.propertyTypeName}`}
                      >
                        {copiedUrlTypeId === type.id ? (
                          <Check size={16} className="text-emerald-600" />
                        ) : (
                          <Copy size={16} />
                        )}
                      </button>
                    </div>

                    {type.iCalUrl && (
                      <div
                        className={`mb-3 flex items-center text-xs font-medium px-2 py-1 rounded w-max border ${
                          calendarSyncEnabled
                            ? 'text-green-700 bg-green-50 border-green-100'
                            : 'text-gray-500 bg-gray-50 border-gray-200 opacity-60'
                        }`}
                      >
                        <CalendarSync size={12} className="mr-1.5" />
                        {calendarSyncEnabled ? 'iCal linked' : 'iCal (sync disabled)'}
                      </div>
                    )}

                    <div className="flex-1">
                      {assignedOwner ? (
                        <p className="text-sm text-gray-700 flex items-center bg-gray-50 p-2 rounded-lg border border-gray-100 mb-4 w-max">
                          <User size={14} className="mr-2 text-gray-400" />
                          {assignedOwner.fullName}
                        </p>
                      ) : (
                        <p className="text-sm text-gray-400 italic mb-4">No owner assigned</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-4 border-t border-gray-100 mt-auto">
                      <button
                        type="button"
                        onClick={() => handleEditClick(type)}
                        disabled={pendingLocked}
                        title={pendingLocked ? pendingLockTitle : undefined}
                        className="flex items-center text-sm font-medium text-vailo-teal hover:text-vailo-dark transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:text-vailo-teal"
                      >
                        <Pencil size={14} className="mr-1.5" /> Edit
                      </button>
                      {!isListingOnly && (
                        <button
                          type="button"
                          onClick={() => void handleCloneClick(type)}
                          disabled={
                            cloningTypeId === type.id ||
                            addListingBlocked ||
                            pendingLocked
                          }
                          title={
                            pendingLocked
                              ? pendingLockTitle
                              : addListingBlocked
                                ? addListingDisabledTitle
                                : undefined
                          }
                          className="flex items-center text-sm font-medium text-vailo-teal hover:text-vailo-dark transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:text-vailo-teal"
                        >
                          {cloningTypeId === type.id ? (
                            <Loader2 size={14} className="mr-1.5 animate-spin" />
                          ) : (
                            <Copy size={14} className="mr-1.5" />
                          )}
                          Clone
                        </button>
                      )}
                      {isPlatformAdmin && (
                        <button
                          type="button"
                          onClick={() => void handleCopyListingForPaste(type)}
                          disabled={copyingListingId === type.id || pendingLocked}
                          className="flex items-center text-sm font-medium text-vailo-teal hover:text-vailo-dark transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:text-vailo-teal"
                          title={
                            pendingLocked
                              ? pendingLockTitle
                              : 'Copy entire listing to paste into another property'
                          }
                        >
                          {copyingListingId === type.id ? (
                            <Loader2 size={14} className="mr-1.5 animate-spin" />
                          ) : (
                            <ClipboardCopy size={14} className="mr-1.5" />
                          )}
                          Copy listing
                        </button>
                      )}
                      <ListingBrochureActions
                        listingName={type.propertyTypeName as string}
                        busyFormat={
                          brochureBusy && brochureBusy.listingId === type.id
                            ? brochureBusy.format
                            : null
                        }
                        disabled={pendingLocked}
                        title={pendingLocked ? pendingLockTitle : undefined}
                        onDownload={(format) => void handleDownloadBrochure(type, format)}
                      />
                      <div className="flex items-center gap-1 ml-auto">
                        <button
                          type="button"
                          onClick={() => openPhonePreview(type)}
                          disabled={pendingLocked}
                          className={`p-2 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                            pendingLocked
                              ? 'text-vailo-teal'
                              : phonePreview?.listingKey === `${propertyId}-${type.id}`
                                ? 'text-vailo-teal bg-vailo-teal/10 cursor-pointer'
                                : 'text-vailo-teal hover:text-vailo-dark hover:bg-vailo-teal/5 cursor-pointer'
                          }`}
                          title={pendingLocked ? pendingLockTitle : 'Guest portal preview'}
                        >
                          <Smartphone size={18} />
                        </button>
                        {!isListingOnly && (
                          <button
                            type="button"
                            onClick={() => handleDeleteClick(type.id, type.propertyTypeName as string)}
                            className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                            title="Delete listing"
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {phonePreview
          ? createPortal(
              <GuestPortalPhonePreviewModal
                title={phonePreview.title}
                url={phonePreview.url}
                onClose={() => setPhonePreview(null)}
              />,
              document.body
            )
          : null}
      </div>
    );
  }

  // --- RENDER EDIT FORM VIEW --- //
  const editingType = editingTypeId
    ? propertyTypes.find((t) => t.id === editingTypeId)
    : null;

  const copyListingGuestUrl = async () => {
    if (!editingType) return;
    const url = buildGuestPortalPublicListingUrl(property, editingType);
    if (!url) {
      toast.warning('Set property and listing URL slugs before copying the guest URL.');
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrlTypeId(editingType.id);
      window.setTimeout(() => setCopiedUrlTypeId(null), 2000);
      toast.success('Guest portal URL copied.');
    } catch {
      toast.error('Could not copy URL.');
    }
  };

  const allocatedOwnerPanel = (
    <div className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 space-y-3">
      <div className="flex items-center gap-2 text-slate-800 font-bold">
        <User size={18} className="text-teal-600" />
        Allocated Owner
      </div>
      <p className="text-sm text-slate-600 leading-relaxed">
        Optional. Assign another user — for example if you are an agency giving the property owner
        access — so they can log in and manage <strong>this listing only</strong>.
      </p>
      {canAssignAllocatedOwner ? (
        <>
          <select
            name="ownerId"
            value={typeFormData.ownerId}
            onChange={handleTypeChange}
            className="w-full px-3 py-2.5 border border-slate-200 rounded-xl admin-input outline-none bg-white"
          >
            <option value="">No allocated owner</option>
            {(isPlatformAdmin ? owners.filter((o) => o.role === 'owner') : allocatableOwners).map(
              (owner) => {
                const maxLabel = formatMaxListingsLabel((owner as OwnerCrmRow & { maxListings?: number }).maxListings);
                return (
                  <option key={owner.id} value={owner.id}>
                    {owner.fullName}
                    {owner.company ? ` (${owner.company})` : ''}
                    {maxLabel
                      ? maxLabel === 'Unlimited'
                        ? ' · unlimited listings'
                        : ` · up to ${maxLabel} listings`
                      : ' · capacity not set'}
                  </option>
                );
              }
            )}
          </select>
          {isAgent && allocatableOwners.length === 0 ? (
            <p className="text-xs text-slate-500">
              Add owners under <strong>Owners</strong> in the sidebar, then assign them here.
            </p>
          ) : null}
        </>
      ) : (
        <>
          {typeFormData.ownerId ? (
            <p className="text-sm text-gray-700 flex items-center bg-gray-50 p-2.5 rounded-lg border border-gray-100 w-max">
              <User size={14} className="mr-2 text-gray-400" />
              {owners.find((o) => o.id === typeFormData.ownerId)?.fullName || 'Assigned owner'}
            </p>
          ) : (
            <p className="text-sm text-gray-400 italic">No owner assigned</p>
          )}
          <p className="text-xs text-gray-500">
            To change allocated owner, contact Vailo at{' '}
            <a
              href="mailto:contact@vailo.app"
              className="font-semibold text-vailo-teal underline hover:text-vailo-teal-hover"
            >
              contact@vailo.app
            </a>
            .
          </p>
        </>
      )}
    </div>
  );

  return (
    <div className="admin-page">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
        <div className="flex items-center min-w-0">
          <button
            type="button"
            onClick={cancelForm}
            className="p-2 mr-3 rounded-lg hover:bg-gray-100 text-gray-500 transition-colors shrink-0"
            aria-label="Back to listings"
          >
            <ArrowLeft size={20} />
          </button>
          <h3 className="text-xl font-bold text-gray-900 truncate">
            {listingDraft.propertyTypeName.trim() || 'Listing details'}
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
          {!isListingOnly && editingType ? (
            <button
              type="button"
              onClick={() => void handleCloneClick(editingType)}
              disabled={cloningTypeId === editingType.id || addListingBlocked}
              title={addListingBlocked ? addListingDisabledTitle : undefined}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-vailo-teal hover:bg-vailo-teal/5 rounded-lg cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {cloningTypeId === editingType.id ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Copy size={16} />
              )}
              Clone
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => void copyListingGuestUrl()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-vailo-teal hover:bg-vailo-teal/5 rounded-lg"
            title="Copy guest portal URL"
          >
            {copiedUrlTypeId === editingTypeId ? <Check size={16} /> : <Link2 size={16} />}
            URL
          </button>
          {editingType ? (
            <ListingBrochureActions
              listingName={editingType.propertyTypeName as string}
              busyFormat={
                brochureBusy && brochureBusy.listingId === editingType.id
                  ? brochureBusy.format
                  : null
              }
              onDownload={(format) => void handleDownloadBrochure(editingType, format)}
            />
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_232px] gap-6 xl:gap-8 items-start">
        <form onSubmit={submitPropertyType} className="min-w-0 space-y-5">
          <PropertyWizardListingStep
            value={listingDraft}
            onChange={syncEditDraftToTypeForm}
            photoFile={photoFile}
            onPhotoFileChange={(file, preview) => {
              setPhotoFile(file);
              setPhotoPreview(preview);
              setListingDraft((prev) => {
                if (!file && !preview) return { ...prev, photoUrl: '' };
                if (preview && !file) return { ...prev, photoUrl: preview };
                return prev;
              });
              setTypeFormData((prev) => {
                if (!file && !preview) return { ...prev, photoUrl: '' };
                if (preview && !file) return { ...prev, photoUrl: preview };
                return prev;
              });
            }}
            photoPreview={photoPreview || listingDraft.photoUrl || null}
            calendarSyncEnabled={false}
            hideHero
            hideHouseGuideNotes
            fieldErrors={listingFieldErrors}
            onClearFieldError={(key: WizardListingFieldKey) =>
              setListingFieldErrors((prev) => {
                const next = { ...prev };
                delete next[key];
                return next;
              })
            }
          />

          {allocatedOwnerPanel}

          <div className="flex flex-wrap justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={cancelForm}
              className="px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-100 rounded-xl transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmittingType}
              className="px-5 py-2.5 text-sm font-medium text-white bg-vailo-teal hover:bg-vailo-teal-hover rounded-xl disabled:opacity-50 transition-colors shadow-sm"
            >
              {isSubmittingType ? 'Saving…' : 'Save listing'}
            </button>
          </div>
        </form>

        <aside className="order-first lg:order-last lg:sticky lg:top-24">
          <AddPropertyGuestPortalPreview
            draft={listingDraft}
            photoPreview={photoPreview}
            stepLabel="Listing · live preview"
          />
        </aside>
      </div>
    </div>
  );
}