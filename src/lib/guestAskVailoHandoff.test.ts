import { describe, expect, it } from 'vitest';
import {
  askVailoExcursionListingKey,
  listingKeysFromExcursionCards,
} from './guestAskVailoHandoff';

describe('Ask Vailo result handoff', () => {
  it('builds stable excursion listing keys', () => {
    expect(askVailoExcursionListingKey('p1', 'sail-1')).toBe('p1/sail-1');
    expect(askVailoExcursionListingKey('', 'sail-1')).toBe('');
  });

  it('keeps unique listing keys from Ask Vailo excursion cards', () => {
    expect(
      listingKeysFromExcursionCards([
        { listingKey: 'p1/sail-1' },
        { providerId: 'p2', id: 'hike-1' },
        { listingKey: 'p1/sail-1' },
      ])
    ).toEqual(['p1/sail-1', 'p2/hike-1']);
  });
});
