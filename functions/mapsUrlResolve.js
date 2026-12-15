/**
 * Google Maps short-link + URL hint resolution.
 * maps.app.goo.gl / share.google often redirect through consent pages; we must
 * harvest /maps/place/… data from intermediate Location headers, not only the final URL.
 */

function isGenericMapsTitle(name) {
  const n = String(name || "").trim().toLowerCase();
  if (!n) return true;
  return (
    n.includes("google maps") ||
    n.includes("google search") ||
    n === "google" ||
    n.includes("χάρτες google") ||
    n.includes("302 moved") ||
    n.includes("before you continue") ||
    n.includes("sign in")
  );
}

function isLikelyMapsShortLink(url) {
  try {
    const host = new URL(String(url || "").trim()).hostname.toLowerCase();
    return (
      host === "share.google" ||
      host === "maps.app.goo.gl" ||
      host === "goo.gl" ||
      host.endsWith(".app.goo.gl") ||
      host === "g.co"
    );
  } catch {
    return false;
  }
}

function unwrapGoogleContinueUrl(rawUrl) {
  let current = String(rawUrl || "").trim();
  for (let i = 0; i < 4; i++) {
    try {
      const u = new URL(current);
      const cont = u.searchParams.get("continue");
      if (!cont) return current;
      current = cont;
    } catch {
      return current;
    }
  }
  return current;
}

