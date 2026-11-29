import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { IgVariant, MediaAsset } from '../portfolio/mediaModel';
import { IG_FORMATS, TTL_SECONDS, cropBoxFor, encodeUnderLimit, focusFromFace, moveBox, outputSize, type Box, type IgFormat } from './exportModel';
import { createFaceDetector, type DetectFace } from './faceDetector';
import { loadImage as loadBrowserImage, renderJpeg as renderBrowserJpeg, type RenderJpeg } from './renderJpeg';

export type { RenderJpeg } from './renderJpeg';
export type InstagramDeps = { detectFace?: DetectFace; renderJpeg?: RenderJpeg; loadImage?: (url: string) => Promise<HTMLImageElement> };

// One detector for the whole app: MediaPipe only loads the first time a dialog opens.
const defaultDetectFace = createFaceDetector();
const FORMATS: IgFormat[] = ['4:5', '1:1', '9:16'];
type Ttl = (typeof TTL_SECONDS)[number];
const TTL_LABEL: Record<Ttl, string> = { 86400: '24 h', 259200: '72 h', 604800: '7 días' };
const PREVIEW_W = 240; // matches .ig-preview width in fototeca.css
const MIN_W = 320;
const EXPORT_FAIL = 'No se pudo crear el enlace para Instagram. Inténtalo de nuevo.';
type LinkResult = { url: string; expiresAt: string };

class ServerError extends Error {}

/** Server errors come back as { error: '<mensaje>' }; supabase-js puts the Response in error.context. */
async function serverMessage(error: unknown, fallback: string): Promise<string> {
  const ctx = (error as { context?: { json?: () => Promise<unknown> } } | null)?.context;
  try {
    const body = typeof ctx?.json === 'function' ? ((await ctx.json()) as { error?: unknown }) : null;
    if (typeof body?.error === 'string' && body.error.length > 0 && body.error.length <= 300) return body.error;
  } catch { /* not JSON */ }
  return fallback;
}

async function callExport(client: SupabaseClient, body: FormData): Promise<LinkResult> {
  const { data, error } = await client.functions.invoke('instagram-export', { body });
  if (error) throw new ServerError(await serverMessage(error, EXPORT_FAIL));
  const d = data as { url?: unknown; expires_at?: unknown } | null;
  if (!d || typeof d.url !== 'string' || !/^https?:\/\//.test(d.url) || typeof d.expires_at !== 'string') throw new ServerError(EXPORT_FAIL);
  return { url: d.url, expiresAt: d.expires_at };
}

function TtlPicker({ value, onChange }: { value: Ttl; onChange(t: Ttl): void }) {
  return <div className="media-filters" role="group" aria-label="Vigencia del enlace">
    {TTL_SECONDS.map((t) => <button key={t} type="button" aria-pressed={value === t} onClick={() => onChange(t)}>{TTL_LABEL[t]}</button>)}
  </div>;
}

function LinkView({ link, downloadUrl }: { link: LinkResult; downloadUrl?: string }) {
  const [copied, setCopied] = useState<string>();
  const copy = async () => {
    try { await navigator.clipboard.writeText(link.url); setCopied('Enlace copiado.'); }
    catch { setCopied('No se pudo copiar; selecciona el enlace y cópialo a mano.'); }
  };
  const expires = new Date(link.expiresAt);
  return <div className="ig-result">
    <a className="ig-link" href={link.url} target="_blank" rel="noreferrer">{link.url}</a>
    <div className="foto-actions">
      <button type="button" onClick={() => void copy()}>Copiar enlace</button>
      {downloadUrl && <a className="foto-download" href={downloadUrl} download="instagram.jpg">Descargar JPEG</a>}
    </div>
    <p className="foto-meta">{`Caduca: ${Number.isNaN(expires.getTime()) ? link.expiresAt : expires.toLocaleString('es-MX')}`}</p>
    <p className="foto-meta" role="status">{copied ?? ''}</p>
  </div>;
}

type DialogProps = { client: SupabaseClient; asset: MediaAsset; imageUrl: string; open: boolean; onClose(): void; onExported(): void } & InstagramDeps;

export function InstagramExportDialog(props: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    // Native modal: inert page, focus containment, Esc and focus return come from the browser.
    const d = ref.current;
    if (!d) return;
    if (props.open && !d.open) d.showModal?.();
    if (!props.open && d.open) d.close?.();
  }, [props.open]);
  return <dialog ref={ref} className="ig-dialog" aria-labelledby={titleId} onClose={props.onClose}>
    <h1 id={titleId}>Exportar para Instagram</h1>
    {props.open && <ExportBody {...props} />}
    <form method="dialog"><button type="submit">Cerrar</button></form>
  </dialog>;
}

