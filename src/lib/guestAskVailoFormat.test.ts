import { describe, expect, it } from 'vitest';
import {
  parseAskVailoReply,
  splitAskVailoActions,
  stripAskVailoMarkdown,
} from './guestAskVailoFormat';

describe('Ask Vailo reply formatting', () => {
  it('strips markdown asterisks from titles', () => {
    expect(stripAskVailoMarkdown('* **Balos Lagoon & Gramvousa Island Private Yacht Cruise**')).toBe(
      'Balos Lagoon & Gramvousa Island Private Yacht Cruise'
    );
  });

  it('turns markdown lists into titled cards', () => {
    const blocks = parseAskVailoReply(
      [
        "I'd be glad to help.",
        '',
        '* **Daily Sailing Boat Cruise** (Mikros Naftilos): 8-hour group cruise from €120.',
        '* **Private Yacht Cruise**: 7 hours, €1,500 total.',
        '',
        'Open **Book & Arrange (Experiences)** to request a booking.',
      ].join('\n')
    );

    expect(blocks[0]).toMatchObject({ type: 'paragraph' });
    expect(blocks[1]).toEqual({
      type: 'items',
      items: [
        {
          title: 'Daily Sailing Boat Cruise (Mikros Naftilos)',
          detail: '8-hour group cruise from €120.',
        },
        { title: 'Private Yacht Cruise', detail: '7 hours, €1,500 total.' },
      ],
    });
    const last = blocks[2];
    expect(last?.type).toBe('paragraph');
    if (last?.type === 'paragraph') {
      expect(last.parts.some((part) => part.type === 'action' && part.action === 'book')).toBe(true);
    }
  });

  it('turns plain title-detail lines into cards', () => {
    const blocks = parseAskVailoReply(
      [
        'Here are the experiences you can explore:',
        '',
        'Balos Lagoon Cruise — A 7-hour private escape.',
        'Daily Sailing — An 8-hour group trip.',
      ].join('\n')
    );
    expect(blocks[1]).toEqual({
      type: 'items',
      items: [
        { title: 'Balos Lagoon Cruise', detail: 'A 7-hour private escape.' },
        { title: 'Daily Sailing', detail: 'An 8-hour group trip.' },
      ],
    });
  });

  it('finds Book and Arrange mentions for action chips', () => {
    const parts = splitAskVailoActions('Please open Book & Arrange (Experiences) to book.');
    expect(parts).toEqual([
      { type: 'text', text: 'Please open ' },
      { type: 'action', action: 'book', label: 'Book & Arrange (Experiences)' },
      { type: 'text', text: ' to book.' },
    ]);
  });
});
