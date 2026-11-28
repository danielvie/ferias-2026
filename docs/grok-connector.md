# Connect Grok to one trip

On the Supabase-backed website, open the trip as its owner. Under **Share → Grok API keys**, leave **Read only** selected and choose **Generate API key**. Copy the key before leaving the page; it cannot be displayed again. No trip publication, master password, OAuth account or xAI API key is required.

In Grok's custom Remote HTTPS connector, enter the server URL displayed on Share. Under **HTTP headers**, use `X-Trip-Api-Key` as the key and paste the entire generated value as the value. Do not add `Bearer`, put the key in the URL, or paste it into chat. Leave Client ID empty. Save the connector and ask: “Use Sol de Ferias to list the pending packing items.” Grok must send the header on discovery as well as tool calls. This path does not offer an OAuth sign-in link.

A **read** key exposes trip dates, cities, scheduled activity titles/times, checklist titles/items and completion status. It cannot edit. A **write** key also lets the holder add checklist items and mark them done or pending. Neither kind exposes notes or permits trip administration. Anyone holding a key has its permissions until the owner selects **Revoke**. Revocation does not erase earlier chat responses.

## Release notes

Deploy `trip-api`, `grok-mcp` and the matching web client together. No new database migration or project-wide Auth setting is needed. Both functions must use the same Supabase server secret. Keys use dedicated viewer/editor members and the existing active-link limit. Only hashed internal sessions/links persist; rotating the server secret requires issuing fresh connector keys. The old `GROK_PUBLIC_TRIP_*` setup is not used by this version. SQLite does not serve a remote Grok connector.

Verification: run `npx vitest run tests/online-api.test.ts -t 'connector key'`. In `supabase/functions/grok-mcp`, run `npx --no-install deno test --node-modules-dir=none connector_test.ts`. After release, test the header in Grok itself before giving anyone a write key.
