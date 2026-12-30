const {HttpsError} = require("firebase-functions/v2/https");
const axios = require("axios");
const {
  isAllowedBrochureImageUrl,
  parseProjectStorageObject,
  configuredStorageBuckets,
  resolveRuntimeStorage,
  requireBrochureListingAccess,
  collectListingMarketingAssets,
  assertListingMarketingAsset,
  sniffImageContentType,
  consumeBrochureImageRateLimit,
  resetBrochureImageRateLimit,
  fetchBrochureImageBytes,
  RATE_LIMIT_MAX_REQUESTS,
} = require("../brochureImage");

const PROJECT_BUCKET = "vailoapp-497113.firebasestorage.app";
const PROJECT_BUCKET_ALIAS = "vailoapp-497113.appspot.com";
const STAGING_BUCKET = "vailo-staging.firebasestorage.app";
const STAGING_BUCKET_ALIAS = "vailo-staging.appspot.com";

const ORIGINAL_ENV = {
  GCLOUD_PROJECT: process.env.GCLOUD_PROJECT,
  GCP_PROJECT: process.env.GCP_PROJECT,
  FIREBASE_CONFIG: process.env.FIREBASE_CONFIG,
  FIREBASE_STORAGE_BUCKET: process.env.FIREBASE_STORAGE_BUCKET,
};

function setRuntimeProject(projectId, storageBucket) {
  process.env.GCLOUD_PROJECT = projectId;
  process.env.GCP_PROJECT = projectId;
  process.env.FIREBASE_CONFIG = JSON.stringify({projectId, storageBucket});
  process.env.FIREBASE_STORAGE_BUCKET = storageBucket;
}

function restoreRuntimeEnv() {
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    if (value == null) delete process.env[key];
    else process.env[key] = value;
  }
}

function storageUrl(objectPath, bucket = PROJECT_BUCKET) {
  return `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(objectPath)}?alt=media&token=test`;
}

function jpegBytes() {
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
}

function createFirestore(seed) {
  const docs = seed.docs || {};
  const collections = seed.collections || {};

  function docRef(path) {
    return {
      async get() {
        const data = docs[path];
        return {
          exists: data != null,
          data: () => data || undefined,
          id: path.split("/").pop(),
        };
      },
      collection(name) {
        return collectionRef(`${path}/${name}`);
      },
    };
  }

  function collectionRef(path) {
    return {
      doc(id) {
        return docRef(`${path}/${id}`);
      },
      where(field, _op, value) {
        return {
          limit() {
            return {
              async get() {
                const matches = Object.entries(docs)
                    .filter(([docPath, data]) => {
                      const parts = docPath.split("/");
                      return parts.length === 2 &&
                        parts[0] === path &&
                        data &&
                        data[field] === value;
                    })
                    .map(([docPath, data]) => ({
                      id: docPath.split("/")[1],
                      data: () => data,
                    }));
                return {empty: matches.length === 0, docs: matches.slice(0, 1)};
              },
            };
          },
        };
      },
      async get() {
        const rows = collections[path] || [];
        return {
          docs: rows.map((row) => ({
            id: row.id,
            data: () => row.data,
          })),
        };
      },
    };
  }

  return {
    collection(name) {
      return collectionRef(name);
    },
  };
}

function requestFor(email, uid = "uid-1") {
  return {auth: {uid, token: {email}}};
}

beforeEach(() => {
  setRuntimeProject("vailoapp-497113", PROJECT_BUCKET);
});

afterEach(() => {
  restoreRuntimeEnv();
});

