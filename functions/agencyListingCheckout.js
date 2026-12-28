/**
 * Stripe checkout for agency billable listing capacity (capacity − free listings).
 * Does not charge complimentary freeListings slots.
 */

const { onCall, onRequest, HttpsError } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { defineSecret } = require("firebase-functions/params");
const { FieldValue } = require("firebase-admin/firestore");
const Stripe = require("stripe");
const { computePlanExpiresAt, parseMaxListings, UNLIMITED } = require("./planMembership");

const stripeSecretKey = defineSecret("STRIPE_SECRET_KEY");
const stripePlanWebhookSecret = defineSecret("STRIPE_PLAN_WEBHOOK_SECRET");

const FLAT_PRICE_EUR = 35;
const CHECKOUT_KIND = "agency_listing_capacity";
const CHECKOUT_MODE_SETTLE = "settle";
const CHECKOUT_MODE_BUY_MORE = "buy_more";
const MAX_BUY_MORE_SLOTS = 50;

function stripeSecretKeyValue() {
  try {
    const fromSecret = String(stripeSecretKey.value() || "").trim();
    if (fromSecret) return fromSecret;
  } catch {
    /* secret not bound */
  }
  return String(process.env.STRIPE_SECRET_KEY || "").trim();
}

function stripeWebhookSecretValue() {
  try {
    const fromSecret = String(stripePlanWebhookSecret.value() || "").trim();
    if (fromSecret) return fromSecret;
  } catch {
    /* secret not bound */
  }
  return String(process.env.STRIPE_PLAN_WEBHOOK_SECRET || "").trim();
}

function checkoutSessionIsPaid(session) {
  const paymentStatus = String(session?.payment_status || "")
    .trim()
    .toLowerCase();
  if (paymentStatus === "paid" || paymentStatus === "no_payment_required") return true;
  return false;
}

function stripePaymentIntentId(session) {
  const raw = session?.payment_intent;
  if (!raw) return null;
  if (typeof raw === "string") return raw;
  if (typeof raw === "object" && raw.id) return String(raw.id);
  return null;
}

