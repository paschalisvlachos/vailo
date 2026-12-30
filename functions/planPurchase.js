const { onRequest } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { defineSecret } = require("firebase-functions/params");
const { FieldValue } = require("firebase-admin/firestore");
const Stripe = require("stripe");
const {
  computePlanExpiresAt,
  mergeMaxListings,
  parseMaxListings,
} = require("./planMembership");

const resendApiKey = defineSecret("RESEND_API_KEY");
const stripeSecretKey = defineSecret("STRIPE_SECRET_KEY");
const stripePlanWebhookSecret = defineSecret("STRIPE_PLAN_WEBHOOK_SECRET");

/** Public web API key (same as VITE_FIREBASE_API_KEY) — needed to verify passwords. */
function firebaseWebApiKey() {
  // Cannot use FIREBASE_* — reserved by Cloud Functions env loader.
  return String(process.env.VAILLO_AUTH_WEB_API_KEY || "").trim();
}

/**
 * Prefer Secret Manager (defineSecret). Local emulator can also use process.env
 * from functions/.secret.local / .env — leave unset to fall back to invoice/direct mode.
 */
function stripeSecretKeyValue() {
  try {
    const fromSecret = String(stripeSecretKey.value() || "").trim();
    if (fromSecret) return fromSecret;
  } catch {
    /* secret not bound on this instance */
  }
  return String(process.env.STRIPE_SECRET_KEY || "").trim();
}
function stripeWebhookSecretValue() {
  try {
    const fromSecret = String(stripePlanWebhookSecret.value() || "").trim();
    if (fromSecret) return fromSecret;
  } catch {
    /* secret not bound on this instance */
  }
  return String(process.env.STRIPE_PLAN_WEBHOOK_SECRET || "").trim();
}

const CONTACT_TO = "info@vailo.app";
const CONTACT_FROM = "Vailo Website <contact@vailo.app>";
const ADMIN_LOGIN_PATH = "/admin";

const MAX_NAME = 120;
const MAX_EMAIL = 254;
const MAX_PHONE = 40;
const MAX_COMPANY = 160;
const MAX_VAT = 40;
const MAX_ADDRESS = 200;
const MAX_CITY = 80;
const MAX_POSTAL = 24;
const MAX_COUNTRY = 80;
const MAX_PASSWORD = 128;
const MAX_PROPERTIES = 200;

/** Mirror of src/lib/websiteRoi.ts — keep in sync. VAT included; do not add tax again. */
const FLAT_PRICE_EUR = 35;
const PLAN_RATES = {
  standard: { min: 1, max: MAX_PROPERTIES, eur: FLAT_PRICE_EUR, name: "Standard" },
  /** Legacy buy URLs / older checkouts map onto Standard. */
  solo: { min: 1, max: MAX_PROPERTIES, eur: FLAT_PRICE_EUR, name: "Standard" },
  pro: { min: 1, max: MAX_PROPERTIES, eur: FLAT_PRICE_EUR, name: "Standard" },
  agency: { min: 1, max: MAX_PROPERTIES, eur: FLAT_PRICE_EUR, name: "Standard" },
};

function setCors(req, res) {
  const origin = req.get("origin") || "";
  const allowed =
    !origin ||
    /^https:\/\/(www\.)?vailo\.app$/i.test(origin) ||
    /^http:\/\/localhost(:\d+)?$/i.test(origin);
  res.set("Access-Control-Allow-Origin", allowed ? origin || "*" : "https://vailo.app");
  res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.set("Access-Control-Allow-Headers", "Content-Type");
  res.set("Access-Control-Max-Age", "86400");
}

