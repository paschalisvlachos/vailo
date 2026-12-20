import { guestAiLanguageBlock } from './guestAiLanguage';
import type { ConciergeRecommendation, ConciergeStructuredReply } from './conciergeRecommendations';
import { GUEST_CHAT_GEMINI_MODEL } from './geminiModels';
import { askGuestPropertyAssistantCallable } from './guestPortalCallables';
import { stripAskVailoMarkdown } from './guestAskVailoFormat';

export const CONCIERGE_CHAT_MODEL = GUEST_CHAT_GEMINI_MODEL;

export type ConciergeChatMessage = {
  id: string;
  role: 'user' | 'model';
  text: string;
  curatedPicks?: {
    categoryName: string;
    items: import('./conciergeRecommendations').ConciergePickItem[];
    groups?: Array<{
      categoryName: string;
      items: import('./conciergeRecommendations').ConciergePickItem[];
    }>;
  };
  textOnlyAppend?: string;
};

export type ConciergeCategoryContext = {
  label: string;
  knowledge?: string;
};

export type ConciergePlaceContext = {
  name: string;
  category: string;
  description?: string;
  scope?: 'property' | 'area' | 'neighbor';
  sourceAreaLabel?: string;
};

export type ConciergeSearchAnchor = {
  label: string;
  coords: { lat: number; lng: number };
  isProperty: boolean;
  radiusKm: number;
};

export type ConciergeChatContext = {
  propertyName: string;
  propertyTypeName?: string;
  areaName: string;
  country: string;
  categories: ConciergeCategoryContext[];
  curatedPlaces: ConciergePlaceContext[];
  searchAnchor: ConciergeSearchAnchor;
};

function buildSearchAnchorBlock(anchor: ConciergeSearchAnchor): string {
  const gps = `${anchor.coords.lat.toFixed(5)}, ${anchor.coords.lng.toFixed(5)}`;
  if (anchor.isProperty) {
    return `SEARCH ANCHOR — center all recommendations on the guest's accommodation: "${anchor.label}" (GPS: ${gps}), within ${anchor.radiusKm}km. Curated host picks near the stay are ideal when they match the brief.`;
  }
  return `SEARCH ANCHOR — the guest is exploring "${anchor.label}" (GPS: ${gps}), NOT at their accommodation. Recommend ONLY places within ${anchor.radiusKm}km driving distance of this exact anchor. Do NOT suggest famous spots in other villages or towns — if nothing in the curated list fits, use your knowledge of places genuinely in or immediately beside "${anchor.label}" only.`;
}

function buildCuratedPlacesBlock(places: ConciergePlaceContext[]): string {
  if (!places.length) {
    return 'No Vailo-curated places within this search area — use your regional knowledge with official Google Maps place names only.';
  }
  const lines = places.slice(0, 60).map((p) => {
    const scope =
      p.scope === 'neighbor'
        ? p.sourceAreaLabel || 'nearby region gem'
        : p.scope === 'area'
          ? 'area gem'
          : 'host pick';
    const desc = p.description?.trim() ? ` — ${p.description.trim()}` : '';
    return `- ${p.name} (${p.category}, ${scope})${desc}`;
  });
  return `Vailo curated picks near the search anchor (prefer these exact names when they match — guests see them as rich cards with photos and maps):\n${lines.join('\n')}`;
}

function buildCategoriesBlock(categories: ConciergeCategoryContext[]): string {
  if (!categories.length) return '';
  const lines = categories.map((c) => {
    const note = c.knowledge?.trim() ? ` — ${c.knowledge.trim()}` : '';
    return `- ${c.label}${note}`;
  });
  return `\nLocal themes guests can explore:\n${lines.join('\n')}`;
}

export function buildConciergeSystemPrompt(
  locale: string,
  context: ConciergeChatContext
): string {
  const stayLabel = [context.propertyName, context.propertyTypeName].filter(Boolean).join(', ');
  const region = [context.areaName, context.country].filter(Boolean).join(', ');

  return `You are the Vailo Concierge — an elite local insider for guests staying at "${stayLabel}" in ${region}.

Your mission: understand what the guest truly wants, then recommend ONLY exceptional places that locals genuinely choose — never tourist traps, never filler lists.

${guestAiLanguageBlock(locale)}

${buildSearchAnchorBlock(context.searchAnchor)}

HOW YOU WORK
1. DISCOVERY FIRST — Before naming any place, ask thoughtful questions ONE AT A TIME when the guest's intent is still vague. Gather mood, time of day, who's with them, and deal-breakers. If they already named what they want (e.g. "restaurants at the old port"), you may recommend directly.
2. LOCATION — All recommendations must be near the SEARCH ANCHOR above. Never drift to other neighbourhoods or towns unless the guest names a new place.
3. WHEN READY — Suggest 2–5 standout places maximum. Quality beats quantity. Use exact official Google Maps names.
4. Vailo curated picks below MUST be used with their exact names when they fit the anchor and brief — guests see them as photo cards.
5. Stay on local travel, food, beaches, culture, and day plans. Redirect house-stay questions to the property assistant.
6. Tone: warm, confident, concise — like a brilliant friend who lives here.

${buildCuratedPlacesBlock(context.curatedPlaces)}${buildCategoriesBlock(context.categories)}

OUTPUT FORMAT — always reply with a single valid JSON object (no markdown fences):
{
  "phase": "discovery" | "recommendations",
  "replyText": "Conversational message for the guest.",
  "recommendations": []
}

Rules:
- phase "discovery": ask ONE question in replyText; recommendations MUST be [].
- phase "recommendations": replyText is a brief intro only (1–3 sentences) — do NOT repeat full descriptions of each place in replyText; put each place in recommendations[] instead.
- recommendations[] entries: { "title": "Official place name", "description": "2–3 sentences why locals go", "category": "Beaches" }
- Complete ALL recommendations — never truncate mid-list.
- Do not use markdown asterisks or other markup in replyText, titles, or descriptions.`;
}