async function claimAgencyCheckoutFulfillment(firestore, checkoutId) {
  const id = String(checkoutId || "").trim();
  if (!id) return { claimed: true, alreadyPaid: false };
  const ref = firestore.collection("agencyListingCheckouts").doc(id);
  return firestore.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { claimed: true, alreadyPaid: false, missing: true };
    const data = snap.data() || {};
    const status = String(data.status || "")
      .trim()
      .toLowerCase();
    if (status === "paid") return { claimed: false, alreadyPaid: true };
    const startedMs = data.fulfillStartedAt ? Date.parse(data.fulfillStartedAt) : NaN;
    if (
      status === "fulfilling" &&
      Number.isFinite(startedMs) &&
      Date.now() - startedMs < 120000
    ) {
      return { claimed: false, alreadyPaid: false, inProgress: true };
    }
    tx.set(
      ref,
      {
        status: "fulfilling",
        fulfillStartedAt: new Date().toISOString(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    return { claimed: true, alreadyPaid: false };
  });
}

async function releaseAgencyCheckoutClaim(firestore, checkoutId, error) {
  const id = String(checkoutId || "").trim();
  if (!id) return;
  await firestore
    .collection("agencyListingCheckouts")
    .doc(id)
    .set(
      {
        status: "pending_payment",
        fulfillError: String(error?.message || error || "Fulfillment failed").slice(0, 500),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
}

async function fulfillPaidAgencyCheckoutFromStripe({
  firestore,
  logger,
  stripe,
  checkoutId,
  checkoutDoc,
}) {
  const id = String(checkoutId || checkoutDoc?.id || "").trim();
  let doc = checkoutDoc || { id };
  if (id) {
    const snap = await firestore.collection("agencyListingCheckouts").doc(id).get();
    if (snap.exists) doc = { id: snap.id, ...snap.data() };
  }
  if (String(doc.status || "") === "paid") {
    return { ok: true, duplicate: true, checkoutId: id || null };
  }
  const sessionId = String(doc.stripeCheckoutSessionId || "").trim();
  if (!sessionId) {
    return { ok: false, reason: "missing_session", checkoutId: id || null };
  }
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  if (!checkoutSessionIsPaid(session)) {
    return {
      ok: false,
      reason: "unpaid",
      checkoutId: id || null,
      paymentStatus: session.payment_status || null,
      sessionStatus: session.status || null,
    };
  }
  await fulfillAgencyListingCheckout(firestore, logger, session, doc);
  return { ok: true, fulfilled: true, checkoutId: id || null };
}

async function reconcilePendingAgencyListingCheckouts({
  firestore,
  logger,
  stripe,
  propertyId,
}) {
  const snap = await firestore
    .collection("agencyListingCheckouts")
    .where("status", "in", ["pending_payment", "fulfilling"])
    .get();
  const wantedPropertyId = String(propertyId || "").trim();
  const results = [];
  for (const docSnap of snap.docs) {
    const data = docSnap.data() || {};
    if (wantedPropertyId && String(data.propertyId || "") !== wantedPropertyId) continue;
    try {
      const result = await fulfillPaidAgencyCheckoutFromStripe({
        firestore,
        logger,
        stripe,
        checkoutId: docSnap.id,
        checkoutDoc: { id: docSnap.id, ...data },
      });
      results.push(result);
    } catch (err) {
      logger.error("agency listing checkout reconcile failed", {
        checkoutId: docSnap.id,
        err,
      });
      results.push({
        ok: false,
        checkoutId: docSnap.id,
        reason: "error",
      });
    }
  }
  return results;
}

function parseFreeListings(value) {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return Math.floor(value);
  }
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isFinite(n) && n >= 0) return Math.floor(n);
  }
  return 0;
}

function billableCapacitySlots(maxListings, freeListings) {
  const max = parseMaxListings(maxListings);
  const free = parseFreeListings(freeListings);
  if (max == null || max === UNLIMITED) return null;
  return Math.max(0, max - free);
}

function annualTotalEur(slots) {
  const n = Math.max(0, Math.floor(slots));
  return FLAT_PRICE_EUR * n;
}

function publicOriginFromRequest(request) {
  const raw = String(request?.rawRequest?.headers?.origin || "").trim();
  if (/^https:\/\/(www\.)?vailo\.app$/i.test(raw)) return "https://www.vailo.app";
  if (/^http:\/\/localhost(:\d+)?$/i.test(raw)) return raw.replace(/\/$/, "");
  return "https://www.vailo.app";
}

async function loadOwnerByAuthUid(firestore, uid) {
  const snap = await firestore.collection("owners").where("authUid", "==", uid).limit(1).get();
  if (snap.empty) return null;
  const doc = snap.docs[0];
  return { id: doc.id, ...doc.data() };
}

function isPlatformAdminOwner(owner) {
  return String(owner?.role || "").toLowerCase() === "admin";
}

async function hydrateAgencyCapacity(firestore, property) {
  const maxOnProperty = parseMaxListings(property.maxListings);
  if (maxOnProperty != null) return property;

  const ownerId = String(property.ownerId || "").trim();
  if (!ownerId) return property;

  const ownerSnap = await firestore.collection("owners").doc(ownerId).get();
  if (!ownerSnap.exists) return property;
  const ownerMax = parseMaxListings(ownerSnap.data()?.maxListings);
  if (ownerMax == null) return property;
  return { ...property, maxListings: ownerMax };
}

function isAgencyClientOwner(owner) {
  const role = String(owner?.role || "").toLowerCase();
  return role === "agent" || role === "owner";
}

