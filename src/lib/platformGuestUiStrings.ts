import { normalizeLocaleCode } from './propertyContentLocales';
import { buildBuiltinGuestStringsForLocale } from './guestUiBuiltinDefaults';
import type { GuestUiStringKey } from './guestUiStringCatalog';

/** Platform copies of built-ins that were superseded — auto-migrate when still unchanged. */
const STALE_GUEST_UI_OVERRIDES: Partial<Record<GuestUiStringKey, string[]>> = {
  aiExpertWelcomeCta: [
    'No tourist traps. Just real days. Where shall we begin?',
    'Χωρίς τουριστικές παγίδες. Αληθινές μέρες. Από πού ξεκινάμε;',
    'Keine Touristenfallen. Echte Tage. Wo beginnen wir?',
    'Pas de pièges à touristes. Des journées authentiques. Par où commencer ?',
    'Niente trappole per turisti. Giornate autentiche. Da dove iniziamo?',
    "I'll show you where people in {area} actually go.",
    "I'll show you where locals in {area} actually go.",
    'Ich zeige Ihnen, wohin die Menschen in {area} wirklich gehen.',
    'Je vous montre où vont vraiment les habitants de {area}.',
    'Ti mostro dove vanno davvero le persone a {area}.',
  ],
  aiExpertChatPlaceholder: [
    'Ask about a place, refine your plan, or request alternatives…',
    'Ρωτήστε για ένα μέρος, βελτιώστε το σχέδιο ή ζητήστε εναλλακτικές…',
    'Fragen Sie zu einem Ort, verfeinern Sie den Plan oder bitten Sie um Alternativen…',
    'Posez une question sur un lieu, affinez le plan ou demandez des alternatives…',
    'Chiedi un luogo, affina il piano o richiedi alternative…',
  ],
  liveLikeLocalHeroSub: [
    'AI day plans & local picks nearby',
    'Προγράμματα ημέρας & τοπικές προτάσεις',
    'Tagespläne & lokale Tipps in der Nähe',
    'Plans du jour & adresses locales',
    'Piani giornalieri e consigli locali',
    'Discover the best places and the best suggestions selected by locals.',
    'Ανακαλύψτε τα καλύτερα μέρη και τις καλύτερες προτάσεις από ντόπιους.',
    'Entdecken Sie die besten Orte und Empfehlungen, die Einheimische auswählen.',
    'Découvrez les meilleurs endroits et suggestions choisies par les locaux.',
    'Scopri i migliori posti e i consigli scelti dai local.',
  ],
  liveLikeLocalSub: [
    'Plan your day with AI: restaurants, beaches, trails, and your host’s favourite local spots nearby.',
    'Οργανώστε την ημέρα σας με AI: εστιατόρια, παραλίες, μονοπάτια και αγαπημένα σημεία του οικοδεσπότη.',
    'Planen Sie Ihren Tag mit KI: Restaurants, Strände, Wanderwege und Lieblingsorte Ihres Gastgebers.',
    'Organisez votre journée avec l’IA : restaurants, plages, sentiers et adresses préférées de votre hôte.',
    'Organizza la giornata con l’IA: ristoranti, spiagge, sentieri e i posti preferiti dell’host.',
  ],
  assistantProperty: [
    'AI Property Assistant',
    'AI Βοηθός καταλύματος',
    'KI-Unterkunftsassistent',
    'Assistant IA du logement',
    'Assistente IA della struttura',
    'AI property chatbot',
    'AI chatbot καταλύματος',
    'KI-Chatbot der Unterkunft',
    'Chatbot IA du logement',
    'Chatbot IA della struttura',
    'AI Chatbot',
    'KI-Chatbot',
    'Chatbot IA',
    'Property Info',
    'Πληροφορίες καταλύματος',
    'Unterkunftsinfos',
    'Infos du logement',
    'Info sulla struttura',
    'AI Chatbox',
    'AI Vacation Assistant',
  ],
  assistantPropertySub: [
    'Ask about your stay anytime: Wi‑Fi, check-out, appliances (by model), house rules — or send a photo for help.',
    'Ρωτήστε για τη διαμονή σας: Wi‑Fi, check-out, συσκευές (ανά μοντέλο), κανόνες — ή στείλτε φωτογραφία για βοήθεια.',
    'Fragen zum Aufenthalt jederzeit: WLAN, Check-out, Geräte (nach Modell), Hausregeln — oder Foto zur Hilfe senden.',
    'Posez vos questions sur le séjour : Wi‑Fi, départ, appareils (par modèle), règles — ou envoyez une photo.',
    'Chiedi tutto sul soggiorno: Wi‑Fi, check-out, elettrodomestici (per modello), regole — o invia una foto.',
    'Ask anything about the accommodation and your stay',
    'Ask anything about your accommodation',
    'Ask anything about your stay',
    'Ρωτήστε οτιδήποτε για το κατάλυμα και τη διαμονή σας',
    'Ρωτήστε οτιδήποτε για το κατάλυμά σας',
    'Ρωτήστε οτιδήποτε για τη διαμονή σας',
    'Fragen Sie alles zur Unterkunft und Ihrem Aufenthalt',
    'Fragen Sie alles zu Ihrer Unterkunft',
    'Fragen Sie alles zu Ihrem Aufenthalt',
    'Posez toutes vos questions sur le logement et votre séjour',
    'Posez toutes vos questions sur votre logement',
    'Posez toutes vos questions sur votre séjour',
    'Chiedi qualsiasi cosa sulla struttura e sul tuo soggiorno',
    'Chiedi qualsiasi cosa sul tuo alloggio',
    'Chiedi qualsiasi cosa sul tuo soggiorno',
    'Ask anything about the property',
    'Ρωτήστε οτιδήποτε για το κατάλυμα',
    'Fragen Sie alles zur Unterkunft',
    'Posez toutes vos questions sur le logement',
    'Chiedi qualsiasi cosa sulla struttura',
    'Ask about the stay, local places, and experiences',
    'Ρωτήστε για τη διαμονή, τοπικά σημεία και εμπειρίες',
    'Fragen zum Aufenthalt, zu Orten und Erlebnissen',
    'Questions sur le séjour, les adresses et les expériences',
    'Chiedi del soggiorno, dei luoghi e delle esperienze',
  ],
  liveLikeLocalHomeSub: [
    'Local tips and hidden gems nearby',
    'Τοπικές συμβουλές και κρυμμένα σημεία',
    'Lokale Tipps und Geheimtipps in der Nähe',
    'Conseils locaux et pépites à proximité',
    'Consigli locali e gemme nascoste vicine',
  ],
  checkInHomeTitle: [
    'Before you arrive',
    'Πριν φτάσετε',
    'Vor Ihrer Ankunft',
    'Avant votre arrivée',
    'Prima di arrivare',
  ],
  checkInHomeUnlock: [
    'Complete your check-in to unlock your stay experience.',
    'Ολοκληρώστε το check-in για να ξεκλειδώσετε την εμπειρία διαμονής.',
    'Schließen Sie den Check-in ab, um Ihr Aufenthaltserlebnis freizuschalten.',
    'Terminez l’enregistrement pour débloquer votre séjour.',
    'Completa il check-in per sbloccare l’esperienza del soggiorno.',
  ],
  bookArrangeHomeTitle: ['Book & Arrange'],
  bookArrangeHomeSub: [
    'Turn good holidays into unforgettable ones.',
    'Boat Tours, Excursions, Kids Activities and more',
    'Βόλτες με σκάφος, εκδρομές, δραστηριότητες για παιδιά και άλλα',
    'Bootstouren, Ausflüge, Kinderaktivitäten und mehr',
    'Sorties en bateau, excursions, activités enfants et plus',
    'Tour in barca, escursioni, attività per bambini e altro',
  ],
  aiExpertOrEnterTown: [
    'or enter a town or village',
    'ή εισάγετε χωριό ή περιοχή',
    'oder Ort oder Dorf eingeben',
    'ou saisissez une ville ou un village',
    'oppure inserisci un paese o villaggio',
  ],
  aiExpertLocationPlaceholder: [
    'e.g. town or area',
    'π.χ. χωριό, περιοχή',
    'z. B. Ort oder Region',
    'ex. ville ou région',
    'es. paese o zona',
  ],
  assistantWelcomeBody: [
    "Hello! I'm glad you're here — ask me about the house (Wi-Fi, check-out, appliances, parking, house rules), local places and day ideas, or excursions you can book. If something is not in our records, I will still help with general guidance.",
    "Hello! I'm glad you're here — ask me anything about your stay: Wi-Fi, check-out, appliances (I can help with specific models when your host has listed them), parking, or house rules. For restaurants and day plans, try Live like a local on the home screen.",
  ],
  assistantPlaceholder: [
    'Ask about the stay, local places, or experiences…',
  ],
  assistantConsentBody: [
    'This assistant answers questions about your stay, the house guide, local places, and experiences. If something is not in our records, it still replies with helpful general guidance. Conversations may be logged to improve service. Do not share sensitive personal data.',
  ],
};

