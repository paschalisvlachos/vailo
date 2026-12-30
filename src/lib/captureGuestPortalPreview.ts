import { toPng } from 'html-to-image';
import { fetchBrochureListingImageCallable } from './guestPortalCallables';
import {
  PHONE_BEZEL,
  PHONE_FRAME_HEIGHT,
  PHONE_FRAME_WIDTH,
  PHONE_SCREEN_HEIGHT,
  PHONE_SCREEN_WIDTH,
} from './listingBrochureLayout';

const CAPTURE_TIMEOUT_MS = 40000;
const POLL_MS = 200;

export type CaptureGuestPortalPreviewOptions = {
  previewUrl: string;
  propertyId: string;
  listingId: string;
  timeoutMs?: number;
};

type BrochureImageContext = {
  propertyId: string;
  listingId: string;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read image data.'));
    reader.readAsDataURL(blob);
  });
}

function localStorageProxyUrl(src: string): string | null {
  if (!import.meta.env.DEV) return null;
  try {
    const url = new URL(src, window.location.origin);
    if (url.hostname !== 'firebasestorage.googleapis.com') return null;
    return `/__fs${url.pathname}${url.search}`;
  } catch {
    return null;
  }
}

async function fetchBlobAsDataUrl(src: string): Promise<string | null> {
  try {
    const response = await fetch(src, { mode: 'cors', credentials: 'omit', cache: 'force-cache' });
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.type.startsWith('image/') && blob.type !== 'application/octet-stream' && blob.type !== '') {
      return null;
    }
    return blobToDataUrl(blob);
  } catch {
    return null;
  }
}

async function fetchImageAsDataUrl(
  src: string,
  listing: BrochureImageContext
): Promise<string | null> {
  const proxy = localStorageProxyUrl(src);
  if (proxy) {
    const proxied = await fetchBlobAsDataUrl(proxy);
    if (proxied) return proxied;
  }

  const direct = await fetchBlobAsDataUrl(src);
  if (direct) return direct;

  if (/^https:\/\/(firebasestorage\.googleapis\.com|storage\.googleapis\.com)\//i.test(src)) {
    try {
      const payload = await fetchBrochureListingImageCallable(
        src,
        listing.propertyId,
        listing.listingId
      );
      if (payload?.dataBase64) {
        const type = payload.contentType?.startsWith('image/') ? payload.contentType : 'image/jpeg';
        return `data:${type};base64,${payload.dataBase64}`;
      }
    } catch {
      return null;
    }
  }
  return null;
}

function isInlineSafeSrc(src: string): boolean {
  return (
    !src ||
    src.startsWith('data:') ||
    src.startsWith('blob:') ||
    src.startsWith(window.location.origin) ||
    src.startsWith('/')
  );
}

async function inlineDocumentImages(
  doc: Document,
  listing: BrochureImageContext
): Promise<void> {
  const images = Array.from(doc.images);
  await Promise.all(
    images.map(async (img) => {
      const src = img.currentSrc || img.src;
      if (!src || src.startsWith('data:') || src.startsWith('blob:')) return;
      const dataUrl = await fetchImageAsDataUrl(src, listing);
      if (dataUrl) {
        img.src = dataUrl;
        img.removeAttribute('srcset');
        return;
      }
      if (!isInlineSafeSrc(src)) {
        throw new Error('Could not load listing photos for the brochure.');
      }
    })
  );
}

function imagesReady(doc: Document): boolean {
  return Array.from(doc.images).every((img) => img.complete);
}

function portalErrorMessage(doc: Document): string | null {
  const text = (doc.body?.innerText || '').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  if (/something went wrong/i.test(text) || /sign in to the vailo admin/i.test(text)) {
    const detail = text.replace(/^.*?something went wrong\s*/i, '').trim();
    return detail || 'The guest portal preview could not be loaded.';
  }
  return null;
}