async function assertCanBillAgency(firestore, authUid, propertyId) {
  const owner = await loadOwnerByAuthUid(firestore, authUid);
  if (!owner) {
    throw new HttpsError("permission-denied", "No Vailo profile linked to this login.");
  }
  const propSnap = await firestore.collection("properties").doc(propertyId).get();
  if (!propSnap.exists) {
    throw new HttpsError("not-found", "Agency portfolio not found.");
  }
  let property = { id: propSnap.id, ...propSnap.data() };
  const assignedOwnerId = String(property.ownerId || "").trim();
  const isAssignedManager = Boolean(assignedOwnerId && assignedOwnerId === owner.id);
  // Agency clients may pay for their portfolio; platform admins may pay for any agency.
  if (!isPlatformAdminOwner(owner) && !isAssignedManager) {
    throw new HttpsError(
      "permission-denied",
      isAgencyClientOwner(owner)
        ? "You can only pay for your own agency portfolio."
        : "You can only pay for an agency assigned to your account."
    );
  }
  property = await hydrateAgencyCapacity(firestore, property);
  return { owner, property };
}

async function countPendingListings(firestore, propertyId) {
  const snap = await firestore
    .collection("properties")
    .doc(propertyId)
    .collection("propertyTypes")
    .get();
  let pending = 0;
  snap.forEach((docSnap) => {
    const status = String(docSnap.data()?.billingStatus || "")
      .trim()
      .toLowerCase();
    if (status === "pending_payment" || status === "pending") pending += 1;
  });
  return { pending, total: snap.size, docs: snap.docs };
}

function quoteCheckout(property, pendingPaymentCount) {
  const freeListings = parseFreeListings(property.freeListings);
  const alreadyPaid = parseFreeListings(property.paidBillableSlots);
  const capacity = billableCapacitySlots(property.maxListings, freeListings);
  if (capacity != null) {
    const slots = Math.max(0, capacity - alreadyPaid);
    return {
      mode: CHECKOUT_MODE_SETTLE,
      slots,
      annualEur: annualTotalEur(slots),
      alreadyPaid,
      billableCapacity: capacity,
      freeListings,
      unitRateEur: FLAT_PRICE_EUR,
    };
  }
  const slots = Math.max(0, Math.floor(pendingPaymentCount || 0));
  return {
    mode: CHECKOUT_MODE_SETTLE,
    slots,
    annualEur: annualTotalEur(slots),
    alreadyPaid,
    billableCapacity: null,
    freeListings,
    unitRateEur: FLAT_PRICE_EUR,
  };
}

function quoteBuyMore(property, extraSlotsRaw) {
  const max = parseMaxListings(property.maxListings);
  if (max == null || max === UNLIMITED) {
    throw new HttpsError(
      "failed-precondition",
      "Add more properties requires a limited listing capacity."
    );
  }
  const extraSlots = Math.floor(Number(extraSlotsRaw) || 0);
  if (!Number.isFinite(extraSlots) || extraSlots < 1) {
    throw new HttpsError("invalid-argument", "Choose at least 1 listing to buy.");
  }
  if (extraSlots > MAX_BUY_MORE_SLOTS) {
    throw new HttpsError(
      "invalid-argument",
      `You can buy at most ${MAX_BUY_MORE_SLOTS} listings at a time.`
    );
  }
  const freeListings = parseFreeListings(property.freeListings);
  const alreadyPaid = parseFreeListings(property.paidBillableSlots);
  return {
    mode: CHECKOUT_MODE_BUY_MORE,
    slots: extraSlots,
    annualEur: annualTotalEur(extraSlots),
    alreadyPaid,
    billableCapacity: billableCapacitySlots(max, freeListings),
    freeListings,
    unitRateEur: FLAT_PRICE_EUR,
    currentMaxListings: max,
    nextMaxListings: max + extraSlots,
  };
}