function trim(value, max) {
  return String(value || "").trim().slice(0, max);
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isValidPhone(phone) {
  return /^[\d\s+\-().]{6,}$/.test(phone);
}

function planPricePerProperty() {
  return FLAT_PRICE_EUR;
}

function planAnnualTotal(count) {
  const n = Math.max(1, Math.floor(count));
  return FLAT_PRICE_EUR * n;
}

function normalizePlanId(planId) {
  if (planId === "solo" || planId === "pro" || planId === "agency" || planId === "standard") {
    return "standard";
  }
  return planId;
}

function pickPlanId(count) {
  const n = Math.max(1, Math.floor(count));
  if (n > MAX_PROPERTIES) return null;
  return "standard";
}

function assertPlanMatches(planId, propertyCount) {
  const normalized = normalizePlanId(planId);
  const plan = PLAN_RATES[normalized];
  if (!plan || normalized !== "standard") {
    return "Larger portfolios need a custom plan — contact us at info@vailo.app.";
  }
  const n = Math.floor(propertyCount);
  if (!Number.isFinite(n) || n < 1 || n > MAX_PROPERTIES) {
    return `Property count must be between 1 and ${MAX_PROPERTIES}. Contact us for larger portfolios.`;
  }
  return null;
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function publicOrigin(req) {
  const origin = trim(req.get("origin"), 200);
  // Prefer www — apex 301 redirects break Stripe return URLs the same way they break POST.
  if (origin && /^https:\/\/www\.vailo\.app$/i.test(origin)) return "https://www.vailo.app";
  if (origin && /^https:\/\/vailo\.app$/i.test(origin)) return "https://www.vailo.app";
  if (origin && /^http:\/\/localhost(:\d+)?$/i.test(origin)) return origin.replace(/\/$/, "");
  return "https://www.vailo.app";
}

function parseCheckoutBody(body) {
  const honeypot = trim(body?.website, 200);
  if (honeypot) return { honeypot: true };

  const rawPlanId = trim(body?.planId, 20).toLowerCase();
  const planId = normalizePlanId(rawPlanId);
  const propertyCount = Number(body?.propertyCount);
  const planError = assertPlanMatches(rawPlanId, propertyCount);
  if (planError) return { error: planError };

  const expectedPlan = pickPlanId(propertyCount);
  if (!expectedPlan || planId !== expectedPlan) {
    return {
      error: `Please use the Standard plan for self-serve checkout. Contact us for a custom plan.`,
    };
  }

  const rawAccountKind = trim(body?.accountKind || body?.role, 20).toLowerCase();
  const accountKind =
    rawAccountKind === "agent" || rawAccountKind === "agency" ? "agent" : "owner";

  const fullName = trim(body?.fullName, MAX_NAME);
  const email = trim(body?.email, MAX_EMAIL).toLowerCase();
  const phone = trim(body?.phone, MAX_PHONE);
  const company = trim(body?.company, MAX_COMPANY);
  const vatNumber = trim(body?.vatNumber, MAX_VAT);
  const billingAddress = trim(body?.billingAddress, MAX_ADDRESS);
  const city = trim(body?.city, MAX_CITY);
  const postalCode = trim(body?.postalCode, MAX_POSTAL);
  const country = trim(body?.country, MAX_COUNTRY);
  const password = String(body?.password || "").slice(0, MAX_PASSWORD);

  if (!fullName || fullName.length < 2) return { error: "Please enter your full name." };
  if (!isValidEmail(email)) return { error: "Please enter a valid email address." };
  if (!isValidPhone(phone)) return { error: "Please enter a valid phone number." };
  if (!billingAddress) return { error: "Please enter your billing address." };
  if (!city) return { error: "Please enter your city." };
  if (!postalCode) return { error: "Please enter your postal code." };
  if (!country) return { error: "Please enter your country." };
  if (password.length < 6) return { error: "Password must be at least 6 characters." };

  const annualTotalEur = planAnnualTotal(propertyCount);
  const unitRateEur = planPricePerProperty(propertyCount);

  return {
    payload: {
      planId,
      planName: PLAN_RATES[planId].name,
      propertyCount: Math.floor(propertyCount),
      unitRateEur,
      annualTotalEur,
      accountKind,
      role: accountKind,
      fullName,
      email,
      phone,
      company,
      vatNumber,
      billingAddress,
      city,
      postalCode,
      country,
      password,
      properties: [],
    },
  };
}

/**
 * Verify email/password via Identity Toolkit.
 * @returns {{ ok: true, uid: string } | { ok: false, reason: "wrong_password" | "not_found" | "unavailable" | "error", message?: string }}
 */
async function verifyEmailPassword(email, password) {
  const apiKey = firebaseWebApiKey();
  if (!apiKey) {
    return {
      ok: false,
      reason: "unavailable",
      message: "Account verification is temporarily unavailable. Please try again shortly.",
    };
  }
  try {
    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
      }
    );
    const data = await response.json().catch(() => ({}));
    if (response.ok && data.localId) {
      return { ok: true, uid: String(data.localId) };
    }
    const code = String(data?.error?.message || "");
    if (
      code.includes("EMAIL_NOT_FOUND") ||
      code.includes("USER_DISABLED") ||
      code === "USER_NOT_FOUND"
    ) {
      return { ok: false, reason: "not_found" };
    }
    if (
      code.includes("INVALID_PASSWORD") ||
      code.includes("INVALID_LOGIN_CREDENTIALS") ||
      code.includes("INVALID_EMAIL")
    ) {
      return { ok: false, reason: "wrong_password" };
    }
    return {
      ok: false,
      reason: "error",
      message: "Could not verify this email and password. Please try again.",
    };
  } catch {
    return {
      ok: false,
      reason: "error",
      message: "Could not verify this email and password. Please try again.",
    };
  }
}

