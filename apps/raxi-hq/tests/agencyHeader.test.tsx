import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import { AuthStore } from '../src/auth/authStore';
import { AuthProvider } from '../src/auth/AuthProvider';
import { AgencyHeader, sectionLabel } from '../src/agency/AgencyHeader';
import { AGENCY_SECTIONS } from '../src/agency/AgencyNav';

Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true });
const textOf = (r: ReactTestRenderer) => JSON.stringify(r.toJSON());

async function mount(path: string, opts: { store?: AuthStore; section?: string; mock?: (el: { type: string }) => unknown } = {}) {
  let r!: ReactTestRenderer;
  const tree = <MemoryRouter initialEntries={[path]}><AgencyHeader section={opts.section} /></MemoryRouter>;
  await act(async () => { r = create(opts.store ? <AuthProvider store={opts.store}>{tree}</AuthProvider> : tree, opts.mock ? { createNodeMock: opts.mock } : undefined); });
  return r;
}

test('header: sections in order, Conexiones set apart on the right, current one marked', async () => {
  assert.deepEqual(AGENCY_SECTIONS.map((s) => s.label), ['Agencia', 'Talento', 'Fototeca', 'Archivo', 'Estudio en vivo', 'Conexiones']);
  const r = await mount('/multimedia');
  const brand = r.root.findAllByType('a').find((a) => a.props.className === 'agency-brand')!;
  assert.equal(brand.props.href, '/');
  const links = r.root.findByType('nav').findAllByType('a');
  assert.deepEqual(links.map((a) => a.props.href), ['/', '/talento', '/fototeca', '/multimedia', '/estudio', '/conexiones']);
  assert.deepEqual(links.filter((a) => a.props['aria-current'] === 'page').map((a) => a.props.href), ['/multimedia']);
  assert.match(links.at(-1)!.props.className, /agency-nav-settings/);
});

test('header: one nav; on narrow screens a Menú button opens the same list as a native popover', async () => {
  const r = await mount('/fototeca');
  assert.equal(r.root.findAllByType('nav').length, 1);
  const button = r.root.findAllByType('button').find((b) => b.children.join('').includes('Menú'))!;
  const list = r.root.findByType('ul');
  assert.equal(list.props.popover, 'auto');
  assert.equal(button.props.popoverTarget, list.props.id);
  assert.equal(button.props['aria-controls'], list.props.id);
  assert.equal(button.props.type, 'button');
});

test('header: the current section is named next to the brand (mobile label), with explicit labels for tool pages', async () => {
  assert.match(textOf(await mount('/multimedia')), /"Archivo"/);
  assert.equal(sectionLabel('/talento/vesper-corvus'), 'Talento');
  assert.equal(sectionLabel('/'), 'Agencia');
  assert.equal(sectionLabel('/conexiones'), 'Conexiones');
  assert.match(textOf(await mount('/series/nueva', { section: 'Series' })), /"Series"/);
});

test('header: choosing a section closes the open menu', async () => {
  let hidden = 0;
  const r = await mount('/', { mock: (el) => (el.type === 'ul' ? { matches: () => true, hidePopover: () => { hidden += 1; } } : null) });
  await act(async () => { r.root.findByType('ul').props.onClick({ target: { closest: () => ({}) } }); });
  assert.equal(hidden, 1);
});

test('header: Salir signs out through the session store, once', async () => {
  const store = new AuthStore(null);
  let calls = 0;
  store.signOut = async () => { calls += 1; return true; };
  const r = await mount('/', { store });
  const salir = r.root.findAllByType('button').find((b) => b.children.join('') === 'Salir')!;
  await act(async () => { await salir.props.onClick(); });
  assert.equal(calls, 1);
  assert.equal((await mount('/')).root.findAllByType('button').filter((b) => b.children.join('') === 'Salir').length, 0, 'no session store, no Salir');
});

test('header: the browser tab title follows the section', async () => {
  const doc = { title: '' };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  try {
    await mount('/multimedia');
    assert.equal(doc.title, 'Raxi HQ · Archivo');
    await mount('/series/x', { section: 'Series' });
    assert.equal(doc.title, 'Raxi HQ · Series');
  } finally { delete (globalThis as { document?: unknown }).document; }
});

test('header: every agency page uses AgencyHeader and none keeps an old header; Fanvue is spelled right', () => {
  const pages = ['agency/AgenciaPage.tsx', 'talent/TalentListPage.tsx', 'talent/TalentProfilePage.tsx', 'creator/SheetCreatorPage.tsx', 'series/SeriesPage.tsx',
    'recreate/RecreatePage.tsx', 'compare/ComparePage.tsx', 'portfolio/FototecaPage.tsx', 'portfolio/MultimediaPage.tsx', 'connections/ConexionesPage.tsx'];
  for (const p of pages) {
    const src = readFileSync(join(process.cwd(), 'src', p), 'utf8');
    assert.match(src, /<AgencyHeader/, p);
    assert.doesNotMatch(src, /className="agency-header"|hq-command-header|conexiones-header/, p);
  }
  assert.doesNotMatch(readFileSync(join(process.cwd(), 'src/agency/AgenciaPage.tsx'), 'utf8'), /FanView/);
  assert.doesNotMatch(readFileSync(join(process.cwd(), 'src/portfolio/MultimediaPage.tsx'), 'utf8'), />Raxi HQ <span>Multimedia/);
  assert.doesNotMatch(readFileSync(join(process.cwd(), 'index.html'), 'utf8'), /Campañas y Strategy/);
});

test('header: widening the window past the breakpoint closes a menu left open', async () => {
  let fire: () => void = () => {};
  const mq = { matches: false, addEventListener: (_: string, cb: () => void) => { fire = cb; }, removeEventListener() {} };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { matchMedia: () => mq } });
  try {
    let hidden = 0;
    await mount('/', { mock: (el) => (el.type === 'ul' ? { matches: () => true, hidePopover: () => { hidden += 1; } } : null) });
    mq.matches = true;
    await act(async () => { fire(); });
    assert.equal(hidden, 1);
  } finally { delete (globalThis as { window?: unknown }).window; }
});

test('header: a ctrl/cmd click (new tab) leaves the menu as it is', async () => {
  let hidden = 0;
  const r = await mount('/', { mock: (el) => (el.type === 'ul' ? { matches: () => true, hidePopover: () => { hidden += 1; } } : null) });
  await act(async () => { r.root.findByType('ul').props.onClick({ ctrlKey: true, target: { closest: () => ({}) } }); });
  assert.equal(hidden, 0);
});

test('header: in the inline layout the list beats the popover polyfill hiding rule', () => {
  const css = readFileSync(join(process.cwd(), 'src/agency/agency.css'), 'utf8');
  assert.match(css, /@media \(min-width: 721px\)[\s\S]*\.agency-menu, \.agency-menu\[popover\] \{[^}]*display: flex !important/);
});

test('header: spans the full width even though global.css still styles bare <header> as flex', () => {
  const css = readFileSync(join(process.cwd(), 'src/agency/agency.css'), 'utf8');
  assert.match(css, /\.agency-header-shared \{ display: block;/);
  assert.match(css, /\.agency-header-inner \{ display: flex; width: 100%;/);
});
