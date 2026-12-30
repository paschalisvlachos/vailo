import { PDFDocument } from 'pdf-lib';
import {
  listingQrPdfRect,
  phoneMockupPdfRect,
  PHONE_FRAME_HEIGHT,
  PHONE_FRAME_WIDTH,
} from './listingBrochureLayout';

export async function composeListingBrochurePdf(options: {
  templateBytes: ArrayBuffer | Uint8Array;
  qrPngBytes: Uint8Array;
  phonePngBytes: Uint8Array;
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(options.templateBytes);
  const page = pdf.getPages()[0];
  if (!page) throw new Error('Brochure template has no pages.');

  const { width: pageWidth, height: pageHeight } = page.getSize();
  const qrImage = await pdf.embedPng(options.qrPngBytes);
  const phoneImage = await pdf.embedPng(options.phonePngBytes);

  page.drawImage(qrImage, listingQrPdfRect(pageWidth, pageHeight));
  page.drawImage(
    phoneImage,
    phoneMockupPdfRect(pageWidth, pageHeight, PHONE_FRAME_WIDTH, PHONE_FRAME_HEIGHT)
  );

  // These original templates include incremental updates / C2PA metadata.
  // Object streams from pdf-lib's default save produce an invalid Root reference.
  return pdf.save({ useObjectStreams: false });
}
