import { useEffect, useRef, useState } from 'react';
import { api, grokConnectorUrl } from '../../app/api';

type Scope = 'read' | 'write' | 'manage';
type KeyInfo = { id: string; name: string; scope: Scope };

export function ConnectorKeys() {
  const [scope, setScope] = useState<Scope>('read');
  const [keys, setKeys] = useState<KeyInfo[]>([]);
  const [issued, setIssued] = useState<{ id: string; key: string }>();
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    api.invites().then(list => {
      if (active) setKeys(list.filter(i => i.name.startsWith('Grok API key · ')).map(i => ({ id: i.id, name: i.name, scope: i.role === 'viewer' ? 'read' : i.name.startsWith('Grok API key · plan · ') ? 'manage' : 'write' })));
    }).catch(() => { if (active) setMessage('Could not load existing keys. Reopen Share to retry.'); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);
  async function generate() {
    setBusy(true); setMessage(''); setIssued(undefined);
    try {
      const { id, name, key } = await api.createConnectorKey(scope);
      setIssued({ id, key }); setKeys(list => [...list, { id, name, scope }]);
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Could not generate key.'); }
    finally { setBusy(false); }
  }
  async function revoke(id: string) {
    setBusy(true); setMessage('');
    try {
      await api.revoke(id); setKeys(list => list.filter(k => k.id !== id));
      if (issued?.id === id) setIssued(undefined);
      setMessage('Key revoked.');
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Could not revoke key.'); }
    finally { setBusy(false); }
  }
  return <section className="panel stack" aria-labelledby="connector-heading">
    <h2 id="connector-heading">Grok API keys</h2>
    <label className="field">Key access<select value={scope} disabled={busy} onChange={e => setScope(e.target.value as Scope)}>
      <option value="read">Read only</option><option value="write">Read and write checklists</option><option value="manage">Manage trip plan</option>
    </select></label>
    <p>{scope === 'read' ? 'Read the itinerary and checklists for this trip.' : scope === 'manage' ? 'Create, edit and delete plan entries, including activities, cities, shared notes, places and checklists. Cannot manage access or delete the trip.' : 'Read the itinerary and checklists, add checklist items, and change their status.'}</p>
    <div className="actions"><button type="button" className="button" disabled={busy} onClick={() => void generate()}>Generate API key</button></div>
    {issued && <>
      <label className="field">New API key (shown once)<input ref={field} readOnly value={issued.key} autoComplete="off" spellCheck={false} onFocus={e => e.target.select()} /></label>
      <div className="actions"><button type="button" className="button secondary" onClick={async () => {
        try { await navigator.clipboard.writeText(issued.key); setMessage('Key copied.'); }
        catch { field.current?.select(); setMessage('Copy the selected key with your keyboard.'); }
      }}>Copy key</button><button type="button" className="button secondary" onClick={() => setIssued(undefined)}>Hide key</button></div>
    </>}
    <p>In Grok, use <code>{grokConnectorUrl}</code> as the server URL. Under HTTP headers, enter <code>X-Trip-Api-Key</code> and paste the key as its value. Anyone with the key has its permissions.</p>
    {keys.map(k => <div className="actions" key={k.id}><span>{k.name} ({k.scope})</span><button type="button" className="button secondary" disabled={busy} aria-label={`Revoke ${k.name}`} onClick={() => void revoke(k.id)}>Revoke</button></div>)}
    {message && <p role="status">{message}</p>}
  </section>;
}