describe("parseProjectStorageObject", () => {
  it("allows project-bucket Firebase Storage https URLs", () => {
    const parsed = parseProjectStorageObject(
        storageUrl("propertyTypes/propA/hero.jpg"),
    );
    expect(parsed).toMatchObject({
      bucket: PROJECT_BUCKET,
      objectPath: "propertyTypes/propA/hero.jpg",
    });
    expect(isAllowedBrochureImageUrl(storageUrl("propertyTypes/propA/hero.jpg"))).toBe(true);
  });

  it("rejects non-storage hosts, http, foreign buckets, and guest ID documents", () => {
    expect(isAllowedBrochureImageUrl("https://example.com/photo.jpg")).toBe(false);
    expect(isAllowedBrochureImageUrl("http://firebasestorage.googleapis.com/photo.jpg")).toBe(false);
    expect(
        parseProjectStorageObject(
            "https://firebasestorage.googleapis.com/v0/b/other-bucket/o/photo.jpg?alt=media",
        ),
    ).toBeNull();
    expect(parseProjectStorageObject(storageUrl("guestIdDocuments/passport.jpg"))).toBeNull();
    expect(parseProjectStorageObject("https://127.0.0.1/photo.jpg")).toBeNull();
    expect(parseProjectStorageObject("https://169.254.169.254/latest/meta-data")).toBeNull();
  });
});

describe("runtime project buckets", () => {
  it("allows only the current project's default bucket aliases", () => {
    const runtime = resolveRuntimeStorage();
    const buckets = configuredStorageBuckets();
    expect(runtime.projectId).toBe("vailoapp-497113");
    expect(buckets.has(PROJECT_BUCKET)).toBe(true);
    expect(buckets.has(PROJECT_BUCKET_ALIAS)).toBe(true);
    expect(buckets.has(STAGING_BUCKET)).toBe(false);
    expect(buckets.has(STAGING_BUCKET_ALIAS)).toBe(false);
  });

  it("rejects the other environment's buckets even when the object path matches", () => {
    expect(parseProjectStorageObject(storageUrl("propertyTypes/propA/hero.jpg", STAGING_BUCKET)))
        .toBeNull();
    expect(parseProjectStorageObject(storageUrl("propertyTypes/propA/hero.jpg", STAGING_BUCKET_ALIAS)))
        .toBeNull();
    expect(isAllowedBrochureImageUrl(storageUrl("propertyTypes/propA/hero.jpg", STAGING_BUCKET)))
        .toBe(false);

    setRuntimeProject("vailo-staging", STAGING_BUCKET);
    const stagingBuckets = configuredStorageBuckets();
    expect(stagingBuckets.has(STAGING_BUCKET)).toBe(true);
    expect(stagingBuckets.has(STAGING_BUCKET_ALIAS)).toBe(true);
    expect(stagingBuckets.has(PROJECT_BUCKET)).toBe(false);
    expect(stagingBuckets.has(PROJECT_BUCKET_ALIAS)).toBe(false);
    expect(parseProjectStorageObject(storageUrl("propertyTypes/propA/hero.jpg", PROJECT_BUCKET)))
        .toBeNull();
    expect(parseProjectStorageObject(storageUrl("propertyTypes/propA/hero.jpg", STAGING_BUCKET)))
        .toMatchObject({
          bucket: STAGING_BUCKET,
          objectPath: "propertyTypes/propA/hero.jpg",
        });
  });
});

