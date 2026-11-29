import { describe, expect, it } from 'vitest';
import {
  buildListingAgentPrompt,
  getListingAgentPromptFieldErrors,
  isListingAgentPromptReady,
} from './listingAgentPrompt';

describe('listingAgentPrompt', () => {
  it('requires name, https property URL, and a location (maps or written)', () => {
    expect(
      getListingAgentPromptFieldErrors({
        propertyName: '',
        propertyUrl: 'airbnb.com/rooms/1',
        locationUrl: '',
      })
    ).toEqual({
      propertyName: 'Enter the property name.',
      propertyUrl: 'Use a full URL starting with https://',
      locationUrl: 'Paste a Google Maps link or write the location.',
    });
  });

  it('accepts a written location without a Maps URL', () => {
    const input = {
      propertyName: 'Villa La Luna',
      propertyUrl: 'https://example.com/villa',
      locationUrl: 'Kalathas, Chania, Crete',
    };
    expect(getListingAgentPromptFieldErrors(input)).toEqual({});
    expect(isListingAgentPromptReady(input)).toBe(true);
    const prompt = buildListingAgentPrompt(input);
    expect(prompt).toContain('LOCATION: Kalathas, Chania, Crete');
    expect(prompt).not.toContain('GOOGLE MAPS LINK:');
    expect(prompt).toContain('Search Google Maps for the LOCATION above');
  });

  it('builds the agent prompt with a Maps link', () => {
    const input = {
      propertyName: ' Villa La Luna ',
      propertyUrl: 'https://example.com/villa',
      locationUrl: 'https://maps.google.com/?q=villa',
    };
    expect(isListingAgentPromptReady(input)).toBe(true);
    const prompt = buildListingAgentPrompt(input);
    expect(prompt).toContain('VILLA NAME: Villa La Luna');
    expect(prompt).toContain('AGENCY / OWNER PAGE: https://example.com/villa');
    expect(prompt).toContain('GOOGLE MAPS LINK: https://maps.google.com/?q=villa');
    expect(prompt).toContain('Open the Google Maps link');
    expect(prompt).toContain('Do NOT ask any questions');
    expect(prompt).toContain('Star Check-in/Check-out, Daily Needs and Safety & Emergency');
  });
});
