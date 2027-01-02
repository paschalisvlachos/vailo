const crypto = require("crypto");
const {onCall, HttpsError} = require("firebase-functions/v2/https");
const {defineSecret} = require("firebase-functions/params");
const {getGuestPortalPublicOrigin} = require("./guestInviteEmail");
const {deliverPasswordResetEmail} = require("./passwordResetEmail");

const resendApiKey = defineSecret("RESEND_API_KEY");
const RATE_WINDOW_MS = 60 * 60 * 1000;
const RATE_MAX = 5;
const GENERIC_OK = {
  ok: true,
  message: "If an account exists for that email, we sent a reset link.",
};

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function hashKey(value) {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex");
}

function resolveResetOrigin(requested) {
  const fallback = getGuestPortalPublicOrigin();
  const raw = String(requested || "").trim().replace(/\/$/, "");
  if (!raw) return fallback;
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    const local = host === "localhost" || host === "127.0.0.1";
    if (local && (url.protocol === "http:" || url.protocol === "https:")) {
      return url.origin;
    }
    const allowedHttps = new Set([
      "vailo.app",
      "www.vailo.app",
      "vailo-staging.web.app",
      "vailo-staging.firebaseapp.com",
      "vailoapp-497113.web.app",
      "vailoapp-497113.firebaseapp.com",
    ]);
    if (url.protocol === "https:" && allowedHttps.has(host)) {
      return url.origin;
    }
  } catch {
    return fallback;
  }
  return fallback;
}

function extractOobCode(firebaseLink) {
  try {
    const parsed = new URL(String(firebaseLink || ""));
    return String(parsed.searchParams.get("oobCode") || "").trim();
  } catch {
    return "";
  }
}

function buildAppResetUrl(origin, oobCode) {
  const url = new URL("/admin/reset-password", `${String(origin || "").replace(/\/$/, "")}/`);
  url.searchParams.set("mode", "resetPassword");
  url.searchParams.set("oobCode", oobCode);
  return url.toString();
}

async function assertPasswordResetRateLimit(firestore, email, ip, nowMs) {
  const now = Number(nowMs) || Date.now();
  const keys = [
    `email_${hashKey(email)}`,
    `ip_${hashKey(ip || "unknown")}`,
  ];

  for (const key of keys) {
    const ref = firestore.collection("passwordResetRateLimits").doc(key);
    const snap = await ref.get();
    const data = snap.exists ? snap.data() || {} : {};
    const windowStart = Number(data.windowStartMs) || 0;
    const count = Number(data.count) || 0;
    const inWindow = windowStart && now - windowStart < RATE_WINDOW_MS;
    if (inWindow && count >= RATE_MAX) {
      throw new HttpsError(
        "resource-exhausted",
        "Too many reset requests. Wait a few minutes and try again."
      );
    }
    await ref.set({
      windowStartMs: inWindow ? windowStart : now,
      count: inWindow ? count + 1 : 1,
      updatedAtMs: now,
    });
  }
}

async function requestPasswordResetHandler(request, deps) {
  const auth = deps.auth;
  const firestore = deps.firestore;
  const logger = deps.logger;
  const apiKey = deps.resendApiKey;
  const nowMs = deps.nowMs || Date.now();

  const email = normalizeEmail(request.data?.email);
  if (!isValidEmail(email)) {
    throw new HttpsError("invalid-argument", "Enter a valid email address.");
  }

  const ip = String(
    request.rawRequest?.ip ||
      request.rawRequest?.headers?.["x-forwarded-for"] ||
      ""
  ).split(",")[0].trim();

  try {
    await assertPasswordResetRateLimit(firestore, email, ip, nowMs);
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    logger.warn("password reset rate limit failed", error?.message || error);
  }

  let user = null;
  try {
    user = await auth.getUserByEmail(email);
  } catch (error) {
    if (error?.code !== "auth/user-not-found") {
      logger.error("password reset user lookup failed", error?.message || error);
    }
    return GENERIC_OK;
  }

  if (!user || user.disabled) {
    return GENERIC_OK;
  }

  try {
    const origin = resolveResetOrigin(request.data?.origin);
    const firebaseLink = await auth.generatePasswordResetLink(email, {
      url: `${origin}/admin`,
      handleCodeInApp: false,
    });
    const oobCode = extractOobCode(firebaseLink);
    if (!oobCode) {
      throw new Error("Reset link did not include an action code.");
    }
    const resetUrl = buildAppResetUrl(origin, oobCode);
    await deliverPasswordResetEmail(apiKey, email, {resetUrl});
  } catch (error) {
    logger.error("password reset email failed", error?.message || error);
  }

  return GENERIC_OK;
}

function registerPasswordReset({firestore, auth, logger, firebaseExports}) {
  firebaseExports.requestPasswordReset = onCall(
    {
      enforceAppCheck: false,
      secrets: [resendApiKey],
    },
    async (request) =>
      requestPasswordResetHandler(request, {
        auth,
        firestore,
        logger,
        resendApiKey: resendApiKey.value(),
      })
  );
}

module.exports = {
  GENERIC_OK,
  normalizeEmail,
  isValidEmail,
  resolveResetOrigin,
  extractOobCode,
  buildAppResetUrl,
  requestPasswordResetHandler,
  registerPasswordReset,
};