function placeNameFromSearchQueryParam(raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  if (/^https?:\/\//i.test(value)) return "";
  if (/^-?\d+\.\d+\s*,\s*-?\d+\.\d+$/.test(value)) return "";
  if (isGenericMapsTitle(value)) return "";
  return value;
}

/** Parse place name / coords from a Maps or share.google URL without HTTP fetch. */
function extractMapsUrlHints(url) {
  const hints = { placeName: "", lat: null, lng: null };
  const raw = unwrapGoogleContinueUrl(String(url || "").trim());
  if (!raw.startsWith("http")) return hints;

  const placeMatch = raw.match(/\/place\/([^/?@]+)/i);
  if (placeMatch?.[1]) {
    try {
      hints.placeName = decodeURIComponent(placeMatch[1].replace(/\+/g, " ")).trim();
    } catch {
      hints.placeName = placeMatch[1].replace(/\+/g, " ").trim();
    }
  }

  if (!hints.placeName) {
    const pathSearch = raw.match(/\/(?:place|search)\/([^/?@]+)/i);
    if (pathSearch?.[1]) {
      try {
        hints.placeName = decodeURIComponent(pathSearch[1].replace(/\+/g, " ")).trim();
      } catch {
        hints.placeName = pathSearch[1].replace(/\+/g, " ").trim();
      }
    }
  }

  try {
    const u = new URL(raw);
    if (!hints.placeName) {
      hints.placeName = placeNameFromSearchQueryParam(u.searchParams.get("q") || "");
    }
  } catch {
    /* ignore */
  }

  if (hints.placeName && isGenericMapsTitle(hints.placeName)) {
    hints.placeName = "";
  }

  const coordMatch =
    raw.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) ||
    raw.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) ||
    raw.match(/[?&]q=(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (coordMatch) {
    const lat = parseFloat(coordMatch[1]);
    const lng = parseFloat(coordMatch[2]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      hints.lat = lat;
      hints.lng = lng;
    }
  }
  return hints;
}

function bareGooglePlaceId(raw) {
  if (!raw) return null;
  const s = String(raw).trim().replace(/^places\//, "");
  if (!s) return null;
  if (/^ChIJ[\w-]+$/i.test(s)) return s;
  if (/^0x[0-9a-f]+:0x[0-9a-f]+$/i.test(s)) return s;
  return s;
}

function extractPlaceIdFromMapsUrl(url) {
  const raw = unwrapGoogleContinueUrl(String(url || "").trim());
  if (!raw) return null;

  const queryPlaceId = raw.match(/[?&]query_place_id=([^&]+)/i);
  if (queryPlaceId?.[1]) return bareGooglePlaceId(decodeURIComponent(queryPlaceId[1]));

  // Deep links: /maps/place/?q=place_id:ChIJ… (colon, not equals)
  const qPlaceId = raw.match(/[?&]q=place_id:([^&]+)/i);
  if (qPlaceId?.[1]) return bareGooglePlaceId(decodeURIComponent(qPlaceId[1]));

  const placeIdParam = raw.match(/[?&]place_id=([^&]+)/i);
  if (placeIdParam?.[1]) return bareGooglePlaceId(decodeURIComponent(placeIdParam[1]));

  // Bare place_id:ChIJ… anywhere in the URL / query string
  const colonPlaceId = raw.match(/place_id[=:](ChIJ[\w-]+)/i);
  if (colonPlaceId?.[1]) return colonPlaceId[1];

  const dataChij = raw.match(/!1s(ChIJ[\w-]+)/i);
  if (dataChij?.[1]) return dataChij[1];

  const dataHex = raw.match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i);
  if (dataHex?.[1]) return dataHex[1];

  const pathChij = raw.match(/\/place\/(ChIJ[\w-]+)/i);
  if (pathChij?.[1]) return pathChij[1];

  return null;
}

/** Decimal Google Maps CID from ?cid=… share links. */
function extractCidFromMapsUrl(url) {
  const match = String(url || "").match(/[?&]cid=(\d{5,})/i);
  return match?.[1] || null;
}

function scoreMapsUrlCandidate(url) {
  const raw = unwrapGoogleContinueUrl(String(url || "").trim());
  if (!raw.startsWith("http")) return 0;
  let score = 0;
  const hints = extractMapsUrlHints(raw);
  const placeId = extractPlaceIdFromMapsUrl(raw);
  if (placeId && /^ChIJ/i.test(placeId)) score += 100;
  else if (placeId) score += 40;
  if (hints.placeName) score += 50;
  if (hints.lat != null && hints.lng != null) score += 30;
  if (/\/maps\/place\//i.test(raw)) score += 20;
  if (extractCidFromMapsUrl(raw)) score += 10;
  return score;
}

function mapsHintsFromUrl(url) {
  const unwrapped = unwrapGoogleContinueUrl(String(url || "").trim());
  const hints = extractMapsUrlHints(unwrapped);
  return {
    url: unwrapped,
    placeId: extractPlaceIdFromMapsUrl(unwrapped),
    placeName: hints.placeName || "",
    lat: hints.lat,
    lng: hints.lng,
    score: scoreMapsUrlCandidate(unwrapped),
  };
}

function isUsableMapsExpandResult(result) {
  if (!result) return false;
  if (result.placeId && /^ChIJ/i.test(result.placeId)) return true;
  if (result.placeName && !isGenericMapsTitle(result.placeName)) return true;
  if (result.lat != null && result.lng != null) return true;
  return false;
}

function mergeSetCookieIntoJar(jar, response) {
  let cookies = [];
  if (typeof response.headers.getSetCookie === "function") {
    cookies = response.headers.getSetCookie();
  } else {
    const single = response.headers.get("set-cookie");
    if (single) cookies = [single];
  }
  for (const sc of cookies) {
    const match = String(sc).match(/^([^=;\s]+)=([^;]*)/);
    if (match) jar.set(match[1], match[2]);
  }
}

/**
 * Follow Google short-link redirects while keeping cookies.
 * Also tracks the best /maps/place URL seen in any hop (consent pages often win the final URL).
 */
async function fetchFollowRedirectsWithCookies(startUrl, options = {}) {
  const maxRedirects = options.maxRedirects ?? 10;
  const headers = {
    "User-Agent":
      options.userAgent ||
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
    "Accept-Language": "en-US,en;q=0.9",
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    ...(options.headers || {}),
  };

  let url = String(startUrl || "").trim();
  const jar = new Map();
  let lastStatus = 0;
  let best = mapsHintsFromUrl(url);

  const consider = (candidateUrl) => {
    const next = mapsHintsFromUrl(candidateUrl);
    if (next.score > best.score) best = next;
    return next;
  };

  for (let i = 0; i <= maxRedirects; i++) {
    const cookieHeader = [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await fetch(url, {
      redirect: "manual",
      headers: {
        ...headers,
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
    });
    lastStatus = res.status;
    mergeSetCookieIntoJar(jar, res);

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) {
        const text = await res.text().catch(() => "");
        return {
          url: best.score > 0 ? best.url : url,
          text,
          status: res.status,
          bestMapsUrl: best.url,
          bestHints: best,
        };
      }
      url = unwrapGoogleContinueUrl(new URL(loc, url).href);
      const hop = consider(url);
      // Short links encode the place in the first Location — stop before consent walls.
      if (isUsableMapsExpandResult(hop) && hop.score >= 70) {
        return {
          url: hop.url,
          text: "",
          status: res.status,
          bestMapsUrl: hop.url,
          bestHints: hop,
          earlyExit: true,
        };
      }
      continue;
    }

    const text = await res.text();
    const finalUrl = unwrapGoogleContinueUrl(url);
    consider(finalUrl);
    return {
      url: best.score >= scoreMapsUrlCandidate(finalUrl) ? best.url : finalUrl,
      text,
      status: res.status,
      bestMapsUrl: best.url,
      bestHints: best,
    };
  }

  throw new Error(`Too many redirects resolving Maps link (last ${lastStatus}).`);
}

/**
 * Expand maps.app.goo.gl / share.google / cid short links to a full /maps/place URL.
 * Returns { url, placeId, placeName, lat, lng }.
 */
async function expandMapsShortLink(url, options = {}) {
  const trimmed = String(url || "").trim();
  const empty = { url: trimmed, placeId: null, placeName: "", lat: null, lng: null };
  if (!trimmed.startsWith("http")) return empty;

  const direct = mapsHintsFromUrl(trimmed);
  if (isUsableMapsExpandResult(direct) && !isLikelyMapsShortLink(trimmed)) {
    return {
      url: direct.url || trimmed,
      placeId: direct.placeId,
      placeName: direct.placeName || "",
      lat: direct.lat,
      lng: direct.lng,
    };
  }

  if (
    !(
      isLikelyMapsShortLink(trimmed) ||
      /share\.google/i.test(trimmed) ||
      /[?&]cid=/i.test(trimmed)
    )
  ) {
    return empty;
  }

  try {
    const resolved = await fetchFollowRedirectsWithCookies(trimmed, options);
    const best = resolved.bestHints || mapsHintsFromUrl(resolved.url);
    const finalUrl = best.url || unwrapGoogleContinueUrl(resolved.url) || trimmed;
    const hints = extractMapsUrlHints(finalUrl);
    const placeId = extractPlaceIdFromMapsUrl(finalUrl) || best.placeId || null;

    // HTML fallback only when redirect hops lacked place data.
    let placeName = hints.placeName || best.placeName || "";
    let lat = hints.lat != null ? hints.lat : best.lat;
    let lng = hints.lng != null ? hints.lng : best.lng;

    if ((!placeName || isGenericMapsTitle(placeName)) && resolved.text) {
      const html = String(resolved.text);
      const ogMatch =
        html.match(/<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i) ||
        html.match(/<meta[^>]*content=["']([^"']+)["'][^>]*property=["']og:title["']/i);
      if (ogMatch?.[1]) {
        placeName = ogMatch[1].split(" · ")[0].replace(/&amp;/g, "&").trim();
      } else {
        const titleMatch = html.match(/<title>(.*?)<\/title>/i);
        if (titleMatch?.[1]) {
          placeName = titleMatch[1]
            .split(" - ")[0]
            .split(" · ")[0]
            .replace(/&amp;/g, "&")
            .trim();
        }
      }
      if (isGenericMapsTitle(placeName)) placeName = "";
    }

    return {
      url: finalUrl,
      placeId,
      placeName: placeName || "",
      lat: lat != null ? lat : null,
      lng: lng != null ? lng : null,
    };
  } catch (e) {
    if (options.logger?.warn) {
      options.logger.warn("expandMapsShortLink failed:", e.message || e);
    }
    return empty;
  }
}

async function resolvePlaceIdFromMapsUrlFetch(url) {
  const expanded = await expandMapsShortLink(url);
  return expanded.placeId || null;
}

module.exports = {
  isGenericMapsTitle,
  isLikelyMapsShortLink,
  unwrapGoogleContinueUrl,
  extractMapsUrlHints,
  bareGooglePlaceId,
  extractPlaceIdFromMapsUrl,
  extractCidFromMapsUrl,
  scoreMapsUrlCandidate,
  mapsHintsFromUrl,
  isUsableMapsExpandResult,
  fetchFollowRedirectsWithCookies,
  expandMapsShortLink,
  resolvePlaceIdFromMapsUrlFetch,
};
