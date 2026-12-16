import { afterEach, describe, expect, it, vi } from 'vitest';
import { transitionTripAgentChangeSet, reopenTripAgentChangeSet } from '../../netlify/edge-lib/trip-agent-transitions';

const input = { actorId: 'actor', tripId: 'trip', changeSetId: 'proposal', expectedTripUpdatedAt: 12, shareToken: 'editable-share' };
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const setup = (response: Response) => {
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'fixture-key');
  vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
  const fetcher = vi.fn().mockResolvedValue(response);
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
};

describe('server proposal transitions', () => {
  it('sends only identity, revision and direction, never a client snapshot', async () => {
    const fetcher = setup(Response.json({ trip: { id: 'trip', updatedAt: 13 }, versionId: 'version', status: 'reverted' }));
    const result = await transitionTripAgentChangeSet({ ...input, direction: 'revert' });
    expect(result.versionId).toBe('version');
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({
      p_actor_id: 'actor', p_trip_id: 'trip', p_change_set_id: 'proposal',
      p_expected_trip_updated_at: 12, p_share_token: 'editable-share', p_direction: 'revert',
    });
  });
  it('propagates a named stale conflict but never raw database details', async () => {
    setup(Response.json({ message: 'TRIP_AGENT_STALE_PROPOSAL' }, { status: 400 }));
    await expect(transitionTripAgentChangeSet({ ...input, direction: 'redo' })).rejects.toThrow('TRIP_AGENT_STALE_PROPOSAL');
    setup(Response.json({ message: 'private trip content and api-key' }, { status: 500 }));
    await expect(transitionTripAgentChangeSet({ ...input, direction: 'redo' })).rejects.toThrow('TRIP_AGENT_PERSISTENCE_FAILED');
  });
  it('rejects a success response for a different trip', async () => {
    setup(Response.json({ trip: { id: 'another-trip' }, versionId: 'version', status: 'applied' }));
    await expect(transitionTripAgentChangeSet({ ...input, direction: 'redo' })).rejects.toThrow('TRIP_AGENT_PERSISTENCE_FAILED');
  });
  it('normalizes PostgreSQL timestamps before validating a reopened proposal', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    setup(Response.json({ changeSet: { schemaVersion: 1, id, tripId: 'trip', threadId: id, runId: id,
      baseTripUpdatedAt: 12, summary: 'Rename', operations: [{ id: 'op', kind: 'update_trip', targetLabel: 'Trip', changes: { title: 'Next' }, rationale: 'Requested' }],
      status: 'pending', createdAt: '2026-09-08T08:00:00+00:00' } }));
    expect((await reopenTripAgentChangeSet(input)).changeSet.createdAt).toBe('2026-09-08T08:00:00.000Z');
  });
});