function ExportBody({ client, asset, imageUrl, onExported, detectFace = defaultDetectFace, renderJpeg = renderBrowserJpeg, loadImage = loadBrowserImage }: DialogProps) {
  // The archive reloads (new signed URLs) after an export; keep the photo this dialog opened with.
  const [src] = useState(imageUrl);
  const [img, setImg] = useState<HTMLImageElement>();
  const [face, setFace] = useState<Box | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [format, setFormat] = useState<IgFormat>('4:5');
  const [ttl, setTtl] = useState<Ttl>(86400);
  const [box, setBox] = useState<Box>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<LinkResult>();
  const [downloadUrl, setDownloadUrl] = useState<string>();
  const errorRef = useRef<HTMLParagraphElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const hintId = useId();

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const image = await loadImage(src);
        const found = await detectFace(image).catch(() => null);
        if (!alive) return;
        setImg(image); setFace(found);
        setBox(cropBoxFor(image.naturalWidth, image.naturalHeight, '4:5', focusFromFace(found, image.naturalWidth, image.naturalHeight)));
      } catch { if (alive) setLoadError(true); }
    })();
    return () => { alive = false; };
  }, [src, loadImage, detectFace]);
  useEffect(() => { if (error) errorRef.current?.focus?.(); }, [error]);
  useEffect(() => () => { if (downloadUrl) URL.revokeObjectURL(downloadUrl); }, [downloadUrl]);

  if (loadError) return <p role="alert">No se pudo cargar la foto. Cierra y vuelve a intentarlo.</p>;
  if (!img || !box) return <p role="status">Cargando la foto…</p>;
  const W = img.naturalWidth; const H = img.naturalHeight;
  const scale = PREVIEW_W / box.w;

  const pickFormat = (f: IgFormat) => {
    // Keep the centre the user chose (or the face) when switching proportion.
    setFormat(f); setBox(cropBoxFor(W, H, f, { x: (box.x + box.w / 2) / W, y: (box.y + box.h / 2) / H }));
  };
  const recenter = () => setBox(cropBoxFor(W, H, format, focusFromFace(face, W, H)));
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const last = drag.current;
    if (!last) return;
    drag.current = { x: e.clientX, y: e.clientY };
    // Dragging the photo one way moves the crop the other way, in source pixels.
    setBox((b) => b && moveBox(b, -(e.clientX - last.x) / scale, -(e.clientY - last.y) / scale, W, H));
  };
  const endDrag = () => { drag.current = null; };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = Math.round(box.w * 0.05);
    const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (!d[e.key]) return;
    e.preventDefault();
    setBox((b) => b && moveBox(b, d[e.key][0], d[e.key][1], W, H));
  };

  async function exportNow() {
    if (!img || !box) return;
    const out = outputSize(box, format);
    if (out.w < MIN_W) { setError(`La foto es demasiado pequeña para Instagram: el recorte necesita al menos ${MIN_W} px de ancho.`); return; }
    setBusy(true); setError(undefined); setResult(undefined);
    try {
      const { blob } = await encodeUnderLimit((q) => renderJpeg(img, box, out, q));
      const body = new FormData();
      body.set('action', 'export'); body.set('parent_id', asset.id); body.set('format', format);
      body.set('crop', JSON.stringify({ x: box.x, y: box.y, w: box.w, h: box.h })); body.set('face', face ? '1' : '0');
      body.set('ttl', String(ttl)); body.set('file', blob, 'instagram.jpg');
      const link = await callExport(client, body);
      setResult(link);
      setDownloadUrl(typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : undefined);
      onExported();
    } catch (e) {
      setError(e instanceof ServerError ? e.message : e instanceof Error && e.message === 'too_big' ? 'El JPEG supera 8 MB incluso con calidad 0.8.' : 'No se pudo preparar el JPEG.');
    } finally { setBusy(false); }
  }

  return <div className="ig-body">
    <div className="ig-row" role="group" aria-label="Formato">
      {FORMATS.map((f) => <span key={f} className="ig-format">
        <button type="button" aria-pressed={format === f} onClick={() => pickFormat(f)}>{f}</button>
        {IG_FORMATS[f].story && <span className="foto-meta">Solo Story</span>}
      </span>)}
    </div>
    <div className="ig-preview" role="group" aria-label="Vista previa del recorte" aria-describedby={hintId} tabIndex={0}
      style={{ height: Math.round(box.h * scale) }}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag} onKeyDown={onKeyDown}>
      <img src={src} alt="" draggable={false} style={{ width: W * scale, height: H * scale, transform: `translate(${-box.x * scale}px, ${-box.y * scale}px)` }} />
    </div>
    <p id={hintId} className="foto-meta">Arrastra la foto o usa las flechas para mover el recorte.</p>
    {!face && <p className="foto-meta">No encontré la cara; ajusta el recorte</p>}
    <button type="button" onClick={recenter}>Recentrar en la cara</button>
    <TtlPicker value={ttl} onChange={setTtl} />
    <div className="ig-row">
      <button type="button" disabled={busy} onClick={() => void exportNow()}>{busy ? 'Exportando…' : 'Exportar y crear enlace'}</button>
      {error && <p ref={errorRef} className="ig-error" role="alert" tabIndex={-1}>{error}</p>}
    </div>
    {result && <LinkView link={result} downloadUrl={downloadUrl} />}
  </div>;
}

