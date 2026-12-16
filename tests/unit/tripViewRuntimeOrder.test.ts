import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

describe('components/TripView runtime ordering', () => {
    it('declares viewport state before callbacks that depend on it', () => {
        const source = readFileSync(
            resolve(process.cwd(), 'components/TripView.tsx'),
            'utf8',
        );

        const viewportStateIndex = source.indexOf('const [isMobileViewport, setIsMobileViewport]');
        const paywallHandlerIndex = source.indexOf('const handlePaywallActivateClick = useCallback');
        const pendingAuthHandlerIndex = source.indexOf('const handleResolvePendingAuthGeneration = useCallback');

        expect(viewportStateIndex).toBeGreaterThan(-1);
        expect(paywallHandlerIndex).toBeGreaterThan(-1);
        expect(pendingAuthHandlerIndex).toBeGreaterThan(-1);
        expect(viewportStateIndex).toBeLessThan(paywallHandlerIndex);
        expect(viewportStateIndex).toBeLessThan(pendingAuthHandlerIndex);
    });

    it('passes the declared generation orchestration value into abort-and-retry checks', () => {
        const source = readFileSync(
            resolve(process.cwd(), 'components/TripView.tsx'),
            'utf8',
        );

        expect(source).toContain('latestAttemptOrchestration: latestGenerationAttemptOrchestration');
        expect(source).not.toMatch(/^\s*latestAttemptOrchestration,\s*$/m);
    });
});