function viewportMetrics(doc: Document) {
  const view = doc.defaultView;
  const html = doc.documentElement;
  const hero =
    doc.querySelector('[data-guest-portal-home] img') ||
    doc.querySelector('[data-guest-portal-home]');
  const nav = doc.querySelector('nav[aria-label="Guest portal navigation"]');
  const heroBox = hero?.getBoundingClientRect();
  const navBox = nav?.getBoundingClientRect();
  return {
    innerWidth: view?.innerWidth ?? 0,
    innerHeight: view?.innerHeight ?? 0,
    clientWidth: html.clientWidth,
    clientHeight: html.clientHeight,
    dpr: view?.devicePixelRatio ?? 1,
    gutter: (view?.innerWidth ?? 0) - html.clientWidth,
    heroWidth: heroBox?.width ?? 0,
    heroRight: heroBox?.right ?? 0,
    navBottom: navBox?.bottom ?? 0,
    navTop: navBox?.top ?? 0,
    scrollHeight: html.scrollHeight,
  };
}

function portalLooksReady(doc: Document): boolean {
  const home = doc.querySelector('[data-guest-portal-home]');
  const heading = doc.querySelector('h1');
  const nav = doc.querySelector('nav[aria-label="Guest portal navigation"]');
  if (!home || !heading || !nav) return false;
  const text = (heading.textContent || '').trim();
  if (!text) return false;
  if (!imagesReady(doc)) return false;
  const metrics = viewportMetrics(doc);
  if (metrics.clientWidth < PHONE_SCREEN_WIDTH - 0.5) return false;
  if (metrics.heroWidth < PHONE_SCREEN_WIDTH - 1) return false;
  if (Math.abs(metrics.navBottom - metrics.innerHeight) > 2) return false;
  return true;
}

async function waitForPortalReady(iframe: HTMLIFrameElement, timeoutMs: number): Promise<Document> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const doc = iframe.contentDocument;
    if (doc) {
      const previewError = portalErrorMessage(doc);
      if (previewError) throw new Error(previewError);
    }
    if (doc && portalLooksReady(doc)) {
      try {
        await doc.fonts?.ready;
      } catch {
        /* ignore */
      }
      await sleep(350);
      const laterError = portalErrorMessage(doc);
      if (laterError) throw new Error(laterError);
      if (!portalLooksReady(doc)) continue;
      const first = viewportMetrics(doc);
      await sleep(250);
      if (!portalLooksReady(doc)) continue;
      const second = viewportMetrics(doc);
      if (
        first.scrollHeight === second.scrollHeight &&
        first.heroWidth === second.heroWidth &&
        first.navBottom === second.navBottom
      ) {
        return doc;
      }
    }
    await sleep(POLL_MS);
  }
  throw new Error('The guest portal preview did not finish loading.');
}

function createHiddenPreviewFrame(url: string): HTMLIFrameElement {
  const iframe = document.createElement('iframe');
  iframe.title = 'Brochure guest portal capture';
  iframe.setAttribute('aria-hidden', 'true');
  iframe.tabIndex = -1;
  iframe.src = url;
  iframe.width = String(PHONE_SCREEN_WIDTH);
  iframe.height = String(PHONE_SCREEN_HEIGHT);
  iframe.style.cssText = [
    'position:fixed',
    'left:-14000px',
    'top:0',
    `width:${PHONE_SCREEN_WIDTH}px`,
    `height:${PHONE_SCREEN_HEIGHT}px`,
    'border:0',
    'opacity:1',
    'pointer-events:none',
    'z-index:-1',
    'overflow:hidden',
    'background:#F7F7F5',
  ].join(';');
  document.body.appendChild(iframe);
  return iframe;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
) {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

async function wrapScreenshotInPhoneFrame(screenshotDataUrl: string): Promise<Uint8Array> {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read the guest portal screenshot.'));
    img.src = screenshotDataUrl;
  });

  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = PHONE_FRAME_WIDTH * scale;
  canvas.height = PHONE_FRAME_HEIGHT * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not supported in this browser.');
  ctx.scale(scale, scale);

  ctx.fillStyle = '#111827';
  roundRect(ctx, 0, 0, PHONE_FRAME_WIDTH, PHONE_FRAME_HEIGHT, 32);
  ctx.fill();

  ctx.save();
  roundRect(
    ctx,
    PHONE_BEZEL,
    PHONE_BEZEL,
    PHONE_SCREEN_WIDTH,
    PHONE_SCREEN_HEIGHT,
    26
  );
  ctx.clip();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(PHONE_BEZEL, PHONE_BEZEL, PHONE_SCREEN_WIDTH, PHONE_SCREEN_HEIGHT);
  ctx.drawImage(image, PHONE_BEZEL, PHONE_BEZEL, PHONE_SCREEN_WIDTH, PHONE_SCREEN_HEIGHT);
  ctx.restore();

  ctx.fillStyle = '#111827';
  const notchW = 88;
  const notchH = 16;
  const notchX = (PHONE_FRAME_WIDTH - notchW) / 2;
  roundRect(ctx, notchX, 6, notchW, notchH, 10);
  ctx.fill();

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((next) => {
      if (next) resolve(next);
      else reject(new Error('Could not encode the phone mockup.'));
    }, 'image/png');
  });
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Render the selected listing’s authorized admin preview in a 390×844 iframe
 * and return a phone-framed PNG. Uses the existing admin preview session flow.
 */