async function findOwnerByEmail(firestore, email) {
  const snap = await firestore
    .collection("owners")
    .where("email", "==", email)
    .limit(1)
    .get();
  if (snap.empty) return null;
  const doc = snap.docs[0];
  return { id: doc.id, ...doc.data() };
}

async function findOwnerByAuthUid(firestore, authUid) {
  if (!authUid) return null;
  const snap = await firestore
    .collection("owners")
    .where("authUid", "==", authUid)
    .limit(1)
    .get();
  if (snap.empty) return null;
  const doc = snap.docs[0];
  return { id: doc.id, ...doc.data() };
}

/**
 * Resolve whether checkout is for a new account or an existing one.
 * Existing + wrong password → block. Existing + correct password → top-up slots.
 */
async function resolveAccountForCheckout(auth, firestore, email, password) {
  let authUser = null;
  try {
    authUser = await auth.getUserByEmail(email);
  } catch (error) {
    if (error?.code !== "auth/user-not-found") throw error;
  }

  if (!authUser) {
    return {
      accountMode: "new",
      message: null,
      existingOwnerId: null,
      authUid: null,
    };
  }

  const verified = await verifyEmailPassword(email, password);
  if (!verified.ok) {
    if (verified.reason === "wrong_password" || verified.reason === "error") {
      return {
        error:
          verified.reason === "wrong_password"
            ? "An account with this email already exists, but the password does not match. Use the correct password to add property slots to that account, or use a different email."
            : verified.message ||
              "An account with this email already exists. Use the correct password to continue.",
      };
    }
    if (verified.reason === "unavailable") {
      return { error: verified.message };
    }
  }

  const owner =
    (await findOwnerByAuthUid(firestore, authUser.uid)) ||
    (await findOwnerByEmail(firestore, email));

  if (!owner) {
    return {
      error:
        "This email already has a login, but no Admin profile was found. Contact info@vailo.app so we can link your purchase.",
    };
  }

  return {
    accountMode: "existing",
    existingOwnerId: owner.id,
    authUid: authUser.uid,
    message: `This email is already registered. After payment, ${
      /* propertyCount filled by caller message */
      "the purchased property slots"
    } will be added to your existing Admin account.`,
    owner,
  };
}

