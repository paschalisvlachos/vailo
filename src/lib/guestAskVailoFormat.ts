export type AskVailoAction = 'book' | 'local';

export type AskVailoInlinePart =
  | { type: 'text'; text: string }
  | { type: 'action'; action: AskVailoAction; label: string };

export type AskVailoBlock =
  | { type: 'paragraph'; parts: AskVailoInlinePart[] }
  | { type: 'items'; items: { title: string; detail: string }[] };

const ACTION_PATTERNS: Array<{ action: AskVailoAction; pattern: RegExp }> = [
  {
    action: 'book',
    pattern:
      /Book\s*&\s*Arrange(?:\s*\(Experiences\))?|Book and Arrange(?:\s*\(Experiences\))?/gi,
  },
  {
    action: 'local',
    pattern: /Live like a local/gi,
  },
];

export function stripAskVailoMarkdown(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/^\s*[*•]\s+/gm, '')
    .trim();
}

function isListLine(line: string): boolean {
  return /^\s*(?:[-*•]|\d+[.)])\s+\S/.test(line);
}

function isTitledDetailLine(line: string): boolean {
  const clean = stripAskVailoMarkdown(line);
  const parts = clean.split(/\s+[—–]\s+/);
  return parts.length >= 2 && parts[0].length >= 3 && parts[0].length <= 90;
}

function parseListItem(line: string): { title: string; detail: string } {
  const raw = stripAskVailoMarkdown(line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, ''));
  const dashed = raw.split(/\s+[—–]\s+/);
  if (dashed.length >= 2 && dashed[0].length <= 90) {
    return { title: dashed[0].trim(), detail: dashed.slice(1).join(' — ').trim() };
  }
  const colon = raw.match(/^(.{3,90}?):\s+(.+)$/);
  if (colon) {
    return { title: colon[1].trim(), detail: colon[2].trim() };
  }
  return { title: raw, detail: '' };
}

export function splitAskVailoActions(text: string): AskVailoInlinePart[] {
  const matches: Array<{ start: number; end: number; action: AskVailoAction; label: string }> = [];
  for (const { action, pattern } of ACTION_PATTERNS) {
    pattern.lastIndex = 0;
    let match = pattern.exec(text);
    while (match) {
      matches.push({
        start: match.index,
        end: match.index + match[0].length,
        action,
        label: match[0],
      });
      match = pattern.exec(text);
    }
  }
  matches.sort((a, b) => a.start - b.start);

  const parts: AskVailoInlinePart[] = [];
  let cursor = 0;
  for (const match of matches) {
    if (match.start < cursor) continue;
    if (match.start > cursor) {
      parts.push({ type: 'text', text: text.slice(cursor, match.start) });
    }
    parts.push({ type: 'action', action: match.action, label: match.label });
    cursor = match.end;
  }
  if (cursor < text.length) parts.push({ type: 'text', text: text.slice(cursor) });
  return parts.length ? parts : [{ type: 'text', text }];
}

export function parseAskVailoReply(text: string): AskVailoBlock[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: AskVailoBlock[] = [];
  let paragraph: string[] = [];
  let items: { title: string; detail: string }[] = [];

  const flushParagraph = () => {
    const joined = stripAskVailoMarkdown(paragraph.join(' ').replace(/\s+/g, ' '));
    paragraph = [];
    if (joined) blocks.push({ type: 'paragraph', parts: splitAskVailoActions(joined) });
  };
  const flushItems = () => {
    if (items.length) blocks.push({ type: 'items', items });
    items = [];
  };

  for (const line of lines) {
    if (!line.trim()) {
      flushParagraph();
      flushItems();
      continue;
    }
    if (isListLine(line) || isTitledDetailLine(line)) {
      flushParagraph();
      items.push(parseListItem(line));
      continue;
    }
    flushItems();
    paragraph.push(line.trim());
  }
  flushParagraph();
  flushItems();
  return blocks;
}

export function askVailoReplyActions(text: string): AskVailoAction[] {
  const found = new Set<AskVailoAction>();
  for (const block of parseAskVailoReply(text)) {
    if (block.type !== 'paragraph') continue;
    for (const part of block.parts) {
      if (part.type === 'action') found.add(part.action);
    }
  }
  if (/book|excursion|experience/i.test(text) && /book\s*&\s*arrange|experiences/i.test(text)) {
    found.add('book');
  }
  return [...found];
}
