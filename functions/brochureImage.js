const {onCall, HttpsError} = require("firebase-functions/v2/https");
const axios = require("axios");
const admin = require("firebase-admin");
const {resolveCallerOwnerProfile} = require("./platformAdmin");

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15000;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 40;
const MAX_ID_LENGTH = 128;

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

const rateLimitBuckets = new Map();

function isSafeDocumentId(value) {
  const id = String(value || "").trim();
  return Boolean(id) && id.length <= MAX_ID_LENGTH && !id.includes("/") &&
    !id.includes("..");
}

function firebaseConfigFromEnv() {
  try {
    const raw = process.env.FIREBASE_CONFIG;
    if (!raw) return {};
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function resolveRuntimeStorage() {
  let projectId = "";
  let storageBucket = "";
  try {
    if (admin.apps.length) {
      const options = admin.app().options || {};
      projectId = String(options.projectId || "").trim();
      storageBucket = String(options.storageBucket || "").trim();
    }
  } catch {
    // Tests may run without an initialized admin app.
  }

  const firebaseConfig = firebaseConfigFromEnv();
  if (!projectId) {
    projectId = String(
        process.env.GCLOUD_PROJECT ||
        process.env.GCP_PROJECT ||
        firebaseConfig.projectId ||
        "",
    ).trim();
  }
  if (!storageBucket) {
    storageBucket = String(
        process.env.FIREBASE_STORAGE_BUCKET ||
        firebaseConfig.storageBucket ||
        "",
    ).trim();
  }
  return {projectId, storageBucket};
}

function projectDefaultBuckets(projectId) {
  const id = String(projectId || "").trim();
  if (!id) return [];
  return [`${id}.appspot.com`, `${id}.firebasestorage.app`];
}

function knownProjectIds() {
  return ["vailoapp-497113", "vailo-staging"];
}

function bucketBelongsToProject(bucket, projectId) {
  const name = String(bucket || "").trim();
  if (!name || !projectId) return false;
  if (projectDefaultBuckets(projectId).includes(name)) return true;
  return knownProjectIds()
      .filter((id) => id !== projectId)
      .every((otherId) => !projectDefaultBuckets(otherId).includes(name));
}

function configuredStorageBuckets() {
  const {projectId, storageBucket} = resolveRuntimeStorage();
  const buckets = new Set();
  if (!projectId && !storageBucket) return buckets;

  if (storageBucket && (!projectId || bucketBelongsToProject(storageBucket, projectId))) {
    buckets.add(storageBucket);
  }

  if (projectId) {
    for (const bucket of projectDefaultBuckets(projectId)) buckets.add(bucket);
  }
  return buckets;
}

function canonicalProjectBucket(bucket, runtime = resolveRuntimeStorage()) {
  const name = String(bucket || "").trim();
  const defaults = projectDefaultBuckets(runtime.projectId);
  if (defaults.includes(name)) {
    return runtime.storageBucket && defaults.includes(runtime.storageBucket) ?
      runtime.storageBucket :
      defaults[1];
  }
  return name;
}

function brochureAssetKey(bucket, objectPath, runtime = resolveRuntimeStorage()) {
  return `${canonicalProjectBucket(bucket, runtime)}/${objectPath}`;
}

function decodeStoragePath(encodedPath) {
  const raw = String(encodedPath || "").replace(/^\/+/, "");
  if (!raw) return null;
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (!decoded || decoded.includes("..") || decoded.includes("\\")) return null;
  if (decoded.startsWith("guestIdDocuments/") || decoded === "guestIdDocuments") {
    return null;
  }
  return decoded;
}

function parseProjectStorageObject(rawUrl, allowedBuckets = configuredStorageBuckets()) {
  let url;
  try {
    url = new URL(String(rawUrl || "").trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;

  const host = url.hostname.toLowerCase();
  let bucket = "";
  let objectPath = "";

  if (host === "firebasestorage.googleapis.com") {
    const match = url.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/);
    if (!match) return null;
    bucket = decodeURIComponent(match[1]);
    objectPath = decodeStoragePath(match[2]);
  } else if (host === "storage.googleapis.com") {
    const parts = url.pathname.replace(/^\/+/, "").split("/");
    if (parts.length < 2) return null;
    bucket = decodeURIComponent(parts.shift());
    objectPath = decodeStoragePath(parts.join("/"));
  } else if (host.endsWith(".storage.googleapis.com")) {
    bucket = host.slice(0, -".storage.googleapis.com".length);
    objectPath = decodeStoragePath(url.pathname);
  } else {
    return null;
  }

  if (!bucket || !objectPath) return null;
  if (!allowedBuckets.has(bucket)) return null;
  return {bucket, objectPath, href: url.href};
}

function isAllowedBrochureImageUrl(rawUrl) {
  return Boolean(parseProjectStorageObject(rawUrl));
}

function collectStorageKeysFromValue(value, keys, allowedBuckets, runtime) {
  if (typeof value === "string") {
    const parsed = parseProjectStorageObject(value, allowedBuckets);
    if (parsed) keys.add(brochureAssetKey(parsed.bucket, parsed.objectPath, runtime));
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectStorageKeysFromValue(item, keys, allowedBuckets, runtime);
    }
    return;
  }
  if (value && typeof value === "object") {
    for (const nested of Object.values(value)) {
      collectStorageKeysFromValue(nested, keys, allowedBuckets, runtime);
    }
  }
}

function sanitizePlacePhotoId(googlePlaceId) {
  return String(googlePlaceId || "")
      .trim()
      .replace(/^places\//, "")
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .slice(0, 80);
}

function listingMarketingPathPrefixes(propertyId, typeId) {
  return [
    `propertyTypes/${propertyId}/`,
    `properties/${propertyId}/types/${typeId}/`,
    `properties/${propertyId}/propertyTypes/${typeId}/`,
  ];
}

function isListingMarketingObjectPath(objectPath, propertyId, typeId, googlePlaceIds) {
  const path = String(objectPath || "");
  if (listingMarketingPathPrefixes(propertyId, typeId).some((prefix) =>
    path.startsWith(prefix),
  )) {
    return true;
  }
  for (const placeId of googlePlaceIds) {
    const safe = sanitizePlacePhotoId(placeId);
    if (safe && path === `placePhotos/byGoogleId/${safe}.jpg`) return true;
  }
  return false;
}

function assertListingMarketingAsset(
    parsed,
    allowedKeys,
    propertyId,
    typeId,
    googlePlaceIds,
    allowedBuckets = configuredStorageBuckets(),
    runtime = resolveRuntimeStorage(),
) {
  if (!parsed || !allowedBuckets.has(parsed.bucket)) {
    throw new HttpsError(
        "permission-denied",
        "That image is not a marketing asset for this listing.",
    );
  }
  const key = brochureAssetKey(parsed.bucket, parsed.objectPath, runtime);
  if (allowedKeys.has(key)) return;
  if (isListingMarketingObjectPath(parsed.objectPath, propertyId, typeId, googlePlaceIds)) {
    return;
  }
  throw new HttpsError(
      "permission-denied",
      "That image is not a marketing asset for this listing.",
  );
}

function sniffImageContentType(buffer) {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return "image/png";
  }
  if (
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38
  ) {
    return "image/gif";
  }
  if (
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

function consumeBrochureImageRateLimit(uid, now = Date.now()) {
  const key = String(uid || "");
  if (!key) {
    throw new HttpsError("unauthenticated", "Sign in to generate a listing brochure.");
  }
  const current = rateLimitBuckets.get(key);
  if (!current || now - current.startedAt >= RATE_LIMIT_WINDOW_MS) {
    rateLimitBuckets.set(key, {startedAt: now, count: 1});
    return;
  }
  if (current.count >= RATE_LIMIT_MAX_REQUESTS) {
    throw new HttpsError(
        "resource-exhausted",
        "Too many brochure image requests. Try again in a minute.",
    );
  }
  current.count += 1;
}

function resetBrochureImageRateLimit() {
  rateLimitBuckets.clear();
}

async function requireBrochureListingAccess(request, firestore, propertyId, typeId) {
  if (!request.auth?.uid) {
    throw new HttpsError(
        "unauthenticated",
        "Sign in to the Vailo admin app to generate a listing brochure.",
    );
  }

  const caller = await resolveCallerOwnerProfile(request, firestore);
  if (!caller) {
    throw new HttpsError("permission-denied", "Admin account required.");
  }
  if (caller.id) {
    const ownerSnap = await firestore.collection("owners").doc(caller.id).get();
    const ownerStatus = String(ownerSnap.data()?.status || "").toLowerCase();
    if (ownerStatus === "deactive") {
      throw new HttpsError("permission-denied", "This account is deactivated.");
    }
  }
  if (caller.role === "excursion_provider") {
    throw new HttpsError(
        "permission-denied",
        "Excursion providers cannot generate listing brochures.",
    );
  }

  const propertySnap = await firestore.collection("properties").doc(propertyId).get();
  if (!propertySnap.exists) {
    throw new HttpsError("not-found", "Property not found.");
  }
  const typeSnap = await firestore
      .collection("properties")
      .doc(propertyId)
      .collection("propertyTypes")
      .doc(typeId)
      .get();
  if (!typeSnap.exists) {
    throw new HttpsError("not-found", "Listing not found.");
  }

  const property = propertySnap.data() || {};
  const listing = typeSnap.data() || {};

  if (caller.role === "admin") {
    return {caller, property, listing};
  }
  if (
    (caller.role === "agent" || caller.role === "owner") &&
    property.ownerId === caller.id
  ) {
    return {caller, property, listing};
  }
  if (caller.role === "owner" && listing.ownerId === caller.id) {
    return {caller, property, listing};
  }

  throw new HttpsError(
      "permission-denied",
      "You do not have access to this listing.",
  );
}

async function collectListingMarketingAssets(firestore, propertyId, typeId, property, listing) {
  const runtime = resolveRuntimeStorage();
  const allowedBuckets = configuredStorageBuckets();
  const allowedKeys = new Set();
  const googlePlaceIds = new Set();

  collectStorageKeysFromValue(property, allowedKeys, allowedBuckets, runtime);
  collectStorageKeysFromValue(listing, allowedKeys, allowedBuckets, runtime);
  if (property?.googlePlaceId) googlePlaceIds.add(property.googlePlaceId);
  if (listing?.googlePlaceId) googlePlaceIds.add(listing.googlePlaceId);

  const typeRef = firestore
      .collection("properties")
      .doc(propertyId)
      .collection("propertyTypes")
      .doc(typeId);

  const [gemsSnap, featuresSnap] = await Promise.all([
    typeRef.collection("localGems").get(),
    typeRef.collection("features").get(),
  ]);

  for (const doc of gemsSnap.docs || []) {
    const data = doc.data() || {};
    collectStorageKeysFromValue(data, allowedKeys, allowedBuckets, runtime);
    if (data.googlePlaceId) googlePlaceIds.add(data.googlePlaceId);
  }
  for (const doc of featuresSnap.docs || []) {
    collectStorageKeysFromValue(doc.data() || {}, allowedKeys, allowedBuckets, runtime);
  }

  return {allowedKeys, googlePlaceIds, allowedBuckets, runtime};
}

function redirectWasFollowed(response, requestedUrl) {
  const finalUrl = String(
      response?.request?.res?.responseUrl ||
      response?.request?.responseURL ||
      "",
  ).trim();
  if (!finalUrl) return false;
  try {
    return new URL(finalUrl).href !== new URL(requestedUrl).href;
  } catch {
    return true;
  }
}

async function fetchBrochureImageBytes(url) {
  let response;
  try {
    response = await axios.get(url, {
      responseType: "arraybuffer",
      timeout: FETCH_TIMEOUT_MS,
      maxContentLength: MAX_IMAGE_BYTES,
      maxBodyLength: MAX_IMAGE_BYTES,
      maxRedirects: 0,
      validateStatus: (status) => status >= 200 && status < 300,
    });
  } catch (error) {
    const status = error?.response?.status;
    if (status >= 300 && status < 400) {
      throw new HttpsError(
          "invalid-argument",
          "Brochure images cannot follow redirects.",
      );
    }
    throw new HttpsError(
        "unavailable",
        "Could not load a listing photo for the brochure.",
    );
  }

  if (redirectWasFollowed(response, url)) {
    throw new HttpsError(
        "invalid-argument",
        "Brochure images cannot follow redirects.",
    );
  }

  const buffer = Buffer.from(response.data || []);
  if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) {
    throw new HttpsError(
        "failed-precondition",
        "Brochure image is empty or too large.",
    );
  }

  const sniffed = sniffImageContentType(buffer);
  if (!sniffed || !ALLOWED_IMAGE_TYPES.has(sniffed)) {
    throw new HttpsError("failed-precondition", "Brochure asset is not an image.");
  }

  const headerType = String(response.headers?.["content-type"] || "")
      .split(";")[0]
      .trim()
      .toLowerCase();
  if (
    headerType &&
    headerType !== "application/octet-stream" &&
    !headerType.startsWith("image/")
  ) {
    throw new HttpsError("failed-precondition", "Brochure asset is not an image.");
  }

  return {contentType: sniffed, dataBase64: buffer.toString("base64")};
}

function registerBrochureImage({firebaseExports, firestore}) {
  if (!firebaseExports) {
    throw new Error("registerBrochureImage requires firebaseExports");
  }
  if (!firestore) {
    throw new Error("registerBrochureImage requires firestore");
  }

  firebaseExports.fetchBrochureListingImage = onCall(async (request) => {
    if (!request.auth) {
      throw new HttpsError(
          "unauthenticated",
          "Sign in to the Vailo admin app to generate a listing brochure.",
      );
    }

    const propertyId = String(request.data?.propertyId || "").trim();
    const typeId = String(request.data?.typeId || request.data?.listingId || "").trim();
    const url = String(request.data?.url || "").trim();
    if (!isSafeDocumentId(propertyId) || !isSafeDocumentId(typeId)) {
      throw new HttpsError("invalid-argument", "Missing property or listing.");
    }

    consumeBrochureImageRateLimit(request.auth.uid);

    const access = await requireBrochureListingAccess(
        request,
        firestore,
        propertyId,
        typeId,
    );
    const assets = await collectListingMarketingAssets(
        firestore,
        propertyId,
        typeId,
        access.property,
        access.listing,
    );

    const parsed = parseProjectStorageObject(url, assets.allowedBuckets);
    if (!parsed) {
      throw new HttpsError("invalid-argument", "Unsupported brochure image URL.");
    }
    assertListingMarketingAsset(
        parsed,
        assets.allowedKeys,
        propertyId,
        typeId,
        assets.googlePlaceIds,
        assets.allowedBuckets,
        assets.runtime,
    );

    return fetchBrochureImageBytes(parsed.href);
  });
}

module.exports = {
  registerBrochureImage,
  isAllowedBrochureImageUrl,
  parseProjectStorageObject,
  configuredStorageBuckets,
  resolveRuntimeStorage,
  brochureAssetKey,
  requireBrochureListingAccess,
  collectListingMarketingAssets,
  assertListingMarketingAsset,
  sniffImageContentType,
  consumeBrochureImageRateLimit,
  resetBrochureImageRateLimit,
  fetchBrochureImageBytes,
  listingMarketingPathPrefixes,
  MAX_IMAGE_BYTES,
  RATE_LIMIT_MAX_REQUESTS,
};
