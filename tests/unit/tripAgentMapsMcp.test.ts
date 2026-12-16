import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { AgentRuntimeDefinition } from '../../netlify/edge-lib/trip-agent-store';

const mocks = vi.hoisted(() => ({ create: vi.fn(), generate: vi.fn(), resolve: vi.fn(), tools: vi.fn(), close: vi.fn(), config: null as any }));
vi.mock('@ai-sdk/mcp', () => ({ createMCPClient: mocks.create }));
vi.mock('ai', () => ({ tool: (value: unknown) => value, isStepCount: vi.fn(), ToolLoopAgent: class {
  constructor(config: unknown) { mocks.config = config; }
  generate(input: unknown) { return mocks.generate(input); }
} }));
vi.mock('../../netlify/edge-lib/ai-provider-runtime.ts', () => ({ readEnv: () => 'test-key' }));
vi.mock('../../netlify/edge-lib/trip-agent-model.ts', () => ({ resolveTripAgentModel: mocks.resolve }));
import { runGroundedMapsSpecialist, selectAllowedMapsTools } from '../../netlify/edge-lib/trip-agent-maps-mcp';

const definition = { agentKey: 'hotel_scout', model: 'test', fallbackModel: 'test', instructions: '', reasoningEffort: 'low', mcpCapabilityAllowlist: ['maps.search_places'] } as AgentRuntimeDefinition;
const report = (sourceIds: string[]) => ({ cityId: 'city', options: [{ id: 'hotel', name: 'Hotel', budgetGroup: 'low', budgetBasis: 'Category only; prices unavailable', sourceIds }] });
const options = { toolCallId: 'call', messages: [] };

describe('Maps specialist permission and evidence boundaries', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.create.mockResolvedValue({ tools: mocks.tools, close: mocks.close });
    mocks.close.mockResolvedValue(undefined);
    mocks.resolve.mockResolvedValue({ model: {}, usingGateway: false });
    mocks.tools.mockResolvedValue({ search_places: { execute: vi.fn().mockResolvedValue({ content: [{ type: 'text', text: 'Hotel, sourced Maps place' }] }) } });
    mocks.generate.mockResolvedValue({ text: 'I found excellent hotels.' });
  });

  it('intersects exact code names with registry grants, rejecting regex lookalikes', () => {
    const tools = Object.fromEntries(['search_places', 'delete_place_details', 'resolve_names', 'compute_routes', 'export_route_secrets'].map((name) => [name, { inputSchema: z.object({}) }]));
    expect(Object.keys(selectAllowedMapsTools(tools, 'hotel', ['maps.search_places', 'maps.compute_routes']))).toEqual(['search_places']);
    expect(selectAllowedMapsTools(tools, 'hotel', [])).toEqual({});
  });

  it('does not claim completion from ungrounded prose', async () => {
    expect((await runGroundedMapsSpecialist({ capability: 'hotel', task: 'hotels', definition })).status).toBe('unavailable');
  });

  it('rejects invented citations and reports made before research', async () => {
    mocks.generate.mockImplementation(async () => {
      expect(await mocks.config.tools.report_hotel_options.execute(report(['invented']))).toMatchObject({ accepted: 0 });
      return { text: 'Invented hotel' };
    });
    expect((await runGroundedMapsSpecialist({ capability: 'hotel', task: 'hotels', definition })).status).toBe('unavailable');
  });

  it('accepts cards citing successful retrieved evidence', async () => {
    mocks.generate.mockImplementation(async () => {
      const evidence = await mocks.config.tools.search_places.execute({}, options);
      await mocks.config.tools.report_hotel_options.execute(report([evidence.evidenceId]));
      return { text: 'Research complete' };
    });
    const result = await runGroundedMapsSpecialist({ capability: 'hotel', task: 'hotels', definition });
    expect(result.status).toBe('complete');
    expect(result.hotelOptions?.groups.low).toHaveLength(1);
  });

  it('does not treat an MCP error as evidence', async () => {
    mocks.tools.mockResolvedValue({ search_places: { execute: async () => ({ isError: true, content: [{ type: 'text', text: 'Provider failed' }] }) } });
    mocks.generate.mockImplementation(async () => {
      const evidence = await mocks.config.tools.search_places.execute({}, options);
      expect(evidence.status).toBe('unavailable');
      await mocks.config.tools.report_hotel_options.execute(report(['maps-evidence-1']));
      return { text: 'Done' };
    });
    expect((await runGroundedMapsSpecialist({ capability: 'hotel', task: 'hotels', definition })).status).toBe('unavailable');
  });

  it('cancels a stalled tool discovery and closes the client', async () => {
    const controller = new AbortController();
    mocks.tools.mockImplementation(() => { controller.abort(); return new Promise(() => {}); });
    const result = await runGroundedMapsSpecialist({ capability: 'hotel', task: 'hotels', definition, abortSignal: controller.signal });
    expect(result.status).toBe('unavailable');
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.close).toHaveBeenCalled();
    expect(mocks.create.mock.calls[0][0].initializationOptions.signal.aborted).toBe(true);
  });

  it('cancels stalled setup before invoking a model', async () => {
    const controller = new AbortController();
    mocks.create.mockImplementation(() => { controller.abort(); return new Promise(() => {}); });
    expect((await runGroundedMapsSpecialist({ capability: 'hotel', task: 'hotels', definition, abortSignal: controller.signal })).status).toBe('unavailable');
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it('cancels a stalled lookup rather than accepting a later report', async () => {
    const controller = new AbortController();
    mocks.tools.mockResolvedValue({ search_places: { execute: () => { controller.abort(); return new Promise(() => {}); } } });
    mocks.generate.mockImplementation(async () => {
      await mocks.config.tools.search_places.execute({}, options);
      return { text: 'Done' };
    });
    expect((await runGroundedMapsSpecialist({ capability: 'hotel', task: 'hotels', definition, abortSignal: controller.signal })).status).toBe('unavailable');
    expect(mocks.close).toHaveBeenCalled();
  });
});
