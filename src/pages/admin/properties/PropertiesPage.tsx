import { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Building2,
  Pencil,
  Trash2,
  User,
  MapPin,
  Search,
  LayoutGrid,
  Rows3,
  Copy,
  Check,
  Smartphone,
  Loader2,
  CreditCard,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { collection, collectionGroup, onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { cloudFunctions, db } from '../../../lib/firebase';
import { useToast } from '../../../context/ToastContext';
import { deletePropertyListing } from '../../../lib/deletePropertyListing';
import { clonePropertyListing } from '../../../lib/clonePropertyListing';
import AdminPageHeader, {
  AdminButton,
  AdminCard,
  AdminEmptyState,
} from '../../../components/admin/AdminPageHeader';
import AddListingModeMenu from '../../../components/admin/AddListingModeMenu';
import GuestPortalPhonePreviewModal from '../../../components/admin/GuestPortalPhonePreviewModal';
import ListingBrochureActions from '../../../components/admin/ListingBrochureActions';
import { useAdminSession } from '../../../context/AdminSessionContext';
import { canAccessPropertyId } from '../../../lib/adminAccess';
import { adminPath } from '../../../lib/adminRoutes';
import { httpsCallableMessage } from '../../../lib/callableError';
import { buildAdminGuestPortalPreviewUrl } from '../../../lib/guestAccess';
import { buildGuestPortalPublicListingUrl } from '../../../lib/guestPortalQrCode';
import { downloadListingBrochure } from '../../../lib/listingBrochure';
import type { BrochureFormat } from '../../../lib/listingBrochureLayout';
import { formatGuestSlug, getTypePublicSlug } from '../../../lib/guestPortalSlug';
import {
  countListingsTowardCapacity,
  formatMaxListingsLabel,
  hasConfiguredListingCapacity,
  parseMaxListings,
  summarizeListingCapacity,
  UNLIMITED_LISTINGS,
} from '../../../lib/ownerListingQuota';
import {
  checkoutBillableSlots,
  FLAT_PRICE_EUR,
  hasPendingListingPayment,
  isListingBillingLocked,
  listingBillingBadge,
  listingPaymentReminder,
  listingYearProgress,
  parseListingBillingStatus,
  parsePaidBillableSlots,
  planListingBillingMarks,
} from '../../../lib/listingBilling';

type ListingSort = 'title_asc' | 'name_desc';
type ListingLayoutMode = 'rows' | 'boxes';

const LISTING_LAYOUT_KEY = 'vailo_property_listings_layout';

type AgencyShell = {
  id: string;
  propertyName?: string;
  ownerId?: string;
  urlSlug?: string;
  guestPortalAccessRequired?: boolean;
  listingCapacityExpiresAt?: string;
  listingCapacityPaidAt?: string;
  maxListings?: unknown;
  freeListings?: unknown;
  paidBillableSlots?: unknown;
};

type ListingRow = {
  id: string;
  propertyId: string;
  propertyTypeName: string;
  internalRefCode?: string;
  country?: string;
  area?: string;
  city?: string;
  addressLine?: string;
  ownerId?: string;
  photoUrl?: string;
  urlSlug?: string;
  typeSlug?: string;
  raw: Record<string, unknown>;
};

function listingEditHref(propertyId: string, listingId: string) {
  return adminPath(
    `/properties/${propertyId}/types?listing=${encodeURIComponent(listingId)}`
  );
}

export default function PropertiesPage() {
  const toast = useToast();
  const navigate = useNavigate();
  const {
    profile,
    scopes,
    isPlatformAdmin,
    isScopedUser,
    portfolioProperties,
    portfolioTypes,
  } = useAdminSession();

  const [agencies, setAgencies] = useState<AgencyShell[]>([]);
  const [listings, setListings] = useState<ListingRow[]>([]);
  const [owners, setOwners] = useState<Record<string, { fullName?: string; role?: string }>>({});
  const [loading, setLoading] = useState(true);
  const [sortBy, setSortBy] = useState<ListingSort>('title_asc');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedUrlId, setCopiedUrlId] = useState<string | null>(null);
  const [brochureBusy, setBrochureBusy] = useState<{
    listingId: string;
    format: BrochureFormat;
  } | null>(null);
  const brochureInFlightRef = useRef(new Set<string>());
  const [cloningId, setCloningId] = useState<string | null>(null);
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
  const [isPayingCapacity, setIsPayingCapacity] = useState(false);
  const [buyMoreSlots, setBuyMoreSlots] = useState(1);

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

  useEffect(() => {
    const unsubProps = onSnapshot(collection(db, 'properties'), (snapshot) => {
      setAgencies(
        snapshot.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AgencyShell, 'id'>) }))
      );
      setLoading(false);
    });
    const unsubOwners = onSnapshot(collection(db, 'owners'), (snapshot) => {
      const ownersMap: Record<string, { fullName?: string; role?: string }> = {};
      snapshot.forEach((d) => {
        ownersMap[d.id] = d.data();
      });
      setOwners(ownersMap);
    });
    return () => {
      unsubProps();
      unsubOwners();
    };
  }, []);

  useEffect(() => {
    const unsubTypes = onSnapshot(collectionGroup(db, 'propertyTypes'), (snapshot) => {
      const rows: ListingRow[] = [];
      snapshot.forEach((d) => {
        const propertyId = d.ref.parent.parent?.id;
        if (!propertyId) return;
        const data = d.data();
        rows.push({
          id: d.id,
          propertyId,
          propertyTypeName: String(data.propertyTypeName || '').trim() || 'Untitled listing',
          internalRefCode: typeof data.internalRefCode === 'string' ? data.internalRefCode : '',
          country: typeof data.country === 'string' ? data.country : '',
          area: typeof data.area === 'string' ? data.area : '',
          city: typeof data.city === 'string' ? data.city : '',
          addressLine: typeof data.addressLine === 'string' ? data.addressLine : '',
          ownerId: typeof data.ownerId === 'string' ? data.ownerId : '',
          photoUrl: typeof data.photoUrl === 'string' ? data.photoUrl : '',
          urlSlug: typeof data.urlSlug === 'string' ? data.urlSlug : '',
          typeSlug: typeof data.typeSlug === 'string' ? data.typeSlug : '',
          raw: { id: d.id, ...data },
        });
      });
      setListings(rows);
    });
    return () => unsubTypes();
  }, []);

  const agenciesById = useMemo(() => {
    const map: Record<string, AgencyShell> = {};
    for (const a of agencies) map[a.id] = a;
    return map;
  }, [agencies]);

  const capacity = useMemo(() => {
    if (
      !profile ||
      isPlatformAdmin ||
      (profile.role !== 'agent' && profile.role !== 'owner') ||
      !hasConfiguredListingCapacity(profile.maxListings)
    ) {
      return null;
    }
    const used = countListingsTowardCapacity(profile, portfolioProperties, portfolioTypes);
    return summarizeListingCapacity(profile.maxListings, used, profile.planExpiresAt);
  }, [profile, isPlatformAdmin, portfolioProperties, portfolioTypes]);

  const agencyPendingPaymentBlocksAdd = useMemo(() => {
    if (isPlatformAdmin || !profile) return false;
    const managedIds = new Set(
      portfolioProperties
        .filter((p) => p.ownerId === profile.id)
        .map((p) => p.id)
    );
    if (managedIds.size === 0) return false;
    for (const propertyId of managedIds) {
      const agency = agenciesById[propertyId];
      const agencyListings = listings
        .filter((l) => l.propertyId === propertyId)
        .map((l) => ({
          id: l.id,
          createdAt:
            typeof l.raw.createdAt === 'string' ? l.raw.createdAt : null,
          billingStatus: l.raw.billingStatus,
        }));
      if (
        hasPendingListingPayment(
          agencyListings,
          agency?.freeListings,
          agency?.paidBillableSlots
        )
      ) {
        return true;
      }
      if (
        agency?.listingCapacityExpiresAt &&
        new Date(agency.listingCapacityExpiresAt).getTime() <= Date.now()
      ) {
        return true;
      }
    }
    return false;
  }, [isPlatformAdmin, profile, portfolioProperties, agenciesById, listings]);

  const canAddListing =
    isPlatformAdmin ||
    (Boolean(capacity?.canCreate) && !agencyPendingPaymentBlocksAdd);
  const canMutateListing = isPlatformAdmin || Boolean(capacity);
  const addListingDisabledTitle = agencyPendingPaymentBlocksAdd
    ? 'Pay outstanding listing capacity before adding listings'
    : 'Listing capacity reached for this agency';

  /** Primary agency shell the signed-in agent/owner can pay for (full AgencyShell fields). */
  const billingAgency = useMemo((): AgencyShell | null => {
    if (isPlatformAdmin || !profile?.id) return null;
    if (profile.role !== 'agent' && profile.role !== 'owner') return null;
    const fromAgencies = agencies.find((a) => a.ownerId === profile.id);
    if (fromAgencies) return fromAgencies;
    const portfolioId = portfolioProperties.find((p) => p.ownerId === profile.id)?.id;
    if (!portfolioId) return null;
    return agenciesById[portfolioId] || null;
  }, [isPlatformAdmin, profile?.id, profile?.role, portfolioProperties, agencies, agenciesById]);

  useEffect(() => {
    if (!billingAgency?.id || isPlatformAdmin) return;
    let cancelled = false;
    const syncPaidCheckouts = httpsCallable<
      { propertyId: string },
      { ok?: boolean; fulfilled?: number }
    >(cloudFunctions, 'confirmAgencyListingCheckout', { timeout: 60000 });
    void syncPaidCheckouts({ propertyId: billingAgency.id }).catch((err) => {
      if (!cancelled) {
        console.warn('Could not sync listing payments:', err);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [billingAgency?.id, isPlatformAdmin]);

  /** Full agency capacity + billing bar (same shape as admin PropertyTypes). */
  const agencyCapacityBar = useMemo(() => {
    if (!billingAgency) return null;
    const agencyListings = listings
      .filter((l) => l.propertyId === billingAgency.id)
      .map((l) => ({
        id: l.id,
        createdAt: typeof l.raw.createdAt === 'string' ? l.raw.createdAt : null,
        billingStatus: l.raw.billingStatus,
      }));
    const used = agencyListings.length;
    const maxRaw =
      billingAgency.maxListings != null &&
      hasConfiguredListingCapacity(billingAgency.maxListings)
        ? billingAgency.maxListings
        : profile?.maxListings;
    const billing = planListingBillingMarks(
      agencyListings,
      billingAgency.freeListings,
      billingAgency.paidBillableSlots
    );
    const freeAllowance = billing.freeAllowance;
    const checkout = checkoutBillableSlots({
      maxListings: maxRaw,
      freeListings: freeAllowance,
      paidBillableSlots: billingAgency.paidBillableSlots,
      pendingPaymentCount: billing.pendingPayment,
    });
    const max = parseMaxListings(maxRaw);
    const configured = hasConfiguredListingCapacity(maxRaw);
    const unlimited = max === UNLIMITED_LISTINGS;
    const remaining =
      !configured || max == null || unlimited ? null : Math.max(0, max - used);
    const yearProgress = listingYearProgress(
      billingAgency.listingCapacityPaidAt,
      billingAgency.listingCapacityExpiresAt
    );
    return {
      propertyId: billingAgency.id,
      configured,
      unlimited,
      max,
      used,
      remaining,
      freeAllowance,
      freeForever: billing.freeForever,
      pendingPayment: billing.pendingPayment,
      paid: billing.paid,
      paidBillableSlots: parsePaidBillableSlots(billingAgency.paidBillableSlots),
      payableCount: billing.payableCount,
      checkoutSlots: checkout.slots,
      checkoutAnnualEur: checkout.annualEur,
      yearProgress,
      paymentReminder: listingPaymentReminder(yearProgress, 30),
    };
  }, [billingAgency, listings, profile?.maxListings]);

  const canPayFromListingsPage = Boolean(
    agencyCapacityBar &&
      (agencyCapacityBar.checkoutSlots > 0 ||
        agencyCapacityBar.pendingPayment > 0 ||
        agencyCapacityBar.payableCount > 0)
  );

  const canBuyMoreFromListingsPage = Boolean(
    agencyCapacityBar?.configured &&
      !agencyCapacityBar.unlimited &&
      agencyCapacityBar.max != null &&
      agencyCapacityBar.max >= 1
  );

  const startListingCapacityCheckout = async (input: {
    mode?: 'settle' | 'buy_more';
    extraSlots?: number;
  }) => {
    if (!agencyCapacityBar?.propertyId || isPayingCapacity) return;
    setIsPayingCapacity(true);
    try {
      const createCheckout = httpsCallable<
        { propertyId: string; mode?: string; extraSlots?: number },
        { checkoutUrl?: string }
      >(cloudFunctions, 'createAgencyListingCheckout', { timeout: 60000 });
      const res = await createCheckout({
        propertyId: agencyCapacityBar.propertyId,
        mode: input.mode || 'settle',
        ...(input.extraSlots != null ? { extraSlots: input.extraSlots } : {}),
      });
      const url = String(res.data?.checkoutUrl || '').trim();
      if (!url) throw new Error('Checkout URL missing');
      window.location.assign(url);
    } catch (err) {
      toast.error(
        httpsCallableMessage(err, 'Could not start payment. Please try again.')
      );
      setIsPayingCapacity(false);
    }
  };

  const handlePayListingCapacity = async () => {
    if (!canPayFromListingsPage) return;
    await startListingCapacityCheckout({ mode: 'settle' });
  };

  const handleBuyMoreListings = async () => {
    if (!canBuyMoreFromListingsPage) return;
    const slots = Math.max(1, Math.min(50, Math.floor(buyMoreSlots) || 1));
    await startListingCapacityCheckout({ mode: 'buy_more', extraSlots: slots });
  };

  const visibleListings = useMemo(() => {
    if (isPlatformAdmin) return listings;
    return listings.filter((listing) => {
      if (canAccessPropertyId(profile, listing.propertyId, scopes)) return true;
      if (profile?.id && listing.ownerId === profile.id) return true;
      return false;
    });
  }, [listings, isPlatformAdmin, profile, scopes]);

  const filteredListings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return visibleListings;
    return visibleListings.filter((listing) => {
      const agency = agenciesById[listing.propertyId];
      const listingOwner = listing.ownerId ? owners[listing.ownerId] : undefined;
      const portalUrl = guestUrlFor(agency, listing);
      const haystack = [
        listing.propertyTypeName,
        listing.internalRefCode,
        listing.country,
        listing.area,
        listing.city,
        listing.addressLine,
        agency?.propertyName,
        listingOwner?.fullName,
        portalUrl,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [visibleListings, searchQuery, agenciesById, owners]);

  const sortedListings = useMemo(() => {
    const list = [...filteredListings];
    list.sort((a, b) =>
      sortBy === 'name_desc'
        ? b.propertyTypeName.localeCompare(a.propertyTypeName)
        : a.propertyTypeName.localeCompare(b.propertyTypeName)
    );
    return list;
  }, [filteredListings, sortBy]);

  const listingPendingLocked = (listing: ListingRow) => {
    const agency = agenciesById[listing.propertyId];
    return isListingBillingLocked(
      listing.raw.billingStatus,
      agency?.listingCapacityExpiresAt
    );
  };

  const handleDelete = async (listing: ListingRow) => {
    if (!canMutateListing) return;
    if (
      !window.confirm(`Delete listing "${listing.propertyTypeName}"? This cannot be undone.`)
    ) {
      return;
    }
    try {
      if (phonePreview?.listingKey === `${listing.propertyId}-${listing.id}`) {
        setPhonePreview(null);
      }
      const { deletedProperty } = await deletePropertyListing({
        propertyId: listing.propertyId,
        listingId: listing.id,
      });
      toast.success(
        deletedProperty ? 'Listing removed (empty agency portfolio cleaned up).' : 'Listing deleted.'
      );
    } catch {
      toast.error('Failed to delete listing.');
    }
  };

  const handleClone = async (listing: ListingRow) => {
    if (!canMutateListing) return;
    if (listingPendingLocked(listing)) return;
    if (!window.confirm(`Clone "${listing.propertyTypeName}"?`)) return;
    setCloningId(listing.id);
    try {
      const siblings = listings
        .filter((l) => l.propertyId === listing.propertyId)
        .map((l) => ({ id: l.id, urlSlug: l.urlSlug, typeSlug: l.typeSlug }));
      const result = await clonePropertyListing({
        propertyId: listing.propertyId,
        sourceTypeId: listing.id,
        sourceData: listing.raw,
        existingTypes: siblings,
        propertyName: agenciesById[listing.propertyId]?.propertyName,
      });
      toast.success('Listing cloned.');
      navigate(listingEditHref(listing.propertyId, result.newTypeId));
    } catch {
      toast.error('Failed to clone listing.');
    } finally {
      setCloningId(null);
    }
  };

  const handleCopyUrl = async (listing: ListingRow) => {
    const agency = agenciesById[listing.propertyId];
    const url = guestUrlFor(agency, listing);
    if (!url) {
      toast.warning('Set property and listing URL slugs before copying.');
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrlId(listing.id);
      window.setTimeout(() => setCopiedUrlId(null), 2000);
      toast.success('Guest portal URL copied.');
    } catch {
      toast.error('Could not copy URL.');
    }
  };

  const handleDownloadBrochure = async (listing: ListingRow, format: BrochureFormat) => {
    const agency = agenciesById[listing.propertyId];
    const url = guestUrlFor(agency, listing);
    if (!url) {
      toast.warning('Set property and listing URL slugs before downloading a brochure.');
      return;
    }
    if (listingPendingLocked(listing)) return;
    if (brochureInFlightRef.current.has(listing.id)) return;
    brochureInFlightRef.current.add(listing.id);
    setBrochureBusy({ listingId: listing.id, format });
    try {
      await downloadListingBrochure({
        propertyId: listing.propertyId,
        listingId: listing.id,
        propertySlug: agency?.urlSlug,
        listing: {
          urlSlug: listing.urlSlug,
          typeSlug: listing.typeSlug,
          propertyTypeName: listing.propertyTypeName,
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
      brochureInFlightRef.current.delete(listing.id);
      setBrochureBusy((current) => (current?.listingId === listing.id ? null : current));
    }
  };

  const openPhonePreview = (listing: ListingRow) => {
    if (listingPendingLocked(listing)) return;
    const agency = agenciesById[listing.propertyId];
    const propSlug = formatGuestSlug(agency?.urlSlug || '');
    const unitSlug = getTypePublicSlug(listing);
    if (!propSlug || !unitSlug) {
      toast.warning('Set property and listing URL slugs before opening the portal.');
      return;
    }
    // Preview iframe is sized like a real phone; outer CSS scales the mock only.
    const url = buildAdminGuestPortalPreviewUrl(
      window.location.origin,
      propSlug,
      unitSlug,
      listing.id,
      { mobileFrame: true }
    );
    setPhonePreview({
      listingKey: `${listing.propertyId}-${listing.id}`,
      title: listing.propertyTypeName,
      url,
    });
  };

  const setLayout = (mode: ListingLayoutMode) => setLayoutMode(mode);

  if (loading) {
    return <div className="py-16 text-center text-gray-500 text-sm">Loading listings…</div>;
  }

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="Property Listings"
        description={
          isScopedUser
            ? capacity
              ? 'Your property listings — add more within your capacity'
              : 'Property listings assigned to your account'
            : 'Manage rentable property listings and guest portals'
        }
        icon={<Building2 size={26} />}
        action={
          canMutateListing || isPlatformAdmin ? (
            <AddListingModeMenu
              guidedHref={adminPath('/add-property')}
              className="w-full sm:w-auto"
              disabled={!canAddListing}
              disabledTitle={addListingDisabledTitle}
            />
          ) : undefined
        }
      />

      {(agencyCapacityBar || capacity) && (
        <AdminCard className="p-4 sm:p-5 mb-5">
          {agencyCapacityBar ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-1">
                    Capacity
                  </p>
                  <p className="text-xl font-bold text-vailo-dark">
                    {!agencyCapacityBar.configured
                      ? 'Not set'
                      : agencyCapacityBar.unlimited
                        ? 'Unlimited'
                        : formatMaxListingsLabel(agencyCapacityBar.max)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-1">
                    Listings used
                  </p>
                  <p className="text-xl font-bold text-vailo-dark tabular-nums">
                    {agencyCapacityBar.used}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-1">
                    Remaining
                  </p>
                  <p className="text-xl font-bold text-vailo-dark tabular-nums">
                    {!agencyCapacityBar.configured
                      ? '—'
                      : agencyCapacityBar.unlimited
                        ? 'Unlimited'
                        : agencyCapacityBar.remaining ?? 0}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-1">
                    Free forever
                  </p>
                  <p className="text-xl font-bold text-emerald-700 tabular-nums">
                    {agencyCapacityBar.freeForever}
                    <span className="text-sm font-semibold text-gray-400">
                      /{agencyCapacityBar.freeAllowance}
                    </span>
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-1">
                    Pending payment
                  </p>
                  <p className="text-xl font-bold text-amber-700 tabular-nums">
                    {agencyCapacityBar.pendingPayment}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-1">
                    Paid
                  </p>
                  <p className="text-xl font-bold text-vailo-teal tabular-nums">
                    {agencyCapacityBar.paid}
                    <span className="text-sm font-semibold text-gray-400">
                      /{agencyCapacityBar.paidBillableSlots}
                    </span>
                  </p>
                </div>
              </div>

              {agencyCapacityBar.yearProgress ? (
                <div className="mt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-t border-gray-100 pt-4">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-1">
                      Paid year
                    </p>
                    <p className="text-lg font-bold text-vailo-dark tabular-nums">
                      {agencyCapacityBar.yearProgress.counterLabel}
                    </p>
                    <p className="text-xs text-gray-600 mt-0.5">
                      {agencyCapacityBar.yearProgress.expired
                        ? 'Paid year ended'
                        : `${agencyCapacityBar.yearProgress.daysRemaining} day${
                            agencyCapacityBar.yearProgress.daysRemaining === 1 ? '' : 's'
                          } remaining`}
                      {agencyCapacityBar.yearProgress.expiresAt
                        ? ` · ends ${new Date(
                            agencyCapacityBar.yearProgress.expiresAt
                          ).toLocaleDateString()}`
                        : ''}
                    </p>
                  </div>
                  <div className="h-2 w-full sm:w-48 rounded-full bg-gray-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        agencyCapacityBar.yearProgress.expired
                          ? 'bg-amber-500'
                          : 'bg-vailo-teal'
                      }`}
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (agencyCapacityBar.yearProgress.dayOfYear /
                              agencyCapacityBar.yearProgress.totalDays) *
                              100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              ) : null}

              {agencyCapacityBar.paymentReminder ? (
                <p
                  className={`mt-3 text-xs font-medium ${
                    agencyCapacityBar.paymentReminder.tone === 'expired'
                      ? 'text-amber-900'
                      : 'text-amber-800'
                  }`}
                >
                  {agencyCapacityBar.paymentReminder.message}
                </p>
              ) : null}

              {canPayFromListingsPage ? (
                <div className="mt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-gray-100 pt-4">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-amber-900">
                      {agencyCapacityBar.checkoutSlots > 0
                        ? `Pay for ${agencyCapacityBar.checkoutSlots} billable listing${
                            agencyCapacityBar.checkoutSlots === 1 ? '' : 's'
                          } · €${agencyCapacityBar.checkoutAnnualEur}/year`
                        : `${agencyCapacityBar.payableCount} listing${
                            agencyCapacityBar.payableCount === 1 ? '' : 's'
                          } need payment`}
                    </p>
                    <p className="text-xs text-gray-600 mt-0.5">
                      €{FLAT_PRICE_EUR} per listing / year. Free slots (
                      {agencyCapacityBar.freeAllowance}) are never billed
                      {agencyCapacityBar.pendingPayment > 0
                        ? ` · ${agencyCapacityBar.pendingPayment} listing${
                            agencyCapacityBar.pendingPayment === 1 ? '' : 's'
                          } pending`
                        : ''}
                      .
                    </p>
                  </div>
                  <AdminButton
                    type="button"
                    variant="accent"
                    onClick={() => void handlePayListingCapacity()}
                    disabled={isPayingCapacity}
                    className="shrink-0"
                  >
                    {isPayingCapacity ? (
                      <Loader2 size={18} className="animate-spin" />
                    ) : (
                      <CreditCard size={18} />
                    )}
                    Pay now
                  </AdminButton>
                </div>
              ) : null}

              {canBuyMoreFromListingsPage ? (
                <div className="mt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-vailo-teal/20 bg-vailo-teal/5 px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-vailo-dark">
                      + Add more properties
                    </p>
                    <p className="text-xs text-gray-600 mt-0.5">
                      Add paid capacity at €{FLAT_PRICE_EUR}/listing/year. Free slots stay free.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <label className="sr-only" htmlFor="agency-buy-more-listings-count">
                      Extra listings
                    </label>
                    <input
                      id="agency-buy-more-listings-count"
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
            </>
          ) : capacity ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-1">
                  Capacity
                </p>
                <p className="text-xl font-bold text-vailo-dark">
                  {capacity.unlimited ? 'Unlimited' : formatMaxListingsLabel(capacity.max)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-1">
                  Listings used
                </p>
                <p className="text-xl font-bold text-vailo-dark tabular-nums">{capacity.used}</p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-1">
                  Remaining
                </p>
                <p className="text-xl font-bold text-vailo-dark tabular-nums">
                  {capacity.unlimited ? 'Unlimited' : capacity.remaining}
                </p>
              </div>
            </div>
          ) : null}
        </AdminCard>
      )}

      {visibleListings.length > 0 && (
        <AdminCard className="p-4 mb-5">
          <div className="flex flex-col lg:flex-row lg:items-center gap-3 lg:gap-4">
            <div className="relative flex-1 min-w-0">
              <Search
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by listing, address, ref, or agent…"
                className="w-full pl-9 pr-3 py-2.5 border border-gray-200 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-vailo-teal/20 focus:border-vailo-teal/40"
                aria-label="Search listings"
              />
            </div>
            <div className="inline-flex rounded-xl border border-gray-200 bg-white p-1 shrink-0">
              <button
                type="button"
                onClick={() => setLayout('rows')}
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
                onClick={() => setLayout('boxes')}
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
            <select
              id="listings-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as ListingSort)}
              className="px-3 py-2 border border-gray-200 rounded-xl text-sm font-medium bg-white"
            >
              <option value="title_asc">Title A–Z</option>
              <option value="name_desc">Title Z–A</option>
            </select>
          </div>
        </AdminCard>
      )}

      {visibleListings.length === 0 ? (
        <AdminEmptyState
          icon={<Building2 size={32} />}
          title={isScopedUser ? 'No listings yet' : 'No property listings yet'}
          description={
            capacity
              ? 'Add your first property listing. It will count toward your capacity.'
              : isScopedUser
                ? 'Your account is not linked to any listing yet. Contact your Vailo administrator.'
                : 'Add a property listing to set up guest portals, local gems, and house guides.'
          }
          action={
            canMutateListing || isPlatformAdmin ? (
              <AddListingModeMenu
                guidedHref={adminPath('/add-property')}
                disabled={!canAddListing}
                disabledTitle={addListingDisabledTitle}
              />
            ) : undefined
          }
        />
      ) : sortedListings.length === 0 ? (
        <AdminEmptyState
          icon={<Search size={32} />}
          title="No matches"
          description="Try a different search."
        />
      ) : layoutMode === 'rows' ? (
        <div className="grid gap-3">
          {sortedListings.map((listing) => {
            const agency = agenciesById[listing.propertyId];
            const allocatedOwner = listing.ownerId ? owners[listing.ownerId] : undefined;
            const portalUrl = guestUrlFor(agency, listing);
            const href = listingEditHref(listing.propertyId, listing.id);
            const listingKey = `${listing.propertyId}-${listing.id}`;
            const previewOpen = phonePreview?.listingKey === listingKey;
            const area = listing.area || listing.city;
            const billingStatus = parseListingBillingStatus(listing.raw.billingStatus);
            const periodActive = !agency?.listingCapacityExpiresAt
              ? true
              : new Date(agency.listingCapacityExpiresAt).getTime() > Date.now();
            const billingBadge = listingBillingBadge(billingStatus, { periodActive });
            const pendingLocked = isListingBillingLocked(
              listing.raw.billingStatus,
              agency?.listingCapacityExpiresAt
            );
            const pendingLockTitle = periodActive
              ? 'Pay outstanding listing capacity before opening this listing'
              : 'Paid year ended. Renew to reactivate this listing';

            return (
              <AdminCard
                key={listingKey}
                className={`overflow-hidden ${
                  pendingLocked
                    ? 'opacity-70'
                    : previewOpen
                      ? 'ring-2 ring-vailo-teal/20 border-vailo-teal/40'
                      : ''
                }`}
              >
                <div className="flex">
                  <div
                    className={`w-1.5 shrink-0 ${pendingLocked ? 'bg-amber-400' : 'bg-vailo-teal'}`}
                    aria-hidden
                  />
                  <div className="flex-1 min-w-0 p-4 flex flex-col lg:flex-row lg:items-center gap-4">
                    {listing.photoUrl ? (
                      <img
                        src={listing.photoUrl}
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
                            className="font-semibold text-gray-500 cursor-not-allowed"
                            title={pendingLockTitle}
                          >
                            {listing.propertyTypeName}
                          </span>
                        ) : (
                          <Link to={href} className="font-semibold text-vailo-teal hover:underline">
                            {listing.propertyTypeName}
                          </Link>
                        )}
                        {listing.internalRefCode ? (
                          <span className="text-xs font-mono text-gray-500 bg-gray-100 px-2 py-0.5 rounded-md">
                            {listing.internalRefCode}
                          </span>
                        ) : null}
                        {billingBadge ? (
                          <span
                            className={`inline-flex items-center text-xs font-semibold px-2 py-0.5 rounded border ${billingBadge.className}`}
                          >
                            {billingBadge.label}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-1 mt-1 min-w-0">
                        <p className="text-sm text-gray-500 truncate flex-1">
                          {portalUrl || 'Set property and unit URL slugs'}
                        </p>
                        <button
                          type="button"
                          onClick={() => void handleCopyUrl(listing)}
                          className="p-1 text-gray-400 hover:text-vailo-teal shrink-0"
                          title="Copy guest portal URL"
                        >
                          {copiedUrlId === listing.id ? (
                            <Check size={14} className="text-emerald-600" />
                          ) : (
                            <Copy size={14} />
                          )}
                        </button>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500">
                        {(listing.addressLine || area || listing.country) && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin size={11} className="text-vailo-teal/50" />
                            {[listing.addressLine, area, listing.country]
                              .filter(Boolean)
                              .join(', ')}
                          </span>
                        )}
                        {allocatedOwner ? (
                          <span className="inline-flex items-center gap-1">
                            <User size={11} />
                            {allocatedOwner.fullName}
                          </span>
                        ) : (
                          <span className="italic text-gray-400">No owner assigned</span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {pendingLocked ? (
                        <span
                          className="flex items-center text-sm font-medium text-gray-400 cursor-not-allowed"
                          title={pendingLockTitle}
                        >
                          <Pencil size={14} className="mr-1.5" /> Edit
                        </span>
                      ) : (
                        <Link
                          to={href}
                          className="flex items-center text-sm font-medium text-vailo-teal hover:text-vailo-dark cursor-pointer"
                        >
                          <Pencil size={14} className="mr-1.5" /> Edit
                        </Link>
                      )}
                      {canMutateListing ? (
                        <button
                          type="button"
                          onClick={() => void handleClone(listing)}
                          disabled={cloningId === listing.id || pendingLocked}
                          title={pendingLocked ? pendingLockTitle : undefined}
                          className="flex items-center text-sm font-medium text-vailo-teal hover:text-vailo-dark cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:text-vailo-teal"
                        >
                          {cloningId === listing.id ? (
                            <Loader2 size={14} className="mr-1.5 animate-spin" />
                          ) : (
                            <Copy size={14} className="mr-1.5" />
                          )}
                          Clone
                        </button>
                      ) : null}
                      <ListingBrochureActions
                        listingName={listing.propertyTypeName}
                        busyFormat={
                          brochureBusy && brochureBusy.listingId === listing.id
                            ? brochureBusy.format
                            : null
                        }
                        disabled={pendingLocked}
                        title={pendingLocked ? pendingLockTitle : undefined}
                        onDownload={(format) => void handleDownloadBrochure(listing, format)}
                      />
                      <button
                        type="button"
                        onClick={() => openPhonePreview(listing)}
                        disabled={pendingLocked}
                        className={`p-2 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed ${
                          pendingLocked
                            ? 'text-vailo-teal'
                            : previewOpen
                              ? 'text-vailo-teal bg-vailo-teal/10 cursor-pointer'
                              : 'text-vailo-teal hover:bg-vailo-teal/5 cursor-pointer'
                        }`}
                        title={pendingLocked ? pendingLockTitle : 'Guest portal preview'}
                      >
                        <Smartphone size={18} />
                      </button>
                      {canMutateListing ? (
                        <button
                          type="button"
                          onClick={() => void handleDelete(listing)}
                          className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                          title="Delete listing"
                        >
                          <Trash2 size={16} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              </AdminCard>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {sortedListings.map((listing) => {
            const agency = agenciesById[listing.propertyId];
            const allocatedOwner = listing.ownerId ? owners[listing.ownerId] : undefined;
            const portalUrl = guestUrlFor(agency, listing);
            const href = listingEditHref(listing.propertyId, listing.id);
            const listingKey = `${listing.propertyId}-${listing.id}`;
            const previewOpen = phonePreview?.listingKey === listingKey;
            const area = listing.area || listing.city;
            const billingStatus = parseListingBillingStatus(listing.raw.billingStatus);
            const periodActive = !agency?.listingCapacityExpiresAt
              ? true
              : new Date(agency.listingCapacityExpiresAt).getTime() > Date.now();
            const billingBadge = listingBillingBadge(billingStatus, { periodActive });
            const pendingLocked = isListingBillingLocked(
              listing.raw.billingStatus,
              agency?.listingCapacityExpiresAt
            );
            const pendingLockTitle = periodActive
              ? 'Pay outstanding listing capacity before opening this listing'
              : 'Paid year ended. Renew to reactivate this listing';

            return (
              <div
                key={listingKey}
                className={`border rounded-xl overflow-hidden bg-white flex flex-col ${
                  pendingLocked
                    ? 'border-amber-200 opacity-70'
                    : previewOpen
                      ? 'border-vailo-teal ring-2 ring-vailo-teal/15 hover:shadow-md transition-shadow'
                      : 'border-gray-200 hover:shadow-md transition-shadow'
                }`}
              >
                {listing.photoUrl ? (
                  <div className="h-32 w-full bg-gray-100">
                    <img
                      src={listing.photoUrl}
                      alt={listing.propertyTypeName}
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : (
                  <div className="h-16 w-full bg-gray-50 flex items-center justify-center border-b border-gray-100">
                    <Building2 size={24} className="text-gray-300" />
                  </div>
                )}
                <div className="p-5 flex flex-col flex-1">
                  <div className="flex justify-between items-start gap-2 mb-2">
                    <div className="min-w-0">
                      <h4
                        className={`font-bold leading-snug ${
                          pendingLocked ? 'text-gray-500' : 'text-gray-900'
                        }`}
                        title={pendingLocked ? pendingLockTitle : undefined}
                      >
                        {listing.propertyTypeName}
                      </h4>
                      {billingBadge ? (
                        <span
                          className={`inline-flex items-center mt-1.5 text-[11px] font-semibold px-2 py-0.5 rounded border ${billingBadge.className}`}
                        >
                          {billingBadge.label}
                        </span>
                      ) : null}
                    </div>
                    {listing.internalRefCode ? (
                      <span className="text-xs font-semibold bg-gray-100 text-gray-600 px-2 py-1 rounded-md shrink-0 font-mono">
                        {listing.internalRefCode}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1 mb-3 min-w-0">
                    <p className="text-sm text-gray-500 truncate flex-1">
                      {portalUrl || 'Set property and unit URL slugs'}
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleCopyUrl(listing)}
                      className="p-1.5 text-gray-400 hover:text-vailo-teal shrink-0"
                    >
                      {copiedUrlId === listing.id ? (
                        <Check size={16} className="text-emerald-600" />
                      ) : (
                        <Copy size={16} />
                      )}
                    </button>
                  </div>
                  {(listing.addressLine || area || listing.country) && (
                    <p className="text-xs text-gray-500 mb-3 inline-flex items-start gap-1.5">
                      <MapPin size={12} className="mt-0.5 shrink-0 text-vailo-teal/50" />
                      <span>
                        {[listing.addressLine, area, listing.country].filter(Boolean).join(', ')}
                      </span>
                    </p>
                  )}
                  <div className="flex-1 mb-4">
                    {allocatedOwner ? (
                      <p className="text-sm text-gray-700 flex items-center bg-gray-50 p-2 rounded-lg border border-gray-100 w-max max-w-full">
                        <User size={14} className="mr-2 text-gray-400 shrink-0" />
                        <span className="truncate">{allocatedOwner.fullName}</span>
                      </p>
                    ) : (
                      <p className="text-sm text-gray-400 italic">No owner assigned</p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-4 border-t border-gray-100 mt-auto">
                    {pendingLocked ? (
                      <span
                        className="flex items-center text-sm font-medium text-gray-400 cursor-not-allowed"
                        title={pendingLockTitle}
                      >
                        <Pencil size={14} className="mr-1.5" /> Edit
                      </span>
                    ) : (
                      <Link
                        to={href}
                        className="flex items-center text-sm font-medium text-vailo-teal hover:text-vailo-dark cursor-pointer"
                      >
                        <Pencil size={14} className="mr-1.5" /> Edit
                      </Link>
                    )}
                    {canMutateListing ? (
                      <button
                        type="button"
                        onClick={() => void handleClone(listing)}
                        disabled={cloningId === listing.id || pendingLocked}
                        title={pendingLocked ? pendingLockTitle : undefined}
                        className="flex items-center text-sm font-medium text-vailo-teal hover:text-vailo-dark cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:text-vailo-teal"
                      >
                        {cloningId === listing.id ? (
                          <Loader2 size={14} className="mr-1.5 animate-spin" />
                        ) : (
                          <Copy size={14} className="mr-1.5" />
                        )}
                        Clone
                      </button>
                    ) : null}
                    <ListingBrochureActions
                      listingName={listing.propertyTypeName}
                      busyFormat={
                        brochureBusy && brochureBusy.listingId === listing.id
                          ? brochureBusy.format
                          : null
                      }
                      disabled={pendingLocked}
                      title={pendingLocked ? pendingLockTitle : undefined}
                      onDownload={(format) => void handleDownloadBrochure(listing, format)}
                    />
                    <div className="flex items-center gap-1 ml-auto">
                      <button
                        type="button"
                        onClick={() => openPhonePreview(listing)}
                        disabled={pendingLocked}
                        className={`p-2 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed ${
                          pendingLocked
                            ? 'text-vailo-teal'
                            : previewOpen
                              ? 'text-vailo-teal bg-vailo-teal/10 cursor-pointer'
                              : 'text-vailo-teal hover:bg-vailo-teal/5 cursor-pointer'
                        }`}
                        title={pendingLocked ? pendingLockTitle : 'Guest portal preview'}
                      >
                        <Smartphone size={18} />
                      </button>
                      {canMutateListing ? (
                        <button
                          type="button"
                          onClick={() => void handleDelete(listing)}
                          className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                          title="Delete listing"
                        >
                          <Trash2 size={16} />
                        </button>
                      ) : null}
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

function guestUrlFor(agency: AgencyShell | undefined, listing: ListingRow): string {
  if (!agency) return '';
  return (
    buildGuestPortalPublicListingUrl(
      { urlSlug: agency.urlSlug },
      {
        propertyTypeName: listing.propertyTypeName,
        urlSlug: listing.urlSlug,
        typeSlug: listing.typeSlug,
      }
    ) || ''
  );
}

/** Logical phone size for the guest portal; outer CSS scales the mock so layout stays correct. */
