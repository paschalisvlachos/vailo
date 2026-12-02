/**
 * Viator Partner API proxy (Basic Access affiliate).
 * Keys stay server-side — guests never see exp-api-key.
 *
 * Env:
 *   VIATOR_API_KEY          — production or sandbox key
 *   VIATOR_API_BASE_URL     — optional override (default production)
 *   VIATOR_USE_SANDBOX=true — use https://api.sandbox.viator.com/partner
 *   VIATOR_NATIVE_BOOKING=true — enable Full+Booking in-portal flow (after upgrade)
 */

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const axios = require("axios");
const https = require("https");

/** Force IPv4 — Cloud Run → Viator sandbox can stall on IPv6. */
const httpsAgent = new https.Agent({ family: 4, keepAlive: true });

const PROD_BASE = "https://api.viator.com/partner";
const SANDBOX_BASE = "https://api.sandbox.viator.com/partner";
const ACCEPT = "application/json;version=2.0";

function viatorBaseUrl() {
  const override = String(process.env.VIATOR_API_BASE_URL || "").trim();
  if (override) return override.replace(/\/+$/, "");
  const sandbox = String(process.env.VIATOR_USE_SANDBOX || "")
    .trim()
    .toLowerCase();
  if (sandbox === "1" || sandbox === "true" || sandbox === "yes") {
    return SANDBOX_BASE;
  }
  return PROD_BASE;
}

function viatorApiKey() {
  return String(process.env.VIATOR_API_KEY || "").trim();
}

function assertConfigured() {
  if (!viatorApiKey()) {
    throw new HttpsError(
      "failed-precondition",
      "Viator API is not configured. Set VIATOR_API_KEY on Cloud Functions."
    );
  }
}

async function viatorRequest({ method, path, data, params, language, extraHeaders }) {
  assertConfigured();
  const url = `${viatorBaseUrl()}${path.startsWith("/") ? path : `/${path}`}`;
  const lang = String(language || "en-US").trim() || "en-US";
  const started = Date.now();
  try {
    // Accept carries API version; Content-Type must stay plain application/json
    // (versioned Content-Type has caused hangs against some Viator edges).
    const res = await axios({
      method,
      url,
      data,
      params,
      timeout: 45000,
      httpsAgent,
      headers: {
        "exp-api-key": viatorApiKey(),
        Accept: ACCEPT,
        "Content-Type": "application/json",
        "Accept-Language": lang,
        ...(extraHeaders && typeof extraHeaders === "object" ? extraHeaders : {}),
      },
      validateStatus: () => true,
    });
    logger.info("viatorPartnerApi ok", {
      path,
      status: res.status,
      ms: Date.now() - started,
      host: viatorBaseUrl(),
    });
    if (res.status >= 200 && res.status < 300) {
      return res.data;
    }
    const msg =
      (res.data &&
        (res.data.message ||
          res.data.errorMessage ||
          res.data.error ||
          res.data.code)) ||
      `Viator API HTTP ${res.status}`;
    logger.warn("viatorPartnerApi error", {
      status: res.status,
      path,
      ms: Date.now() - started,
      body: typeof res.data === "object" ? res.data : String(res.data || "").slice(0, 400),
    });
    if (res.status === 401 || res.status === 403) {
      throw new HttpsError(
        "permission-denied",
        `Viator rejected the API key (${String(msg)}). Check sandbox vs production key.`
      );
    }
    if (res.status === 429) {
      throw new HttpsError("resource-exhausted", "Viator rate limit — try again shortly.");
    }
    throw new HttpsError("internal", String(msg));
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    const code = err && err.code ? String(err.code) : "";
    logger.error("viatorPartnerApi network error", {
      code,
      message: err && err.message,
      path,
      ms: Date.now() - started,
      host: viatorBaseUrl(),
    });
    throw new HttpsError(
      "unavailable",
      code
        ? `Could not reach Viator API (${code}).`
        : "Could not reach Viator API."
    );
  }
}

function clampCount(raw, fallback = 30) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(50, Math.max(1, Math.floor(n)));
}

