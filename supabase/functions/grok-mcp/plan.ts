import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { TripReader, TripWriter } from './connector.ts';

const text = z.string(),
  id = text.min(1),
  beforeId = id.nullable().describe('Null to append.'),
  savedId = text.describe('Empty to create; existing ID to edit.');
const date = text.describe('YYYY-MM-DD');
const city = z.object({ id, name: id });
const status = z.enum(['pending', 'done']);
const removed = <T extends string>(t: T) => z.object({ type: z.literal(t), id });
// Only trip-plan commands, never account, sharing, or private-note operations.
const command = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('trip.update'),
    trip: z.object({
      title: id,
      startDate: date,
      endDate: date,
      cities: z.array(city).describe(
        'Complete ordered list. Keep existing IDs when renaming. Omit a visit to remove it.',
      ),
    }),
  }),
  z.object({ type: z.literal('visit.add'), visit: city, beforeId }),
  z.object({ type: z.literal('visit.move'), id, beforeId }),
  z.object({ type: z.literal('visit.dates'), id, arrivalDate: text, departureDate: text }),
  z.object({
    type: z.literal('event.save'),
    event: z.object({
      id: savedId,
      title: id,
      cityId: id,
      date,
      startTime: text,
      endTime: text,
      kind: z.enum(['activity', 'transport', 'stay']),
      status: z.enum(['planned', 'tentative']),
      placeId: text,
      description: text,
    }),
  }),
  removed('event.delete'),
  z.object({
    type: z.literal('place.save'),
    place: z.object({
      id: savedId,
      title: id,
      cityId: id,
      category: z.enum(['walk', 'museum', 'food', 'sight', 'other']),
      status: z.enum(['idea', 'planned', 'visited']),
      description: text,
      address: text,
      url: text,
      durationMinutes: z.number().int().nonnegative(),
      cost: text,
    }),
  }),
  removed('place.delete'),
  z.object({ type: z.literal('place.move'), id, cityId: id, beforeId }),
  z.object({
    type: z.literal('note.save'),
    note: z.object({
      id: savedId,
      title: id,
      body: text,
      visibility: z.literal('trip'),
      linkType: z.enum(['trip', 'city', 'place', 'day']),
      linkId: text,
    }),
  }),
  removed('note.delete'),
  z.object({ type: z.literal('note.comment'), id, body: id }),
  z.object({ type: z.literal('checklist.add'), id, title: id }),
  z.object({ type: z.literal('checklist.rename'), id, title: id }),
  removed('checklist.delete'),
  z.object({
    type: z.literal('checklist.addCity'),
    id,
    title: id,
    cityId: id,
    phase: z.enum(['arriving', 'leaving']).optional(),
    sourceId: id.nullable(),
  }),
  z.object({
    type: z.literal('checklist.addTransition'),
    id,
    title: id,
    fromCityId: id,
    toCityId: id,
    sourceId: id.nullable(),
  }),
  z.object({ type: z.literal('checklist.item.add'), checklistId: id, title: id }),
  z.object({ type: z.literal('checklist.item.rename'), checklistId: id, id, title: id }),
  z.object({ type: z.literal('checklist.item.delete'), checklistId: id, id }),
  z.object({ type: z.literal('checklist.item.update'), checklistId: id, id, status, assignee: text }),
  z.object({ type: z.literal('checklist.item.move'), checklistId: id, id, beforeId }),
  z.object({ type: z.literal('transfer.add'), fromCityId: id, toCityId: id, date, time: text }),
  removed('transfer.delete'),
  z.object({ type: z.literal('transfer.item.add'), transferId: id, title: id, assignee: text }),
  z.object({
    type: z.literal('transfer.item.update'),
    transferId: id,
    id,
    status: z.enum(['pending', 'done', 'skipped']),
    assignee: text,
  }),
]);
const reply = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] });
export function registerPlanTools(server: McpServer, reader: TripReader, writer: TripWriter) {
  server.registerTool('read_trip_plan', {
    description:
      'Read editable trip details including IDs, city dates, activities, places, shared notes, transfers and checklists. Read before editing.',
    annotations: { readOnlyHint: true },
  }, async () => {
    const { revision, data: { trip, events, places, notes, checklists, transfers } } = await reader.read();
    return reply({
      revision,
      trip,
      events,
      places,
      notes: notes.filter((n) => n.visibility === 'trip'),
      checklists,
      transfers,
    });
  });
  server.registerTool('edit_trip_plan', {
    description:
      'Apply one plan change to the revision returned by read_trip_plan. For save/update include all unchanged fields from the read. Re-read after each change. Use visit.dates for arrival/departure. Use note.save for shared notes. Deletes are permanent.',
    annotations: { destructiveHint: true },
    inputSchema: { revision: z.number().int().nonnegative(), command },
  }, async (args: { revision: number; command: z.infer<typeof command> }) => {
    const snapshot = await reader.read();
    if (snapshot.revision !== args.revision) throw new Error('Trip changed. Read the plan again.');
    const c = args.command;
    const noteId = c.type === 'note.save'
      ? c.note.id
      : c.type === 'note.delete' || c.type === 'note.comment'
      ? c.id
      : '';
    if (noteId && !snapshot.data.notes.some((n) => n.id === noteId && n.visibility === 'trip')) {
      throw new Error('Shared note not found.');
    }
    await writer.save(args.revision, c);
    return reply({ saved: true });
  });
}