async function markAgencyListingsPaid(firestore, propertyId, paidBillableSlots) {
  const typesSnap = await firestore
    .collection("properties")
    .doc(propertyId)
    .collection("propertyTypes")
    .get();

  const listings = typesSnap.docs.map((d) => ({
    id: d.id,
    createdAt: d.data()?.createdAt || null,
    billingStatus: d.data()?.billingStatus || null,
  }));

  // Inline plan: free sticky, then paid slots, rest pending — after bumping paidBillableSlots
  // everything that isn't free should become paid when paidBillableSlots covers capacity.
  const freeAllowance = parseFreeListings(
    (await firestore.collection("properties").doc(propertyId).get()).data()?.freeListings
  );

  const ordered = [...listings].sort((a, b) => {
    const ak = `${String(a.createdAt || "9999")}:${a.id}`;
    const bk = `${String(b.createdAt || "9999")}:${b.id}`;
    return ak.localeCompare(bk);
  });

  const statusById = {};
  let stickyFree = 0;
  let stickyPaid = 0;
  for (const listing of ordered) {
    const status = String(listing.billingStatus || "")
      .trim()
      .toLowerCase();
    if (status === "paid") {
      statusById[listing.id] = "paid";
      stickyPaid += 1;
    } else if (status === "free_forever" || status === "free") {
      statusById[listing.id] = "free_forever";
      stickyFree += 1;
    }
  }

  let freeLeft = Math.max(0, freeAllowance - stickyFree);
  for (const listing of ordered) {
    if (statusById[listing.id]) continue;
    if (freeLeft > 0) {
      statusById[listing.id] = "free_forever";
      freeLeft -= 1;
    }
  }

  let paidLeft = Math.max(0, paidBillableSlots - stickyPaid);
  for (const listing of ordered) {
    if (statusById[listing.id]) continue;
    if (paidLeft > 0) {
      statusById[listing.id] = "paid";
      paidLeft -= 1;
    } else {
      statusById[listing.id] = "pending_payment";
    }
  }

  const nowIso = new Date().toISOString();
  let batch = firestore.batch();
  let ops = 0;
  for (const listing of ordered) {
    const next = statusById[listing.id] || "pending_payment";
    const current = String(listing.billingStatus || "")
      .trim()
      .toLowerCase();
    const normalizedCurrent =
      current === "free" || current === "free_forever"
        ? "free_forever"
        : current === "pending"
          ? "pending_payment"
          : current || null;
    if (normalizedCurrent === next) continue;
    batch.update(
      firestore.collection("properties").doc(propertyId).collection("propertyTypes").doc(listing.id),
      {
        billingStatus: next,
        billingStatusUpdatedAt: nowIso,
      }
    );
    ops += 1;
    if (ops >= 400) {
      await batch.commit();
      batch = firestore.batch();
      ops = 0;
    }
  }
  if (ops > 0) await batch.commit();
}

