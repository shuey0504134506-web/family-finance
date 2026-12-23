import { describe, expect, it } from 'vitest';
import { readEngineStatus } from './engineStatus';

describe('AI engine access snapshot', () => {
  it('initializes only a non-personal account with revision zero', () => {
    expect(readEngineStatus(undefined)).toEqual({ providers: [], revision: 0 });
    expect(readEngineStatus({ personal: false })).toEqual({ providers: [], revision: 0 });
  });
  it('preserves valid provider status and revision', () => {
    expect(readEngineStatus({ personal: true, providers: ['groq'], revision: 123 })).toEqual({
      providers: ['groq'], revision: 123,
    });
  });
  it.each([
    { personal: true, actionsEnabled: true },
    { personal: true, providers: 'groq', revision: 1 },
    { personal: true, providers: [42], revision: 1 },
    { personal: true, providers: ['groq'] },
    { personal: true, providers: ['groq'], revision: -1 },
  ])('fails closed for incomplete or malformed status (%j)', snapshot => {
    expect(readEngineStatus(snapshot)).toBeNull();
  });
});
