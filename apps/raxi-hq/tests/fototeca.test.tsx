import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { SupabaseClient } from '@supabase/supabase-js';
import { buildPortfolio, canApprove, cropRect, gridOrder, postText, progress } from '../src/portfolio/portfolioModel';
import { FototecaPage } from '../src/portfolio/FototecaPage';

Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { value: true, configurable: true });

const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ws = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const sha = 'a'.repeat(64);
const collection = { id: 'c1', workspace_id: ws, external_id: 'VESPER-1', character_id: 'vesper-corvus', title: 'Una noche', channel: 'INSTAGRAM', status: 'IN_REVIEW', concept: 'Concepto', created_at: '2026-11-15T08:00:00Z' };
const item = (position: number, extra: Record<string, unknown> = {}) => ({
  id: 'i' + position, workspace_id: ws, collection_id: 'c1', position, asset_id: 'a' + position, caption: 'Texto ' + position, alt_text: 'Alt ' + position,
  hashtags: [], crop: '4:5', qa_status: 'PRELIMINARY_PASS', qa_notes: null, human_decision: 'PENDING', status: 'DRAFT', published_url: null, ...extra,
});
const asset = (n: number) => ({ id: 'a' + n, workspace_id: ws, object_path: `${ws}/a${n}/original.jpg`, mime_type: 'image/jpeg', sha256: sha, byte_size: 1000 });

test('portfolio model: grid shows newest first, progress counts, NEEDS_FIX blocks approval', () => {
  const view = buildPortfolio(ws, [collection], [item(1), item(2, { qa_status: 'NEEDS_FIX' }), item(3, { human_decision: 'APPROVED', status: 'READY' })], [asset(1), asset(2), asset(3)]);
  const items = view.collections[0].items;
  assert.deepEqual(items.map((i) => i.position), [1, 2, 3]);
  assert.deepEqual(gridOrder(items).map((i) => i.position), [3, 2, 1]);
  assert.equal(canApprove(items[0]), true);
  assert.equal(canApprove(items[1]), false, 'NEEDS_FIX cannot be approved');
  assert.equal(canApprove(items[2]), false, 'already approved');
  assert.deepEqual(progress(items), { total: 3, approved: 1, published: 0, blocked: 1 });
});

test('portfolio model: foreign rows, foreign storage paths and invalid states are rejected', () => {
  assert.throws(() => buildPortfolio(ws, [{ ...collection, workspace_id: 'other' }], [], []));
  assert.throws(() => buildPortfolio(ws, [collection], [item(1)], [{ ...asset(1), object_path: 'other/a1/original.jpg' }]));
  assert.throws(() => buildPortfolio(ws, [collection], [item(1, { status: 'HACKED' })], [asset(1)]));
  assert.throws(() => buildPortfolio(ws, [collection], [item(1, { collection_id: 'missing' })], []));
  assert.throws(() => buildPortfolio(ws, [collection], [], [{ ...asset(1), sha256: 'bad' }]));
});

test('post text appends normalized hashtags; items without asset cannot be approved', () => {
  const view = buildPortfolio(ws, [collection], [item(1, { hashtags: ['gothic', '#darkacademia'], asset_id: null })], []);
  const it = view.collections[0].items[0];
  assert.equal(postText(it), 'Texto 1\n\n#gothic #darkacademia');
  assert.equal(canApprove(it), false);
});

function fakeClient(rpcLog: unknown[]) {
  const table = (rows: unknown[]) => ({ select: () => ({ eq: async () => ({ data: rows, error: null }) }) });
  return {
    rpc: async (name: string, args?: unknown) => {
      rpcLog.push([name, args]);
      if (name === 'raxi_get_workspace') return { data: { id: ws, ownerId: owner, name: 'raxi-hq' }, error: null };
      return { data: { ok: true }, error: null };
    },
    from: (name: string) => table(name === 'raxi_portfolio_collections' ? [collection] : name === 'raxi_portfolio_items' ? [item(1), item(2, { qa_status: 'NEEDS_FIX' })] : [asset(1), asset(2)]),
    storage: { from: () => ({ createSignedUrls: async (paths: string[]) => ({ data: paths.map((p) => ({ path: p, signedUrl: 'https://signed.example/' + p })), error: null }) }) },
  } as unknown as SupabaseClient;
}
const flush = () => new Promise((r) => setTimeout(r, 20));

