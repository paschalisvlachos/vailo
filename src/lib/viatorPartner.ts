/**
 * Client wrappers for Viator Partner API Cloud Functions.
 * Catalog always in-portal. Booking: native Full+Booking when enabled, else deep-link.
 */

import { httpsCallable } from 'firebase/functions';
import { cloudFunctions } from './firebase';
import { httpsCallableMessage } from './callableError';

export type ViatorProductImageVariant = {
  height?: number;
  width?: number;
  url?: string;
};

export type ViatorProductSummary = {
  productCode: string;
  title?: string;
  description?: string;
  images?: Array<{
    isCover?: boolean;
    caption?: string;
    variants?: ViatorProductImageVariant[];
  }>;
  reviews?: {
    totalReviews?: number;
    combinedAverageRating?: number;
  };
  pricing?: {
    currency?: string;
    summary?: {
      fromPrice?: number;
      fromPriceBeforeDiscount?: number;
    };
    /** Some payloads nest fromPrice at pricing root. */
    fromPrice?: number;
    fromPriceBeforeDiscount?: number;
  };
  productUrl?: string;
  flags?: string[];
  tags?: number[];
  duration?: {
    fixedDurationInMinutes?: number;
    variableDurationFromMinutes?: number;
    variableDurationToMinutes?: number;
  };
};

export type ViatorDestination = {
  destinationId?: number | string;
  name?: string;
  type?: string;
  parentDestinationId?: number | string | null;
  lookupId?: string;
  destinationUrl?: string;
  defaultCurrencyCode?: string;
  timeZone?: string;
  iataCode?: string | null;
  countryDestinationId?: number | string | null;
};

export type ViatorSearchParams = {
  destination: string;
  currency?: string;
  language?: string;
  start?: number;
  count?: number;
  sort?: string;
  order?: string;
  tags?: number[];
  flags?: string[];
  lowestPrice?: number;
  highestPrice?: number;
  startDate?: string;
  endDate?: string;
  rating?: number;
};

export type ViatorSearchResult = {
  products: ViatorProductSummary[];
  totalCount: number;
  currency: string;
};

export type ViatorPaxMixItem = {
  ageBand: string;
  numberOfTravelers: number;
};

export type ViatorBookableItem = {
  productOptionCode?: string;
  startTime?: string;
  available?: boolean;
  status?: string;
  remaining?: number;
  lineItems?: Array<{
    ageBand?: string;
    numberOfTravelers?: number;
    subtotalPrice?: {
      price?: { recommendedRetailPrice?: number; partnerTotalPrice?: number };
    };
  }>;
  totalPrice?: {
    price?: { recommendedRetailPrice?: number; partnerTotalPrice?: number };
  };
};

export type ViatorAvailabilityResult = {
  currency?: string;
  productCode?: string;
  travelDate?: string;
  bookableItems?: ViatorBookableItem[];
  [key: string]: unknown;
};

export type ViatorBookingCapabilities = {
  configured: boolean;
  nativeBooking: boolean;
  availabilityAccess?: boolean;
  bookingAccess?: boolean;
  accessDetail?: string;
  sandbox: boolean;
  paymentMode: string;
};

export type ViatorCartHoldResult = {
  currency?: string;
  cartRef?: string;
  partnerCartRef?: string;
  paymentSessionToken?: string;
  paymentDataSubmissionUrl?: string;
  totalHeldPrice?: {
    price?: { recommendedRetailPrice?: number; partnerTotalPrice?: number };
  };
  items?: Array<{
    bookingRef?: string;
    partnerBookingRef?: string;
    status?: string;
    productCode?: string;
    [key: string]: unknown;
  }>;
  [key: string]: unknown;
};

export type ViatorCartBookResult = {
  currency?: string;
  cartRef?: string;
  items?: Array<{
    bookingRef?: string;
    status?: string;
    voucherInfo?: unknown;
    [key: string]: unknown;
  }>;
  [key: string]: unknown;
};

function pickImageUrl(product: ViatorProductSummary, minWidth = 360): string {
  const images = product.images || [];
  const cover = images.find((img) => img.isCover) || images[0];
  const variants = [...(cover?.variants || [])].sort(
    (a, b) => (b.width || 0) - (a.width || 0)
  );
  const fit = variants.find((v) => (v.width || 0) >= minWidth && v.url) || variants[0];
  return String(fit?.url || '').trim();
}

export function viatorProductCoverUrl(product: ViatorProductSummary): string {
  return pickImageUrl(product, 360);
}

export function viatorProductFromPrice(product: ViatorProductSummary): number | null {
  const nested = product.pricing?.summary?.fromPrice;
  const root = product.pricing?.fromPrice;
  const n = typeof nested === 'number' ? nested : typeof root === 'number' ? root : NaN;
  return Number.isFinite(n) ? n : null;
}

export function viatorProductCurrency(product: ViatorProductSummary, fallback = 'EUR'): string {
  return String(product.pricing?.currency || fallback).trim() || fallback;
}

export async function viatorSearchProducts(
  params: ViatorSearchParams
): Promise<ViatorSearchResult> {
  try {
    const callable = httpsCallable(cloudFunctions, 'viatorSearchProducts', {
      timeout: 60000,
    });
    const res = await callable(params);
    const data = (res.data || {}) as Partial<ViatorSearchResult>;
    return {
      products: Array.isArray(data.products) ? (data.products as ViatorProductSummary[]) : [],
      totalCount: Number(data.totalCount) || 0,
      currency: String(data.currency || params.currency || 'EUR'),
    };
  } catch (err) {
    throw new Error(httpsCallableMessage(err, 'Could not load Viator experiences.'), { cause: err });
  }
}