async function emailPurchaseNotice(apiKey, purchase, { paid }) {
  const rows = [
    ["Status", paid ? "Paid — account provisioned" : "Registered — payment pending / invoice"],
    ["Plan", `${purchase.planName} (${purchase.planId})`],
    ["Account type", purchase.role === "agent" ? "Agency" : "Property owner"],
    ["Property slots", String(purchase.propertyCount)],
    ["Annual total", `€${Math.round(purchase.annualTotalEur)}`],
    ["Name", purchase.fullName],
    ["Email", purchase.email],
    ["Phone", purchase.phone],
    ["Company", purchase.company || "—"],
    ["VAT", purchase.vatNumber || "—"],
    ["Billing", `${purchase.billingAddress}, ${purchase.postalCode} ${purchase.city}, ${purchase.country}`],
    ["Owner id", purchase.ownerId || "—"],
    ["Note", "Properties are added later from Vailo Admin."],
  ];

  const text = rows.map(([label, value]) => `${label}: ${value}`).join("\n");
  const htmlRows = rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:8px 12px;font-weight:600;color:#0B4F5C;vertical-align:top;white-space:nowrap;">${escapeHtml(label)}</td>` +
        `<td style="padding:8px 12px;color:#333;">${escapeHtml(value).replace(/\n/g, "<br>")}</td></tr>`
    )
    .join("");

  const html = `
    <div style="font-family:system-ui,sans-serif;max-width:640px;color:#333;">
      <p style="margin:0 0 16px;font-size:15px;">New self-serve plan purchase from the Vailo website.</p>
      <table style="border-collapse:collapse;width:100%;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;">
        ${htmlRows}
      </table>
    </div>`;

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: CONTACT_FROM,
      to: [CONTACT_TO],
      reply_to: purchase.email,
      subject: `Plan purchase — ${purchase.fullName} · ${purchase.planName}`,
      html,
      text,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Resend ${response.status}: ${body}`);
  }
}

/**
 * Creates or tops up owner Auth + CRM from a paid (or invoice) purchase.
 * Sets maxListings (Admin capacity) and planExpiresAt (+1 year from max(now, current)).
 * Properties are added later from Admin. Password is read from purchase.passwordTemp then deleted.
 */
async function provisionPurchase(firestore, auth, logger, purchaseRef, purchase) {
  if (purchase.ownerId && purchase.status === "provisioned") {
    return { ownerId: purchase.ownerId, propertyIds: purchase.propertyIds || [] };
  }

  const email = purchase.email;
  const password = String(purchase.passwordTemp || "");
  if (!password || password.length < 6) {
    throw new Error("Missing account password for provisioning.");
  }

  const slots = Math.max(1, Math.floor(Number(purchase.propertyCount) || 1));
  const role = purchase.role === "agent" ? "agent" : "owner";
  const nowIso = new Date().toISOString();
  const noteLine = `Self-serve ${purchase.planName} · ${
    role === "agent" ? "Agency" : "Owner"
  } · +${slots} properties · €${Math.round(purchase.annualTotalEur)}/yr · ${nowIso.slice(0, 10)}`;

  let authUser = null;
  try {
    authUser = await auth.getUserByEmail(email);
  } catch (error) {
    if (error?.code !== "auth/user-not-found") throw error;
  }

  // Existing Auth user → verify password and top up maxListings + membership year.
  if (authUser) {
    const verified = await verifyEmailPassword(email, password);
    if (!verified.ok) {
      throw new Error(
        verified.reason === "wrong_password"
          ? "An account with this email already exists, but the password does not match."
          : verified.message ||
              "Could not verify the existing account password after payment. Contact info@vailo.app."
      );
    }

    const owner =
      (purchase.existingOwnerId
        ? await firestore
            .collection("owners")
            .doc(purchase.existingOwnerId)
            .get()
            .then((snap) => (snap.exists ? { id: snap.id, ...snap.data() } : null))
        : null) ||
      (await findOwnerByAuthUid(firestore, authUser.uid)) ||
      (await findOwnerByEmail(firestore, email));

    if (!owner) {
      throw new Error(
        "Payment received, but no Admin profile was found for this email. Contact info@vailo.app."
      );
    }

    const ownerRef = firestore.collection("owners").doc(owner.id);
    const nextMax = mergeMaxListings(owner.maxListings, slots);
    const nextExpires = computePlanExpiresAt(owner.planExpiresAt, new Date());
    const prevSlots = Math.max(0, Math.floor(Number(owner.planSlotsPurchased) || 0));
    const prevCount = parseMaxListings(owner.planPropertyCount);
    const nextPlanCount =
      prevCount === -1 ? -1 : (prevCount == null ? 0 : prevCount) + slots;

    await ownerRef.set(
      {
        maxListings: nextMax,
        planId: purchase.planId || owner.planId || "standard",
        planPropertyCount: nextPlanCount === -1 ? slots : nextPlanCount,
        planSlotsPurchased: prevSlots + slots,
        planAnnualEur: purchase.annualTotalEur,
        planPaidAt: nowIso,
        planExpiresAt: nextExpires,
        status: "active",
        source: owner.source || "self_serve_buy",
        notes: [owner.notes, noteLine].filter(Boolean).join("\n").slice(0, 4000),
        phone: purchase.phone || owner.phone || "",
        company: purchase.company || owner.company || "",
        vatNumber: purchase.vatNumber || owner.vatNumber || "",
        billingAddress: purchase.billingAddress || owner.billingAddress || "",
        city: purchase.city || owner.city || "",
        postalCode: purchase.postalCode || owner.postalCode || "",
        country: purchase.country || owner.country || "",
        updatedAt: nowIso,
      },
      { merge: true }
    );

    await purchaseRef.set(
      {
        ownerId: owner.id,
        accountMode: "existing",
        propertyIds: [],
        status: "provisioned",
        provisionedAt: nowIso,
        planExpiresAt: nextExpires,
        maxListingsAfter: nextMax,
        passwordTemp: FieldValue.delete(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    return { ownerId: owner.id, propertyIds: [], accountMode: "existing" };
  }

  // New account — create Auth + owners with capacity + 1-year membership.
  const planExpiresAt = computePlanExpiresAt(null, new Date());
  const ownerPayload = {
    fullName: purchase.fullName,
    email,
    phone: purchase.phone,
    company: purchase.company || "",
    vatNumber: purchase.vatNumber || "",
    billingAddress: purchase.billingAddress,
    city: purchase.city,
    postalCode: purchase.postalCode,
    country: purchase.country,
    notes: noteLine,
    role,
    status: "active",
    planId: purchase.planId,
    planPropertyCount: slots,
    planSlotsPurchased: slots,
    planAnnualEur: purchase.annualTotalEur,
    planPaidAt: nowIso,
    planExpiresAt,
    maxListings: slots,
    source: "self_serve_buy",
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const ownerRef = await firestore.collection("owners").add(ownerPayload);
  const ownerId = ownerRef.id;

  try {
    const created = await auth.createUser({
      email,
      password,
      displayName: purchase.fullName,
      disabled: false,
    });
    await ownerRef.set(
      {
        authUid: created.uid,
        authProvisionedAt: nowIso,
      },
      { merge: true }
    );
  } catch (error) {
    await ownerRef.delete().catch(() => undefined);
    logger.error("planPurchase: auth create failed", { ownerId, error });
    if (error?.code === "auth/email-already-exists") {
      throw new Error(
        "An account with this email already exists. Use the same password to add slots to that account."
      );
    }
    throw new Error(error?.message || "Could not create admin login.");
  }

  await purchaseRef.set(
    {
      ownerId,
      accountMode: "new",
      propertyIds: [],
      status: "provisioned",
      provisionedAt: nowIso,
      planExpiresAt,
      maxListingsAfter: slots,
      passwordTemp: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  return { ownerId, propertyIds: [], accountMode: "new" };
}

function checkoutSessionIsPaid(session) {
  const paymentStatus = String(session?.payment_status || "")
    .trim()
    .toLowerCase();
  return paymentStatus === "paid" || paymentStatus === "no_payment_required";
}

function stripePaymentIntentId(session) {
  const raw = session?.payment_intent;
  if (!raw) return null;
  if (typeof raw === "string") return raw;
  if (typeof raw === "object" && raw.id) return String(raw.id);
  return null;
}

async function fulfillPaidPlanPurchase({
  firestore,
  auth,
  logger,
  purchaseId,
  session,
}) {
  const id = String(purchaseId || "").trim();
  if (!id) return { ok: false, reason: "missing_purchase" };
  const purchaseRef = firestore.collection("planPurchases").doc(id);
  const snap = await purchaseRef.get();
  if (!snap.exists) return { ok: false, reason: "missing_purchase" };
  const purchase = snap.data() || {};
  if (purchase.status === "provisioned") {
    return { ok: true, duplicate: true, purchaseId: id };
  }
  if (session && !checkoutSessionIsPaid(session)) {
    return {
      ok: false,
      reason: "unpaid",
      purchaseId: id,
      paymentStatus: session.payment_status || null,
    };
  }

  await purchaseRef.set(
    {
      paymentStatus: "paid",
      paymentMode: "stripe",
      stripePaymentIntentId: stripePaymentIntentId(session),
      paidAt: purchase.paidAt || new Date().toISOString(),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  const refreshed = (await purchaseRef.get()).data();
  const { ownerId, propertyIds } = await provisionPurchase(
    firestore,
    auth,
    logger,
    purchaseRef,
    refreshed
  );

  try {
    await emailPurchaseNotice(
      resendApiKey.value(),
      {
        ...refreshed,
        ownerId,
        propertyIds,
      },
      { paid: true }
    );
  } catch (mailErr) {
    logger.error("plan purchase notice email failed", mailErr);
  }

  return { ok: true, fulfilled: true, purchaseId: id };
}

async function reconcilePendingPlanPurchases({ firestore, auth, logger, stripe }) {
  const snap = await firestore
    .collection("planPurchases")
    .where("status", "in", ["pending_payment", "provision_failed"])
    .get();
  const results = [];
  for (const docSnap of snap.docs) {
    const data = docSnap.data() || {};
    const sessionId = String(data.stripeCheckoutSessionId || "").trim();
    if (!sessionId) continue;
    try {
      const session = await stripe.checkout.sessions.retrieve(sessionId);
      if (!checkoutSessionIsPaid(session)) {
        results.push({ ok: false, purchaseId: docSnap.id, reason: "unpaid" });
        continue;
      }
      const result = await fulfillPaidPlanPurchase({
        firestore,
        auth,
        logger,
        purchaseId: docSnap.id,
        session,
      });
      results.push(result);
    } catch (err) {
      logger.error("plan purchase reconcile failed", { purchaseId: docSnap.id, err });
      await docSnap.ref.set(
        {
          status: "provision_failed",
          error: String(err?.message || err),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      results.push({ ok: false, purchaseId: docSnap.id, reason: "error" });
    }
  }
  return results;
}

function registerPlanPurchase({ firestore, auth, logger, firebaseExports }) {
  firebaseExports.checkPlanAccount = onRequest(
    {
      region: "us-central1",
      maxInstances: 20,
      cors: false,
    },
    async (req, res) => {
      setCors(req, res);
      if (req.method === "OPTIONS") {
        res.status(204).send("");
        return;
      }
      if (req.method !== "POST") {
        res.status(405).json({ error: "Method not allowed" });
        return;
      }

      const honeypot = trim(req.body?.website, 200);
      if (honeypot) {
        res.status(200).json({ ok: true, accountMode: "new" });
        return;
      }

      const email = trim(req.body?.email, MAX_EMAIL).toLowerCase();
      const password = String(req.body?.password || "").slice(0, MAX_PASSWORD);
      const propertyCount = Math.max(1, Math.floor(Number(req.body?.propertyCount) || 1));

      if (!isValidEmail(email)) {
        res.status(400).json({ error: "Please enter a valid email address." });
        return;
      }
      if (password.length < 6) {
        res.status(400).json({ error: "Password must be at least 6 characters." });
        return;
      }

      try {
        const resolved = await resolveAccountForCheckout(auth, firestore, email, password);
        if (resolved.error) {
          res.status(400).json({ error: resolved.error });
          return;
        }
        if (resolved.accountMode === "existing") {
          res.status(200).json({
            ok: true,
            accountMode: "existing",
            existingOwnerId: resolved.existingOwnerId,
            message: `This email is already registered. After payment, ${propertyCount} property ${
              propertyCount === 1 ? "slot" : "slots"
            } will be added to your existing Admin account, and membership renews for another year.`,
          });
          return;
        }
        res.status(200).json({
          ok: true,
          accountMode: "new",
          message: null,
        });
      } catch (err) {
        logger.error("checkPlanAccount failed", err);
        res.status(500).json({ error: "Could not verify this account. Please try again." });
      }
    }
  );

  firebaseExports.submitPlanCheckout = onRequest(
    {
      region: "us-central1",
      maxInstances: 10,
      cors: false,
      secrets: [resendApiKey, stripeSecretKey],
    },
    async (req, res) => {
      setCors(req, res);
      if (req.method === "OPTIONS") {
        res.status(204).send("");
        return;
      }
      if (req.method !== "POST") {
        res.status(405).json({ error: "Method not allowed" });
        return;
      }

      const parsed = parseCheckoutBody(req.body || {});
      if (parsed.honeypot) {
        res.status(200).json({ ok: true });
        return;
      }
      if (parsed.error) {
        res.status(400).json({ error: parsed.error });
        return;
      }

      const { payload } = parsed;
      let accountResolution;
      try {
        accountResolution = await resolveAccountForCheckout(
          auth,
          firestore,
          payload.email,
          payload.password
        );
      } catch (err) {
        logger.error("planPurchase account resolve failed", err);
        res.status(500).json({ error: "Could not verify this account. Please try again." });
        return;
      }
      if (accountResolution.error) {
        res.status(400).json({ error: accountResolution.error });
        return;
      }

      const origin = publicOrigin(req);

      const { password, ...safePayload } = payload;
      const purchaseDoc = {
        ...safePayload,
        passwordTemp: password,
        accountMode: accountResolution.accountMode,
        existingOwnerId: accountResolution.existingOwnerId || null,
        status: "pending_payment",
        source: "marketing_website",
        userAgent: trim(req.get("user-agent"), 400) || null,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };

      let purchaseRef;
      try {
        purchaseRef = await firestore.collection("planPurchases").add(purchaseDoc);
      } catch (err) {
        logger.error("planPurchase Firestore write failed", err);
        res.status(500).json({ error: "Could not start checkout. Please try again." });
        return;
      }

      const purchaseId = purchaseRef.id;
      const stripeKey = stripeSecretKeyValue();

      // Stripe configured → hosted Checkout; otherwise provision now and invoice manually.
      if (stripeKey) {
        try {
          const stripe = new Stripe(stripeKey);
          const session = await stripe.checkout.sessions.create({
            mode: "payment",
            customer_email: payload.email,
            client_reference_id: purchaseId,
            metadata: {
              purchaseId,
              planId: payload.planId,
              propertyCount: String(payload.propertyCount),
            },
            line_items: [
              {
                quantity: 1,
                price_data: {
                  currency: "eur",
                  unit_amount: Math.round(payload.annualTotalEur * 100),
                  product_data: {
                    name: `Vailo ${payload.planName}`,
                    description: `${payload.propertyCount} ${
                      payload.propertyCount === 1 ? "property" : "properties"
                    } · €${payload.unitRateEur.toFixed(payload.unitRateEur % 1 === 0 ? 0 : 2)} per property per year, VAT included`,
                  },
                },
              },
            ],
            success_url: `${origin}/buy?purchase=success&id=${encodeURIComponent(purchaseId)}`,
            cancel_url: `${origin}/buy?purchase=cancelled&id=${encodeURIComponent(purchaseId)}`,
          });

          await purchaseRef.set(
            {
              stripeCheckoutSessionId: session.id,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );

          res.status(200).json({
            ok: true,
            mode: "stripe",
            checkoutUrl: session.url,
            purchaseId,
          });
          return;
        } catch (err) {
          logger.error("planPurchase Stripe session failed", err);
          await purchaseRef.set(
            {
              status: "checkout_failed",
              error: String(err?.message || err),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
          res.status(502).json({
            error: "Could not start card payment. Please try again or email info@vailo.app.",
          });
          return;
        }
      }

      // No Stripe secret — activate account and collect payment offline / invoice.
      try {
        const snap = await purchaseRef.get();
        const purchase = snap.data();
        const { ownerId, propertyIds } = await provisionPurchase(
          firestore,
          auth,
          logger,
          purchaseRef,
          purchase
        );
        await purchaseRef.set(
          {
            paymentStatus: "invoice_pending",
            paymentMode: "manual",
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );

        try {
          await emailPurchaseNotice(resendApiKey.value(), {
            ...purchase,
            ownerId,
            propertyIds,
          }, { paid: false });
        } catch (mailErr) {
          logger.error("planPurchase notice email failed", mailErr);
        }

        res.status(200).json({
          ok: true,
          mode: "direct",
          purchaseId,
          ownerId,
          adminPath: ADMIN_LOGIN_PATH,
          message:
            "Your Vailo Admin account is ready. We’ll follow up by email to complete payment.",
        });
      } catch (err) {
        logger.error("planPurchase direct provision failed", err);
        await purchaseRef.set(
          {
            status: "provision_failed",
            error: String(err?.message || err),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        res.status(400).json({
          error: err instanceof Error ? err.message : "Could not create your account.",
        });
      }
    }
  );

  firebaseExports.stripePlanWebhook = onRequest(
    {
      region: "us-central1",
      maxInstances: 10,
      cors: false,
      secrets: [resendApiKey, stripeSecretKey, stripePlanWebhookSecret],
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
        const signature = req.get("stripe-signature");
        event = stripe.webhooks.constructEvent(req.rawBody, signature, whSecret);
      } catch (err) {
        logger.error("stripePlanWebhook signature failed", err);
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
      if (!checkoutSessionIsPaid(session)) {
        logger.info("stripePlanWebhook checkout not paid yet", {
          sessionId: session.id || null,
          paymentStatus: session.payment_status || null,
        });
        res.status(200).json({ received: true, unpaid: true });
        return;
      }

      // Agency listing-capacity top-ups (capacity − free) share this webhook endpoint.
      if (String(session.metadata?.kind || "") === "agency_listing_capacity") {
        try {
          const {
            fulfillAgencyListingCheckout,
          } = require("./agencyListingCheckout");
          const checkoutId =
            session.metadata?.checkoutId || session.client_reference_id || "";
          let checkoutDoc = {
            id: checkoutId,
            propertyId: session.metadata?.propertyId,
          };
          if (checkoutId) {
            const checkoutSnap = await firestore
              .collection("agencyListingCheckouts")
              .doc(checkoutId)
              .get();
            if (checkoutSnap.exists) {
              checkoutDoc = { id: checkoutSnap.id, ...checkoutSnap.data() };
              if (checkoutDoc.status === "paid") {
                res.status(200).json({ received: true, duplicate: true });
                return;
              }
            }
          }
          await fulfillAgencyListingCheckout(firestore, logger, session, checkoutDoc);
        } catch (err) {
          logger.error("stripePlanWebhook agency listing fulfill failed", err);
          res.status(500).json({ error: "Agency listing fulfillment failed" });
          return;
        }
        res.status(200).json({ received: true, kind: "agency_listing_capacity" });
        return;
      }

      const purchaseId =
        session.metadata?.purchaseId || session.client_reference_id || "";
      if (!purchaseId) {
        logger.error("stripePlanWebhook missing purchaseId");
        res.status(200).json({ received: true });
        return;
      }

      try {
        const result = await fulfillPaidPlanPurchase({
          firestore,
          auth,
          logger,
          purchaseId,
          session,
        });
        if (!result.ok && result.reason === "missing_purchase") {
          logger.error("stripePlanWebhook purchase missing", { purchaseId });
        }
      } catch (err) {
        logger.error("stripePlanWebhook provision failed", { purchaseId, err });
        await firestore.collection("planPurchases").doc(purchaseId).set(
          {
            status: "provision_failed",
            error: String(err?.message || err),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        res.status(500).json({ error: "Plan fulfillment failed" });
        return;
      }

      res.status(200).json({ received: true });
    }
  );

  firebaseExports.confirmPlanPurchase = onRequest(
    {
      region: "us-central1",
      maxInstances: 10,
      cors: false,
      secrets: [resendApiKey, stripeSecretKey],
    },
    async (req, res) => {
      setCors(req, res);
      if (req.method === "OPTIONS") {
        res.status(204).send("");
        return;
      }
      if (req.method !== "POST") {
        res.status(405).json({ error: "Method not allowed" });
        return;
      }
      const purchaseId = trim(req.body?.purchaseId || req.body?.id, 80);
      if (!purchaseId) {
        res.status(400).json({ error: "purchaseId is required." });
        return;
      }
      const stripeKey = stripeSecretKeyValue();
      if (!stripeKey) {
        res.status(503).json({ error: "Card payments are not configured yet." });
        return;
      }
      try {
        const purchaseRef = firestore.collection("planPurchases").doc(purchaseId);
        const snap = await purchaseRef.get();
        if (!snap.exists) {
          res.status(404).json({ error: "Purchase not found." });
          return;
        }
        const purchase = snap.data() || {};
        if (purchase.status === "provisioned") {
          res.status(200).json({ ok: true, status: "provisioned" });
          return;
        }
        const sessionId = String(purchase.stripeCheckoutSessionId || "").trim();
        if (!sessionId) {
          res.status(409).json({ error: "Checkout session is missing." });
          return;
        }
        const stripe = new Stripe(stripeKey);
        const session = await stripe.checkout.sessions.retrieve(sessionId);
        if (!checkoutSessionIsPaid(session)) {
          res.status(409).json({
            ok: false,
            status: purchase.status || "pending_payment",
            error: "Payment is not complete yet.",
          });
          return;
        }
        await fulfillPaidPlanPurchase({
          firestore,
          auth,
          logger,
          purchaseId,
          session,
        });
        res.status(200).json({ ok: true, status: "provisioned" });
      } catch (err) {
        logger.error("confirmPlanPurchase failed", { purchaseId, err });
        res.status(500).json({ error: "Could not activate this purchase yet. Please try again." });
      }
    }
  );

  firebaseExports.reconcilePlanPurchases = onSchedule(
    {
      schedule: "*/15 * * * *",
      timeZone: "Europe/Athens",
      region: "us-central1",
      timeoutSeconds: 180,
      secrets: [resendApiKey, stripeSecretKey],
    },
    async () => {
      const stripeKey = stripeSecretKeyValue();
      if (!stripeKey) {
        logger.warn("reconcilePlanPurchases skipped: Stripe not configured");
        return;
      }
      const stripe = new Stripe(stripeKey);
      const results = await reconcilePendingPlanPurchases({
        firestore,
        auth,
        logger,
        stripe,
      });
      logger.info("reconcilePlanPurchases complete", {
        checked: results.length,
        fulfilled: results.filter((r) => r.fulfilled).length,
      });
    }
  );
}

module.exports = {
  registerPlanPurchase,
  planAnnualTotal,
  planPricePerProperty,
  pickPlanId,
  parseCheckoutBody,
  resolveAccountForCheckout,
  verifyEmailPassword,
  checkoutSessionIsPaid,
  fulfillPaidPlanPurchase,
};
