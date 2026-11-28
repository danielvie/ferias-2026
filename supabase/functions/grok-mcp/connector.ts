import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import type { TripCommand, TripSnapshot } from '../../../shared/model.ts';

import { registerPlanTools } from './plan.ts';
export interface TripReader {
  read(): Promise<TripSnapshot>;
}
export interface TripWriter {
  save(revision: number, command: TripCommand): Promise<void>;
}

// Call only with a server-selected session. No MCP argument selects a trip or supplies credentials.
export function tripClient(
  api: string,
  key: string,
  session: string,
  tripId: string,
): TripReader & TripWriter {
  const headers = { apikey: key, 'x-trip-session': session, 'content-type': 'application/json' };
  const request = async (path: string, body?: unknown) => {
    const response = await fetch(`${api}${path}`, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) {
      if ([401, 403].includes(response.status)) throw new DOMException('Trip access unavailable.', 'TripAccessDenied');
      if (response.status === 422) {
        const failure = await response.json();
        throw new Error(typeof failure.error === 'string' ? failure.error : 'Invalid trip plan change.');
      }
      throw new Error(
        response.status === 409 ? 'Trip changed. Read it again before editing.' : 'Trip access unavailable.',
      );
    }
    return await response.json() as TripSnapshot;
  };
  return {
    async read() {
      const snapshot = await request('/trip');
      if (snapshot.data.trip.id !== tripId) throw new Error('Trip access unavailable.');
      return snapshot;
    },
    async save(revision, command) {
      await request('/commands', { revision, command });
    },
  };
}

const result = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] });
const id = z.string().min(1).max(128);
const revision = z.number().int().nonnegative();

export function connector(reader: TripReader, writer?: TripWriter, manage = false) {
  return async (req: Request) => {
    // No streaming or browser-origin access is needed by the Grok server.
    if (req.headers.has('origin')) return new Response(null, { status: 403 });
    if (req.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    const server = new McpServer({ name: 'trip-planner', version: '1.0.0' });
    server.registerTool('read_itinerary', {
      description: 'Read this trip’s dates, cities and scheduled activities.',
      annotations: { readOnlyHint: true },
    }, async () => {
      const { data: { trip, events } } = await reader.read();
      return result({
        title: trip.title,
        startDate: trip.startDate,
        endDate: trip.endDate,
        cities: trip.cities.map(({ id, name }) => ({ id, name })),
        events: events.map(({ title, cityId, date, startTime, endTime, status }) => ({
          title,
          cityId,
          date,
          startTime,
          endTime,
          status,
        })),
      });
    });
    server.registerTool('read_checklists', {
      description: 'Read checklist names, item IDs and completion status.',
      annotations: { readOnlyHint: true },
    }, async () => {
      const { revision, data } = await reader.read();
      return result({
        revision,
        checklists: (data.checklists ?? []).map(({ id, title, items }) => ({
          id,
          title,
          items: items.map(({ id, title, status }) => ({ id, title, status })),
        })),
      });
    });
    if (manage && writer) registerPlanTools(server, reader, writer);
    if (writer) {
      const current = async (expected: number) => {
        const state = await reader.read();
        if (state.revision !== expected) throw new Error('Trip changed. Read checklists again.');
        return state;
      };
      server.registerTool(
        'add_checklist_item',
        {
          description: 'Add one item to an existing checklist.',
          inputSchema: { revision, checklistId: id, title: z.string().trim().min(1).max(120) },
        },
        async (
          { revision, checklistId, title }: { revision: number; checklistId: string; title: string },
        ) => {
          await current(revision);
          await writer.save(revision, { type: 'checklist.item.add', checklistId, title });
          return result({ saved: true });
        },
      );
      server.registerTool(
        'set_checklist_item_status',
        {
          description: 'Mark an item done or pending, keeping its assignee.',
          inputSchema: { revision, checklistId: id, itemId: id, status: z.enum(['done', 'pending']) },
        },
        async (
          { revision, checklistId, itemId, status }: {
            revision: number;
            checklistId: string;
            itemId: string;
            status: 'done' | 'pending';
          },
        ) => {
          const state = await current(revision);
          const item = state.data.checklists?.find((c) => c.id === checklistId)?.items.find((i) =>
            i.id === itemId
          );
          if (!item) throw new Error('Checklist item not found.');
          await writer.save(revision, {
            type: 'checklist.item.update',
            checklistId,
            id: itemId,
            status,
            assignee: item.assignee,
          });
          return result({ saved: true });
        },
      );
    }
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await server.connect(transport);
    try {
      return await transport.handleRequest(req);
    } finally {
      await server.close();
    }
  };
}
