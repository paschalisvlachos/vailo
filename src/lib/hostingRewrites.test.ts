import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  isSpaRewrite,
  matchHostingRewrite,
  type HostingRewrite,
} from './hostingRewrites';

const firebaseJson = JSON.parse(
  readFileSync(path.resolve(__dirname, '../../firebase.json'), 'utf8')
) as {
  hosting: { trailingSlash?: boolean; rewrites: HostingRewrite[] };
};

const rewrites = firebaseJson.hosting.rewrites;
const trailingSlash = firebaseJson.hosting.trailingSlash === true;

function spa(pathname: string) {
  return isSpaRewrite(matchHostingRewrite(pathname, rewrites, { trailingSlash }));
}

describe('firebase.json hosting rewrites', () => {
  it('does not restore a catch-all SPA rewrite', () => {
    expect(rewrites.some((rewrite) => rewrite.source === '**' || rewrite.source === '/**')).toBe(
      false
    );
    expect(rewrites.some((rewrite) => rewrite.source === '/*/*')).toBe(true);
    expect(rewrites.some((rewrite) => rewrite.source.includes(':'))).toBe(false);
    expect(firebaseJson.hosting.trailingSlash).toBe(false);
  });

  it('serves every public marketing and partner route, including trailing slashes', () => {
    for (const route of [
      '/',
      '/impact',
      '/features',
      '/pricing',
      '/tour-providers',
      '/contact',
      '/privacy',
      '/terms',
      '/buy',
      '/partner-agreement',
      '/pricing/',
      '/buy/',
    ]) {
      expect(spa(route), route).toBe(true);
    }
  });

  it('serves admin, guest, and legacy nested deep links', () => {
    for (const route of [
      '/admin',
      '/admin/',
      '/admin/properties',
      '/admin/properties/abc/types',
      '/admin/billing',
      '/admin/legal',
      '/admin/settings',
      '/admin/add-property',
      '/admin/add-owner',
      '/admin/reset-password',
      '/properties',
      '/properties/abc/types',
      '/owners',
      '/owners/xyz/edit',
      '/knowledge',
      '/knowledge/web',
      '/area',
      '/area/greece/naxos/local-gems',
      '/billing',
      '/billing/',
      '/billing/report',
      '/legal',
      '/legal/documents',
      '/settings',
      '/settings/account',
      '/add-property',
      '/add-property/setup',
      '/add-owner',
      '/add-owner/new',
      '/vailo-demo/villa-vailo',
      '/vailo-demo/villa-vailo/',
      '/vailo-demo/villa-santa',
    ]) {
      expect(spa(route), route).toBe(true);
    }
  });

  it('leaves unmatched paths without an SPA rewrite so Hosting can 404', () => {
    for (const route of [
      '/nonexistent-qa',
      '/this/path/does-not-exist',
      '/admin-not-a-route-extra/too/many',
      '/favicon-missing-route',
    ]) {
      expect(spa(route), route).toBe(false);
    }
  });
});