test('Fototeca page renders the campaign grid and sends approval through the audited RPC only', async () => {
  const log: unknown[] = [];
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<MemoryRouter><FototecaPage client={fakeClient(log)} ownerId={owner} /></MemoryRouter>); await flush(); });
  const text = JSON.stringify(view.toJSON());
  assert.match(text, /Una noche/);
  assert.match(text, /0\/2 aprobadas/);
  const tiles = view.root.findAll((n) => n.type === 'button' && typeof n.props['aria-label'] === 'string' && n.props['aria-label'].startsWith('Publicación'));
  assert.equal(tiles.length, 2);
  assert.match(tiles[0].props['aria-label'], /Publicación 1/, 'review view: production order');
  await act(async () => { tiles[0].props.onClick(); await flush(); });
  const approve = view.root.findAll((n) => n.type === 'button' && n.children.join('') === 'Aprobar')[0];
  assert.equal(approve.props.disabled, false);
  await act(async () => { approve.props.onClick(); await flush(); });
  assert.deepEqual(log.find((l) => (l as unknown[])[0] === 'raxi_portfolio_decide'), ['raxi_portfolio_decide', { p_item: 'i1', p_decision: 'APPROVED', p_published_url: null }]);
  await act(async () => { tiles[1].props.onClick(); await flush(); });
  const approveBlocked = view.root.findAll((n) => n.type === 'button' && n.children.join('') === 'Aprobar')[0];
  assert.equal(approveBlocked.props.disabled, true, 'NEEDS_FIX item cannot be approved from the UI');
});

test('feed crop: 9:16 Aria original (1152x2048) becomes a centered 4:5 that excludes the top 15% of the frame', () => {
  const r = cropRect(1152, 2048, '4:5');
  assert.deepEqual(r, { sx: 0, sy: 304, sw: 1152, sh: 1440 });
  assert.ok(r.sy / 2048 > 0.14, 'top band (where the "HOTALS" sign sits) is outside the crop');
  assert.deepEqual(cropRect(1000, 1000, 'ORIGINAL'), { sx: 0, sy: 0, sw: 1000, sh: 1000 });
  assert.deepEqual(cropRect(2000, 1000, '1:1'), { sx: 500, sy: 0, sw: 1000, sh: 1000 });
});

// ---- Enlace directo desde Agencia (UX-01) ----
function linkClient() {
  const table = (rows: unknown[]) => ({ select: () => ({ eq: async () => ({ data: rows, error: null }) }) });
  const older = { ...collection, id: 'c2', external_id: 'VESPER-0', title: 'Otra tarde', created_at: '2026-11-01T08:00:00Z' };
  const rows: Record<string, unknown[]> = {
    raxi_portfolio_collections: [collection, older],
    raxi_portfolio_items: [item(1), item(2), { ...item(9), id: 'i9', collection_id: 'c2', asset_id: 'a1' }],
    raxi_assets: [asset(1), asset(2)],
  };
  return {
    rpc: async () => ({ data: { id: ws, ownerId: owner, name: 'raxi-hq' }, error: null }),
    from: (name: string) => table(rows[name]),
    storage: { from: () => ({ createSignedUrls: async (paths: string[]) => ({ data: paths.map((p) => ({ path: p, signedUrl: 'https://signed.example/' + p })), error: null }) }) },
  } as unknown as SupabaseClient;
}
const openAt = async (url: string) => {
  let v!: ReactTestRenderer;
  await act(async () => { v = create(<MemoryRouter initialEntries={[url]}><FototecaPage client={linkClient()} ownerId={owner} /></MemoryRouter>); await flush(); });
  return v;
};
type Node = ReactTestRenderer['root'];
const textIn = (n: Node | string): string => (typeof n === 'string' ? n : n.children.map((c) => textIn(c as Node | string)).join(''));
const pressed = (v: ReactTestRenderer) => { const sel = v.root.findAllByType('select')[0]; const opt = sel?.findAllByType('option').find((o) => o.props.value === sel.props.value); return opt ? [textIn(opt)] : []; };
const detail = (v: ReactTestRenderer) => v.root.findAll((n) => n.type === 'article').map((n) => n.props['aria-label']);
const backLinks = (v: ReactTestRenderer) => v.root.findAll((n) => n.type === 'a' && n.props.href === '/' && textIn(n).includes('Volver a Te toca'));