describe("requireBrochureListingAccess", () => {
  const firestore = createFirestore({
    docs: {
      "owners/admin1": {email: "admin@vailo.app", role: "admin", status: "active"},
      "owners/agentA": {email: "agent-a@vailo.app", role: "agent", status: "active"},
      "owners/agentB": {email: "agent-b@vailo.app", role: "agent", status: "active"},
      "owners/ownerA": {email: "owner-a@vailo.app", role: "owner", status: "active"},
      "owners/provider1": {email: "tours@vailo.app", role: "excursion_provider", status: "active"},
      "owners/disabled": {email: "disabled@vailo.app", role: "agent", status: "deactive"},
      "properties/propA": {ownerId: "agentA", photoUrl: storageUrl("propertyTypes/propA/hero.jpg")},
      "properties/propA/propertyTypes/listA": {
        ownerId: "ownerA",
        photoUrl: storageUrl("propertyTypes/propA/hero.jpg"),
      },
      "properties/propB": {ownerId: "agentB"},
      "properties/propB/propertyTypes/listB": {ownerId: "agentB"},
    },
  });

  it("allows the owning agent and the listing owner", async () => {
    await expect(
        requireBrochureListingAccess(requestFor("agent-a@vailo.app"), firestore, "propA", "listA"),
    ).resolves.toMatchObject({caller: {id: "agentA"}});
    await expect(
        requireBrochureListingAccess(requestFor("owner-a@vailo.app"), firestore, "propA", "listA"),
    ).resolves.toMatchObject({caller: {id: "ownerA"}});
    await expect(
        requireBrochureListingAccess(requestFor("admin@vailo.app"), firestore, "propB", "listB"),
    ).resolves.toMatchObject({caller: {role: "admin"}});
  });

  it("rejects unrelated tenants, unauthorized roles, and deactivated accounts", async () => {
    await expect(
        requireBrochureListingAccess(requestFor("agent-b@vailo.app"), firestore, "propA", "listA"),
    ).rejects.toMatchObject({code: "permission-denied"});
    await expect(
        requireBrochureListingAccess(requestFor("tours@vailo.app"), firestore, "propA", "listA"),
    ).rejects.toMatchObject({code: "permission-denied"});
    await expect(
        requireBrochureListingAccess(requestFor("disabled@vailo.app"), firestore, "propA", "listA"),
    ).rejects.toMatchObject({code: "permission-denied"});
    await expect(
        requireBrochureListingAccess({auth: null}, firestore, "propA", "listA"),
    ).rejects.toBeInstanceOf(HttpsError);
  });
});

describe("listing marketing assets", () => {
  it("accepts listing photos and rejects another listing's stored object", async () => {
    const firestore = createFirestore({
      docs: {
        "properties/propA": {photoUrl: storageUrl("propertyTypes/propA/hero.jpg")},
        "properties/propA/propertyTypes/listA": {
          photoUrl: storageUrl("propertyTypes/propA/hero.jpg"),
          googlePlaceId: "ChIJListingPlace",
        },
      },
      collections: {
        "properties/propA/propertyTypes/listA/localGems": [
          {id: "gem1", data: {photoUrl: storageUrl("properties/propA/types/listA/gems/1.jpg")}},
        ],
        "properties/propA/propertyTypes/listA/features": [
          {id: "feat1", data: {photoUrl: storageUrl("areas/greece/naxos/features/pool.jpg")}},
        ],
      },
    });

    const assets = await collectListingMarketingAssets(
        firestore,
        "propA",
        "listA",
        {photoUrl: storageUrl("propertyTypes/propA/hero.jpg")},
        {
          photoUrl: storageUrl("propertyTypes/propA/hero.jpg"),
          googlePlaceId: "ChIJListingPlace",
        },
    );

    expect(() =>
      assertListingMarketingAsset(
          parseProjectStorageObject(storageUrl("propertyTypes/propA/hero.jpg")),
          assets.allowedKeys,
          "propA",
          "listA",
          assets.googlePlaceIds,
      ),
    ).not.toThrow();
    expect(() =>
      assertListingMarketingAsset(
          parseProjectStorageObject(storageUrl("areas/greece/naxos/features/pool.jpg")),
          assets.allowedKeys,
          "propA",
          "listA",
          assets.googlePlaceIds,
      ),
    ).not.toThrow();
    expect(() =>
      assertListingMarketingAsset(
          parseProjectStorageObject(storageUrl("placePhotos/byGoogleId/ChIJListingPlace.jpg")),
          assets.allowedKeys,
          "propA",
          "listA",
          assets.googlePlaceIds,
      ),
    ).not.toThrow();
    expect(() =>
      assertListingMarketingAsset(
          parseProjectStorageObject(storageUrl("propertyTypes/propB/secret.jpg")),
          assets.allowedKeys,
          "propA",
          "listA",
          assets.googlePlaceIds,
      ),
    ).toThrow(/marketing asset/);
    expect(() =>
      assertListingMarketingAsset(
          parseProjectStorageObject(storageUrl("propertyTypes/propA/hero.jpg", PROJECT_BUCKET_ALIAS)),
          assets.allowedKeys,
          "propA",
          "listA",
          assets.googlePlaceIds,
      ),
    ).not.toThrow();
  });

  it("does not authorize the same object path from the other environment bucket", async () => {
    const firestore = createFirestore({
      docs: {
        "properties/propA": {photoUrl: storageUrl("propertyTypes/propA/hero.jpg")},
        "properties/propA/propertyTypes/listA": {
          photoUrl: storageUrl("propertyTypes/propA/hero.jpg"),
        },
      },
      collections: {
        "properties/propA/propertyTypes/listA/localGems": [],
        "properties/propA/propertyTypes/listA/features": [],
      },
    });
    const assets = await collectListingMarketingAssets(
        firestore,
        "propA",
        "listA",
        {photoUrl: storageUrl("propertyTypes/propA/hero.jpg")},
        {photoUrl: storageUrl("propertyTypes/propA/hero.jpg")},
    );

    const stagingParsed = parseProjectStorageObject(
        storageUrl("propertyTypes/propA/hero.jpg", STAGING_BUCKET),
        new Set([STAGING_BUCKET, STAGING_BUCKET_ALIAS]),
    );
    expect(stagingParsed).toMatchObject({
      bucket: STAGING_BUCKET,
      objectPath: "propertyTypes/propA/hero.jpg",
    });
    expect(() =>
      assertListingMarketingAsset(
          stagingParsed,
          assets.allowedKeys,
          "propA",
          "listA",
          assets.googlePlaceIds,
          assets.allowedBuckets,
          assets.runtime,
      ),
    ).toThrow(/marketing asset/);
  });
});

