const {
  isLikelyMapsShortLink,
  unwrapGoogleContinueUrl,
  extractMapsUrlHints,
  extractPlaceIdFromMapsUrl,
  scoreMapsUrlCandidate,
  mapsHintsFromUrl,
  isUsableMapsExpandResult,
  expandMapsShortLink,
} = require("../mapsUrlResolve");

const FULL_PLACE_URL =
  "https://www.google.com/maps/place/Villa+Petra+Philippos/@35.3601128,24.2095739,17z/data=!3m1!4b1!4m9!3m8!1s0x149b7df0a2763cb9:0x5f83c8ad9d9ac646!5m2!4m1!1i2!8m2!3d35.3601085!4d24.2121488!16s%2Fg%2F11y5bhq32s";

const SHORT_URL = "https://maps.app.goo.gl/Rhnn6WeZw4QjcPA66";

describe("mapsUrlResolve helpers", () => {
  it("detects maps.app.goo.gl short links", () => {
    expect(isLikelyMapsShortLink(SHORT_URL)).toBe(true);
    expect(isLikelyMapsShortLink(FULL_PLACE_URL)).toBe(false);
    expect(isLikelyMapsShortLink("https://share.google/abc")).toBe(true);
  });

  it("unwraps consent continue URLs", () => {
    const consent =
      "https://consent.google.com/m?continue=" +
      encodeURIComponent(FULL_PLACE_URL);
    expect(unwrapGoogleContinueUrl(consent)).toBe(FULL_PLACE_URL);
  });

  it("extracts place name + coords from full place URLs", () => {
    const hints = extractMapsUrlHints(FULL_PLACE_URL);
    expect(hints.placeName).toBe("Villa Petra Philippos");
    expect(hints.lat).toBeCloseTo(35.3601128, 5);
    expect(hints.lng).toBeCloseTo(24.2095739, 5);
  });

  it("extracts hex feature id from data=!1s…", () => {
    expect(extractPlaceIdFromMapsUrl(FULL_PLACE_URL)).toBe(
      "0x149b7df0a2763cb9:0x5f83c8ad9d9ac646"
    );
  });

  it("extracts ChIJ from /maps/place/?q=place_id:… deep links", () => {
    expect(
      extractPlaceIdFromMapsUrl(
        "https://www.google.com/maps/place/?q=place_id:ChIJWyVbheLBnBQRYyZ5bTyU3jM"
      )
    ).toBe("ChIJWyVbheLBnBQRYyZ5bTyU3jM");
  });

  it("scores place URLs higher than consent / short links", () => {
    expect(scoreMapsUrlCandidate(FULL_PLACE_URL)).toBeGreaterThan(
      scoreMapsUrlCandidate(SHORT_URL)
    );
    expect(scoreMapsUrlCandidate(FULL_PLACE_URL)).toBeGreaterThan(
      scoreMapsUrlCandidate("https://consent.google.com/m?continue=https://www.google.com/")
    );
  });

  it("treats hop place URL as usable even without ChIJ", () => {
    const hop = mapsHintsFromUrl(FULL_PLACE_URL);
    expect(isUsableMapsExpandResult(hop)).toBe(true);
    expect(hop.score).toBeGreaterThanOrEqual(70);
  });
});

describe("expandMapsShortLink live", () => {
  it(
    "expands the Villa Petra Philippos short link via redirect hops",
    async () => {
      const expanded = await expandMapsShortLink(SHORT_URL);
      expect(expanded.placeName.toLowerCase()).toContain("petra");
      expect(expanded.lat).toBeCloseTo(35.36, 1);
      expect(expanded.lng).toBeCloseTo(24.21, 1);
      expect(expanded.url).toMatch(/\/maps\/place\//i);
    },
    30000
  );
});