test('Fototeca deep link: opens the named campaign and photo, with a way back to the queue', async () => {
  const v = await openAt('/fototeca?coleccion=c2&foto=i9&desde=agencia');
  assert.ok(pressed(v).some((p) => p.includes('Otra tarde')), 'campaign c2 selected');
  assert.deepEqual(detail(v), ['Detalle publicación 9']);
  assert.equal(backLinks(v).length, 1);
});

test('Fototeca deep link: unknown or foreign ids open the Fototeca as usual and say so', async () => {
  const v = await openAt('/fototeca?coleccion=c1&foto=i9&desde=agencia');
  assert.ok(pressed(v).some((p) => p.includes('Una noche')), 'falls back to the named campaign');
  assert.deepEqual(detail(v), [], 'a photo of another campaign is not opened');
  assert.match(JSON.stringify(v.toJSON()), /No encontré esa foto; quizá ya se decidió/);
  const w = await openAt('/fototeca?coleccion=zzz');
  assert.ok(pressed(w).some((p) => p.includes('Una noche')), 'unknown campaign: newest campaign as usual');
  assert.match(JSON.stringify(w.toJSON()), /No encontré esa foto/);
});

test('Fototeca deep link: campaign only selects it; no back link without desde=agencia', async () => {
  const v = await openAt('/fototeca?coleccion=c2');
  assert.ok(pressed(v).some((p) => p.includes('Otra tarde')));
  assert.deepEqual(detail(v), ['Detalle publicación 9'], 'a one-photo campaign opens its photo');
  assert.deepEqual(detail(await openAt('/fototeca?coleccion=c1')), [], 'campaign only: no photo opened');
  const w = await openAt('/fototeca?coleccion=c2&foto=i9');
  assert.deepEqual(detail(w), ['Detalle publicación 9']);
  assert.equal(backLinks(w).length, 0);
  assert.doesNotMatch(JSON.stringify((await openAt('/fototeca')).toJSON()), /No encontré/);
});

test('Fototeca deep link: a stale photo from Agencia still offers the way back', async () => {
  const v = await openAt('/fototeca?coleccion=c1&foto=gone&desde=agencia');
  assert.match(JSON.stringify(v.toJSON()), /No encontré esa foto/);
  assert.equal(backLinks(v).length, 1);
});

// ---- Revisión con panel lateral (diseño 2026-11-30): estados, filtros, vistas, anterior/siguiente ----
import { filterItems, neighbours, parseFilter, parseFotoView, reviewCounts, reviewState } from '../src/portfolio/portfolioModel';

const reviewView = () => buildPortfolio(ws, [collection], [
  item(1), item(2, { qa_status: 'NEEDS_FIX' }), item(3, { human_decision: 'APPROVED', status: 'READY' }),
  item(4, { human_decision: 'APPROVED', status: 'PUBLISHED', published_url: 'https://www.instagram.com/p/x/' }),
  item(5, { human_decision: 'REJECTED', status: 'SKIPPED' }), item(6, { human_decision: 'REJECTED', status: 'SKIPPED', qa_status: 'NEEDS_FIX' }),
], [1, 2, 3, 4, 5, 6].map(asset));

test('review model: one state per photo, no new transitions; published and discarded win over QA', () => {
  const its = reviewView().collections[0].items;
  assert.deepEqual(its.map(reviewState), ['DECIDE', 'FIX', 'APPROVED', 'PUBLISHED', 'REJECTED', 'REJECTED']);
});

test('review model: filter counts and production order; unknown URL values fall back', () => {
  const its = reviewView().collections[0].items;
  assert.deepEqual(reviewCounts(its), { todas: 6, corregir: 1, decidir: 1, aprobadas: 1, publicadas: 1, descartadas: 2 });
  assert.deepEqual(filterItems(its, 'descartadas').map((i) => i.position), [5, 6]);
  assert.deepEqual(filterItems(its, 'todas').map((i) => i.position), [1, 2, 3, 4, 5, 6]);
  assert.equal(parseFotoView('feed'), 'feed');
  assert.equal(parseFotoView('xx'), 'revision');
  assert.equal(parseFotoView(null), 'revision');
  assert.equal(parseFilter('aprobadas'), 'aprobadas');
  assert.equal(parseFilter('<script>'), 'todas');
});

