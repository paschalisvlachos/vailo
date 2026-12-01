/** Pure helpers for self-serve plan slots + yearly membership. */

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const UNLIMITED = -1;

function parseMaxListings(value) {
  if (value === UNLIMITED || value === "-1") return UNLIMITED;
  if (typeof value === "string") {
    const trimmed = value.trim().toLowerCase();
    if (trimmed === "unlimited" || trimmed === "-1") return UNLIMITED;
    if (trimmed === "") return null;
    const n = Number(trimmed);
    if (Number.isFinite(n) && n >= 0) return Math.floor(n);
    return null;
  }
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return Math.floor(value);
  }
  return null;
}

/** Add `years` to an ISO date (or Date). */
function addYearsIso(from, years = 1) {
  const base = from instanceof Date ? new Date(from.getTime()) : new Date(from);
  if (Number.isNaN(base.getTime())) {
    const fallback = new Date();
    fallback.setUTCFullYear(fallback.getUTCFullYear() + years);
    return fallback.toISOString();
  }
  base.setUTCFullYear(base.getUTCFullYear() + years);
  return base.toISOString();
}

/**
 * New expiry = max(currentExpiry, now) + 1 year.
 * Unused membership time is kept when topping up.
 */
function computePlanExpiresAt(currentExpiresAt, now = new Date()) {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  let startMs = nowMs;
  if (currentExpiresAt) {
    const currentMs = new Date(currentExpiresAt).getTime();
    if (Number.isFinite(currentMs) && currentMs > startMs) startMs = currentMs;
  }
  return addYearsIso(new Date(startMs), 1);
}

/** Merge purchased slots onto existing maxListings. Unlimited stays unlimited. */
function mergeMaxListings(currentMax, purchasedCount) {
  const add = Math.max(0, Math.floor(Number(purchasedCount) || 0));
  const current = parseMaxListings(currentMax);
  if (current === UNLIMITED) return UNLIMITED;
  if (current == null) return add;
  return current + add;
}

function isPlanMembershipActive(planExpiresAt, now = new Date()) {
  if (!planExpiresAt) return true; // CRM-set capacity without self-serve expiry
  const exp = new Date(planExpiresAt).getTime();
  if (!Number.isFinite(exp)) return true;
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  return exp > nowMs;
}

function daysUntilPlanExpiry(planExpiresAt, now = new Date()) {
  if (!planExpiresAt) return null;
  const exp = new Date(planExpiresAt).getTime();
  if (!Number.isFinite(exp)) return null;
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  return Math.ceil((exp - nowMs) / MS_PER_DAY);
}

module.exports = {
  UNLIMITED,
  parseMaxListings,
  addYearsIso,
  computePlanExpiresAt,
  mergeMaxListings,
  isPlanMembershipActive,
  daysUntilPlanExpiry,
};
