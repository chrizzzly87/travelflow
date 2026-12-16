import type { ITrip } from '../../types.ts';
import { tripAgentChangeSetV1Schema, type TripAgentChangeSetV1 } from '../../shared/tripAgent.ts';
import { readEnv } from './ai-provider-runtime.ts';

type TransitionInput = {
  actorId: string;
  tripId: string;
  changeSetId: string;
  expectedTripUpdatedAt: number;
  shareToken?: string | null;
};

const transitionRpc = async (name: string, input: TransitionInput, extra = {}): Promise<unknown> => {
  const key = readEnv('SUPABASE_SERVICE_ROLE_KEY');
  const url = readEnv('VITE_SUPABASE_URL').replace(/\/+$/, '');
  if (!key || !url) throw new Error('TRIP_AGENT_PERSISTENCE_FAILED');
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      p_actor_id: input.actorId, p_trip_id: input.tripId, p_change_set_id: input.changeSetId,
      p_expected_trip_updated_at: input.expectedTripUpdatedAt, p_share_token: input.shareToken || null,
      ...extra,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    // Database exceptions can contain credentials or trip values. Only the
    // explicitly authored codes cross the storage boundary.
    const code = data?.message;
    throw new Error([
      'TRIP_AGENT_STALE_PROPOSAL', 'TRIP_AGENT_EDIT_ACCESS_REQUIRED',
      'TRIP_AGENT_CHANGE_SET_NOT_PENDING', 'TRIP_AGENT_INVALID_OPERATION_SELECTION',
    ].includes(code) ? code : 'TRIP_AGENT_PERSISTENCE_FAILED');
  }
  return data;
};

export const transitionTripAgentChangeSet = async (input: TransitionInput & { direction: 'revert' | 'redo' }): Promise<{
  trip: ITrip; versionId: string; status: 'reverted' | 'applied' | 'applied_partial';
}> => {
  const data = await transitionRpc('transition_trip_agent_change_set', input, { p_direction: input.direction }) as {
    trip?: ITrip; versionId?: string; status?: string;
  } | null;
  if (!data?.trip || data.trip.id !== input.tripId || !data.versionId
    || !['reverted', 'applied', 'applied_partial'].includes(data.status || '')) {
    throw new Error('TRIP_AGENT_PERSISTENCE_FAILED');
  }
  return data as { trip: ITrip; versionId: string; status: 'reverted' | 'applied' | 'applied_partial' };
};

export const reopenTripAgentChangeSet = async (input: TransitionInput): Promise<{ changeSet: TripAgentChangeSetV1 }> => {
  const data = await transitionRpc('reopen_trip_agent_change_set', input) as { changeSet?: unknown } | null;
  const candidate = data?.changeSet as Record<string, unknown> | undefined;
  // Postgres serializes timestamptz with an offset; the wire contract uses UTC Z.
  if (candidate && typeof candidate.createdAt === 'string' && Number.isFinite(Date.parse(candidate.createdAt))) {
    candidate.createdAt = new Date(candidate.createdAt).toISOString();
  }
  const result = tripAgentChangeSetV1Schema.safeParse(candidate);
  if (!result.success || result.data.tripId !== input.tripId) throw new Error('TRIP_AGENT_PERSISTENCE_FAILED');
  return { changeSet: result.data };
};
