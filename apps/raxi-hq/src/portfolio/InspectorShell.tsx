import { useEffect, useRef, type ReactNode } from 'react';

/** Photo inspector container shared by the Archivo (design 2026-11-30): a sticky side column on wide screens, a native modal
 *  dialog on narrow ones (Esc / back gesture close it; the browser returns focus to the tile). No manual role, trap or inert. */
export function InspectorShell({ wide, open, labelledBy, label, onClose, children }: {
  wide: boolean; open: boolean; labelledBy: string; label: string; onClose: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d || wide) return;
    if (open && !d.open) d.showModal?.();
    if (!open && d.open) d.close();
  }, [open, wide]);
  if (wide) return open ? <aside className="foto-inspector" aria-label={label}>{children}</aside> : null;
  return <dialog ref={ref} className="foto-dialog" aria-labelledby={labelledBy} onClose={() => { if (open) onClose(); }}>{open && children}</dialog>;
}
