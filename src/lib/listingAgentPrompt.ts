export type ListingAgentPromptInput = {
  propertyName: string;
  propertyUrl: string;
  /** Google Maps place link or written place / address. */
  locationUrl: string;
};

export type ListingAgentPromptFieldErrors = Partial<
  Record<keyof ListingAgentPromptInput, string>
>;

function trimField(value: string): string {
  return value.trim();
}

export function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(trimField(value));
}

export function getListingAgentPromptFieldErrors(
  input: ListingAgentPromptInput
): ListingAgentPromptFieldErrors {
  const errors: ListingAgentPromptFieldErrors = {};
  const name = trimField(input.propertyName);
  const propertyUrl = trimField(input.propertyUrl);
  const location = trimField(input.locationUrl);

  if (!name) {
    errors.propertyName = 'Enter the property name.';
  }

  if (!propertyUrl) {
    errors.propertyUrl = 'Enter a listing or agency URL.';
  } else if (!/^https?:\/\//i.test(propertyUrl)) {
    errors.propertyUrl = 'Use a full URL starting with https://';
  }

  if (!location) {
    errors.locationUrl = 'Paste a Google Maps link or write the location.';
  } else if (/^https?:/i.test(location) && !isHttpUrl(location)) {
    errors.locationUrl = 'Use a full https:// Maps link, or write the place name / address.';
  }

  return errors;
}

export function isListingAgentPromptReady(input: ListingAgentPromptInput): boolean {
  return Object.keys(getListingAgentPromptFieldErrors(input)).length === 0;
}

export function buildListingAgentPrompt(input: ListingAgentPromptInput): string {
  const name = trimField(input.propertyName);
  const agencyUrl = trimField(input.propertyUrl);
  const location = trimField(input.locationUrl);
  const locationIsMapsUrl = isHttpUrl(location);

  const locationBlock = locationIsMapsUrl
    ? `GOOGLE MAPS LINK: ${location}`
    : `LOCATION: ${location}`;

  const researchLocationStep = locationIsMapsUrl
    ? '1. Open the Google Maps link: take the exact address, GPS pin, area/village, and any useful info (access, parking, nearby).'
    : '1. Search Google Maps for the LOCATION above: confirm the exact place, take the address, GPS pin, area/village, and any useful info (access, parking, nearby). Prefer the matching Maps place link when you create the listing.';

  const createSourcesStep = locationIsMapsUrl
    ? '- Paste the agency URL and the Google Maps link where the import asks for sources.'
    : '- Paste the agency URL where the import asks for sources. Use the confirmed Google Maps place for this LOCATION (search and pick the right pin if needed).';

  return `You are creating a full villa listing in Vailo (AI guest-guide app) at https://vailo.app/admin.
Work fully autonomously. Do NOT ask any questions. If something is unknown, leave it empty. Never invent data.
When you reach the login screen, hand control to me to log in, then continue.

VILLA NAME: ${name}
AGENCY / OWNER PAGE: ${agencyUrl}
${locationBlock}

A) RESEARCH
${researchLocationStep}
2. Find the same villa on every platform (agency site, Airbnb, Booking.com, Vrbo, Expedia/Hotels.com). Match by photos, location, bedroom and guest counts.
3. Collect ALL house info: full description, every amenity, bedrooms, bathrooms, beds, max guests, house rules, check-in/check-out times and process, parking, pool/heating/AC, kitchen, kids/baby items, accessibility, waste/recycling, appliances.
4. Conflicts: the agency site wins. Skip prices, calendar/availability and reviews. Wi-Fi only if it's published publicly.

B) CREATE THE LISTING (admin > Property Listings > new listing)
${createSourcesStep}
- Step 1: let the import run.
- Step 2 (Gems): keep/add 2–4 real gems per category near the villa (food, coffee, ice cream, beaches, culture, nightlife, wineries, kids' activities, watersports) with Google Maps links.
- Step 3 (Trim the house guide): SKIP it, don't trim or delete anything, and continue to finish/create the listing.

C) FILL THE HOUSE GUIDE
- Open the newly created listing and go to House Guide.
- Enter ALL the data from part A in the right sections; replace any empty or thin imported text with the full info. If a section name isn't exactly as written here, use the closest matching section.
- Daily Needs: the NEAREST large supermarket, mini market, bakery, pharmacy, gas station, ATM.
- Safety & Emergency: the NEAREST hospital, clinic/health centre, pediatrician, pharmacy, plus local emergency numbers (EU: 112).
- Partners: each agency service (car rental, transfers, boat trips, chef, etc.) with a photo, 1–2 sentences and the link to that service's page on the agency site (not an email).
- Star Check-in/Check-out, Daily Needs and Safety & Emergency so they show on the home page.
- Save each section.

D) WHEN DONE
Only reply with:
- The listing name and its admin link
- A short list of fields you could NOT find (e.g. Wi-Fi, key/lockbox code, host phone), so the owner can fill them in`;
}
