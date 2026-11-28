import { connector, type TripReader, type TripWriter } from './connector.ts';

export function keyedConnector(resolve: (random: string, tripId: string, manage: boolean) => Promise<TripReader & TripWriter>) {
  return async (req: Request) => {
    if (req.headers.has('origin')) return new Response(null, { status: 403 });
    if (req.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    const raw = req.headers.get('x-trip-api-key') || '';
    const match = /^grok(?:_plan)?_([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\.([a-zA-Z0-9_-]{43})$/.exec(raw);
    const denied = () => new Response('A valid trip API key is required.', { status: 401, headers: { 'Cache-Control': 'no-store' } });
    if (!match) return denied();
    try {
      const manage = raw.startsWith('grok_plan_');
      const client = await resolve(match[2], match[1], manage);
      const snapshot = await client.read();
      const role = snapshot.session.role;
      if (snapshot.data.trip.id !== match[1] || (role !== 'viewer' && role !== 'editor')) return denied();
      // A fresh trip read authorizes every MCP request, including discovery after revocation.
      return await connector({ read: async () => snapshot }, role === 'editor' ? client : undefined, manage && role === 'editor')(req);
    } catch (error) {
      if (error instanceof Error && error.name === 'TripAccessDenied') return denied();
      return new Response('Trip connector unavailable.', { status: 503 });
    }
  };
}