function isStaleGuestUiOverride(key: GuestUiStringKey, value: string): boolean {
  const stale = STALE_GUEST_UI_OVERRIDES[key];
  if (!stale) return false;
  const trimmed = value.trim();
  return stale.some((s) => s.trim() === trimmed);
}

export type PlatformGuestUiStringsByLocale = Record<string, Record<string, string>>;

let runtimeOverrides: PlatformGuestUiStringsByLocale = {};

/** Updated by GuestLocaleProvider when platform settings load. */
export function setPlatformGuestUiStringsCache(overrides: PlatformGuestUiStringsByLocale) {
  runtimeOverrides = overrides;
}

export function parsePlatformGuestUiStrings(
  data: Record<string, unknown> | undefined
): PlatformGuestUiStringsByLocale {
  const raw = data?.guestUiStrings;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};

  const out: PlatformGuestUiStringsByLocale = {};
  for (const [locale, map] of Object.entries(raw as Record<string, unknown>)) {
    const code = normalizeLocaleCode(locale);
    if (!code || !map || typeof map !== 'object' || Array.isArray(map)) continue;
    const strings: Record<string, string> = {};
    for (const [key, value] of Object.entries(map as Record<string, unknown>)) {
      if (typeof value === 'string' && value.trim()) strings[key] = value.trim();
    }
    if (Object.keys(strings).length > 0) out[code] = strings;
  }
  return out;
}

