import type { BuiltinGuestLocale } from './guestLocale';
import {
  AI_EXPERT_UI_EN,
  AI_EXPERT_UI_EL,
  type GuestLocaleAiExpertKey,
} from './guestLocaleAiExpert';
import {
  AI_EXPERT_UI_DE,
  AI_EXPERT_UI_FR,
  AI_EXPERT_UI_IT,
  UI_DE,
  UI_FR,
  UI_IT,
} from './guestLocaleBuiltinDeFrIt';

/** Additional guest UI strings (English master; other builtins fall back via guestT). */
export type GuestLocaleUiKey =
  | 'less'
  | 'more'
  | 'loadMoreLeft'
  | 'website'
  | 'copyWifi'
  | 'wifiCopied'
  | 'serviceVoucherLabel'
  | 'serviceVoucherHint'
  | 'serviceVoucherCopied'
  | 'failedLoadProperty'
  | 'loadingPortal'
  | 'guestLoadingVailo'
  | 'preparingStay'
  | 'accessChecking'
  | 'accessGuestTitle'
  | 'accessGuestSub'
  | 'accessInvitePassword'
  | 'accessVerifying'
  | 'accessContinue'
  | 'accessInvalidPassword'
  | 'accessTesterTitle'
  | 'accessTesterSub'
  | 'accessVisitorCode'
  | 'accessInvalidCode'
  | 'accessDenied'
  | 'accessCancelled'
  | 'accessExpired'
  | 'adminPreviewBar'
  | 'privacyPolicy'
  | 'termsOfUse'
  | 'translating'
  | 'filterAll'
  | 'filterHostsPicks'
  | 'filterNear'
  | 'filterDayTrips'
  | 'localGems'
  | 'features'
  | 'noGems'
  | 'assistantBack'
  | 'assistantConsentTitle'
  | 'assistantConsentBody'
  | 'assistantConsentAgree'
  | 'assistantWelcomeBody'
  | 'assistantPlaceholder'
  | 'assistantSend'
  | 'assistantReportIssue'
  | 'assistantEscalation'
  | 'assistantImageError'
  | 'assistantImageTooBig'
  | 'assistantSuggestedWifi'
  | 'assistantSuggestedCheckout'
  | 'assistantSuggestedAc'
  | 'assistantSuggestedParking'
  | 'assistantSuggestedWasher'
  | 'assistantSuggestedRestaurant'
  | 'assistantSuggestedExcursion'
  | 'assistantSuggestedToday'
  | 'askVailoWelcomeBody'
  | 'askVailoPlaceholder'
  | 'askVailoOpenBook'
  | 'askVailoOpenLocal'
  | 'askVailoAskCategory'
  | 'askVailoAskDistance'
  | 'askVailoAskLocation'
  | 'askVailoEnableLocation'
  | 'askVailoUseVillaLocation'
  | 'askVailoLocationDenied'
  | 'askVailoLocalIntro'
  | 'askVailoLocalIntroNearYou'
  | 'askVailoLocalIntroNearPlace'
  | 'askVailoLocalClosestNearYou'
  | 'askVailoLocalClosestNearPlace'
  | 'askVailoPlaceNotFound'
  | 'askVailoLocationFarFromStay'
  | 'askVailoLocalEmpty'
  | 'askVailoExcursionIntro'
  | 'aiExpertBack'
  | 'aiExpertTitle'
  | 'reportIssueTitle'
  | 'floatingAssistant'
  | 'floatingReport'
  | 'floatingWhatsapp'
  | 'savedLocalGemsMenuSub'
  | 'savedLocalGemsCount'
  | GuestLocaleAiExpertKey;

export const GUEST_UI_KEY_SET = new Set<string>();

export const BUILTIN_GUEST_UI_DEFAULTS: Record<
  BuiltinGuestLocale,
  Partial<Record<GuestLocaleUiKey, string>>
> = {
  en: {} as Record<GuestLocaleUiKey, string>,
  el: {},
  de: {},
  fr: {},
  it: {},
};

