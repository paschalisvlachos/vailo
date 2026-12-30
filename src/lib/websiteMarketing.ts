/** Shared public marketing copy, demo URLs, and Standard pricing labels. */

import { FLAT_PRICE_EUR } from './websiteRoi';

/** Supported public guest-demo path. No admin preview flags or internal IDs. */
export const PUBLIC_GUEST_DEMO_HREF = '/vailo-demo/villa-vailo';

export const STANDARD_PRICE_VAT_INCLUDED = true;

export const STANDARD_PRICE_PER_PROPERTY_LABEL = `€${FLAT_PRICE_EUR} per property per year, VAT included`;

export const STANDARD_PRICE_SHORT_LABEL = `€${FLAT_PRICE_EUR} / year`;

export type MarketingBenefit = {
  label: string;
  comingSoon?: boolean;
};

export const HERO_BENEFITS: MarketingBenefit[] = [
  { label: 'Answers guests instantly and saves up to 70% on management time' },
  { label: 'Personalized experiences recommended by locals' },
  { label: 'Promote your featured partnerships (e.g., car rentals)' },
  { label: 'Get commissions from built-in excursion bookings' },
  { label: 'Upgrade your property and guest experience' },
  { label: 'Booking.com and Airbnb AI messaging', comingSoon: true },
  { label: 'Online check-in for guests before arrival' },
  { label: 'Guest activity and request analytics' },
];

export const PLAN_INCLUDES = [
  '24/7 AI property assistant from your House Guide',
  'Live Like a Local recommendations',
  'Experiences, excursions, and featured partners',
  'Online check-in',
  'Guest link from booking day to checkout',
  'On-property QR poster, A5 or A4',
  'Guest activity and request analytics',
  '1/3 of Vailo’s excursion margin to you',
  '100% of your featured-partner margins',
] as const;

export const PLAN_COMING_SOON = ['Booking.com and Airbnb AI messaging'] as const;

export function isPublicMarketingDemoHref(href: string): boolean {
  try {
    const url = new URL(href, 'https://vailo.app');
    if (url.searchParams.has('adminPreview')) return false;
    if (url.searchParams.has('previewFrame')) return false;
    if (url.searchParams.has('typeId')) return false;
    return url.pathname === PUBLIC_GUEST_DEMO_HREF;
  } catch {
    return false;
  }
}
