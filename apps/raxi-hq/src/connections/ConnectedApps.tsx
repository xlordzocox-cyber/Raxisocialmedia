import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuthOAuthServerApi } from '@supabase/supabase-js';

// Apps the user authorised through the Supabase OAuth 2.1 server (for example Claude through the raxi-creation MCP).
// Removing a connector in the app does NOT revoke it here: revokeGrant marks the consent revoked, ends that client's
// sessions and invalidates its refresh tokens (supabase-js 2.118 types, 2026-11-30).

export type GrantsApi = Pick<AuthOAuthServerApi, 'listGrants' | 'revokeGrant'>;
type Grant = { client: { id: string; name: string }; scopes: string[]; granted_at: string };
type Load = { phase: 'loading' } | { phase: 'error' } | { phase: 'ready'; grants: Grant[] };

const dateOf = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }); };

export function ConnectedApps({ api }: { api?: GrantsApi | null }) {
  const [state, setState] = useState<Load>({ phase: 'loading' });
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string }>();
  const revoking = useRef(false);

  const reload = useCallback(async () => {
    if (!api) return;
    try {
      const { data, error } = await api.listGrants();
      setState(error || !data ? { phase: 'error' } : { phase: 'ready', grants: data as Grant[] });
    } catch { setState({ phase: 'error' }); }
  }, [api]);
  useEffect(() => { void reload(); }, [reload]);

  async function revoke(grant: Grant) {
    if (!api || revoking.current) return;
    revoking.current = true; setBusy(true); setNotice(undefined);
    try {
      const { error } = await api.revokeGrant({ clientId: grant.client.id });
      if (error) throw new Error('revoke');
      setNotice({ kind: 'ok', text: `Acceso revocado: ${grant.client.name} ya no puede leer Raxi HQ.` });
      setConfirming(null);
      await reload();
    } catch {
      setNotice({ kind: 'error', text: 'No se pudo revocar el acceso. Inténtalo de nuevo.' });
    } finally { revoking.current = false; setBusy(false); }
  }

  if (!api) return null;
  return <section className="conexion-card" aria-labelledby="apps-title" aria-busy={state.phase === 'loading' || busy}>
    <div className="conexion-head"><h2 id="apps-title">Aplicaciones conectadas</h2></div>
    <p className="conexion-meta">Aplicaciones a las que diste acceso a tu cuenta, como Claude. Quitar el conector en la aplicación no basta: revócalo aquí.</p>
    {state.phase === 'loading' && <p role="status">Cargando aplicaciones…</p>}
    {state.phase === 'error' && <p role="alert">No se pudieron leer las aplicaciones conectadas.</p>}
    {state.phase === 'ready' && state.grants.length === 0 && <p>Ninguna aplicación tiene acceso a tu cuenta.</p>}
    {state.phase === 'ready' && state.grants.length > 0 && <ul className="apps-list">
      {state.grants.map((g) => <li key={g.client.id} className="apps-item">
        <div><strong>{g.client.name}</strong><p className="conexion-meta">Desde {dateOf(g.granted_at)} · Permisos: {g.scopes.join(', ')}</p></div>
        {confirming === g.client.id
          ? <div className="conexion-actions" role="group" aria-label={`Confirmar revocación de ${g.client.name}`}>
              <p>{`${g.client.name} dejará de poder leer Raxi HQ y tendrás que volver a conectarlo para usarlo.`}</p>
              <button type="button" disabled={busy} onClick={() => revoke(g)}>Sí, revocar</button>
              <button type="button" disabled={busy} onClick={() => setConfirming(null)}>Cancelar</button>
            </div>
          : <div className="conexion-actions"><button type="button" disabled={busy} onClick={() => { setNotice(undefined); setConfirming(g.client.id); }}>Revocar</button></div>}
      </li>)}
    </ul>}
    {notice && <p role={notice.kind === 'error' ? 'alert' : 'status'} className={`conexion-notice conexion-notice-${notice.kind}`}>{notice.text}</p>}
  </section>;
}
