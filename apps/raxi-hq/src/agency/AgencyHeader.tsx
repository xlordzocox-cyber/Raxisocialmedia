import { useEffect, useId, useRef, type MouseEvent } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useOptionalSignOut } from '../auth/AuthProvider';
import { AGENCY_SECTIONS } from './AgencyNav';
import './agency.css';

// Shared header for every agency page (design 2026-11-29, cabecera común; audit VIS-02 / UX-03).
// One <nav>: inline on wide screens; on narrow screens the same list is a native popover opened by «Menú», so Escape,
// light dismiss and focus return come from the browser (modern-web-guidance «navbar»). The layout switch is a CSS
// breakpoint (720 px): the section list is fixed and short. Older browsers get the popover polyfill, loaded only when needed.
if (typeof HTMLElement !== 'undefined' && !Object.hasOwn(HTMLElement.prototype, 'popover')) void import('@oddbird/popover-polyfill');

/** Label of the section a path belongs to (longest matching section; '/' only matches exactly). */
export function sectionLabel(pathname: string): string {
  const match = AGENCY_SECTIONS.filter((s) => (s.to === '/' ? pathname === '/' : pathname === s.to || pathname.startsWith(`${s.to}/`)));
  return match.length ? match[match.length - 1].label : 'Agencia';
}

export function AgencyHeader({ section }: { section?: string }) {
  const { pathname } = useLocation();
  const label = section ?? sectionLabel(pathname);
  const signOut = useOptionalSignOut();
  const listId = `agency-menu-${useId().replace(/:/g, '')}`;
  const listRef = useRef<HTMLUListElement | null>(null);

  useEffect(() => { if (typeof document !== 'undefined') document.title = `Raxi HQ · ${label}`; }, [label]);

  // Choosing a link (or Salir) in the open narrow menu closes it; on wide screens the list is never open as a popover.
  const closeIfOpen = (event: MouseEvent<HTMLUListElement>) => {
    const target = event.target as { closest?: (s: string) => unknown };
    if (!target.closest?.('a,button')) return;
    const list = listRef.current as (HTMLUListElement & { hidePopover?: () => void }) | null;
    try { if (list?.matches(':popover-open, .\\:popover-open')) list.hidePopover?.(); } catch { /* selector unsupported: nothing is open */ }
  };

  return <header className="agency-header-shared">
    <div className="agency-header-inner">
      <Link to="/" className="agency-brand">Raxi HQ</Link>
      <span className="agency-header-section" aria-hidden="true">{label}</span>
      <nav className="agency-header-nav" aria-label="Secciones de la agencia">
        <button type="button" className="agency-menu-button" popoverTarget={listId} aria-controls={listId}>Menú</button>
        <ul id={listId} ref={listRef} className="agency-menu" popover="auto" onClick={closeIfOpen}>
          {AGENCY_SECTIONS.map((s) => <li key={s.to} className={s.to === '/conexiones' ? 'agency-menu-settings' : undefined}>
            <NavLink to={s.to} end={s.to === '/'} className={`agency-nav-link${s.to === '/conexiones' ? ' agency-nav-settings' : ''}`}>{s.label}</NavLink>
          </li>)}
          {signOut && <li className="agency-menu-signout"><button type="button" className="agency-signout" onClick={() => signOut()}>Salir</button></li>}
        </ul>
      </nav>
    </div>
  </header>;
}
