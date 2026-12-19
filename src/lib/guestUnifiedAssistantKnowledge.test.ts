import { describe, expect, it } from 'vitest';
import { assistantReplyNeedsEscalation } from './guestAssistantEscalation';
import type { GuestExcursionListing } from './guestExcursions';
import { buildAskVailoSystemPrompt } from './guestAskVailoPrompt';
import { buildPropertyAssistantSystemPrompt } from './guestPropertyAssistantPrompt';
import { buildUnifiedAssistantKnowledge } from './guestUnifiedAssistantKnowledge';

describe('unified Ask Vailo knowledge', () => {
  it('formats local places and excursions for the prompt', () => {
    const knowledge = buildUnifiedAssistantKnowledge({
      locale: 'en',
      primaryLocale: 'en',
      gems: [
        {
          name: 'Harbour Taverna',
          category: 'Restaurants',
          description: 'Family seafood by the quay.',
          distanceKm: 1.2,
        },
      ],
      excursions: [
        {
          providerId: 'p1',
          providerName: 'Blue Sea Tours',
          excursion: {
            providerId: 'p1',
            title: 'Sunset sail',
            slug: 'sunset-sail',
            status: 'published',
            travelStyle: 'shared',
            durationType: 'hours',
            durationLabel: '3 hours',
            currency: 'EUR',
            pricingModel: 'flat_rate',
            seasonPrices: [{ adult: 20, flatPrice: 55 }],
            bookingMode: 'request',
            description: 'Golden-hour cruise along the coast.',
            meetingPoint: 'Old harbour',
            included: ['Drinks'],
          },
        } as unknown as GuestExcursionListing,
      ],
    });

    expect(knowledge.localPlacesText).toContain('Harbour Taverna');
    expect(knowledge.excursionsText).toContain('Sunset sail');
    expect(knowledge.excursionsText).toContain('Blue Sea Tours');
    expect(knowledge.excursionsText).toContain('Private tour');
    expect(knowledge.excursionsText).toContain('Old harbour');
    expect(knowledge.excursionsText).toContain('55.00 € total');
    expect(knowledge.excursionsText).not.toContain('20');
  });

  it('builds a unified prompt that still answers when records are missing', () => {
    const knowledge = buildUnifiedAssistantKnowledge({
      locale: 'en',
      primaryLocale: 'en',
      gems: [{ name: 'Harbour Taverna', category: 'Restaurants' }],
    });
    const prompt = buildAskVailoSystemPrompt(
      { propertyName: 'Villa Petra' },
      { propertyTypeName: 'Philippos', city: 'Nafplio' },
      { wifiName: 'PetraGuest' },
      'en',
      { knowledge, areaLabel: 'Nafplio' }
    );

    expect(prompt).toContain('Ask Vailo, the unified on-site assistant');
    expect(prompt).toContain('Harbour Taverna');
    expect(prompt).toContain('If the needed fact is not in Vailo records, still reply helpfully');
    expect(prompt).not.toContain('Live like a local on the home screen');
    expect(prompt).toContain('Never invent host-specific facts');
    expect(prompt).toContain('Never use markdown');
  });

  it('keeps the home AI Assistant stay-only', () => {
    const prompt = buildPropertyAssistantSystemPrompt(
      { propertyName: 'Villa Petra' },
      { propertyTypeName: 'Philippos', city: 'Nafplio' },
      { wifiName: 'PetraGuest' },
      'en'
    );
    expect(prompt).toContain('on-site AI Assistant');
    expect(prompt).toContain('Live like a local on the home screen');
    expect(prompt).not.toContain('Ask Vailo, the unified on-site assistant');
  });

  it('escalates only when a host stay fact is missing', () => {
    expect(assistantReplyNeedsEscalation('')).toBe(true);
    expect(
      assistantReplyNeedsEscalation('That Wi-Fi password is not in the house guide.')
    ).toBe(true);
    expect(
      assistantReplyNeedsEscalation(
        'Harbour Taverna is a short walk away and is listed in Live like a local.'
      )
    ).toBe(false);
    expect(
      assistantReplyNeedsEscalation(
        'I do not have a Vailo listing for that, but a typical local option is the old town square.'
      )
    ).toBe(false);
  });
});
