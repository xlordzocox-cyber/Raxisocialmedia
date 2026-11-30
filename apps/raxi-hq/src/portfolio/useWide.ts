import { useEffect, useState } from 'react';

/** Wide layout (inspector as a side column) from 1101 CSS px; narrower screens use a modal dialog. Without a window (tests, SSR) the wide layout is assumed. */
export const WIDE_QUERY = '(min-width: 1101px)';
export function useWide(): boolean {
  const query = () => (typeof window === 'undefined' || !window.matchMedia ? true : window.matchMedia(WIDE_QUERY).matches);
  const [wide, setWide] = useState(query);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(WIDE_QUERY);
    const onChange = () => setWide(mq.matches);
    mq.addEventListener('change', onChange);
    onChange();
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return wide;
}
