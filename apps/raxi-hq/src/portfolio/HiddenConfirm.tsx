import { useEffect, useRef } from 'react';

/** Own confirmation before showing NSFW / EXPLICIT photos (replaces window.confirm). «Cancelar» has the initial focus. */
export function HiddenConfirm({ onConfirm, onCancel }: { onConfirm: () => void; onCancel: () => void }) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const decided = useRef(false); // a choice was made: a later close event (Esc, unmount) must not cancel it
  const choose = (go: boolean) => { if (decided.current) return; decided.current = true; if (go) onConfirm(); else onCancel(); };
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal?.(); }, []);
  return <dialog ref={ref} className="media-confirm" aria-labelledby="media-confirm-title" onClose={() => choose(false)}>
    <h1 id="media-confirm-title">Vas a ver fotos NSFW / EXPLICIT</h1>
    <p>Solo para Fanvue. Nunca se usan en Instagram ni en redes públicas.</p>
    <div className="media-confirm-actions">
      <button type="button" autoFocus onClick={() => choose(false)}>Cancelar</button>
      <button type="button" className="media-confirm-go" onClick={() => choose(true)}>Ver ocultas</button>
    </div>
  </dialog>;
}