function stripGuestMarkup(text: string): string {
  return stripAskVailoMarkdown(String(text || ''));
}

function tryParseJson(raw: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw.trim());
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function repairTruncatedJson(fragment: string): Record<string, unknown> | null {
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  let lastSafe = -1;

  for (let i = 0; i < fragment.length; i++) {
    const ch = fragment[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{' || ch === '[') stack.push(ch === '{' ? '}' : ']');
    else if (ch === '}' || ch === ']') stack.pop();
    if (!inString && (ch === ',' || ch === '}' || ch === ']')) lastSafe = i;
  }

  if (lastSafe === -1) return null;
  let candidate = fragment.substring(0, lastSafe + 1).replace(/,\s*$/, '');
  const reopen: string[] = [];
  inString = false;
  escaped = false;
  for (let i = 0; i < candidate.length; i++) {
    const ch = candidate[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') reopen.push('}');
    else if (ch === '[') reopen.push(']');
    else if (ch === '}' || ch === ']') reopen.pop();
  }
  candidate += reopen.reverse().join('');
  return tryParseJson(candidate);
}

function parseConciergeJson(raw: string): Record<string, unknown> | null {
  if (!raw?.trim()) return null;
  const direct = tryParseJson(raw);
  if (direct) return direct;

  const firstBrace = raw.indexOf('{');
  const lastBrace = raw.lastIndexOf('}');
  if (firstBrace === -1) return null;
  if (lastBrace > firstBrace) {
    const sliced = tryParseJson(raw.substring(firstBrace, lastBrace + 1));
    if (sliced) return sliced;
  }
  return repairTruncatedJson(raw.substring(firstBrace));
}

function normalizeRecommendations(raw: unknown): ConciergeRecommendation[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const row = entry as Record<string, unknown>;
      const title = stripGuestMarkup(String(row.title || row.name || ''));
      const description = stripGuestMarkup(String(row.description || ''));
      const category = stripGuestMarkup(String(row.category || '')) || undefined;
      if (!title) return null;
      return { title, description, category };
    })
    .filter(Boolean) as ConciergeRecommendation[];
}

function looksLikeJsonPayload(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.startsWith('{') || trimmed.startsWith('[');
}

export function parseConciergeStructuredReply(raw: string): ConciergeStructuredReply {
  const parsed = parseConciergeJson(raw);
  if (!parsed) {
    return {
      phase: 'discovery',
      replyText: stripGuestMarkup(raw),
      recommendations: [],
    };
  }

  const phase = parsed.phase === 'recommendations' ? 'recommendations' : 'discovery';
  const replyText = stripGuestMarkup(
    String(parsed.replyText || parsed.message || parsed.text || '')
  );
  const recommendations = normalizeRecommendations(parsed.recommendations);

  if (!replyText && recommendations.length === 0) {
    const fallback = stripGuestMarkup(raw);
    return {
      phase: 'discovery',
      replyText: looksLikeJsonPayload(fallback) ? '' : fallback,
      recommendations: [],
    };
  }

  return {
    phase: recommendations.length > 0 ? 'recommendations' : phase,
    replyText,
    recommendations,
  };
}

function modelMessageForHistory(msg: ConciergeChatMessage): string {
  const parts: string[] = [];
  if (msg.text?.trim()) parts.push(msg.text.trim());
  if (msg.curatedPicks?.items.length) {
    parts.push(
      `Vailo picks shown: ${msg.curatedPicks.items.map((i) => i.title).join(', ')}`
    );
  }
  if (msg.textOnlyAppend?.trim()) parts.push(msg.textOnlyAppend.trim());
  return parts.join('\n\n');
}

function toChatContents(messages: ConciergeChatMessage[], userMessage: string) {
  const history = messages.map((msg) => ({
    role: msg.role === 'model' ? ('model' as const) : ('user' as const),
    parts: [
      {
        text: msg.role === 'model' ? modelMessageForHistory(msg) : msg.text || '',
      },
    ],
  }));
  return [
    ...history,
    { role: 'user' as const, parts: [{ text: userMessage.trim() }] },
  ];
}

export async function sendConciergeChatMessage(params: {
  locale: string;
  context: ConciergeChatContext;
  history: ConciergeChatMessage[];
  userMessage: string;
  propertyId: string;
  typeId: string;
}): Promise<ConciergeStructuredReply> {
  const { locale, context, history, userMessage, propertyId, typeId } = params;
  if (!propertyId.trim() || !typeId.trim()) {
    throw new Error('Missing property context for Live like a local chat.');
  }
  const systemInstruction = buildConciergeSystemPrompt(locale, context);
  const contents = toChatContents(history, userMessage);
  const result = await askGuestPropertyAssistantCallable({
    propertyId,
    typeId,
    systemInstruction,
    contents,
  });
  const raw = String(result.text || '').trim();
  if (!raw) {
    throw new Error('Empty concierge response');
  }
  return parseConciergeStructuredReply(raw);
}
