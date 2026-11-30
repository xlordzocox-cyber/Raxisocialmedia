import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { AuthOAuthServerApi } from '@supabase/supabase-js';
import { supabase } from './client';

// Consent page for the Supabase OAuth 2.1 server (authorization path /oauth/consent). It lives behind
// ProtectedRoute, so without a session the user goes to login and comes back with the same authorization_id.
// API: https://supabase.com/docs/guides/auth/oauth-server/getting-started (supabase-js 2.118 types, 2026-11-29).

export type ConsentApi = Pick<AuthOAuthServerApi, 'getAuthorizationDetails' | 'approveAuthorization' | 'denyAuthorization'>;
type Details = { authorization_id: string; redirect_uri: string; scope?: string; client: { name: string; uri?: string }; user: { email: string } };
type State =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ask'; details: Details }
  | { kind: 'leaving' };

const LOAD_ERROR = 'No se pudo cargar la solicitud de autorización. Vuelve a conectar desde Claude.';

/** Only absolute http(s) URLs are followed; anything else (javascript:, data:, protocol-relative) is refused. */
export function safeRedirect(value: unknown): string | null {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return null;
  try { const u = new URL(value); return u.protocol === 'https:' || u.protocol === 'http:' ? value : null; } catch { return null; }
}
const hostOf = (url: string) => { try { return new URL(url).host; } catch { return url; } };

export function OAuthConsentPage({ api = supabase?.auth.oauth ?? null, go = (url: string) => window.location.assign(url) }: { api?: ConsentApi | null; go?: (url: string) => void }) {
  const [params] = useSearchParams();
  const id = params.get('authorization_id');
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const goRef = useRef(go); // a new default `go` each render must not re-run the effect
  goRef.current = go;
  const deciding = useRef(false);

  useEffect(() => {
    let alive = true;
    if (!id) { setState({ kind: 'error', message: 'Falta el identificador de la autorización. Vuelve a conectar desde Claude.' }); return; }
    if (!api) { setState({ kind: 'error', message: 'El acceso todavía no está configurado.' }); return; }
    void (async () => {
      try {
        const { data, error } = await api.getAuthorizationDetails(id);
        if (!alive) return;
        if (error || !data) { setState({ kind: 'error', message: LOAD_ERROR }); return; }
        if ('authorization_id' in data) { setState({ kind: 'ask', details: data as Details }); return; }
        const url = safeRedirect((data as { redirect_url?: unknown }).redirect_url);
        if (!url) { setState({ kind: 'error', message: LOAD_ERROR }); return; }
        setState({ kind: 'leaving' });
        goRef.current(url);
      } catch {
        if (alive) setState({ kind: 'error', message: LOAD_ERROR });
      }
    })();
    return () => { alive = false; };
  }, [id, api]);

  async function decide(approve: boolean) {
    if (!api || !id || deciding.current) return; // synchronous lock: two clicks in the same tick send one decision
    deciding.current = true;
    setBusy(true); setDecisionError(null);
    const failed = () => { deciding.current = false; setDecisionError('No se pudo registrar tu decisión. Inténtalo de nuevo.'); setBusy(false); };
    try {
      const { data, error } = approve
        ? await api.approveAuthorization(id, { skipBrowserRedirect: true })
        : await api.denyAuthorization(id, { skipBrowserRedirect: true });
      const url = error ? null : safeRedirect(data?.redirect_url);
      if (!url) { failed(); return; }
      setState({ kind: 'leaving' });
      goRef.current(url);
    } catch {
      failed();
    }
  }

  return <main className="auth-shell"><section className="auth-card oauth-consent" aria-labelledby="consent-title" aria-busy={state.kind === 'loading' || busy}>
    <p>RAXI HQ · STUDIO</p>
    <h1 id="consent-title">Conectar con Raxi HQ</h1>
    {state.kind === 'loading' && <p role="status">Cargando la solicitud…</p>}
    {state.kind === 'leaving' && <p role="status">Volviendo a la aplicación…</p>}
    {state.kind === 'error' && <p role="alert">{state.message}</p>}
    {state.kind === 'ask' && <>
      <p><strong>{state.details.client.name}</strong> quiere acceder a tu cuenta de Raxi HQ.</p>
      <p className="oauth-consent-warning">Claude podrá ver tus personajes y fotos públicas. Solo lectura: no podrá crear, cambiar, borrar ni publicar nada, ni ver contenido de Fanvue.</p>
      <dl className="oauth-consent-details">
        <dt>Cuenta</dt><dd>{state.details.user.email}</dd>
        <dt>Te devolverá a</dt><dd>{hostOf(state.details.redirect_uri)}</dd>
        {state.details.scope && <><dt>Permisos pedidos</dt><dd>{state.details.scope}</dd></>}
      </dl>
      {decisionError && <p role="alert">{decisionError}</p>}
      <div className="oauth-consent-actions">
        <button type="button" disabled={busy} onClick={() => decide(true)}>Aprobar</button>
        <button type="button" disabled={busy} onClick={() => decide(false)}>Rechazar</button>
      </div>
    </>}
  </section></main>;
}
