import { describe, expect, it } from 'vitest';
import { guestHomeTilesAreEqual, sharedGuestHomeTileHeight } from './guestHomeTiles';

describe('guest home tiles', () => {
  it('treats four matching tiles as equal within 1 CSS pixel', () => {
    expect(
      guestHomeTilesAreEqual([
        { width: 163.27, height: 208 },
        { width: 163.4, height: 207.6 },
        { width: 163.1, height: 208.2 },
        { width: 163.27, height: 208 },
      ])
    ).toBe(true);
  });

  it('rejects the previous row-height mismatch', () => {
    expect(
      guestHomeTilesAreEqual([
        { width: 163.27, height: 207.88 },
        { width: 163.27, height: 207.88 },
        { width: 163.27, height: 168 },
        { width: 163.27, height: 168 },
      ])
    ).toBe(false);
  });

  it('uses the tallest card as the shared height', () => {
    expect(sharedGuestHomeTileHeight([140, 148.2, 140, 145])).toBe(149);
  });

  it('keeps compact tiles at the 140px floor when content is shorter', () => {
    expect(sharedGuestHomeTileHeight([120, 132, 128, 136])).toBe(140);
  });
});