export function mergeGuestStringsForLocale(
  locale: string,
  overrides: PlatformGuestUiStringsByLocale
): Record<string, string> {
  const code = normalizeLocaleCode(locale) || 'en';
  return { ...buildBuiltinGuestStringsForLocale(code), ...(overrides[code] || {}) };
}

/**
 * Add built-in defaults only where Firestore has no value yet (never overwrites edits).
 */
export function fillMissingGuestUiStrings(
  stored: PlatformGuestUiStringsByLocale,
  languageCodes: string[]
): { strings: PlatformGuestUiStringsByLocale; changed: boolean } {
  const out: PlatformGuestUiStringsByLocale = {};
  for (const [locale, map] of Object.entries(stored)) {
    out[locale] = { ...map };
  }

  let changed = false;
  for (const raw of languageCodes) {
    const code = normalizeLocaleCode(raw);
    if (!code) continue;

    const builtin = buildBuiltinGuestStringsForLocale(code);
    const existing = { ...(out[code] || {}) };
    let localeChanged = !out[code];

    for (const [key, value] of Object.entries(builtin)) {
      const text = (value || '').trim();
      if (!text) continue;
      const current = existing[key]?.trim();
      if (!current) {
        existing[key] = text;
        localeChanged = true;
        continue;
      }
      if (
        isStaleGuestUiOverride(key as GuestUiStringKey, current) &&
        current !== text
      ) {
        existing[key] = text;
        localeChanged = true;
      }
    }

    if (localeChanged) {
      out[code] = existing;
      changed = true;
    }
  }

  return { strings: out, changed };
}

export function resolveGuestUiString(
  locale: string,
  key: GuestUiStringKey,
  overrides: PlatformGuestUiStringsByLocale = runtimeOverrides,
  primaryLocale = 'en'
): string {
  const code = normalizeLocaleCode(locale) || 'en';
  const primary = normalizeLocaleCode(primaryLocale) || 'en';

  const custom = overrides[code]?.[key]?.trim();
  if (custom && !isStaleGuestUiOverride(key, custom)) {
    return normalizeGuestUiToggleLabel(key, custom);
  }

  const builtin = buildBuiltinGuestStringsForLocale(code)[key];
  if (builtin?.trim()) return normalizeGuestUiToggleLabel(key, builtin.trim());

  const fromPrimary = buildBuiltinGuestStringsForLocale(primary)[key];
  if (fromPrimary?.trim()) return normalizeGuestUiToggleLabel(key, fromPrimary.trim());

  const fallback = buildBuiltinGuestStringsForLocale('en')[key]?.trim() || key;
  return normalizeGuestUiToggleLabel(key, fallback);
}

/** more / less are always all-lowercase in the guest UI (built-in and platform overrides). */
function normalizeGuestUiToggleLabel(key: string, value: string): string {
  if (key === 'more' || key === 'less') return value.toLowerCase();
  return value;
}

export function formatGuestUiString(
  locale: string,
  key: GuestUiStringKey,
  vars: Record<string, string | number>,
  overrides?: PlatformGuestUiStringsByLocale,
  primaryLocale?: string
): string {
  let s = resolveGuestUiString(locale, key, overrides, primaryLocale);
  for (const [k, v] of Object.entries(vars)) {
    s = s.replaceAll(`{${k}}`, String(v));
  }
  return s;
}
