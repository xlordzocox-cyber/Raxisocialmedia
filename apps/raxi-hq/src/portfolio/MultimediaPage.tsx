import { TileImage } from './TileImage';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { AgencyHeader } from '../agency/AgencyHeader';
import { Link, useSearchParams } from 'react-router-dom';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseWorkspace } from '../persistence/supabaseIdeaRepository';
import {
  buildMedia, characterLabel, countBySection, filterMedia, groupByDay, LEVEL_LABEL, parseMediaSection, sectionOf,
  type MediaAsset, type MediaSection, type MediaView,
} from './mediaModel';
import { neighbours } from './portfolioModel';
import { InstagramExportDialog, InstagramVariants, type InstagramDeps } from '../instagram/InstagramExportDialog';
import { InspectorShell } from './InspectorShell';
import { HiddenConfirm } from './HiddenConfirm';
import { useWide } from './useWide';
import './fototeca.css';

const BUCKET = 'raxi-hq-private';
type Load = { phase: 'loading' } | { phase: 'error'; message: string } | { phase: 'ready'; view: MediaView };

/** Owner-only reads (RLS). Read-only page: no writes, no generation, no cost. */
export async function loadMultimedia(client: SupabaseClient, ownerId: string): Promise<MediaView> {
  const ws = await client.rpc('raxi_get_workspace');
  if (ws.error || !ws.data) throw new Error('No se encontró tu workspace.');
  const workspaceId = parseWorkspace(ws.data, ownerId).id;
  const [a, i, c] = await Promise.all([
    client.from('raxi_assets').select('id,workspace_id,kind,parent_asset_id,object_path,mime_type,sha256,byte_size,external_asset_id,metadata,created_at').eq('workspace_id', workspaceId),
    client.from('raxi_portfolio_items').select('workspace_id,asset_id,collection_id').eq('workspace_id', workspaceId),
    client.from('raxi_portfolio_collections').select('id,workspace_id,title').eq('workspace_id', workspaceId),
  ]);
  if (a.error || i.error || c.error) throw new Error('No se pudo leer Multimedia.');
  return buildMedia(workspaceId, a.data, i.data, c.data);
}

async function signedUrls(client: SupabaseClient, assets: MediaAsset[]): Promise<Record<string, string>> {
  const paths = [...new Set(assets.map((a) => a.objectPath))];
  const out: Record<string, string> = {};
  for (let k = 0; k < paths.length; k += 100) {
    const { data, error } = await client.storage.from(BUCKET).createSignedUrls(paths.slice(k, k + 100), 60 * 30);
    if (error || !data) continue;
    for (const d of data) if (d.path && d.signedUrl) out[d.path] = d.signedUrl;
  }
  return out;
}

