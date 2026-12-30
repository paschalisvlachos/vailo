/** Firebase Hosting rewrite matching used to audit firebase.json against SPA routes. */

export type HostingRewrite = {
  source: string;
  destination?: string;
  function?: unknown;
};

export function hostingGlobToRegExp(source: string): RegExp {
  const escaped = source
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '<<<GLOBSTAR>>>')
    .replace(/\*/g, '[^/]+')
    .replace(/:([A-Za-z0-9_]+)/g, ':$1')
    .replace(/<<<GLOBSTAR>>>/g, '.*');
  return new RegExp(`^${escaped}$`);
}

export function normalizeHostingPath(pathname: string, trailingSlash = false): string {
  const path = pathname.split('?')[0] || '/';
  if (!trailingSlash && path.length > 1 && path.endsWith('/')) {
    return path.replace(/\/+$/, '') || '/';
  }
  return path || '/';
}

export function matchHostingRewrite(
  pathname: string,
  rewrites: HostingRewrite[],
  options?: { trailingSlash?: boolean }
): HostingRewrite | null {
  const path = normalizeHostingPath(pathname, options?.trailingSlash === true);
  for (const rewrite of rewrites) {
    if (hostingGlobToRegExp(rewrite.source).test(path)) return rewrite;
  }
  return null;
}

export function isSpaRewrite(rewrite: HostingRewrite | null): boolean {
  return rewrite?.destination === '/app/index.html';
}
