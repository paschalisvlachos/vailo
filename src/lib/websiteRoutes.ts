/** Public marketing website pages served by the SPA (see `src/pages/website`). */
export const WEBSITE_PATHS = [
  '/',
  '/impact',
  '/features',
  '/pricing',
  '/tour-providers',
  '/contact',
  '/privacy',
  '/terms',
  '/buy',
] as const;

/** True for public marketing pages (no auth, so the app shell should not wait for Firebase Auth). */
export function isWebsitePathname(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return (WEBSITE_PATHS as readonly string[]).includes(clean);
}

/**
 * Apex `vailo.app` 301-redirects to `www.vailo.app`. Browsers turn redirected POSTs into GETs,
 * so Hosting APIs must be called on www (or relative when already on www / localhost).
 */
export function websiteApiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  if (typeof window === 'undefined') return normalized;
  if (window.location.hostname === 'vailo.app') {
    return `https://www.vailo.app${normalized}`;
  }
  return normalized;
}
