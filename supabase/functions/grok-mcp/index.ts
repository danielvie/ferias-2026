import { tripClient } from './connector.ts';
import { keyedConnector } from './keyed.ts';
import { grokSession } from '../_shared/grok-key.ts';

const env = Deno.env;
const url = env.get('SUPABASE_URL');
const key = env.get('SUPABASE_ANON_KEY') || JSON.parse(env.get('SUPABASE_PUBLISHABLE_KEYS') || '{}').default;
const secret = JSON.parse(env.get('SUPABASE_SECRET_KEYS') || '{}').default
  || env.get('SUPABASE_SECRET_KEY') || env.get('SUPABASE_SERVICE_ROLE_KEY');
if (!url || !key || !secret) throw new Error('Connector configuration unavailable.');
Deno.serve(keyedConnector(async (random, tripId, manage) =>
  tripClient(`${url}/functions/v1/trip-api`, key, await grokSession(random, secret, manage), tripId)));
