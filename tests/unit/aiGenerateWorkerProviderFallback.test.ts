import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProviderGenerationResult } from '../../netlify/edge-lib/ai-provider-runtime.ts';
import {
  generateWorkerProviderItinerary,
  shouldFallbackWorkerProvider,
} from '../../netlify/edge-functions/ai-generate-worker.ts';

const quotaFailure: ProviderGenerationResult = {
  ok: false,
  status: 429,
  value: {
    error: 'OpenAI generation request failed.',
    code: 'OPENAI_QUOTA_EXHAUSTED',
  },
};

const geminiSuccess: ProviderGenerationResult = {
  ok: true,
  value: {
    data: { tripTitle: 'Fallback trip' },
    meta: {
      provider: 'gemini',
      model: 'gemini-3.1-flash-lite',
    },
  },
};

describe('async worker provider fallback', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('continues a quota-blocked default request through the configured fallback provider', async () => {
    vi.stubGlobal('Deno', {
      env: {
        get: (key: string) => ({
          AI_GENERATION_PROVIDER_FALLBACK_ENABLED: 'true',
          AI_GENERATION_FALLBACK_PROVIDER: 'gemini',
          AI_GENERATION_FALLBACK_MODEL: 'gemini-3.1-flash-lite',
        })[key],
      },
    });
    const generate = vi.fn()
      .mockResolvedValueOnce(quotaFailure)
      .mockResolvedValueOnce(geminiSuccess);

    const outcome = await generateWorkerProviderItinerary({
      prompt: 'Build a compact Thailand itinerary.',
      provider: 'openai',
      model: 'gpt-5.4',
      timeoutMs: 120_000,
    }, generate);

    expect(outcome.result).toEqual(geminiSuccess);
    expect(outcome.fallback).toEqual({
      requestedProvider: 'openai',
      requestedModel: 'gpt-5.4',
      provider: 'gemini',
      model: 'gemini-3.1-flash-lite',
      reason: 'OPENAI_QUOTA_EXHAUSTED',
    });
    expect(generate).toHaveBeenNthCalledWith(2, expect.objectContaining({
      provider: 'gemini',
      model: 'gemini-3.1-flash-lite',
    }));
  });

  it('does not switch providers for output-quality failures', async () => {
    vi.stubGlobal('Deno', { env: { get: () => '' } });
    const parseFailure: ProviderGenerationResult = {
      ok: false,
      status: 502,
      value: {
        error: 'OpenAI response could not be parsed.',
        code: 'OPENAI_PARSE_FAILED',
      },
    };
    const generate = vi.fn().mockResolvedValue(parseFailure);

    const outcome = await generateWorkerProviderItinerary({
      prompt: 'Build a compact Thailand itinerary.',
      provider: 'openai',
      model: 'gpt-5.4',
      timeoutMs: 120_000,
    }, generate);

    expect(shouldFallbackWorkerProvider(parseFailure)).toBe(false);
    expect(outcome).toEqual({ result: parseFailure, fallback: null });
    expect(generate).toHaveBeenCalledTimes(1);
  });
});
