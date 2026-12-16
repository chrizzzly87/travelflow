import type { ITrip } from '../types';
import type { TripAgentChangeSetV1, TripAgentContextRef, TripAgentMessage, TripAgentQuotaState } from '../shared/tripAgent';
import { dbGetAccessToken, dbGetTripVersion } from './dbService';

export interface TripAgentThread {
    id: string;
    tripId: string;
    title: string;
    status: 'active' | 'archived';
    createdBy: string;
    createdAt: string;
    updatedAt: string;
}

export interface TripAgentChangeSetStatus {
    id: string;
    status: 'pending' | 'applied' | 'applied_partial' | 'rejected' | 'stale' | 'reverted';
    appliedOperationIds: string[];
    /** Version the apply wrote, used to redo it after a reload. */
    appliedVersionId?: string | null;
}

export interface TripAgentBootstrap {
    actor: { userId: string; label: string; isAdmin: boolean };
    threads: TripAgentThread[];
    currentThreadId: string | null;
    messages: TripAgentMessage[];
    quota: TripAgentQuotaState;
    /** Live status per proposal, since a transcript keeps the original card. */
    changeSets?: TripAgentChangeSetStatus[];
}

const authenticatedFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const token = await dbGetAccessToken();
    if (!token) throw new Error('Create an account to plan with AI.');
    const response = await fetch(input, {
        ...init,
        headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${token}`,
            ...(init?.headers || {}),
        },
    });
    if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as {
            error?: string;
            code?: string;
            detail?: string;
            requestId?: string;
        };
        const error = new Error(payload.error || `Trip Agent request failed (${response.status}).`) as TripAgentRequestError;
        error.code = payload.code || 'TRIP_AGENT_REQUEST_FAILED';
        error.status = response.status;
        error.detail = payload.detail;
        error.requestId = payload.requestId;
        console.error('[trip-agent] request failed', {
            status: response.status,
            code: error.code,
            requestId: error.requestId,
            detail: error.detail?.slice(0, 300),
        });
        throw error;
    }
    return response;
};

export interface TripAgentRequestError extends Error {
    code?: string;
    status?: number;
    detail?: string;
    requestId?: string;
}

export interface TripAgentErrorInfo {
    code: string;
    message: string;
    detail?: string;
    requestId?: string;
    status?: number;
}

/** True for upstream strings that are just an identifier, e.g. a raised code. */
const isCodeLikeDetail = (value: string): boolean => /^[A-Z][A-Z0-9_]{3,}$/.test(value.trim());

export const readTripAgentError = (error: unknown): TripAgentErrorInfo => {
    const candidate = error as TripAgentRequestError | undefined;
    const message = candidate?.message || 'Trip Agent could not complete this request.';
    const inlineCode = /TRIP_AGENT_[A-Z_]+/.exec(message)?.[0];
    const rawDetail = candidate?.detail?.trim();
    return {
        code: candidate?.code || inlineCode || 'TRIP_AGENT_REQUEST_FAILED',
        message: isCodeLikeDetail(message) ? 'Trip Agent could not complete this request.' : message.slice(0, 300),
        // Raised database codes carry no information a reader can act on; the
        // localized title already names the failure.
        detail: rawDetail && !isCodeLikeDetail(rawDetail) ? rawDetail.slice(0, 300) : undefined,
        requestId: candidate?.requestId,
        status: candidate?.status,
    };
};

export const tripAgentFetch = authenticatedFetch;

/** UI hint only; the server atomically decides whether the reply is free. */
export const hasOpenTripAgentQuestion = (messages: TripAgentMessage[]): boolean => {
    const last = messages.at(-1);
    return last?.role === 'assistant' && last.parts.some((part) => (
        part.type === 'tool-ask_traveler'
        && (part as { state?: string }).state === 'output-available'
        && (part as { output?: { kind?: string } }).output?.kind === 'trip-agent-question'
    ));
};

export const loadTripAgentBootstrap = async (tripId: string, threadId?: string | null): Promise<TripAgentBootstrap> => {
    const params = new URLSearchParams({ tripId });
    if (threadId) params.set('threadId', threadId);
    const response = await authenticatedFetch(`/api/trip-agent?${params.toString()}`);
    return response.json() as Promise<TripAgentBootstrap>;
};

const mutate = async <T>(body: Record<string, unknown>): Promise<T> => {
    const response = await authenticatedFetch('/api/trip-agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    return response.json() as Promise<T>;
};

export const createTripAgentThread = async (tripId: string): Promise<TripAgentThread> => {
    const result = await mutate<{ thread: TripAgentThread }>({ action: 'createThread', tripId });
    return result.thread;
};

export const archiveTripAgentThread = (tripId: string, threadId: string): Promise<{ ok: true }> =>
    mutate({ action: 'archiveThread', tripId, threadId });

export const rejectTripAgentProposal = (tripId: string, changeSetId: string): Promise<{ ok: true }> =>
    mutate({ action: 'reject', tripId, changeSetId });

export interface TripAgentTransitionResult {
    trip: ITrip;
    versionId: string;
    status: 'reverted' | 'applied' | 'applied_partial';
}

/** The server commits the trip version and proposal lifecycle together. */
export const revertTripAgentProposal = (tripId: string, changeSetId: string, expectedTripUpdatedAt: number): Promise<TripAgentTransitionResult> =>
    mutate({ action: 'revert', tripId, changeSetId, expectedTripUpdatedAt });

export const redoTripAgentProposal = (tripId: string, changeSetId: string, expectedTripUpdatedAt: number): Promise<TripAgentTransitionResult> =>
    mutate({ action: 'redo', tripId, changeSetId, expectedTripUpdatedAt });

export const reopenTripAgentProposal = (tripId: string, changeSetId: string, expectedTripUpdatedAt: number): Promise<{ changeSet: TripAgentChangeSetV1 }> =>
    mutate({ action: 'reopen', tripId, changeSetId, expectedTripUpdatedAt });

/**
 * Loads the trip version an apply wrote, so a redo works after a reload when
 * the session no longer holds the applied snapshot.
 */
export const loadAppliedTripVersion = async (tripId: string, versionId: string): Promise<ITrip | null> => {
    const version = await dbGetTripVersion(tripId, versionId);
    return version?.trip ?? null;
};

export const applyTripAgentProposal = (
    tripId: string,
    changeSetId: string,
    selectedOperationIds: string[],
): Promise<{
    trip: ITrip;
    versionId: string;
    status: 'applied' | 'applied_partial';
    appliedOperationIds: string[];
    noOpOperationIds: string[];
    skippedOperations?: Array<{ id: string; reason: string; target: string }>;
}> => mutate({ action: 'apply', tripId, changeSetId, selectedOperationIds });

export const buildTripAgentChatRequest = (input: {
    tripId: string;
    threadId: string;
    messages: TripAgentMessage[];
    contextRefs: TripAgentContextRef[];
}) => ({
    body: {
        action: 'chat',
        tripId: input.tripId,
        threadId: input.threadId,
        requestId: crypto.randomUUID(),
        message: input.messages.at(-1),
        contextRefs: input.contextRefs,
    },
});
