// A connector key must never be usable as a planner session or invitation.
// Both Edge Functions derive its internal session; only the session hash is persisted.
export async function grokSession(random: string, secret: string, manage = false) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = await crypto.subtle.sign('HMAC', key, enc.encode(`grok-mcp/${manage ? 'manage' : 'session'}/v1:${random}`));
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
export const keyNamePrefix = 'Grok API key · ';