test('review model: previous / next inside the current list; a photo outside it goes to the first', () => {
  const list = reviewView().collections[0].items.slice(0, 3);
  assert.deepEqual(neighbours(list, 'i1'), { prev: undefined, next: 'i2' });
  assert.deepEqual(neighbours(list, 'i3'), { prev: 'i2', next: undefined });
  assert.deepEqual(neighbours(list, 'i9'), { prev: undefined, next: 'i1' });
});

function reviewClient(log: unknown[], n: number, extra: (k: number) => Record<string, unknown> = () => ({})) {
  const table = (rows: unknown[]) => ({ select: () => ({ eq: async () => ({ data: rows, error: null }) }) });
  const its = Array.from({ length: n }, (_, k) => item(k + 1, extra(k + 1)));
  return {
    rpc: async (name: string, args?: unknown) => { log.push([name, args]); return name === 'raxi_get_workspace' ? { data: { id: ws, ownerId: owner, name: 'raxi-hq' }, error: null } : { data: { ok: true }, error: null }; },
    from: (name: string) => table(name === 'raxi_portfolio_collections' ? [{ ...collection, payload: { copy: { caption: 'Texto del paquete' } } }] : name === 'raxi_portfolio_items' ? its : its.map((_, k) => asset(k + 1))),
    storage: { from: () => ({ createSignedUrls: async (paths: string[]) => ({ data: paths.map((p) => ({ path: p, signedUrl: 'https://signed.example/' + p })), error: null }) }) },
  } as unknown as SupabaseClient;
}
function Probe() { const l = useLocation(); return <output data-search={l.search} />; }
const openReview = async (client: SupabaseClient, url = '/fototeca') => {
  let v!: ReactTestRenderer;
  await act(async () => { v = create(<MemoryRouter initialEntries={[url]}><FototecaPage client={client} ownerId={owner} /><Probe /></MemoryRouter>); await flush(); });
  return v;
};
const tilesOf = (v: ReactTestRenderer) => v.root.findAll((n) => n.type === 'button' && String(n.props['aria-label'] ?? '').startsWith('Publicación')).map((n) => n.props['aria-label'] as string);
const buttonNamed = (v: ReactTestRenderer, name: RegExp) => v.root.findAll((n) => n.type === 'button' && name.test(textIn(n)))[0];
const search = (v: ReactTestRenderer) => v.root.findByType('output').props['data-search'] as string;

test('Fototeca review: filters with counts narrow the grid, and live in the URL; no RPC when switching', async () => {
  const log: unknown[] = [];
  const v = await openReview(reviewClient(log, 9, (k) => (k === 2 ? { qa_status: 'NEEDS_FIX' } : k > 6 ? { human_decision: 'APPROVED', status: 'READY' } : {})));
  assert.equal(tilesOf(v).length, 9);
  assert.match(tilesOf(v)[0], /Publicación 1: Por decidir/);
  assert.match(tilesOf(v)[1], /Publicación 2: Corregir/);
  await act(async () => { buttonNamed(v, /^Aprobadas/).props.onClick(); await flush(); });
  assert.deepEqual(tilesOf(v).map((t) => t.split(':')[0]), ['Publicación 7', 'Publicación 8', 'Publicación 9']);
  assert.match(search(v), /estado=aprobadas/);
  assert.match(textIn(buttonNamed(v, /^Corregir/)), /1/);
  assert.deepEqual(log.map((l) => (l as unknown[])[0]), ['raxi_get_workspace'], 'switching filters calls nothing');
});

