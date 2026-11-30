import { AgencyHeader } from './AgencyHeader';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseWorkspace } from '../persistence/supabaseIdeaRepository';
import { buildPortfolio } from '../portfolio/portfolioModel';
import { buildMedia } from '../portfolio/mediaModel';
import { buildAgency, type AgencyView, type ProductionStage } from './agencyModel';
import { TalentCard } from '../talent/TalentCard';
import './agency.css';

const BUCKET = 'raxi-hq-private';
type Load = { phase: 'loading' } | { phase: 'error'; message: string } | { phase: 'ready'; view: AgencyView; urls: Record<string, string> };
const STAGE_LABEL: Record<ProductionStage, string> = { FIX: 'Por corregir', REVIEW: 'En revisión', READY: 'Lista para publicar', PUBLISHING: 'Publicándose', DONE: 'Publicada' };
const QUEUE = 6;
const CHANNEL_LABEL: Record<string, string> = { INSTAGRAM: 'Instagram', INSTAGRAM_STORY: 'Stories', TEASER: 'Teaser', FANVUE_FEED: 'Fanvue feed', FANVUE_CHAT: 'Fanvue chat' };

/** Owner-only reads (RLS). Read-only page: no writes, no generation, no cost. */
/** Signs talent portraits plus the first `previews` pending photos (the visible queue); the rest are signed on demand. */
export async function loadAgency(client: SupabaseClient, ownerId: string, { previews = QUEUE }: { previews?: number } = {}): Promise<{ view: AgencyView; urls: Record<string, string> }> {
  const ws = await client.rpc('raxi_get_workspace');
  if (ws.error || !ws.data) throw new Error('No se encontró tu workspace.');
  const workspaceId = parseWorkspace(ws.data, ownerId).id;
  const [c, i, a, v] = await Promise.all([
    client.from('raxi_portfolio_collections').select('*').eq('workspace_id', workspaceId),
    client.from('raxi_portfolio_items').select('*').eq('workspace_id', workspaceId),
    client.from('raxi_assets').select('id,workspace_id,kind,object_path,mime_type,sha256,byte_size,external_asset_id,metadata,created_at').eq('workspace_id', workspaceId),
    client.from('raxi_identity_versions').select('*').eq('workspace_id', workspaceId),
  ]);
  if (c.error || i.error || a.error) throw new Error('No se pudo leer la agencia.');
  // Identity is optional here: if it cannot be read, cards say «Sin identidad» and fall back to the archive photo.
  const identities = v.error || !Array.isArray(v.data) ? undefined : { workspaceId, versions: v.data, assets: a.data };
  const view = buildAgency(buildPortfolio(workspaceId, c.data, i.data, a.data), buildMedia(workspaceId, a.data, i.data, c.data), identities);
  const paths = [...new Set([...view.talent.map((t) => t.portraitPath), ...view.pending.slice(0, previews).map((p) => p.previewPath)].filter((p): p is string => !!p))];
  return { view, urls: await signPaths(client, paths) };
}

async function signPaths(client: SupabaseClient, paths: string[]): Promise<Record<string, string>> {
  const urls: Record<string, string> = {};
  if (paths.length) {
    const { data } = await client.storage.from(BUCKET).createSignedUrls(paths, 60 * 30);
    for (const d of data ?? []) if (d.path && d.signedUrl) urls[d.path] = d.signedUrl;
  }
  return urls;
}

