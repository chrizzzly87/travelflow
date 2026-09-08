import { afterEach, describe, expect, it, vi } from 'vitest';

import { applyOpenRouterReasoning, withOpenRouterRequestPolicy } from '../../netlify/edge-lib/trip-agent-model.ts';

afterEach(() => vi.unstubAllGlobals());

describe('OpenRouter transport privacy boundary', () => {
    it('never retries an unprotected request when the protected transport fails', async () => {
        const failure = new Error('network disconnected after request submission');
        const transport = vi.fn().mockRejectedValueOnce(failure).mockResolvedValue(new Response('{}'));
        vi.stubGlobal('fetch', transport);

        await expect(withOpenRouterRequestPolicy('low')('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST', body: JSON.stringify({ model: 'test', messages: [] }),
        })).rejects.toBe(failure);
        expect(transport).toHaveBeenCalledTimes(1);
        expect(JSON.parse(transport.mock.calls[0][1].body).provider).toEqual({
            data_collection: 'deny', allow_fallbacks: false,
        });
    });

    it.each(['{', 'null', '[]', undefined])('fails closed for an invalid body %s', async (body) => {
        const transport = vi.fn();
        vi.stubGlobal('fetch', transport);
        await expect(withOpenRouterRequestPolicy('low')('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST', body,
        })).rejects.toThrow();
        expect(transport).not.toHaveBeenCalled();
    });
});

describe('applyOpenRouterReasoning', () => {
    it('merges the SDK reasoning_effort field into reasoning, which OpenRouter rejects as a conflict', () => {
        const body = applyOpenRouterReasoning({ model: 'google/gemini-3.8-flash', reasoning_effort: 'medium' }, 'low');

        expect(body.reasoning_effort).toBeUndefined();
        expect(body.reasoning).toEqual({ effort: 'low' });
    });

    it('keeps other reasoning options while forcing the configured effort', () => {
        const body = applyOpenRouterReasoning({ reasoning: { exclude: true, effort: 'high' } }, 'low');

        expect(body.reasoning).toEqual({ exclude: true, effort: 'low' });
    });

    it('leaves the body untouched when reasoning control is disabled', () => {
        const body = applyOpenRouterReasoning({ reasoning_effort: 'medium' }, 'none');

        expect(body).toEqual({ reasoning_effort: 'medium' });
    });
});
