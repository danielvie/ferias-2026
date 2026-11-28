import assert from 'node:assert/strict';
import { connector, tripClient } from './connector.ts';
import { keyedConnector } from './keyed.ts';
const tripId = '11111111-1111-4111-8111-111111111111';
const apiKey = `grok_${tripId}.${'a'.repeat(43)}`;
import type { TripSnapshot } from '../../../shared/model.ts';

const state: TripSnapshot = {
  revision: 3,
  members: [],
  session: { id: 'a', name: 'Private name', role: 'editor' },
  data: {
    trip: {
      id: tripId,
      title: 'Demo',
      startDate: '2026-07-01',
      endDate: '2026-07-02',
      cities: [],
      timezone: 'Europe/Brussels',
    },
    events: [],
    places: [],
    activity: [],
    notes: [],
    transfers: [],
    packing: [],
    checklists: [{
      id: 'packing',
      title: 'Packing',
      items: [{ id: 'i', title: 'Charger', status: 'pending', assignee: 'Private name' }],
    }],
  },
};
const read = async () => state;
async function rpc(handler: ReturnType<typeof connector>, method: string, params = {}) {
  const response = await handler(
    new Request('https://demo.test/mcp', {
      method: 'POST',
      headers: { 'x-trip-api-key': apiKey, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
  );
  assert.equal(response.status, 200);
  return await response.json();
}
Deno.test('read key initializes, lists only reads and refuses a guessed write name', async () => {
  const handler = keyedConnector(async () => ({
    read: async () => ({ ...state, session: { ...state.session, role: 'viewer' } }), save: async () => { throw new Error('unexpected write'); },
  }));
  const init = await rpc(handler, 'initialize', {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'test', version: '1' },
  });
  assert.equal(init.result.serverInfo.name, 'trip-planner');
  const list = await rpc(handler, 'tools/list');
  assert.deepEqual(list.result.tools.map((t: { name: string }) => t.name), [
    'read_itinerary',
    'read_checklists',
  ]);
  for (const name of ['read_itinerary', 'read_checklists']) {
    const value = await rpc(handler, 'tools/call', { name, arguments: {} });
    assert.match(value.result.content[0].text, /Charger|Demo/);
    assert.doesNotMatch(value.result.content[0].text, /Private name|assignee|notes|session/);
  }
  const denied = await rpc(handler, 'tools/call', {
    name: 'add_checklist_item',
    arguments: { revision: 3, checklistId: 'packing', title: 'Bag' },
  });
  assert.ok(denied.error || denied.result?.isError);
});
Deno.test('missing, invalid and revoked keys cannot discover tools', async () => {
  const handler = keyedConnector(async () => { throw new DOMException('Revoked', 'TripAccessDenied'); });
  for (const key of ['', 'invalid', apiKey]) {
    const reply = await handler(new Request('https://demo.test/mcp', { method: 'POST', headers: { 'x-trip-api-key': key } }));
    assert.equal(reply.status, 401);
  }
});
Deno.test('private writer maps both tools to revision-checked trip commands', async () => {
  const saved: unknown[] = [];
  const handler = keyedConnector(async () => ({ read,
    save: async (...args) => {
      saved.push(args);
    },
  }));
  const add = { revision: 3, checklistId: 'packing', title: 'Bag' };
  assert.ok(
    !(await rpc(handler, 'tools/call', { name: 'add_checklist_item', arguments: add })).result.isError,
  );
  assert.ok(
    !(await rpc(handler, 'tools/call', {
      name: 'set_checklist_item_status',
      arguments: { revision: 3, checklistId: 'packing', itemId: 'i', status: 'done' },
    })).result.isError,
  );
  assert.ok(
    (await rpc(handler, 'tools/call', { name: 'add_checklist_item', arguments: { ...add, revision: 2 } }))
      .result.isError,
  );
  assert.deepEqual(saved, [[3, { type: 'checklist.item.add', checklistId: 'packing', title: 'Bag' }], [3, {
    type: 'checklist.item.update',
    checklistId: 'packing',
    id: 'i',
    status: 'done',
    assignee: 'Private name',
  }]]);
});
Deno.test('trip client pins the configured trip and does not forward upstream error details', async () => {
  const original = globalThis.fetch;
  const client = tripClient('https://example.test/api', 'key', 'session', 'other');
  try {
    globalThis.fetch = async () => Response.json(state);
    await assert.rejects(client.read, /Trip access unavailable/);
    globalThis.fetch = async () => new Response('secret details', { status: 401 });
    await assert.rejects(client.read, { message: 'Trip access unavailable.' });
  } finally {
    globalThis.fetch = original;
  }
});