async function fulfillAgencyListingCheckout(firestore, logger, session, checkoutDoc) {
  if (!checkoutSessionIsPaid(session) && session?.payment_status) {
    logger.warn("agency listing checkout session is not paid", {
      sessionId: session?.id || null,
      paymentStatus: session.payment_status,
    });
    return { ok: false, reason: "unpaid" };
  }

  const checkoutId = String(
    checkoutDoc?.id || session.metadata?.checkoutId || session.client_reference_id || ""
  ).trim();
  const claim = await claimAgencyCheckoutFulfillment(firestore, checkoutId);
  if (claim.alreadyPaid) return { ok: true, duplicate: true };
  if (!claim.claimed) return { ok: false, inProgress: true };

  const propertyId = String(
    session.metadata?.propertyId || checkoutDoc.propertyId || ""
  ).trim();
  const slots = Math.max(
    0,
    Math.floor(Number(session.metadata?.billableSlots || checkoutDoc.billableSlots) || 0)
  );
  const mode = String(
    session.metadata?.checkoutMode || checkoutDoc.checkoutMode || CHECKOUT_MODE_SETTLE
  )
    .trim()
    .toLowerCase();
  if (!propertyId || slots <= 0) {
    logger.warn("agency listing checkout missing propertyId/slots", { propertyId, slots });
    await releaseAgencyCheckoutClaim(firestore, checkoutId, "missing propertyId/slots");
    return { ok: false, reason: "invalid_checkout" };
  }

  try {
  const propRef = firestore.collection("properties").doc(propertyId);
  const propSnap = await propRef.get();
  if (!propSnap.exists) {
    logger.error("agency listing checkout property missing", { propertyId });
    await releaseAgencyCheckoutClaim(firestore, checkoutId, "property missing");
    return { ok: false, reason: "property_missing" };
  }
  const property = propSnap.data() || {};
  const prevPaid = parseFreeListings(property.paidBillableSlots);
  const prevMax = parseMaxListings(property.maxListings);
  const isBuyMore = mode === CHECKOUT_MODE_BUY_MORE;

  let nextMaxListings = prevMax;
  let paidBillableSlots;
  if (isBuyMore) {
    if (prevMax == null || prevMax === UNLIMITED) {
      paidBillableSlots = prevPaid + slots;
    } else {
      nextMaxListings = prevMax + slots;
      paidBillableSlots = prevPaid + slots;
    }
  } else {
    const capacity = billableCapacitySlots(property.maxListings, property.freeListings);
    paidBillableSlots =
      capacity != null ? Math.min(capacity, prevPaid + slots) : prevPaid + slots;
  }

  const nowIso = new Date().toISOString();
  const nextExpires = computePlanExpiresAt(
    property.listingCapacityExpiresAt || property.listingCapacityPaidAt,
    new Date()
  );
  const annualEur = annualTotalEur(slots);
  const propertyPatch = {
    paidBillableSlots,
    listingCapacityPaidAt: nowIso,
    listingCapacityExpiresAt: nextExpires,
    listingCapacityPaidSlots: slots,
    listingCapacityPaidEur: annualEur,
    listingCapacityCheckoutMode: isBuyMore ? CHECKOUT_MODE_BUY_MORE : CHECKOUT_MODE_SETTLE,
    stripeListingCheckoutSessionId: session.id || null,
    updatedAt: nowIso,
  };
  if (
    isBuyMore &&
    nextMaxListings != null &&
    nextMaxListings !== UNLIMITED &&
    Number.isFinite(nextMaxListings)
  ) {
    propertyPatch.maxListings = nextMaxListings;
  }

  await propRef.set(propertyPatch, { merge: true });

  await markAgencyListingsPaid(firestore, propertyId, paidBillableSlots);

  const ownerId = String(property.ownerId || checkoutDoc.ownerId || "").trim();
  if (ownerId) {
    const ownerRef = firestore.collection("owners").doc(ownerId);
    const ownerSnap = await ownerRef.get();
    if (ownerSnap.exists) {
      const owner = ownerSnap.data() || {};
      const ownerExpires = computePlanExpiresAt(
        owner.planExpiresAt || property.listingCapacityExpiresAt,
        new Date()
      );
      const ownerPatch = {
        planExpiresAt: ownerExpires,
        planPaidAt: nowIso,
        planAnnualEur: annualEur,
        planId: owner.planId || "standard",
        status: "active",
        updatedAt: nowIso,
      };
      if (
        isBuyMore &&
        propertyPatch.maxListings != null &&
        Number.isFinite(propertyPatch.maxListings)
      ) {
        ownerPatch.maxListings = propertyPatch.maxListings;
      }
      await ownerRef.set(ownerPatch, { merge: true });
    }
  }

  const historyPayload = {
    propertyId,
    ownerId: ownerId || null,
    checkoutMode: isBuyMore ? CHECKOUT_MODE_BUY_MORE : CHECKOUT_MODE_SETTLE,
    billableSlots: slots,
    annualTotalEur: annualEur,
    unitRateEur: FLAT_PRICE_EUR,
    paidAt: nowIso,
    expiresAt: nextExpires,
    paidBillableSlots,
    maxListingsAfter: propertyPatch.maxListings ?? prevMax,
    stripeCheckoutSessionId: session.id || null,
    stripePaymentIntentId: stripePaymentIntentId(session),
    checkoutId: checkoutId || null,
    createdAt: FieldValue.serverTimestamp(),
  };

  const historyRef = checkoutId
    ? propRef.collection("listingPayments").doc(checkoutId)
    : propRef.collection("listingPayments").doc();
  await historyRef.set(historyPayload, { merge: true });

  if (checkoutId) {
    await firestore
      .collection("agencyListingCheckouts")
      .doc(checkoutId)
      .set(
        {
          status: "paid",
          paidAt: nowIso,
          expiresAt: nextExpires,
          paidBillableSlots,
          maxListingsAfter: propertyPatch.maxListings ?? prevMax,
          stripePaymentIntentId: stripePaymentIntentId(session),
          historyDocId: historyRef.id,
          fulfillError: FieldValue.delete(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
  }

  logger.info("agency listing capacity paid", {
    propertyId,
    mode: isBuyMore ? CHECKOUT_MODE_BUY_MORE : CHECKOUT_MODE_SETTLE,
    slots,
    paidBillableSlots,
    maxListings: propertyPatch.maxListings ?? prevMax,
    expiresAt: nextExpires,
  });
  return { ok: true, paidBillableSlots, expiresAt: nextExpires };
  } catch (err) {
    await releaseAgencyCheckoutClaim(firestore, checkoutId, err);
    throw err;
  }
}

function registerAgencyListingCheckout({ firestore, logger, firebaseExports }) {
  firebaseExports.createAgencyListingCheckout = onCall(
    {
      region: "us-central1",
      timeoutSeconds: 60,
      secrets: [stripeSecretKey],
    },
    async (request) => {
      if (!request.auth?.uid) {
        throw new HttpsError("unauthenticated", "Sign in to pay for listing capacity.");
      }
      const propertyId = String(request.data?.propertyId || "").trim();
      if (!propertyId) {
        throw new HttpsError("invalid-argument", "propertyId is required.");
      }

      const requestedMode = String(request.data?.mode || CHECKOUT_MODE_SETTLE)
        .trim()
        .toLowerCase();
      const isBuyMore = requestedMode === CHECKOUT_MODE_BUY_MORE;

      const { owner, property } = await assertCanBillAgency(
        firestore,
        request.auth.uid,
        propertyId
      );

      let quote;
      if (isBuyMore) {
        quote = quoteBuyMore(property, request.data?.extraSlots);
      } else {
        const { pending } = await countPendingListings(firestore, propertyId);
        quote = quoteCheckout(property, pending);
        if (quote.slots <= 0) {
          throw new HttpsError(
            "failed-precondition",
            "There is no unpaid billable capacity for this agency."
          );
        }
      }

      const stripeKey = stripeSecretKeyValue();
      if (!stripeKey) {
        throw new HttpsError(
          "failed-precondition",
          "Card payments are not configured yet. Contact info@vailo.app."
        );
      }

      const origin = publicOriginFromRequest(request);
      const successPath = `/admin/properties/${encodeURIComponent(propertyId)}/types`;
      const cancelPath = successPath;

      const checkoutRef = await firestore.collection("agencyListingCheckouts").add({
        kind: CHECKOUT_KIND,
        checkoutMode: quote.mode,
        propertyId,
        ownerId: property.ownerId || owner.id,
        payerOwnerId: owner.id,
        payerAuthUid: request.auth.uid,
        billableSlots: quote.slots,
        billableCapacity: quote.billableCapacity,
        freeListings: quote.freeListings,
        alreadyPaid: quote.alreadyPaid,
        currentMaxListings: quote.currentMaxListings ?? null,
        nextMaxListings: quote.nextMaxListings ?? null,
        annualTotalEur: quote.annualEur,
        unitRateEur: quote.unitRateEur,
        status: "pending_payment",
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      const stripe = new Stripe(stripeKey);
      const productName = isBuyMore
        ? `Vailo add more properties`
        : `Vailo listing capacity`;
      const productDescription = isBuyMore
        ? `+${quote.slots} listing${quote.slots === 1 ? "" : "s"} · €${FLAT_PRICE_EUR}/listing/year (capacity ${quote.currentMaxListings} → ${quote.nextMaxListings})`
        : `${quote.slots} billable listing${
            quote.slots === 1 ? "" : "s"
          } · €${FLAT_PRICE_EUR}/listing/year (free listings excluded)`;

      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        customer_email: String(owner.email || request.auth.token?.email || "").trim() || undefined,
        client_reference_id: checkoutRef.id,
        metadata: {
          kind: CHECKOUT_KIND,
          checkoutMode: quote.mode,
          checkoutId: checkoutRef.id,
          propertyId,
          billableSlots: String(quote.slots),
        },
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "eur",
              unit_amount: Math.round(quote.annualEur * 100),
              product_data: {
                name: productName,
                description: productDescription,
              },
            },
          },
        ],
        success_url: `${origin}${successPath}?billing=success&checkout=${encodeURIComponent(checkoutRef.id)}`,
        cancel_url: `${origin}${cancelPath}?billing=cancelled`,
      });

      await checkoutRef.set(
        {
          stripeCheckoutSessionId: session.id,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      return {
        ok: true,
        checkoutUrl: session.url,
        checkoutId: checkoutRef.id,
        checkoutMode: quote.mode,
        billableSlots: quote.slots,
        annualTotalEur: quote.annualEur,
        unitRateEur: quote.unitRateEur,
        freeListings: quote.freeListings,
        nextMaxListings: quote.nextMaxListings ?? null,
      };
    }
  );

  // Extend the shared plan webhook to also fulfill agency listing capacity payments.
  // Register a dedicated handler that verifies the same Stripe signing secret.
  firebaseExports.stripeAgencyListingWebhook = onRequest(
    {
      region: "us-central1",
      maxInstances: 10,
      cors: false,
      secrets: [stripeSecretKey, stripePlanWebhookSecret],
    },
    async (req, res) => {
      if (req.method !== "POST") {
        res.status(405).send("Method not allowed");
        return;
      }
      const stripeKey = stripeSecretKeyValue();
      const whSecret = stripeWebhookSecretValue();
      if (!stripeKey || !whSecret) {
        res.status(503).send("Stripe not configured");
        return;
      }

      const stripe = new Stripe(stripeKey);
      let event;
      try {
        event = stripe.webhooks.constructEvent(
          req.rawBody,
          req.get("stripe-signature"),
          whSecret
        );
      } catch (err) {
        logger.error("stripeAgencyListingWebhook signature failed", err);
        res.status(400).send(`Webhook Error: ${err.message}`);
        return;
      }

      if (
        event.type !== "checkout.session.completed" &&
        event.type !== "checkout.session.async_payment_succeeded"
      ) {
        res.status(200).json({ received: true });
        return;
      }

      const session = event.data.object;
      if (String(session.metadata?.kind || "") !== CHECKOUT_KIND) {
        res.status(200).json({ received: true, ignored: true });
        return;
      }
      if (!checkoutSessionIsPaid(session)) {
        res.status(200).json({ received: true, unpaid: true });
        return;
      }

      const checkoutId =
        session.metadata?.checkoutId || session.client_reference_id || "";
      let checkoutDoc = { id: checkoutId, propertyId: session.metadata?.propertyId };
      if (checkoutId) {
        const snap = await firestore.collection("agencyListingCheckouts").doc(checkoutId).get();
        if (snap.exists) {
          checkoutDoc = { id: snap.id, ...snap.data() };
          if (checkoutDoc.status === "paid") {
            res.status(200).json({ received: true, duplicate: true });
            return;
          }
        }
      }

      try {
        await fulfillAgencyListingCheckout(firestore, logger, session, checkoutDoc);
      } catch (err) {
        logger.error("stripeAgencyListingWebhook fulfill failed", err);
        res.status(500).json({ error: "Fulfillment failed" });
        return;
      }

      res.status(200).json({ received: true });
    }
  );

  firebaseExports.confirmAgencyListingCheckout = onCall(
    {
      region: "us-central1",
      timeoutSeconds: 60,
      secrets: [stripeSecretKey],
    },
    async (request) => {
      if (!request.auth?.uid) {
        throw new HttpsError("unauthenticated", "Sign in to confirm listing payment.");
      }
      const checkoutId = String(request.data?.checkoutId || "").trim();
      const propertyId = String(request.data?.propertyId || "").trim();
      if (!checkoutId && !propertyId) {
        throw new HttpsError("invalid-argument", "checkoutId or propertyId is required.");
      }

      const stripeKey = stripeSecretKeyValue();
      if (!stripeKey) {
        throw new HttpsError("failed-precondition", "Card payments are not configured yet.");
      }
      const stripe = new Stripe(stripeKey);

      if (checkoutId) {
        const snap = await firestore.collection("agencyListingCheckouts").doc(checkoutId).get();
        if (!snap.exists) {
          throw new HttpsError("not-found", "Checkout not found.");
        }
        const checkoutDoc = { id: snap.id, ...snap.data() };
        await assertCanBillAgency(
          firestore,
          request.auth.uid,
          String(checkoutDoc.propertyId || propertyId)
        );
        const result = await fulfillPaidAgencyCheckoutFromStripe({
          firestore,
          logger,
          stripe,
          checkoutId,
          checkoutDoc,
        });
        if (!result.ok && result.reason === "unpaid") {
          throw new HttpsError("failed-precondition", "This checkout is not paid yet.");
        }
        return result;
      }

      await assertCanBillAgency(firestore, request.auth.uid, propertyId);
      const results = await reconcilePendingAgencyListingCheckouts({
        firestore,
        logger,
        stripe,
        propertyId,
      });
      return {
        ok: true,
        fulfilled: results.filter((r) => r.fulfilled).length,
        results,
      };
    }
  );

  firebaseExports.reconcileAgencyListingCheckouts = onSchedule(
    {
      schedule: "*/15 * * * *",
      timeZone: "Europe/Athens",
      region: "us-central1",
      timeoutSeconds: 120,
      secrets: [stripeSecretKey],
    },
    async () => {
      const stripeKey = stripeSecretKeyValue();
      if (!stripeKey) {
        logger.warn("reconcileAgencyListingCheckouts skipped: Stripe not configured");
        return;
      }
      const stripe = new Stripe(stripeKey);
      const results = await reconcilePendingAgencyListingCheckouts({
        firestore,
        logger,
        stripe,
      });
      logger.info("reconcileAgencyListingCheckouts complete", {
        checked: results.length,
        fulfilled: results.filter((r) => r.fulfilled).length,
      });
    }
  );
}

module.exports = {
  registerAgencyListingCheckout,
  fulfillAgencyListingCheckout,
  fulfillPaidAgencyCheckoutFromStripe,
  reconcilePendingAgencyListingCheckouts,
  checkoutSessionIsPaid,
  quoteCheckout,
  quoteBuyMore,
  billableCapacitySlots,
  CHECKOUT_KIND,
  CHECKOUT_MODE_SETTLE,
  CHECKOUT_MODE_BUY_MORE,
  FLAT_PRICE_EUR,
};
