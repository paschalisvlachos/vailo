const {
  computePlanExpiresAt,
  daysUntilPlanExpiry,
  isPlanMembershipActive,
  mergeMaxListings,
  parseMaxListings,
} = require("../planMembership");

describe("parseMaxListings", () => {
  it("parses limited, unlimited, and unset", () => {
    expect(parseMaxListings(3)).toBe(3);
    expect(parseMaxListings("10")).toBe(10);
    expect(parseMaxListings(-1)).toBe(-1);
    expect(parseMaxListings("unlimited")).toBe(-1);
    expect(parseMaxListings(undefined)).toBeNull();
  });
});

describe("mergeMaxListings", () => {
  it("adds purchased slots", () => {
    expect(mergeMaxListings(2, 3)).toBe(5);
    expect(mergeMaxListings(null, 4)).toBe(4);
    expect(mergeMaxListings(-1, 10)).toBe(-1);
  });
});

describe("computePlanExpiresAt", () => {
  it("extends from now when no current expiry", () => {
    const now = new Date("2026-06-15T12:00:00.000Z");
    expect(computePlanExpiresAt(null, now)).toBe("2027-06-15T12:00:00.000Z");
  });

  it("extends from current expiry when still in the future", () => {
    const now = new Date("2026-06-15T12:00:00.000Z");
    const current = "2026-12-01T00:00:00.000Z";
    expect(computePlanExpiresAt(current, now)).toBe("2027-12-01T00:00:00.000Z");
  });

  it("extends from now when current expiry is past", () => {
    const now = new Date("2026-06-15T12:00:00.000Z");
    const current = "2025-01-01T00:00:00.000Z";
    expect(computePlanExpiresAt(current, now)).toBe("2027-06-15T12:00:00.000Z");
  });
});

describe("isPlanMembershipActive", () => {
  it("treats missing expiry as active (CRM capacity)", () => {
    expect(isPlanMembershipActive(null)).toBe(true);
  });

  it("detects expired membership", () => {
    const now = new Date("2026-06-15T12:00:00.000Z");
    expect(isPlanMembershipActive("2026-06-14T12:00:00.000Z", now)).toBe(false);
    expect(isPlanMembershipActive("2026-06-16T12:00:00.000Z", now)).toBe(true);
  });
});

describe("daysUntilPlanExpiry", () => {
  it("returns whole days remaining", () => {
    const now = new Date("2026-06-15T12:00:00.000Z");
    expect(daysUntilPlanExpiry("2026-06-20T12:00:00.000Z", now)).toBe(5);
  });
});
