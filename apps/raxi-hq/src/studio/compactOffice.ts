import { useState } from 'react';

// Estudio design 2026-11-30, item 4: an optional shorter office, remembered per browser, off by default.
// Storage can be missing or blocked (private window, tests); every failure falls back to the normal office.
export const COMPACT_OFFICE_KEY = 'raxi-hq.estudio.oficina-compacta';

function storage(): Pick<Storage, 'getItem' | 'setItem'> | undefined {
  try { return (globalThis as { window?: { localStorage?: Storage } }).window?.localStorage; } catch { return undefined; }
}

export function readCompactOffice(): boolean {
  try { return storage()?.getItem(COMPACT_OFFICE_KEY) === '1'; } catch { return false; }
}

export function writeCompactOffice(on: boolean): void {
  try { storage()?.setItem(COMPACT_OFFICE_KEY, on ? '1' : '0'); } catch { /* the choice just is not remembered */ }
}

export function useCompactOffice(): [boolean, () => void] {
  const [compact, setCompact] = useState(readCompactOffice);
  const toggle = () => { const next = !compact; writeCompactOffice(next); setCompact(next); };
  return [compact, toggle];
}