export async function viatorGetProduct(
  productCode: string,
  opts?: {
    currency?: string;
    language?: string;
  }
): Promise<Record<string, unknown>> {
  try {
    const callable = httpsCallable(cloudFunctions, 'viatorGetProduct', { timeout: 60000 });
    const res = await callable({
      productCode,
      currency: opts?.currency || 'EUR',
      language: opts?.language || 'en-US',
    });
    return ((res.data as { product?: Record<string, unknown> })?.product ??
      res.data) as Record<string, unknown>;
  } catch (err) {
    throw new Error(httpsCallableMessage(err, 'Could not load Viator product.'), { cause: err });
  }
}

export async function viatorListDestinations(language = 'en-US'): Promise<ViatorDestination[]> {
  try {
    const callable = httpsCallable(cloudFunctions, 'viatorListDestinations', {
      timeout: 120000,
    });
    const res = await callable({ language });
    const data = res.data as { destinations?: ViatorDestination[] };
    return Array.isArray(data?.destinations) ? data.destinations : [];
  } catch (err) {
    throw new Error(httpsCallableMessage(err, 'Could not load Viator destinations.'), { cause: err });
  }
}

export async function viatorBookingCapabilities(): Promise<ViatorBookingCapabilities> {
  try {
    const callable = httpsCallable(cloudFunctions, 'viatorBookingCapabilities', {
      timeout: 20000,
    });
    const res = await callable({});
    const data = (res.data || {}) as Partial<ViatorBookingCapabilities>;
    return {
      configured: Boolean(data.configured),
      nativeBooking: Boolean(data.nativeBooking),
      availabilityAccess: Boolean(data.availabilityAccess),
      bookingAccess: Boolean(data.bookingAccess),
      accessDetail: data.accessDetail ? String(data.accessDetail) : undefined,
      sandbox: Boolean(data.sandbox),
      paymentMode: String(data.paymentMode || 'VIATOR_FORM'),
    };
  } catch {
    return {
      configured: false,
      nativeBooking: false,
      availabilityAccess: false,
      bookingAccess: false,
      sandbox: false,
      paymentMode: 'VIATOR_FORM',
    };
  }
}

export async function viatorAvailabilityCheck(params: {
  productCode: string;
  travelDate: string;
  currency?: string;
  language?: string;
  paxMix: ViatorPaxMixItem[];
  productOptionCode?: string;
  startTime?: string;
}): Promise<ViatorAvailabilityResult> {
  try {
    const callable = httpsCallable(cloudFunctions, 'viatorAvailabilityCheck', {
      timeout: 60000,
    });
    const res = await callable(params);
    return ((res.data as { availability?: ViatorAvailabilityResult })?.availability ||
      {}) as ViatorAvailabilityResult;
  } catch (err) {
    throw new Error(httpsCallableMessage(err, 'Could not check Viator availability.'), { cause: err });
  }
}

export async function viatorCartHold(params: {
  currency?: string;
  language?: string;
  partnerCartRef?: string;
  hostingUrl?: string;
  items: Array<Record<string, unknown>>;
  demo?: boolean;
}): Promise<ViatorCartHoldResult> {
  try {
    const callable = httpsCallable(cloudFunctions, 'viatorCartHold', { timeout: 60000 });
    const res = await callable(params);
    return ((res.data as { hold?: ViatorCartHoldResult })?.hold || {}) as ViatorCartHoldResult;
  } catch (err) {
    throw new Error(httpsCallableMessage(err, 'Could not hold Viator booking.'), { cause: err });
  }
}

export async function viatorCartBook(params: {
  currency?: string;
  language?: string;
  partnerCartRef: string;
  cartRef?: string;
  bookerInfo: {
    firstName: string;
    lastName: string;
    email?: string;
  };
  communication?: {
    email?: string;
    phone?: string;
  };
  items: Array<Record<string, unknown>>;
  paymentToken?: string;
  additionalBookingDetails?: Record<string, unknown>;
  demo?: boolean;
}): Promise<ViatorCartBookResult> {
  try {
    const callable = httpsCallable(cloudFunctions, 'viatorCartBook', { timeout: 120000 });
    const res = await callable(params);
    return ((res.data as { booking?: ViatorCartBookResult })?.booking ||
      {}) as ViatorCartBookResult;
  } catch (err) {
    throw new Error(httpsCallableMessage(err, 'Could not confirm Viator booking.'), { cause: err });
  }
}

/** Prefer affiliate productUrl from search; append campaign if missing. */
export function viatorBookingUrl(product: ViatorProductSummary, campaign = 'vailo-guest'): string {
  const raw = String(product.productUrl || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (!url.searchParams.has('campaign')) {
      url.searchParams.set('campaign', campaign);
    }
    return url.toString();
  } catch {
    return raw;
  }
}

export function viatorHostingOrigin(): string {
  if (typeof window === 'undefined') return '';
  return window.location.origin;
}

export function viatorBookableRetailPrice(item: ViatorBookableItem): number | null {
  const n = item.totalPrice?.price?.recommendedRetailPrice;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

export function isViatorItemAvailable(item: ViatorBookableItem): boolean {
  if (item.available === false) return false;
  const status = String(item.status || '').toUpperCase();
  if (status && !['AVAILABLE', 'LIMITED', ''].includes(status)) return false;
  return true;
}
