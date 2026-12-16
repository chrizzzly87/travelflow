import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ reserve: vi.fn(), refund: vi.fn(), stream: vi.fn(), persist: vi.fn() }));
vi.mock('../../netlify/edge-lib/trip-agent-store.ts', async (original) => ({
  ...await original<object>(),
  getTripAgentActor: async () => ({ userId: 'actor', label: 'Editor', isAdmin: true }),
  assertTripAgentAvailable: async () => {},
  loadEditableTrip: async () => ({ trip: { id: 'trip' }, view: null }),
  assertThreadInTrip: async () => {},
  reserveTripAgentQuota: mocks.reserve,
  refundTripAgentQuota: mocks.refund,
  persistTripAgentMessage: mocks.persist,
  titleTripAgentThreadFromPrompt: async () => {},
}));
vi.mock('../../netlify/edge-lib/ai-generate-guard.ts', () => ({
  getBearerToken: () => 'token', verifySupabaseUser: async () => ({ ok: true, userId: 'actor' }),
}));
vi.mock('../../netlify/edge-lib/trip-agent-runtime.ts', () => ({ streamTripAgentResponse: mocks.stream }));
import handler from '../../netlify/edge-lib/trip-agent-handler.ts';
const request = () => new Request('https://example.test/api/trip-agent', {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-trip-share-token': 'edit-token' },
  body: JSON.stringify({ action: 'chat', tripId: 'trip',
    threadId: '11111111-1111-4111-8111-111111111111', requestId: '22222222-2222-4222-8222-222222222222',
    message: { id: 'message', role: 'user', parts: [{ type: 'text', text: 'Answer' }] } }),
});
describe('Trip Agent reservation dispatch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.reserve.mockResolvedValue({ allowed: true, used: 1, limit: 3, remaining: 2 });
    mocks.refund.mockResolvedValue(undefined);
    mocks.persist.mockResolvedValue(undefined);
    mocks.stream.mockResolvedValue(new Response('stream'));
  });
  it('reserves with the verified thread and editable share before model access', async () => {
    expect((await handler(request())).status).toBe(200);
    expect(mocks.reserve).toHaveBeenCalledWith('actor', expect.any(String), 'trip', {
      threadId: '11111111-1111-4111-8111-111111111111', shareToken: 'edit-token', dailyCeiling: expect.any(Number),
    });
  });
  it('rejects duplicate requests before persistence or provider access', async () => {
    mocks.reserve.mockResolvedValue({ allowed: false, idempotent: true });
    expect((await handler(request())).status).toBe(409);
    expect(mocks.stream).not.toHaveBeenCalled();
    expect(mocks.persist).not.toHaveBeenCalled();
    expect(mocks.refund).not.toHaveBeenCalled();
  });
  it('rejects a fourth daily request before provider access', async () => {
    mocks.reserve.mockResolvedValue({ allowed: false, blockReason: 'daily_quota' });
    expect((await handler(request())).status).toBe(429);
    expect(mocks.stream).not.toHaveBeenCalled();
  });
  it('refunds provider setup failures before a response is streamed', async () => {
    mocks.stream.mockRejectedValue(new Error('TRIP_AGENT_MODEL_NOT_CONFIGURED'));
    expect((await handler(request())).status).toBe(503);
    expect(mocks.refund).toHaveBeenCalledTimes(1);
  });
});
