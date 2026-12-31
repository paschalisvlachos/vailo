/** Layout helpers for overlaying listing QR codes and phone mockups onto brochure PDFs. */

export type BrochureFormat = 'A4' | 'A5';

export type PdfRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/** Blank QR card interior, measured from the original templates (normalized, top-left origin). */
export const BROCHURE_QR_FRAME = {
  left: 0.618,
  right: 0.908,
  top: 0.064,
  /** Top of “Scan to unlock your stay”. */
  captionTop: 0.288,
} as const;

/** Empty lower-left phone slot from the original templates (normalized, top-left origin). */
export const BROCHURE_PHONE_SLOT = {
  left: 0.098,
  right: 0.443,
  top: 0.362,
  bottom: 0.808,
} as const;

/** QR width as a fraction of page width; height is the same physical size (square). */
export const BROCHURE_QR_WIDTH_FRACTION = 0.23;

export const PHONE_SCREEN_WIDTH = 390;
export const PHONE_SCREEN_HEIGHT = 844;
export const PHONE_BEZEL = 6;
export const PHONE_FRAME_WIDTH = PHONE_SCREEN_WIDTH + PHONE_BEZEL * 2;
export const PHONE_FRAME_HEIGHT = PHONE_SCREEN_HEIGHT + PHONE_BEZEL * 2;

export function brochurePageSize(format: BrochureFormat): { width: number; height: number } {
  if (format === 'A5') {
    return { width: 419.52757, height: 595.2756 };
  }
  return { width: 595.2756, height: 841.8898 };
}

/** Convert a top-left normalized rect into PDF user space (origin bottom-left). */
export function pdfRectFromTopNormalized(
  pageWidth: number,
  pageHeight: number,
  left: number,
  top: number,
  width: number,
  height: number
): PdfRect {
  const w = width * pageWidth;
  const h = height * pageHeight;
  return {
    x: left * pageWidth,
    y: pageHeight - top * pageHeight - h,
    width: w,
    height: h,
  };
}

/** Square listing QR, centered in the blank frame and sitting above the scan caption. */
export function listingQrPdfRect(pageWidth: number, pageHeight: number): PdfRect {
  const size = pageWidth * BROCHURE_QR_WIDTH_FRACTION;
  const cardLeft = BROCHURE_QR_FRAME.left * pageWidth;
  const cardRight = BROCHURE_QR_FRAME.right * pageWidth;
  const x = cardLeft + (cardRight - cardLeft - size) / 2;
  const bandTop = BROCHURE_QR_FRAME.top * pageHeight;
  const bandBottom = BROCHURE_QR_FRAME.captionTop * pageHeight;
  const yFromTop = bandTop + Math.max(0, (bandBottom - bandTop - size) / 2);
  return {
    x,
    y: pageHeight - yFromTop - size,
    width: size,
    height: size,
  };
}

/** Contain a phone mockup in the empty lower-left slot without stretching. */
export function phoneMockupPdfRect(
  pageWidth: number,
  pageHeight: number,
  mockupWidth: number,
  mockupHeight: number
): PdfRect {
  const slotLeft = BROCHURE_PHONE_SLOT.left * pageWidth;
  const slotRight = BROCHURE_PHONE_SLOT.right * pageWidth;
  const slotTop = BROCHURE_PHONE_SLOT.top * pageHeight;
  const slotBottom = BROCHURE_PHONE_SLOT.bottom * pageHeight;
  const slotW = slotRight - slotLeft;
  const slotH = slotBottom - slotTop;
  const scale = Math.min(slotW / mockupWidth, slotH / mockupHeight);
  const width = mockupWidth * scale;
  const height = mockupHeight * scale;
  const x = slotLeft + (slotW - width) / 2;
  const yFromTop = slotTop + (slotH - height) / 2;
  return {
    x,
    y: pageHeight - yFromTop - height,
    width,
    height,
  };
}

export function sanitizeBrochureSlug(value: string | null | undefined, fallback: string): string {
  const slug = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  return slug || fallback;
}

export function listingBrochureFilename(
  propertySlug: string | null | undefined,
  listingSlug: string | null | undefined,
  format: BrochureFormat
): string {
  const property = sanitizeBrochureSlug(propertySlug, 'property');
  const listing = sanitizeBrochureSlug(listingSlug, 'listing');
  return `vailo-${property}-${listing}-brochure-${format}.pdf`;
}