test('Fototeca views: Feed keeps the Instagram order, Paquete shows the publication pack; from the URL', async () => {
  const log: unknown[] = [];
  const feed = await openReview(reviewClient(log, 4), '/fototeca?vista=feed');
  assert.deepEqual(tilesOf(feed).map((t) => t.split(':')[0]), ['Publicación 4', 'Publicación 3', 'Publicación 2', 'Publicación 1']);
  const pack = await openReview(reviewClient(log, 4), '/fototeca?vista=paquete');
  assert.equal(tilesOf(pack).length, 0);
  assert.match(JSON.stringify(pack.toJSON()), /Texto del paquete/);
  const odd = await openReview(reviewClient(log, 4), '/fototeca?vista=zzz&estado=zzz');
  assert.equal(tilesOf(odd).length, 4, 'unknown values: Revisión · Todas');
  assert.ok(log.every((l) => (l as unknown[])[0] === 'raxi_get_workspace'));
});

test('Fototeca inspector: previous / next walk the photos on screen', async () => {
  const v = await openReview(reviewClient([], 4), '/fototeca?coleccion=c1&foto=i2');
  assert.deepEqual(detail(v), ['Detalle publicación 2']);
  await act(async () => { buttonNamed(v, /Siguiente/).props.onClick(); await flush(); });
  assert.deepEqual(detail(v), ['Detalle publicación 3']);
  await act(async () => { buttonNamed(v, /Anterior/).props.onClick(); await flush(); });
  await act(async () => { buttonNamed(v, /Anterior/).props.onClick(); await flush(); });
  assert.deepEqual(detail(v), ['Detalle publicación 1']);
  assert.equal(buttonNamed(v, /Anterior/).props.disabled, true);
  assert.match(search(v), /foto=i1/);
});

test('Fototeca: a one-photo campaign opens that photo right away', async () => {
  const v = await openReview(reviewClient([], 1));
  assert.deepEqual(detail(v), ['Detalle publicación 1']);
});

test('Fototeca: the campaign selector shows photo counts and switches campaign', async () => {
  const v = await openAt('/fototeca');
  const select = v.root.findByType('select');
  assert.deepEqual(select.findAllByType('option').map((o) => textIn(o)), ['Una noche · 2 fotos', 'Otra tarde · 1 foto']);
  await act(async () => { select.props.onChange({ target: { value: 'c2' } }); await flush(); });
  assert.ok(pressed(v)[0].includes('Otra tarde'));
  assert.deepEqual(detail(v), ['Detalle publicación 9'], 'one-photo campaign opens its photo');
});

test('Fototeca inspector: a redo note does not follow to the next photo; Alt+arrow is left to the browser', async () => {
  const log: unknown[] = [];
  const v = await openReview(reviewClient(log, 3), '/fototeca?coleccion=c1&foto=i1');
  await act(async () => { buttonNamed(v, /Rehacer esta foto/).props.onClick(); await flush(); });
  const note = v.root.findAll((n) => n.type === 'textarea')[0];
  await act(async () => { note.props.onChange({ target: { value: 'nota para la 1' } }); await flush(); });
  await act(async () => { buttonNamed(v, /Siguiente/).props.onClick(); await flush(); });
  assert.deepEqual(detail(v), ['Detalle publicación 2']);
  assert.equal(v.root.findAll((n) => n.type === 'textarea').length, 0, 'redo form closed on the next photo');
  const article = v.root.findAll((n) => n.type === 'article')[0];
  let prevented = false;
  await act(async () => { article.props.onKeyDown({ key: 'ArrowLeft', altKey: true, target: {}, preventDefault: () => { prevented = true; } }); await flush(); });
  assert.deepEqual(detail(v), ['Detalle publicación 2']);
  assert.equal(prevented, false);
  await act(async () => { article.props.onKeyDown({ key: 'ArrowLeft', target: {}, preventDefault: () => { prevented = true; } }); await flush(); });
  assert.deepEqual(detail(v), ['Detalle publicación 1']);
  assert.ok(log.every((l) => (l as unknown[])[0] === 'raxi_get_workspace'), 'no redo sent');
});

test('Fototeca inspector: a decision notice does not follow to another photo', async () => {
  const v = await openReview(reviewClient([], 3), '/fototeca?coleccion=c1&foto=i1');
  await act(async () => { buttonNamed(v, /^Aprobar$/).props.onClick(); await flush(); });
  assert.match(JSON.stringify(v.toJSON()), /Decisión guardada/);
  await act(async () => { buttonNamed(v, /Siguiente/).props.onClick(); await flush(); });
  assert.doesNotMatch(JSON.stringify(v.toJSON()), /Decisión guardada/);
});
