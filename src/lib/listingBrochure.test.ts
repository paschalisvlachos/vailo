import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
  brochurePageSize,
  listingBrochureFilename,
  listingQrPdfRect,
  pdfRectFromTopNormalized,
  phoneMockupPdfRect,
  PHONE_FRAME_HEIGHT,
  PHONE_FRAME_WIDTH,
} from './listingBrochureLayout';
import { composeListingBrochurePdf } from './listingBrochureCompose';

const templatesDir = path.resolve(__dirname, '../assets/print-templates');

function tinyPng(): Uint8Array {
  // 1×1 teal PNG
  return Uint8Array.from(
    atob(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    ),
    (c) => c.charCodeAt(0)
  );
}

describe('listingBrochureLayout', () => {
  it('converts top-origin normalized coordinates into PDF space', () => {
    const rect = pdfRectFromTopNormalized(200, 400, 0.1, 0.2, 0.3, 0.25);
    expect(rect.x).toBeCloseTo(20);
    expect(rect.width).toBeCloseTo(60);
    expect(rect.height).toBeCloseTo(100);
    expect(rect.y).toBeCloseTo(400 - 80 - 100);
  });

  it('places a square QR inside the blank frame for A4 and A5', () => {
    for (const format of ['A4', 'A5'] as const) {
      const page = brochurePageSize(format);
      const qr = listingQrPdfRect(page.width, page.height);
      expect(qr.width).toBeCloseTo(qr.height);
      expect(qr.width).toBeCloseTo(page.width * 0.23);
      expect(qr.x).toBeGreaterThan(page.width * 0.61);
      expect(qr.x + qr.width).toBeLessThan(page.width * 0.91);
      const top = page.height - qr.y - qr.height;
      expect(top).toBeGreaterThan(page.height * 0.064);
      expect(top + qr.height).toBeLessThan(page.height * 0.288);
    }
  });

  it('contains the phone mockup in the lower-left slot without stretching', () => {
    const page = brochurePageSize('A4');
    const phone = phoneMockupPdfRect(page.width, page.height, PHONE_FRAME_WIDTH, PHONE_FRAME_HEIGHT);
    expect(phone.width / phone.height).toBeCloseTo(PHONE_FRAME_WIDTH / PHONE_FRAME_HEIGHT);
    expect(phone.x).toBeGreaterThanOrEqual(page.width * 0.098 - 0.01);
    expect(phone.x + phone.width).toBeLessThanOrEqual(page.width * 0.443 + 0.01);
    const top = page.height - phone.y - phone.height;
    expect(top).toBeGreaterThanOrEqual(page.height * 0.362 - 0.01);
    expect(top + phone.height).toBeLessThanOrEqual(page.height * 0.808 + 0.01);
  });

  it('builds sanitized brochure filenames', () => {
    expect(listingBrochureFilename('Aegean Blue', 'Villa 1', 'A4')).toBe(
      'vailo-aegean-blue-villa-1-brochure-A4.pdf'
    );
    expect(listingBrochureFilename('', '', 'A5')).toBe('vailo-property-listing-brochure-A5.pdf');
  });
});

describe('composeListingBrochurePdf', () => {
  it('keeps original A4 and A5 page sizes after overlaying dynamic elements', async () => {
    const png = tinyPng();
    for (const format of ['A4', 'A5'] as const) {
      const file =
        format === 'A4'
          ? 'Vailo_Original_A4_Blank_QR_No_Phone.pdf'
          : 'Vailo_Original_A5_Blank_QR_No_Phone.pdf';
      const templateBytes = new Uint8Array(readFileSync(path.join(templatesDir, file)));
      const bytes = await composeListingBrochurePdf({
        templateBytes,
        qrPngBytes: png,
        phonePngBytes: png,
      });
      const pdf = await PDFDocument.load(bytes);
      const page = pdf.getPages()[0];
      const expected = brochurePageSize(format);
      expect(page.getSize().width).toBeCloseTo(expected.width, 1);
      expect(page.getSize().height).toBeCloseTo(expected.height, 1);
      expect(Buffer.from(bytes).includes(Buffer.from('/XObject'))).toBe(true);
    }
  });
});