export function AgenciaPage({ client, ownerId }: { client: SupabaseClient; ownerId: string }) {
  const [state, setState] = useState<Load>({ phase: 'loading' });
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    let alive = true;
    loadAgency(client, ownerId)
      .then((r) => { if (alive) setState({ phase: 'ready', ...r }); })
      .catch((cause) => { if (alive) setState({ phase: 'error', message: cause instanceof Error ? cause.message : 'No se pudo leer la agencia.' }); });
    return () => { alive = false; };
  }, [client, ownerId]);

  return <div className="agency">
    <AgencyHeader />
    <main className="agency-main">
      {state.phase === 'loading' && <p role="status">Cargando la agencia…</p>}
      {state.phase === 'error' && <p role="alert">{state.message}</p>}
      {state.phase === 'ready' && <>
        <section className="agency-hero">
          <p className="agency-eyebrow">Agencia</p>
          <h1>Tu agencia, hoy</h1>
          <p className="agency-lead">{state.view.pending.length === 0 ? 'Nada espera tu decisión.' : state.view.pending.length === 1 ? '1 decisión espera por ti.' : `${state.view.pending.length} decisiones esperan por ti.`}</p>
        </section>

        <section aria-labelledby="ag-toca" className="agency-section">
          <h2 id="ag-toca">Te toca</h2>
          {state.view.pending.length === 0 ? <p className="agency-empty">Todo lo pendiente está decidido.</p> : <ul className="agency-cards agency-queue">
            {(showAll ? state.view.pending : state.view.pending.slice(0, QUEUE)).map((p) => <li key={p.itemId} className="agency-card agency-pending">
              {p.previewPath && state.urls[p.previewPath]
                ? <img src={state.urls[p.previewPath]} alt="" className="agency-thumb" loading="lazy" decoding="async" />
                : <div className="agency-thumb agency-thumb-empty" aria-hidden="true"><span>Sin vista previa</span></div>}
              <div className="agency-pending-body">
                <p className={`agency-tag agency-tag-${p.kind.toLowerCase()}`}>{p.kind === 'FIX' ? 'QA pide corrección' : 'Lista para tu decisión'}</p>
                <h3>{p.collectionTitle}</h3>
                <p className="agency-meta">Foto {p.position}</p>
                <Link to={`/fototeca?coleccion=${encodeURIComponent(p.collectionId)}&foto=${encodeURIComponent(p.itemId)}&desde=agencia`} className="agency-action"
                  aria-label={`Revisar ${p.collectionTitle}, foto ${p.position}`}>Revisar</Link>
              </div>
            </li>)}
          </ul>}
          {!showAll && state.view.pending.length > QUEUE && <button type="button" className="agency-more" onClick={() => {
            setShowAll(true);
            const rest = state.view.pending.slice(QUEUE).flatMap((p) => (p.previewPath && !state.urls[p.previewPath] ? [p.previewPath] : []));
            if (rest.length) void signPaths(client, [...new Set(rest)]).then((more) => setState((s) => (s.phase === 'ready' ? { ...s, urls: { ...s.urls, ...more } } : s)));
          }}>Ver las {state.view.pending.length - QUEUE} restantes</button>}
        </section>

        <section aria-labelledby="ag-talento" className="agency-section">
          <h2 id="ag-talento">Talento</h2>
          {state.view.talent.length === 0 ? <p className="agency-empty">Aún no hay modelos con fotos archivadas.</p> : <ul className="agency-talent">
            {state.view.talent.map((t) => <TalentCard key={t.id} talent={t} url={t.portraitPath ? state.urls[t.portraitPath] : undefined} />)}
          </ul>}
        </section>

        <section aria-labelledby="ag-prod" className="agency-section">
          <h2 id="ag-prod">Producción en curso</h2>
          {state.view.productions.length === 0 ? <p className="agency-empty">Aún no hay producciones en curso.</p> : <ul className="agency-cards">
            {state.view.productions.map((p) => <li key={p.id} className="agency-card">
              <p className="agency-tag">{p.character} · {CHANNEL_LABEL[p.channel] ?? p.channel}</p>
              <p className={`agency-stage agency-stage-${p.stage.toLowerCase()}`}>{STAGE_LABEL[p.stage]}</p>
              <h3>{p.title}</h3>
              <p className="agency-meta">{p.approved} de {p.total} aprobadas · {p.published} publicadas{p.blocked > 0 ? ` · ${p.blocked} por corregir` : ''}</p>
              <div className="agency-bar" role="img" aria-label={`${p.approved} de ${p.total} fotos aprobadas`}><span style={{ width: `${p.total ? Math.round((p.approved / p.total) * 100) : 0}%` }} /></div>
              <Link to={`/fototeca?coleccion=${encodeURIComponent(p.id)}`} className="agency-action">Abrir en Fototeca</Link>
            </li>)}
          </ul>}
        </section>
      </>}
    </main>
  </div>;
}
