/** Pricing + ROI-calculator logic for the public marketing website. */

/** ROI calculator assumptions (kept in one place so marketing can tweak them). */
export const ROI = {
  hoursSavedPerGuest: 0.4,
  /** Share of guests who book a Vailo-supplied excursion through the portal. */
  excursionConversion: 0.1,
  avgBookingEur: 50,
  /**
   * Example platform margin on Vailo-supplied excursions/services (varies by product:
   * e.g. 8%, 10%, 20%). Host share is taken from this margin — not the guest price.
   */
  exampleMarginRate: 0.1,
  /** Host’s cut of that margin on Vailo-supplied bookings (1/3). Vailo keeps 2/3. */
  hostShareOfMargin: 1 / 3,
  /** Typical full-time ops hours per month — used for “team capacity freed”. */
  hoursPerFteMonth: 160,
} as const;

/** Flat annual Standard price per property. VAT included; this is the final charge. */
export const FLAT_PRICE_EUR = 35;

/** Soft upper bound for the buy-flow property slider (not a published plan band). */
export const BUY_MAX_PROPERTIES = 200;

export type Plan = {
  id: 'standard' | 'enterprise';
  name: string;
  tagline: string;
  /** Inclusive lower bound of the property band. */
  minProperties: number;
  /** Inclusive upper bound, or `null` for an open-ended tier. */
  maxProperties: number | null;
  propertiesLabel: string;
  /** Annual price per property in euros (ignored when `contactUs`). */
  pricePerPropertyEur: number;
  /** Enterprise — no self-serve checkout; contact sales. */
  contactUs?: boolean;
  saving?: string;
  popular?: boolean;
};

/**
 * Flat pricing:
 *  - Standard → €35 per property / year, VAT included (self-serve)
 *  - Enterprise → same features, contact us for negotiated pricing
 */
export const PLANS: Plan[] = [
  {
    id: 'standard',
    name: 'Standard',
    tagline: 'Every Vailo feature, one VAT-included rate per property.',
    minProperties: 1,
    maxProperties: null,
    propertiesLabel: 'Per property',
    pricePerPropertyEur: FLAT_PRICE_EUR,
    popular: true,
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    tagline: 'Same Vailo features, negotiated pricing for larger portfolios and agencies.',
    minProperties: 1,
    maxProperties: null,
    propertiesLabel: 'Custom plan',
    pricePerPropertyEur: FLAT_PRICE_EUR,
    contactUs: true,
  },
];

/**
 * Time & revenue estimate for a given number of guests per month.
 *  - hours saved  = guests × 0.4
 *  - host income  = guests × conversion × booking × example margin × 1/3
 *    (1/3 of Vailo’s margin on Vailo-supplied excursions — not of the ticket price)
 *  - fteFreed     = hours saved ÷ 160 (one ops FTE-month)
 */
export function calcRoi(guestsPerMonth: number) {
  const hoursSaved = guestsPerMonth * ROI.hoursSavedPerGuest;
  const monthlyIncome =
    guestsPerMonth *
    ROI.excursionConversion *
    ROI.avgBookingEur *
    ROI.exampleMarginRate *
    ROI.hostShareOfMargin;
  const fteFreed = hoursSaved / ROI.hoursPerFteMonth;
  return { hoursSaved, monthlyIncome, yearlyIncome: monthlyIncome * 12, fteFreed };
}

/** Self-serve Standard for ROI / checkout math (Enterprise is contact-only). */
export function pickPlan(properties?: number): Plan {
  void properties;
  return PLANS.find((p) => p.id === 'standard') ?? PLANS[0]!;
}

/** Per-property annual rate — €35 VAT included for every billable Standard property. */
export function planPricePerProperty(properties?: number): number {
  void properties;
  return FLAT_PRICE_EUR;
}

/** Annual total: €35 × property count. VAT is already included; do not add it again. */
export function planAnnualTotal(properties: number): number {
  const count = Math.max(1, Math.floor(properties));
  return FLAT_PRICE_EUR * count;
}

/** True when the portfolio should talk to sales instead of self-serve checkout. */
export function isContactUsPlan(plan: Plan): boolean {
  return Boolean(plan.contactUs);
}