/** Ya exportadas: un enlace nuevo con otra vigencia, sin volver a recortar. */
export function InstagramVariants({ client, variants }: { client: SupabaseClient; variants: IgVariant[] }) {
  const [linkFor, setLinkFor] = useState<string>();
  const [ttl, setTtl] = useState<Ttl>(86400);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<LinkResult>();
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (error) errorRef.current?.focus?.(); }, [error]);
  if (!variants.length) return <></>;

  const start = (id: string) => { setLinkFor(id); setTtl(86400); setError(undefined); setResult(undefined); };
  async function createLink(id: string) {
    setBusy(true); setError(undefined); setResult(undefined);
    try {
      const body = new FormData();
      body.set('action', 'link'); body.set('asset_id', id); body.set('ttl', String(ttl));
      setResult(await callExport(client, body));
    } catch (e) { setError(e instanceof ServerError ? e.message : EXPORT_FAIL); }
    finally { setBusy(false); }
  }

  return <section className="ig-variants" aria-label="Variantes para Instagram">
    <h4>Variantes para Instagram</h4>
    <ul>
      {variants.map((v) => <li key={v.id}>
        <div className="ig-row">
          <span>{`${v.format} · ${new Date(v.createdAt).toLocaleString('es-MX')}`}</span>
          <button type="button" aria-expanded={linkFor === v.id} onClick={() => start(v.id)}>Nuevo enlace</button>
        </div>
        {linkFor === v.id && <div className="ig-body">
          <TtlPicker value={ttl} onChange={setTtl} />
          <div className="ig-row">
            <button type="button" disabled={busy} onClick={() => void createLink(v.id)}>{busy ? 'Creando…' : 'Crear enlace'}</button>
            {error && <p ref={errorRef} className="ig-error" role="alert" tabIndex={-1}>{error}</p>}
          </div>
          {result && <LinkView link={result} />}
        </div>}
      </li>)}
    </ul>
  </section>;
}
