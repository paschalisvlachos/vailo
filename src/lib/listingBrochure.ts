import a4TemplateUrl from '../assets/print-templates/Vailo_Original_A4_Blank_QR_No_Phone.pdf?url';
import a5TemplateUrl from '../assets/print-templates/Vailo_Original_A5_Blank_QR_No_Phone.pdf?url';
import { captureGuestPortalPhoneMockup } from './captureGuestPortalPreview';
import { buildAdminGuestPortalPreviewUrl } from './guestAccess';
import { BROCHURE_QR_MARGIN_MODULES, generateQrCodePngDataUrl } from './guestPortalQrCode';
import { formatGuestSlug, getTypePublicSlug } from './guestPortalSlug';
import { composeListingBrochurePdf } from './listingBrochureCompose';
import { listingBrochureFilename, type BrochureFormat } from './listingBrochureLayout';

export type { BrochureFormat };

export type ListingBrochureRequest = {
  propertyId: string;
  listingId: string;
  propertySlug: string | null | undefined;
  listing: {
    urlSlug?: string | null;
    typeSlug?: string | null;
    propertyTypeName?: string | null;
  };
  publicGuestUrl: string;
  format: BrochureFormat;
};

const QR_CARD_FILL = '#F7F5F0';
const QR_DARK = '#051F26';

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(',');
  const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function fetchTemplateBytes(format: BrochureFormat): Promise<ArrayBuffer> {
  const url = format === 'A5' ? a5TemplateUrl : a4TemplateUrl;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not load the ${format} brochure template.`);
  }
  return response.arrayBuffer();
}

function triggerPdfDownload(bytes: Uint8Array, filename: string) {
  const blob = new Blob([new Uint8Array(bytes)], {
    type: 'application/pdf',
  });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

export async function generateListingBrochurePdf(
  request: ListingBrochureRequest
): Promise<{ bytes: Uint8Array; filename: string }> {
  const propertySlug = formatGuestSlug(request.propertySlug);
  const listingSlug = getTypePublicSlug(request.listing);
  if (!propertySlug || !listingSlug) {
    throw new Error('Set property and listing URL slugs before downloading a brochure.');
  }
  if (!request.publicGuestUrl) {
    throw new Error('Set property and listing URL slugs before downloading a brochure.');
  }

  const previewUrl = buildAdminGuestPortalPreviewUrl(
    window.location.origin,
    propertySlug,
    listingSlug,
    request.listingId,
    { mobileFrame: true, brochureCapture: true }
  );

  const [templateBytes, qrDataUrl, phonePngBytes] = await Promise.all([
    fetchTemplateBytes(request.format),
    generateQrCodePngDataUrl(request.publicGuestUrl, {
      width: 1024,
      errorCorrectionLevel: 'H',
      darkColor: QR_DARK,
      lightColor: QR_CARD_FILL,
      margin: BROCHURE_QR_MARGIN_MODULES,
    }),
    captureGuestPortalPhoneMockup({
      previewUrl,
      propertyId: request.propertyId,
      listingId: request.listingId,
    }),
  ]);

  const bytes = await composeListingBrochurePdf({
    templateBytes,
    qrPngBytes: dataUrlToBytes(qrDataUrl),
    phonePngBytes,
  });

  return {
    bytes,
    filename: listingBrochureFilename(propertySlug, listingSlug, request.format),
  };
}

export async function downloadListingBrochure(request: ListingBrochureRequest): Promise<void> {
  const { bytes, filename } = await generateListingBrochurePdf(request);
  if (!bytes.byteLength) {
    throw new Error('Brochure generation produced an empty file.');
  }
  triggerPdfDownload(bytes, filename);
}
