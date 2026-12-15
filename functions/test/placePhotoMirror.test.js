const {
  isGooglePlacesPhotoUrl,
  isPlacesPhotoResourceName,
  parsePlacesPhotoResourceName,
} = require("../placePhotoMirror");

describe("placePhotoMirror resource names", () => {
  const resource =
    "places/ChIJy1AQ9GB5mxQR5lrFfsb5gx8/photos/Ab43m-vgipkGgpZSVy91iPUi67rIJd_7c99l_ZS98r9o3ufhXXfVH7QKnyfZmOnemYehWbtsF0v75avDBF8JJwHnSUjATFF9YfR2XjirjytdEpq-GBEg6CCPn7_tG4AfXp2rqV_4nH2u04fHaLwC7yRwpujSPM3zBeWoQTR1eFiMnT-rSh8R7u7Bnlu0EcqrobmYOP4si7Pascwqmq0daZHUPNN_XeaHhVOhIvTycyIj6Ps9qVV49fRBJOsyRitXfuIzFTZWNxaK_zHD4ml3Jl_gK4asTu-fUAbP-69WWL1wIORznt_VDwGm4jshJDlLc2HqMKwzSZbRfVfFvcxmZXouegxXS3P2yiSlRrB11izsvTtkeKcBLDbcq9DgqoDuSDDE3zrBBGee4fbimEHBdQ45ioHpuNraJ1BFewcVFPwHmhLtJl1C";

  it("detects bare Places photo resource names", () => {
    expect(isPlacesPhotoResourceName(resource)).toBe(true);
    expect(isGooglePlacesPhotoUrl(resource)).toBe(true);
    expect(isPlacesPhotoResourceName("https://firebasestorage.googleapis.com/v0/b/x/o/y")).toBe(
      false
    );
  });

  it("parses bare resource names for media fetch", () => {
    expect(parsePlacesPhotoResourceName(resource)).toBe(resource);
  });

  it("parses media URLs back to resource names", () => {
    const media = `https://places.googleapis.com/v1/${resource}/media?maxHeightPx=800`;
    expect(parsePlacesPhotoResourceName(media)).toBe(resource);
  });
});
