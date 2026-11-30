import { useState } from 'react';

// VIS-01: grid tiles load the full original (0.86 MB on average, up to 2 MB). While a large JPEG downloads, the browser
// paints it top-down, so a tile showed a strip of photo over an empty dark block. The photo now stays invisible behind a
// neutral placeholder until it has fully loaded, and a failed load says so. Real thumbnails are a separate proposal.

type Phase = 'loading' | 'ready' | 'error';

/** The photo's identity: the signed URL without its query, so a refreshed token for the same file keeps the photo shown. */
export const photoKey = (src: string) => src.split('?')[0];

export function TileImage({ src, alt }: { src?: string; alt: string }) {
  const key = src ? photoKey(src) : '';
  const [state, setState] = useState<{ key: string; phase: Phase }>({ key, phase: 'loading' });
  // Derived, not reset in an effect: a different photo is 'loading' from its very first render, so a load or error event
  // that fires early can never be overwritten afterwards.
  const phase: Phase = state.key === key ? state.phase : 'loading';
  const set = (next: Phase) => setState((s) => (s.key === key && s.phase === next ? s : { key, phase: next }));
  if (!src) return <span className="foto-missing">Cargando…</span>;
  return <>
    {phase !== 'ready' && <span className="tile-placeholder" aria-hidden="true">{phase === 'error' ? 'No se pudo cargar' : ''}</span>}
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={phase === 'ready' ? 'is-ready' : 'is-loading'}
      // A cached or already-failed image can settle before React attaches the handlers; the ref catches both cases.
      ref={(el) => { if (el?.complete && phase === 'loading') set(el.naturalWidth > 0 ? 'ready' : 'error'); }}
      onLoad={() => set('ready')}
      onError={() => set('error')}
    />
  </>;
}