function registerViatorPartnerApi({ firebaseExports }) {
  /** Search products for a destination (Basic Access). */
  firebaseExports.viatorSearchProducts = onCall(
    {
      timeoutSeconds: 60,
      memory: "256MiB",
      enforceAppCheck: false,
      minInstances: 1,
    },
    async (request) => {
      const data = request.data || {};
      const destination = String(data.destination || data.destinationId || "").trim();
      if (!destination) {
        throw new HttpsError("invalid-argument", "destination is required.");
      }

      const currency = String(data.currency || "EUR").trim().toUpperCase() || "EUR";
      const language = String(data.language || "en-US").trim() || "en-US";
      const start = Math.max(1, Math.floor(Number(data.start) || 1));
      const count = clampCount(data.count, 30);

      const filtering = {
        destination,
      };
      if (Array.isArray(data.tags) && data.tags.length) {
        filtering.tags = data.tags.map((t) => Number(t)).filter((n) => Number.isFinite(n));
      }
      if (Array.isArray(data.flags) && data.flags.length) {
        filtering.flags = data.flags.map((f) => String(f).trim()).filter(Boolean);
      }
      if (data.lowestPrice != null && data.lowestPrice !== "") {
        filtering.lowestPrice = Number(data.lowestPrice);
      }
      if (data.highestPrice != null && data.highestPrice !== "") {
        filtering.highestPrice = Number(data.highestPrice);
      }
      if (data.startDate) filtering.startDate = String(data.startDate).trim();
      if (data.endDate) filtering.endDate = String(data.endDate).trim();
      if (data.rating != null && data.rating !== "") {
        filtering.rating = { from: Number(data.rating) };
      }

      const sorting = {};
      if (data.sort) sorting.sort = String(data.sort).trim();
      if (data.order) sorting.order = String(data.order).trim();

      const body = {
        filtering,
        pagination: { start, count },
        currency,
      };
      if (sorting.sort) body.sorting = sorting;

      const result = await viatorRequest({
        method: "POST",
        path: "/products/search",
        data: body,
        language,
      });

      return {
        products: Array.isArray(result?.products) ? result.products : [],
        totalCount: Number(result?.totalCount) || 0,
        currency: result?.currency || currency,
      };
    }
  );

  /** Single product detail for PDP-style guest sheet. */
  firebaseExports.viatorGetProduct = onCall(
    {
      timeoutSeconds: 60,
      memory: "256MiB",
      enforceAppCheck: false,
    },
    async (request) => {
      const productCode = String(request.data?.productCode || "").trim();
      if (!productCode) {
        throw new HttpsError("invalid-argument", "productCode is required.");
      }
      const language = String(request.data?.language || "en-US").trim() || "en-US";
      const currency = String(request.data?.currency || "EUR").trim().toUpperCase() || "EUR";
      const result = await viatorRequest({
        method: "GET",
        path: `/products/${encodeURIComponent(productCode)}`,
        params: { currency },
        language,
      });
      return { product: result };
    }
  );

  /** Destination taxonomy for admin area mapping (cache client-side). */
  firebaseExports.viatorListDestinations = onCall(
    {
      minInstances: 1,
      timeoutSeconds: 120,
      memory: "512MiB",
      enforceAppCheck: false,
    },
    async (request) => {
      const language = String(request.data?.language || "en-US").trim() || "en-US";
      const result = await viatorRequest({
        method: "GET",
        path: "/destinations",
        language,
      });
      return {
        destinations: Array.isArray(result?.destinations) ? result.destinations : [],
        totalCount: Number(result?.totalCount) || 0,
      };
    }
  );

  /** Product tags for filters / category chips. */
  firebaseExports.viatorListTags = onCall(
    {
      timeoutSeconds: 60,
      memory: "256MiB",
      enforceAppCheck: false,
    },
    async (request) => {
      const language = String(request.data?.language || "en-US").trim() || "en-US";
      const result = await viatorRequest({
        method: "GET",
        path: "/products/tags",
        language,
      });
      return {
        tags: Array.isArray(result?.tags) ? result.tags : result?.allTags || [],
        raw: result,
      };
    }
  );

  /** Availability schedules for a product (dates / options). Full Access+. */
  firebaseExports.viatorAvailabilitySchedules = onCall(
    {
      timeoutSeconds: 60,
      memory: "256MiB",
      enforceAppCheck: false,
    },
    async (request) => {
      const productCode = String(request.data?.productCode || "").trim();
      if (!productCode) {
        throw new HttpsError("invalid-argument", "productCode is required.");
      }
      const language = String(request.data?.language || "en-US").trim() || "en-US";
      const currency = String(request.data?.currency || "EUR").trim().toUpperCase() || "EUR";
      const result = await viatorRequest({
        method: "GET",
        path: `/availability/schedules/${encodeURIComponent(productCode)}`,
        params: { currency },
        language,
      });
      return { schedules: result };
    }
  );

  /**
   * Real-time availability + pricing for date + pax mix.
   * Required before hold/book (Full Access+).
   */
  firebaseExports.viatorAvailabilityCheck = onCall(
    {
      timeoutSeconds: 60,
      memory: "256MiB",
      enforceAppCheck: false,
    },
    async (request) => {
      const data = request.data || {};
      const productCode = String(data.productCode || "").trim();
      const travelDate = String(data.travelDate || "").trim();
      const currency = String(data.currency || "EUR").trim().toUpperCase() || "EUR";
      const language = String(data.language || "en-US").trim() || "en-US";
      const paxMix = Array.isArray(data.paxMix) ? data.paxMix : [];
      if (!productCode || !travelDate) {
        throw new HttpsError("invalid-argument", "productCode and travelDate are required.");
      }
      if (!paxMix.length) {
        throw new HttpsError("invalid-argument", "paxMix is required.");
      }
      const body = {
        productCode,
        travelDate,
        currency,
        paxMix,
      };
      if (data.productOptionCode) {
        body.productOptionCode = String(data.productOptionCode).trim();
      }
      if (data.startTime) body.startTime = String(data.startTime).trim();
      const result = await viatorRequest({
        method: "POST",
        path: "/availability/check",
        data: body,
        language,
      });
      return { availability: result };
    }
  );

  /**
   * Cart hold — Full + Booking only.
   * Uses VIATOR_FORM payment mode so guests pay Viator (affiliate commission model).
   */
  firebaseExports.viatorCartHold = onCall(
    {
      timeoutSeconds: 60,
      memory: "256MiB",
      enforceAppCheck: false,
    },
    async (request) => {
      const data = request.data || {};
      const currency = String(data.currency || "EUR").trim().toUpperCase() || "EUR";
      const language = String(data.language || "en-US").trim() || "en-US";
      const items = Array.isArray(data.items) ? data.items : [];
      if (!items.length) {
        throw new HttpsError("invalid-argument", "items are required.");
      }
      const hostingUrl = String(data.hostingUrl || "").trim() || undefined;
      const partnerCartRef =
        String(data.partnerCartRef || "").trim() ||
        `vailo-cart-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const body = {
        currency,
        partnerCartRef,
        items,
        paymentDataSubmissionMode: "VIATOR_FORM",
      };
      if (hostingUrl) body.hostingUrl = hostingUrl;

      const demo =
        String(process.env.VIATOR_USE_SANDBOX || "").toLowerCase() === "true" ||
        data.demo === true;

      // Pass exp-demo via a dedicated request path wrapper:
      const result = await viatorRequest({
        method: "POST",
        path: "/bookings/cart/hold",
        data: body,
        language,
        extraHeaders: demo ? { "exp-demo": "true" } : undefined,
      });
      return { hold: result };
    }
  );

  /** Confirm cart booking after Viator payment token — Full + Booking only. */
  firebaseExports.viatorCartBook = onCall(
    {
      timeoutSeconds: 90,
      memory: "256MiB",
      enforceAppCheck: false,
    },
    async (request) => {
      const data = request.data || {};
      const language = String(data.language || "en-US").trim() || "en-US";
      const currency = String(data.currency || "EUR").trim().toUpperCase() || "EUR";
      if (!data.bookerInfo || !data.items || !Array.isArray(data.items) || !data.items.length) {
        throw new HttpsError("invalid-argument", "bookerInfo and items are required.");
      }
      const body = {
        currency,
        partnerCartRef: String(data.partnerCartRef || `vailo-${Date.now()}`),
        bookerInfo: data.bookerInfo,
        communication: data.communication || {
          email: data.bookerInfo.email,
          phone: data.bookerInfo.phone,
        },
        items: data.items,
      };
      if (data.cartRef) body.cartRef = String(data.cartRef);
      if (data.paymentToken) body.paymentToken = String(data.paymentToken);
      if (data.additionalBookingDetails) {
        body.additionalBookingDetails = data.additionalBookingDetails;
      }

      const demo =
        String(process.env.VIATOR_USE_SANDBOX || "").toLowerCase() === "true" ||
        data.demo === true;

      const result = await viatorRequest({
        method: "POST",
        path: "/bookings/cart/book",
        data: body,
        language,
        extraHeaders: demo ? { "exp-demo": "true" } : undefined,
      });
      return { booking: result };
    }
  );

  /**
   * Whether native Full+Booking flow is enabled AND the API key can reach
   * /availability/check (Basic Access returns FORBIDDEN → deep-link only).
   */
  firebaseExports.viatorBookingCapabilities = onCall(
    {
      timeoutSeconds: 45,
      memory: "256MiB",
      enforceAppCheck: false,
    },
    async () => {
      const flagOn =
        String(process.env.VIATOR_NATIVE_BOOKING || "")
          .trim()
          .toLowerCase() === "true" ||
        String(process.env.VIATOR_NATIVE_BOOKING || "").trim() === "1";
      const sandbox =
        String(process.env.VIATOR_USE_SANDBOX || "")
          .trim()
          .toLowerCase() === "true";
      const configured = Boolean(viatorApiKey());

      let availabilityAccess = false;
      let bookingAccess = false;
      let accessDetail = "not_probed";
      if (configured && flagOn) {
        // Soft probes:
        // - /availability/check → Full Access (Basic = 403)
        // - /bookings/cart/hold → Full + Booking (Full-only = 403)
        try {
          assertConfigured();
          const tomorrow = new Date();
          tomorrow.setUTCDate(tomorrow.getUTCDate() + 14);
          const travelDate = tomorrow.toISOString().slice(0, 10);
          const headers = {
            "exp-api-key": viatorApiKey(),
            Accept: ACCEPT,
            "Content-Type": "application/json",
            "Accept-Language": "en-US",
          };
          const availRes = await axios({
            method: "POST",
            url: `${viatorBaseUrl()}/availability/check`,
            timeout: 20000,
            httpsAgent,
            headers,
            data: {
              productCode: "5010SYDNEY",
              travelDate,
              currency: "EUR",
              paxMix: [{ ageBand: "ADULT", numberOfTravelers: 1 }],
            },
            validateStatus: () => true,
          });
          if (availRes.status === 401 || availRes.status === 403) {
            availabilityAccess = false;
            accessDetail = "availability_forbidden";
          } else {
            availabilityAccess = true;
            accessDetail = `availability_http_${availRes.status}`;
            const holdRes = await axios({
              method: "POST",
              url: `${viatorBaseUrl()}/bookings/cart/hold`,
              timeout: 20000,
              httpsAgent,
              headers,
              data: {
                currency: "EUR",
                partnerCartRef: `probe-${Date.now()}`,
                paymentDataSubmissionMode: "VIATOR_FORM",
                hostingUrl: "https://example.com",
                items: [
                  {
                    partnerBookingRef: `probe-bk-${Date.now()}`,
                    productCode: "5010SYDNEY",
                    travelDate,
                    paxMix: [{ ageBand: "ADULT", numberOfTravelers: 1 }],
                  },
                ],
              },
              validateStatus: () => true,
            });
            if (holdRes.status === 401 || holdRes.status === 403) {
              bookingAccess = false;
              accessDetail = "hold_forbidden";
            } else {
              bookingAccess = true;
              accessDetail = `hold_http_${holdRes.status}`;
            }
          }
        } catch (err) {
          availabilityAccess = false;
          bookingAccess = false;
          accessDetail = (err && err.code) || "probe_failed";
          logger.warn("viatorBookingCapabilities probe error", {
            message: err && err.message,
            code: err && err.code,
          });
        }
      } else if (!flagOn) {
        accessDetail = "flag_off";
      }

      return {
        configured,
        /** UI opens in-portal checkout only with Full + Booking. */
        nativeBooking: flagOn && availabilityAccess && bookingAccess,
        availabilityAccess,
        bookingAccess,
        accessDetail,
        sandbox,
        paymentMode: "VIATOR_FORM",
      };
    }
  );
}

module.exports = { registerViatorPartnerApi };