export async function captureGuestPortalPhoneMockup(
  options: CaptureGuestPortalPreviewOptions
): Promise<Uint8Array> {
  const timeoutMs = options.timeoutMs ?? CAPTURE_TIMEOUT_MS;
  const iframe = createHiddenPreviewFrame(options.previewUrl);
  try {
    const doc = await waitForPortalReady(iframe, timeoutMs);
    const target = (doc.documentElement as HTMLElement | null) || (doc.body as HTMLElement | null);
    if (!target) throw new Error('Guest portal preview is empty.');
    const metrics = viewportMetrics(doc);
    if (
      Math.abs(metrics.clientWidth - PHONE_SCREEN_WIDTH) > 0.5 ||
      Math.abs(metrics.innerWidth - PHONE_SCREEN_WIDTH) > 0.5 ||
      Math.abs(metrics.innerHeight - PHONE_SCREEN_HEIGHT) > 0.5
    ) {
      throw new Error(
        `Guest portal capture viewport was ${metrics.innerWidth}×${metrics.innerHeight} (client ${metrics.clientWidth}), expected ${PHONE_SCREEN_WIDTH}×${PHONE_SCREEN_HEIGHT}.`
      );
    }
    if (metrics.gutter > 0) {
      throw new Error('Guest portal capture still has a scrollbar gutter.');
    }
    if (metrics.heroWidth < PHONE_SCREEN_WIDTH - 1) {
      throw new Error('The villa photo does not fill the phone width.');
    }

    const listing = { propertyId: options.propertyId, listingId: options.listingId };
    const capture = async () => {
      await inlineDocumentImages(doc, listing);
      await Promise.all(
        Array.from(doc.images).map(
          (img) =>
            img.complete ||
            new Promise<void>((resolve) => {
              img.onload = () => resolve();
              img.onerror = () => resolve();
            })
        )
      );
      const dataUrl = await toPng(target, {
        cacheBust: false,
        pixelRatio: 2,
        width: PHONE_SCREEN_WIDTH,
        height: PHONE_SCREEN_HEIGHT,
        backgroundColor: '#F7F7F5',
      });
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Could not read the guest portal screenshot.'));
        img.src = dataUrl;
      });
      if (image.naturalWidth !== PHONE_SCREEN_WIDTH * 2 || image.naturalHeight !== PHONE_SCREEN_HEIGHT * 2) {
        throw new Error(
          `Guest portal screenshot was ${image.naturalWidth}×${image.naturalHeight}, expected ${PHONE_SCREEN_WIDTH * 2}×${PHONE_SCREEN_HEIGHT * 2}.`
        );
      }
      return dataUrl;
    };

    let screenshot: string;
    try {
      screenshot = await capture();
    } catch (firstError) {
      try {
        screenshot = await capture();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(firstError);
        if (/taint|security|cross-origin|cors|image could not be loaded|listing photos/i.test(message)) {
          throw new Error('Could not capture listing photos for the brochure.', { cause: error });
        }
        throw new Error(message || 'Could not capture the mobile guest portal.', { cause: error });
      }
    }

    if (!screenshot || screenshot.length < 1000) {
      throw new Error('Guest portal screenshot was empty.');
    }
    return wrapScreenshotInPhoneFrame(screenshot);
  } finally {
    iframe.remove();
  }
}