export function MultimediaPage({ client, ownerId, instagram }: { client: SupabaseClient; ownerId: string; instagram?: InstagramDeps }) {
  const [state, setState] = useState<Load>({ phase: 'loading' });
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [params, setParams] = useSearchParams();
  const [hiddenOn, setHiddenOn] = useState(false); // never in the URL: hidden always needs a fresh confirmation
  const [askHidden, setAskHidden] = useState(false);
  const [hiddenFocus, setHiddenFocus] = useState<string>();
  const [exportFor, setExportFor] = useState<string>();
  const wide = useWide();

  const section: MediaSection = hiddenOn ? 'HIDDEN' : parseMediaSection(params.get('nivel'));
  const characters = state.phase === 'ready' ? state.view.characters : [];
  const wanted = params.get('modelo');
  const character = wanted && characters.includes(wanted) ? wanted : 'ALL';
  const onlyLoose = params.get('suelta') === '1';
  const focus = hiddenOn ? hiddenFocus : params.get('foto') ?? undefined; // a hidden photo id never goes to the URL either

  /** One URL write per action (see FototecaPage). */
  const setParam = useCallback((patch: Record<string, string | null>) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    for (const [k, v] of Object.entries(patch)) { if (v === null) next.delete(k); else next.set(k, v); }
    return next;
  }, { replace: true }), [setParams]);
  const open = (id: string | undefined) => { setExportFor(undefined); if (hiddenOn) setHiddenFocus(id); else setParam({ foto: id ?? null }); };
  const articleRef = useRef<HTMLElement | null>(null);
  /** Anterior / Siguiente / arrows: focus follows the photo, so it is not lost on a button that just became disabled. */
  const go = (id: string | undefined) => { if (!id) return; open(id); globalThis.requestAnimationFrame?.(() => articleRef.current?.focus({ preventScroll: true })); };
  /** Filters close the open photo (also a hidden one, kept only in memory) and any export in progress. */
  const refilter = (patch: Record<string, string | null>) => { setHiddenFocus(undefined); setExportFor(undefined); setParam({ ...patch, foto: null }); };

  const reload = useCallback(async () => {
    try { setState({ phase: 'ready', view: await loadMultimedia(client, ownerId) }); }
    catch (e) { setState({ phase: 'error', message: e instanceof Error ? e.message : 'Error inesperado.' }); }
  }, [client, ownerId]);
  useEffect(() => { void reload(); }, [reload]);

  // Only the section on screen is signed. Leaving a section replaces the URLs, so hidden ones never outlive «Ocultas» (UX-05).
  // A reload (e.g. after an Instagram export) keeps the current URLs until the fresh ones arrive; a section change clears them at once.
  const signedSection = useRef<MediaSection | undefined>(undefined);
  useEffect(() => {
    if (state.phase !== 'ready') return;
    let alive = true;
    if (signedSection.current !== section) setUrls({});
    signedSection.current = section;
    void signedUrls(client, state.view.assets.filter((a) => sectionOf(a.level) === section)).then((u) => { if (alive) setUrls(u); });
    return () => { alive = false; };
  }, [client, state, section]);

  const shown = useMemo(() => (state.phase === 'ready' ? filterMedia(state.view.assets, { section, character, onlyLoose }) : []), [state, section, character, onlyLoose]);
  const groups = useMemo(() => groupByDay(shown), [shown]);
  const current = shown.find((a) => a.id === focus);
  const nb = neighbours(shown, focus);
  const counts = state.phase === 'ready' ? countBySection(state.view.assets) : { PUBLIC: 0, HIDDEN: 0, UNCLASSIFIED: 0 };

  const goSection = (next: MediaSection) => {
    if (next === 'HIDDEN') { if (!hiddenOn) setAskHidden(true); return; }
    setHiddenOn(false); setHiddenFocus(undefined); setExportFor(undefined);
    setParam({ nivel: next === 'UNCLASSIFIED' ? 'sinclasificar' : null, foto: null });
  };
  const confirmHidden = () => { setAskHidden(false); setHiddenOn(true); setHiddenFocus(undefined); setExportFor(undefined); setParam({ foto: null }); };
  const onInspectorKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    if ((event.target as HTMLElement).closest?.('input, textarea, select, dialog.ig-dialog')) return;
    if (event.key === 'ArrowLeft' && nb.prev) { event.preventDefault(); go(nb.prev); }
    if (event.key === 'ArrowRight' && nb.next) { event.preventDefault(); go(nb.next); }
  };

  if (state.phase === 'loading') return <><AgencyHeader /><main className="fototeca" role="status">Cargando Archivo…</main></>;
  if (state.phase === 'error') return <><AgencyHeader /><main className="fototeca"><Header /><p role="alert">{state.message}</p></main></>;

  const hidden = section === 'HIDDEN';
  const urlOf = (a: MediaAsset): string | undefined => (sectionOf(a.level) === section ? urls[a.objectPath] : undefined);
  const Title = wide ? 'h3' : 'h1';
  const inspector = current && <article className="foto-detail" tabIndex={-1} aria-label="Detalle de la foto" onKeyDown={onInspectorKey} ref={(el) => { articleRef.current = el; }}>
    <div className="foto-inspector-nav" role="group" aria-label="Recorrer fotos">
      <button type="button" disabled={!nb.prev} onClick={() => go(nb.prev)}>‹ Anterior</button>
      <button type="button" disabled={!nb.next} onClick={() => go(nb.next)}>Siguiente ›</button>
      <button type="button" className="foto-inspector-close" onClick={() => open(undefined)}>Cerrar</button>
    </div>
    <div className="foto-detail-media">{urlOf(current) ? <img src={urlOf(current)} alt={current.ariaFile ?? 'Foto archivada'} /> : <span className="foto-missing">Cargando…</span>}</div>
    <div className="foto-detail-body">
      <Title id="media-inspector-title" className="foto-inspector-title">{current.characterId ? characterLabel(current.characterId) : 'Sin personaje'}</Title>
      <p><b>{current.level ? LEVEL_LABEL[current.level] : 'Sin clasificar'}</b> · {new Date(current.createdAt).toLocaleString('es-MX')}</p>
      {current.campaignRefs.length
        ? <p>Campañas: {current.campaignRefs.map((c, k) => <span key={c.id}>{k > 0 && ', '}<Link to={`/fototeca?coleccion=${encodeURIComponent(c.id)}`}>{c.title}</Link></span>)}</p>
        : <p>Sin campaña en la Fototeca</p>}
      {urlOf(current) && <a className="foto-download" href={urlOf(current)} download target="_blank" rel="noreferrer">Abrir original</a>}
      {/* Only classified photos of a model can be a series base: an unclassified photo is never assumed public. */}
      {current.characterId && current.level && <Link className="foto-download" to={`/series/nueva?base=${current.id}&modelo=${current.characterId}`}>Crear serie de continuidad</Link>}
      {current.characterId && !current.level && <p className="foto-meta">Clasifica su nivel para poder crear una serie con esta foto.</p>}
      {/* Instagram is public: only PUBLIC photos; unclassified ones say why; NSFW/EXPLICIT show nothing (the server also refuses). */}
      {current.level === 'PUBLIC' && <button type="button" disabled={!urlOf(current)} onClick={() => setExportFor(current.id)}>Exportar para Instagram</button>}
      {!current.level && <p className="foto-meta">Clasifica su nivel para exportarla</p>}
      {current.level === 'PUBLIC' && <InstagramVariants key={`igv-${current.id}`} client={client} variants={state.view.variants[current.id] ?? []} />}
      {current.level === 'PUBLIC' && urlOf(current) && <InstagramExportDialog key={`igd-${current.id}`} client={client} asset={current} imageUrl={urlOf(current)!}
        open={exportFor === current.id} onClose={() => setExportFor(undefined)} onExported={() => void reload()} {...instagram} />}
      <details className="foto-tech"><summary>Detalles técnicos</summary>
        <p className="foto-meta">{current.ariaFile ? `${current.ariaFile} · ` : ''}{`SHA-256 ${current.sha256} · ${(current.byteSize / 1024).toFixed(0)} KB`}</p>
      </details>
    </div>
  </article>;

  return <><AgencyHeader /><main className="fototeca">
    <Header />
    <section className={`foto-collection${current && wide ? ' has-inspector' : ''}`} aria-label="Todas las fotos">
      <div className="media-filters media-sections" role="group" aria-label="Nivel de contenido">
        <button type="button" aria-pressed={section === 'PUBLIC'} onClick={() => goSection('PUBLIC')}>{`Públicas (${counts.PUBLIC})`}</button>
        <button type="button" aria-pressed={section === 'UNCLASSIFIED'} onClick={() => goSection('UNCLASSIFIED')}>{`Sin clasificar (${counts.UNCLASSIFIED})`}</button>
        <button type="button" className="media-hidden-tab" aria-pressed={hidden} onClick={() => goSection('HIDDEN')}>{`🔒 Ocultas · NSFW (${counts.HIDDEN})`}</button>
      </div>
      {section === 'PUBLIC' && <p className="foto-meta">Aptas para canales públicos; no significa publicadas.</p>}
      {section === 'UNCLASSIFIED' && <p className="foto-meta">Fotos archivadas sin nivel de contenido. No se muestran entre las públicas hasta clasificarlas.</p>}
      {hidden && <p className="foto-meta">Solo para Fanvue. Nunca se usan en Instagram ni en redes públicas.</p>}
      <div className="media-filters" role="group" aria-label="Filtrar">
        <button type="button" aria-pressed={character === 'ALL'} onClick={() => refilter({ modelo: null })}>Todas</button>
        {characters.map((ch) => <button key={ch} type="button" aria-pressed={character === ch} onClick={() => refilter({ modelo: ch })}>{characterLabel(ch)}</button>)}
        <button type="button" aria-pressed={onlyLoose} onClick={() => refilter({ suelta: onlyLoose ? null : '1' })}>Sin campaña</button>
      </div>
      <p className="foto-meta">{`${shown.length} de ${state.view.assets.length} fotos archivadas · las más recientes primero. Solo aparecen las fotos ya archivadas en Raxi HQ.`}</p>
      <div className="foto-workspace">
        <div className="foto-gallery">
          {!shown.length && <p>No hay fotos con este filtro.</p>}
          {groups.map((g) => <section key={g.day} aria-label={g.day}>
            <h3 className="media-day">{g.day}</h3>
            <div className="foto-grid media-grid" role="list">
              {g.assets.map((a) => <button key={a.id} role="listitem" type="button" className={`foto-tile${hidden ? ' media-blur' : ''}`} aria-pressed={a.id === focus} aria-label={`Foto ${a.ariaFile ?? a.id}`} onClick={() => open(a.id)}>
                <TileImage src={urlOf(a)} alt={a.ariaFile ?? 'Foto archivada'} />
                {!a.campaigns.length && <span className="foto-tag" aria-hidden="true">Sin campaña</span>}
              </button>)}
            </div>
          </section>)}
        </div>
        <InspectorShell wide={wide} open={!!current} labelledBy="media-inspector-title" label="Foto seleccionada" onClose={() => open(undefined)}>{inspector}</InspectorShell>
      </div>
    </section>
    {askHidden && <HiddenConfirm onConfirm={confirmHidden} onCancel={() => setAskHidden(false)} />}
  </main></>;
}

function Header() {
  return <div className="page-title"><h1>Archivo</h1><p>Biblioteca multimedia · todas las fotos archivadas</p></div>;
}