describe("image type and abuse limits", () => {
  afterEach(() => {
    resetBrochureImageRateLimit();
  });

  it("sniffs jpeg/png and rejects non-images", () => {
    expect(sniffImageContentType(jpegBytes())).toBe("image/jpeg");
    expect(sniffImageContentType(Buffer.from("<svg></svg>"))).toBeNull();
    expect(sniffImageContentType(Buffer.from("%PDF-1.4"))).toBeNull();
  });

  it("rate-limits brochure image fetches per signed-in user", () => {
    for (let i = 0; i < RATE_LIMIT_MAX_REQUESTS; i++) {
      consumeBrochureImageRateLimit("uid-rate");
    }
    expect(() => consumeBrochureImageRateLimit("uid-rate")).toThrow(/Too many brochure image/);
  });
});

describe("fetchBrochureImageBytes", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns a sniffed jpeg for a direct storage response", async () => {
    vi.spyOn(axios, "get").mockResolvedValue({
      data: jpegBytes(),
      headers: {"content-type": "image/jpeg"},
      request: {res: {responseUrl: storageUrl("propertyTypes/propA/hero.jpg")}},
    });
    const result = await fetchBrochureImageBytes(storageUrl("propertyTypes/propA/hero.jpg"));
    expect(result.contentType).toBe("image/jpeg");
    expect(result.dataBase64).toBeTruthy();
    expect(axios.get).toHaveBeenCalledWith(
        storageUrl("propertyTypes/propA/hero.jpg"),
        expect.objectContaining({maxRedirects: 0}),
    );
  });

  it("rejects redirects and non-image payloads", async () => {
    const redirectError = new Error("redirect");
    redirectError.response = {status: 302, headers: {location: "https://evil.example/x"}};
    vi.spyOn(axios, "get").mockRejectedValue(redirectError);
    await expect(
        fetchBrochureImageBytes(storageUrl("propertyTypes/propA/hero.jpg")),
    ).rejects.toMatchObject({code: "invalid-argument"});

    vi.restoreAllMocks();
    vi.spyOn(axios, "get").mockResolvedValue({
      data: Buffer.from("%PDF-1.4 not-an-image"),
      headers: {"content-type": "application/pdf"},
      request: {},
    });
    await expect(
        fetchBrochureImageBytes(storageUrl("propertyTypes/propA/hero.jpg")),
    ).rejects.toMatchObject({code: "failed-precondition"});
  });
});