const UI_EN: Record<GuestLocaleUiKey, string> = {
  less: 'less',
  more: 'more',
  loadMoreLeft: 'Load more · {count} left',
  website: 'Website',
  copyWifi: 'Copy Wi-Fi password',
  wifiCopied: 'Copied',
  serviceVoucherLabel: 'Voucher code',
  serviceVoucherHint: 'You can apply this code on the partner website.',
  serviceVoucherCopied: 'Copied',
  failedLoadProperty: 'Failed to load property data.',
  loadingPortal: 'Loading your stay…',
  guestLoadingVailo: 'Loading Vailo',
  preparingStay: 'Preparing your stay',
  accessChecking: 'Checking access…',
  accessGuestTitle: 'Guest access',
  accessGuestSub: 'Enter the password from your invitation email or message.',
  accessInvitePassword: 'Invitation password',
  accessVerifying: 'Verifying…',
  accessContinue: 'Continue',
  accessInvalidPassword: 'Invalid password. Please try again.',
  accessTesterTitle: 'Guest visitor access',
  accessTesterSub: 'Enter the guest visitor access code you received by email.',
  accessVisitorCode: 'Visitor access code',
  accessInvalidCode: 'Invalid or expired visitor access code.',
  accessDenied: 'Access denied.',
  accessCancelled:
    'This reservation was cancelled. Guest portal access is no longer available.',
  accessExpired: 'Your guest portal access has expired.',
  adminPreviewBar:
    'Admin preview — guests still need an invitation, stay access, or visitor code',
  privacyPolicy: 'Privacy Policy',
  termsOfUse: 'Terms of Use',
  translating: 'Translating…',
  filterAll: 'All',
  filterHostsPicks: "Host's Picks",
  filterNear: '< 5km',
  filterDayTrips: 'Day Trips',
  localGems: 'Local gems',
  features: 'Features',
  noGems: 'No local gems to show yet.',
  assistantBack: 'Back',
  assistantConsentTitle: 'AI Assistant',
  assistantConsentBody:
    'This assistant answers questions about your stay using the property house guide. Conversations may be logged to improve service. Do not share sensitive personal data.',
  assistantConsentAgree: 'I understand — continue',
  assistantWelcomeBody:
    "Hello! I'm glad you're here. Ask me anything about your stay: Wi-Fi, check-out, appliances, parking, or house rules.",
  assistantPlaceholder: 'Ask about Wi-Fi, check-out, appliances…',
  assistantSend: 'Send',
  assistantReportIssue: 'Report issue',
  assistantEscalation:
    'Please contact your host or use Report Issue for urgent help.',
  assistantImageError: 'Please pick an image file.',
  assistantImageTooBig: 'Images must be under 4 MB.',
  assistantSuggestedWifi: 'How do I connect to the Wi-Fi?',
  assistantSuggestedCheckout: 'What time is check-out?',
  assistantSuggestedAc: 'How do I use the air conditioning?',
  assistantSuggestedParking: 'Where can I park?',
  assistantSuggestedWasher: 'How does the washing machine work?',
  assistantSuggestedRestaurant: 'Where should we eat nearby?',
  assistantSuggestedExcursion: 'What excursions can we book?',
  assistantSuggestedToday: 'What should we do today?',
  askVailoWelcomeBody:
    "Hello! I'm Ask Vailo — ask me about the house, local places, excursions, or anything else about your stay. If something is not in our records, I will still help with general guidance.",
  askVailoPlaceholder: 'Ask about the stay, local places, experiences, or anything else…',
  askVailoOpenBook: 'Open Experiences',
  askVailoOpenLocal: 'Open Live like a local',
  askVailoAskCategory: 'What are you in the mood for? Pick a category so I can personalise the picks.',
  askVailoAskDistance: 'How far would you like to go?',
  askVailoAskLocation:
    'To show places near you, please enable your browser location.',
  askVailoEnableLocation: 'Enable location',
  askVailoUseVillaLocation: 'Use villa location',
  askVailoLocationDenied:
    'Location is off, so I will use the villa as the starting point.',
  askVailoLocalIntro:
    'Here are {category} picks within {km} km of the villa. You can explore more in Live like a local.',
  askVailoLocalIntroNearYou:
    'Here are {category} picks within {km} km of you. You can explore more in Live like a local.',
  askVailoLocalIntroNearPlace:
    'Here are {category} picks within {km} km of {place}. You can explore more in Live like a local.',
  askVailoLocalClosestNearYou:
    'I do not have listed {category} picks within {km} km of your current location. These are the closest listed picks from you.',
  askVailoLocalClosestNearPlace:
    'I do not have listed {category} picks within {km} km of {place}. These are the closest listed picks from there.',
  askVailoPlaceNotFound:
    'I could not find {place}. Try another spelling, or ask about places near the villa.',
  askVailoLocationFarFromStay:
    'Your browser location looks far from this stay, so these distances are from that location. If this is wrong, search again and choose Use villa location.',
  askVailoLocalEmpty:
    'I do not have listed {category} picks within {km} km yet. I can still suggest a few options.',
  askVailoExcursionIntro:
    'Here are experiences you can book. Open Book & Arrange for details.',
  aiExpertBack: 'Back to stay',
  aiExpertTitle: 'Live like a local',
  reportIssueTitle: 'Report an issue',
  floatingAssistant: 'Ask assistant',
  floatingReport: 'Report issue',
  floatingWhatsapp: 'WhatsApp host',
  savedLocalGemsMenuSub: '{count} saved from Live like a local · this device only',
  savedLocalGemsCount: '{count} saved · this device only',
  ...AI_EXPERT_UI_EN,
};

for (const k of Object.keys(UI_EN)) {
  GUEST_UI_KEY_SET.add(k);
}

