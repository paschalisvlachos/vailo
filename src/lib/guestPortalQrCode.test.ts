import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BROCHURE_QR_MARGIN_MODULES,
  GENERIC_QR_MARGIN_MODULES,
} from './guestPortalQrCode';

describe('QR quiet zone', () => {
  it('keeps generic QR codes at two modules and printed brochures at four', () => {
    expect(GENERIC_QR_MARGIN_MODULES).toBe(2);
    expect(BROCHURE_QR_MARGIN_MODULES).toBeGreaterThanOrEqual(4);

    const helper = readFileSync(path.resolve(__dirname, './guestPortalQrCode.ts'), 'utf8');
    expect(helper).toContain('options.margin ?? GENERIC_QR_MARGIN_MODULES');

    const brochure = readFileSync(path.resolve(__dirname, './listingBrochure.ts'), 'utf8');
    expect(brochure).toContain('margin: BROCHURE_QR_MARGIN_MODULES');
  });
});