const UI_EL: Partial<Record<GuestLocaleUiKey, string>> = {
  less: 'λιγότερα',
  more: 'περισσότερα',
  guestLoadingVailo: 'Φόρτωση Vailo',
  preparingStay: 'Προετοιμασία της διαμονής σας',
  accessChecking: 'Έλεγχος πρόσβασης…',
  accessGuestTitle: 'Πρόσβαση επισκέπτη',
  accessGuestSub: 'Εισάγετε τον κωδικό από την πρόσκλησή σας.',
  accessContinue: 'Συνέχεια',
  privacyPolicy: 'Πολιτική απορρήτου',
  termsOfUse: 'Όροι χρήσης',
  filterAll: 'Όλα',
  filterHostsPicks: 'Επιλογές οικοδεσπότη',
  localGems: 'Τοπικά σημεία',
  askVailoAskCategory: 'Τι σας ενδιαφέρει; Διαλέξτε κατηγορία για να προσαρμόσω τις προτάσεις.',
  askVailoAskDistance: 'Πόσο μακριά θέλετε να πάτε;',
  askVailoAskLocation:
    'Για να σας δείξω μέρη κοντά σας, ενεργοποιήστε την τοποθεσία του προγράμματος περιήγησης.',
  askVailoEnableLocation: 'Ενεργοποίηση τοποθεσίας',
  askVailoUseVillaLocation: 'Χρήση τοποθεσίας καταλύματος',
  askVailoLocationDenied:
    'Η τοποθεσία είναι απενεργοποιημένη, οπότε θα χρησιμοποιήσω το κατάλυμα ως σημείο εκκίνησης.',
  askVailoLocalIntro:
    'Αυτές είναι προτάσεις {category} σε απόσταση έως {km} χλμ. από το κατάλυμα. Μπορείτε να δείτε περισσότερα στο Ζήστε σαν ντόπιος.',
  askVailoLocalIntroNearYou:
    'Αυτές είναι προτάσεις {category} σε απόσταση έως {km} χλμ. από εσάς. Μπορείτε να δείτε περισσότερα στο Ζήστε σαν ντόπιος.',
  askVailoLocalIntroNearPlace:
    'Αυτές είναι προτάσεις {category} σε απόσταση έως {km} χλμ. από {place}. Μπορείτε να δείτε περισσότερα στο Ζήστε σαν ντόπιος.',
  askVailoLocalClosestNearYou:
    'Δεν έχω καταχωρημένες προτάσεις {category} σε απόσταση έως {km} χλμ. από την τοποθεσία σας. Αυτές είναι οι πλησιέστερες καταχωρημένες επιλογές από εσάς.',
  askVailoLocalClosestNearPlace:
    'Δεν έχω καταχωρημένες προτάσεις {category} σε απόσταση έως {km} χλμ. από {place}. Αυτές είναι οι πλησιέστερες καταχωρημένες επιλογές από εκεί.',
  askVailoPlaceNotFound:
    'Δεν βρήκα το {place}. Δοκιμάστε άλλη ορθογραφία ή ρωτήστε για μέρη κοντά στο κατάλυμα.',
  askVailoLocationFarFromStay:
    'Η τοποθεσία του προγράμματος περιήγησης φαίνεται μακριά από αυτό το κατάλυμα, οπότε οι αποστάσεις είναι από εκείνο το σημείο. Αν αυτό είναι λάθος, αναζητήστε ξανά και επιλέξτε Χρήση τοποθεσίας καταλύματος.',
  askVailoLocalEmpty:
    'Δεν έχω καταχωρημένες προτάσεις {category} σε απόσταση έως {km} χλμ. ακόμα. Μπορώ ακόμα να προτείνω μερικές επιλογές.',
  askVailoExcursionIntro:
    'Αυτές είναι εμπειρίες που μπορείτε να κλείσετε. Ανοίξτε το Book & Arrange για λεπτομέρειες.',
  aiExpertBack: 'Πίσω στη διαμονή',
  aiExpertTitle: 'Ζήστε σαν ντόπιος',
  ...AI_EXPERT_UI_EL,
};

BUILTIN_GUEST_UI_DEFAULTS.en = UI_EN;
BUILTIN_GUEST_UI_DEFAULTS.el = UI_EL;
BUILTIN_GUEST_UI_DEFAULTS.de = { ...UI_DE, ...AI_EXPERT_UI_DE };
BUILTIN_GUEST_UI_DEFAULTS.fr = { ...UI_FR, ...AI_EXPERT_UI_FR };
BUILTIN_GUEST_UI_DEFAULTS.it = { ...UI_IT, ...AI_EXPERT_UI_IT };

/** @deprecated Use platform guestUiStrings; kept for admin seed reference. */
export const GUEST_UI_MESSAGES = BUILTIN_GUEST_UI_DEFAULTS;

import { formatGuestUiString, resolveGuestUiString } from './platformGuestUiStrings';

export function guestUiT(locale: string, key: GuestLocaleUiKey): string {
  return resolveGuestUiString(locale, key);
}

export function guestUiTFormat(
  locale: string,
  key: GuestLocaleUiKey,
  vars: Record<string, string | number>
): string {
  return formatGuestUiString(locale, key, vars);
}
