import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import { AgencyNav, AGENCY_SECTIONS } from '../src/agency/AgencyNav';
import { buildPortfolio } from '../src/portfolio/portfolioModel';
import { buildMedia } from '../src/portfolio/mediaModel';
import { buildAgency } from '../src/agency/agencyModel';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AgenciaPage } from '../src/agency/AgenciaPage';

Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { value: true, configurable: true });

test('agency nav: six sections, the current one is marked', async () => {
  assert.deepEqual(AGENCY_SECTIONS.map((s) => [s.to, s.label]), [['/', 'Agencia'], ['/talento', 'Talento'], ['/fototeca', 'Fototeca'], ['/multimedia', 'Archivo'], ['/estudio', 'Estudio en vivo'], ['/conexiones', 'Conexiones']]);
  let r!: ReactTestRenderer;
  await act(async () => { r = create(<MemoryRouter initialEntries={['/fototeca']}><AgencyNav /></MemoryRouter>); });
  const links = r.root.findAllByType('a');
  assert.deepEqual(links.map((a) => a.props.href), ['/', '/talento', '/fototeca', '/multimedia', '/estudio', '/conexiones']);
  assert.deepEqual(links.filter((a) => a.props['aria-current'] === 'page').map((a) => a.props.href), ['/fototeca']);
  assert.equal(r.root.findByType('nav').props['aria-label'], 'Secciones de la agencia');
});


const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ws = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const sha = 'a'.repeat(64);
const collections = [
  { id: 'c1', workspace_id: ws, external_id: 'VESPER-1', character_id: 'vesper-corvus', title: 'Una noche', channel: 'INSTAGRAM', status: 'IN_REVIEW', concept: null, created_at: '2026-11-15T08:00:00Z' },
  { id: 'c2', workspace_id: ws, external_id: 'RAXI-1', character_id: 'raxi-vox', title: 'Setup nuevo', channel: 'INSTAGRAM', status: 'PUBLISHED', concept: null, created_at: '2026-11-10T08:00:00Z' },
];
const item = (id: string, collection: string, position: number, extra: Record<string, unknown> = {}) => ({
  id, workspace_id: ws, collection_id: collection, position, asset_id: 'a' + position, caption: '', alt_text: '', hashtags: [], crop: '4:5',
  qa_status: 'PRELIMINARY_PASS', qa_notes: null, human_decision: 'PENDING', status: 'DRAFT', published_url: null, ...extra,
});
const items = [
  item('i1', 'c1', 1), item('i2', 'c1', 2, { qa_status: 'NEEDS_FIX' }), item('i3', 'c1', 3, { human_decision: 'APPROVED', status: 'READY' }),
  item('i4', 'c2', 4, { human_decision: 'APPROVED', status: 'PUBLISHED', published_url: 'https://www.instagram.com/p/x/' }),
];
const asset = (n: number, created: string, character: string, level?: string) => ({
  id: 'a' + n, workspace_id: ws, object_path: `${ws}/a${n}/original.jpg`, mime_type: 'image/jpeg', sha256: sha, byte_size: 1000,
  external_asset_id: `f${n}.jpg`, metadata: { character_id: character, ...(level ? { content_level: level } : {}) }, created_at: created,
});
const assets = [
  asset(1, '2026-11-15T10:00:00Z', 'vesper-corvus', 'PUBLIC'), asset(2, '2026-11-16T10:00:00Z', 'vesper-corvus', 'NSFW'),
  asset(3, '2026-11-14T10:00:00Z', 'vesper-corvus', 'PUBLIC'), asset(4, '2026-11-12T10:00:00Z', 'raxi-vox'),
];
const overview = () => buildAgency(buildPortfolio(ws, collections, items, assets), buildMedia(ws, assets, items, collections));

test('agency model: what needs Luis, without inventing work', () => {
  const a = overview();
  assert.deepEqual(a.pending.map((p) => [p.itemId, p.kind, p.collectionTitle]), [['i2', 'FIX', 'Una noche'], ['i1', 'DECIDE', 'Una noche']]);
  assert.equal(a.pending[1].assetPath, `${ws}/a1/original.jpg`);
});

test('agency model: productions in progress exclude finished campaigns', () => {
  const a = overview();
  assert.deepEqual(a.productions, [{ id: 'c1', title: 'Una noche', channel: 'INSTAGRAM', character: 'Vesper Corvus', total: 3, approved: 1, published: 0, blocked: 1, stage: 'FIX' }]);
});

test('agency model: talent covers are public-only and newest first', () => {
  const a = overview();
  assert.deepEqual(a.talent, [
    { id: 'raxi-vox', name: 'Raxi Vox', photos: 1, campaigns: 1, coverPath: null, portraitPath: null, portraitIsReference: false, identity: { status: 'UNKNOWN' } },
    { id: 'vesper-corvus', name: 'Vesper Corvus', photos: 3, campaigns: 1, coverPath: `${ws}/a1/original.jpg`, portraitPath: `${ws}/a1/original.jpg`, portraitIsReference: false, identity: { status: 'UNKNOWN' } },
  ]);
});


function fakeClient(tables: Record<string, unknown[]>) {
  const calls: string[] = [];
  const client = {
    rpc: async (name: string) => { calls.push('rpc:' + name); return { data: { id: ws, ownerId: owner, name: 'raxi-hq' }, error: null }; },
    from: (name: string) => ({ select: () => ({ eq: async () => ({ data: tables[name], error: null }) }) }),
    storage: { from: () => ({ createSignedUrls: async (paths: string[]) => ({ data: paths.map((p) => ({ path: p, signedUrl: 'https://signed.example/' + p })), error: null }) }) },
  } as unknown as SupabaseClient;
  return { client, calls };
}
const render = async (client: SupabaseClient) => {
  let r!: ReactTestRenderer;
  await act(async () => { r = create(<MemoryRouter><AgenciaPage client={client} ownerId={owner} /></MemoryRouter>); await new Promise((res) => setTimeout(res, 20)); });
  return r;
};

test('Agencia page: shows pending decisions, productions and talent, read-only', async () => {
  const { client, calls } = fakeClient({ raxi_portfolio_collections: collections, raxi_portfolio_items: items, raxi_assets: assets });
  const r = await render(client);
  const text = JSON.stringify(r.toJSON());
  assert.match(text, /2 decisiones esperan por ti/);
  assert.match(text, /Una noche/);
  assert.match(text, /Vesper Corvus/);
  assert.match(text, /Raxi Vox/);
  assert.ok(!text.includes('Setup nuevo'), 'finished campaigns are not in progress');
  assert.deepEqual(r.root.findAllByType('img').map((i) => i.props.src).filter((s: string) => s.includes('/a2/')), [], 'NSFW asset never used as a cover');
  assert.ok(r.root.findAllByType('img').every((i) => typeof i.props.alt === 'string' && (i.props.alt.length > 0 || i.props.className === 'agency-thumb')), 'only the queue thumbnail is decorative (its card names it)');
  assert.deepEqual(calls, ['rpc:raxi_get_workspace'], 'no write RPCs');
});

test('Agencia page: empty workspace says so instead of inventing content', async () => {
  const { client } = fakeClient({ raxi_portfolio_collections: [], raxi_portfolio_items: [], raxi_assets: [] });
  const text = JSON.stringify((await render(client)).toJSON());
  assert.match(text, /Nada espera tu decisión/);
  assert.match(text, /Aún no hay producciones en curso/);
});

test('agency model: the talent roster is fixed, even when a model has no data yet', () => {
  const empty = buildAgency(buildPortfolio(ws, [], [], []), buildMedia(ws, [], [], []));
  assert.deepEqual(empty.talent, [
    { id: 'raxi-vox', name: 'Raxi Vox', photos: 0, campaigns: 0, coverPath: null, portraitPath: null, portraitIsReference: false, identity: { status: 'UNKNOWN' } },
    { id: 'vesper-corvus', name: 'Vesper Corvus', photos: 0, campaigns: 0, coverPath: null, portraitPath: null, portraitIsReference: false, identity: { status: 'UNKNOWN' } },
  ]);
});

// ---- Agencia y Talento (diseño 2026-11-29): cola ordenada, vista previa segura, etapas, retrato e identidad ----
const ref = (id: string, character: string, level = 'PUBLIC', angle = 'FRONT') => ({
  id, workspace_id: ws, kind: 'REFERENCE', object_path: `${ws}/references/${character}/${id}.jpg`, mime_type: 'image/jpeg', sha256: sha, byte_size: 1000,
  external_asset_id: null, metadata: { character_id: character, angle, content_level: level }, created_at: '2026-11-17T10:00:00Z',
});
const idv = (character: string, v: number, status: string, refs: string[]) => ({
  workspace_id: ws, character_id: character, version: v, identity_text: 'A woman with a calm look and dark hair.', marks: [], accessories: [],
  reference_asset_ids: refs, status, updated_at: '2026-11-17T10:00:00Z', locked_at: status === 'LOCKED' ? '2026-11-17T11:00:00Z' : null,
});

test('agency model: QA fixes come before decisions; the preview is only a PUBLIC photo', () => {
  const extra = [...assets, { ...asset(5, '2026-11-15T09:00:00Z', 'vesper-corvus', 'NSFW') }];
  const its = [...items, item('i5', 'c1', 5, { asset_id: 'a5' })];
  const a = buildAgency(buildPortfolio(ws, collections, its, extra), buildMedia(ws, extra, its, collections));
  assert.deepEqual(a.pending.map((p) => [p.itemId, p.kind]), [['i2', 'FIX'], ['i1', 'DECIDE'], ['i5', 'DECIDE']]);
  assert.equal(a.pending.find((p) => p.itemId === 'i1')!.previewPath, `${ws}/a1/original.jpg`);
  assert.equal(a.pending.find((p) => p.itemId === 'i2')!.previewPath, null, 'NSFW photo: no preview');
  assert.equal(a.pending.find((p) => p.itemId === 'i5')!.previewPath, null, 'NSFW photo: no preview');
});

test('agency model: production stage tells review, ready-to-publish and publishing apart', () => {
  const its = (rows: Record<string, unknown>[]) => rows.map((r, n) => item('x' + n, 'c1', n + 1, { asset_id: 'a1', ...r }));
  const stage = (rows: Record<string, unknown>[]) => buildAgency(buildPortfolio(ws, collections, its(rows), assets), buildMedia(ws, assets, its(rows), collections)).productions[0].stage;
  const ok = { human_decision: 'APPROVED', status: 'READY' };
  const pub = { human_decision: 'APPROVED', status: 'PUBLISHED', published_url: 'https://www.instagram.com/p/x/' };
  assert.equal(stage([ok, ok, ok, ok]), 'READY', '4 of 4 approved, 0 published');
  assert.equal(stage([ok, {}, ok, ok]), 'REVIEW');
  assert.equal(stage([ok, { qa_status: 'NEEDS_FIX' }]), 'FIX');
  assert.equal(stage([pub, ok]), 'PUBLISHING');
  assert.equal(stage([pub, pub]), 'DONE');
});

test('agency model: portrait is the locked identity front reference, then the newest PUBLIC photo, never adult', () => {
  const all = [...assets, ref('r1', 'vesper-corvus'), ref('r2', 'raxi-vox', 'NSFW'), ref('r3', 'raxi-vox')];
  const versions = [idv('vesper-corvus', 2, 'LOCKED', ['r1']), idv('raxi-vox', 1, 'LOCKED', ['r2']), idv('raxi-vox', 2, 'DRAFT', ['r3'])];
  const a = buildAgency(buildPortfolio(ws, collections, items, all), buildMedia(ws, all, items, collections), { workspaceId: ws, versions, assets: all });
  const v = a.talent.find((t) => t.id === 'vesper-corvus')!;
  const r = a.talent.find((t) => t.id === 'raxi-vox')!;
  assert.equal(v.portraitPath, `${ws}/references/vesper-corvus/r1.jpg`);
  assert.deepEqual(v.identity, { status: 'LOCKED', version: 2 });
  assert.equal(r.portraitPath, null, 'adult reference and draft-only reference are not a portrait; no PUBLIC photo either');
  assert.deepEqual(r.identity, { status: 'LOCKED', version: 1 });
  const none = buildAgency(buildPortfolio(ws, collections, items, assets), buildMedia(ws, assets, items, collections)).talent.find((t) => t.id === 'vesper-corvus')!;
  assert.equal(none.portraitPath, `${ws}/a1/original.jpg`, 'falls back to the newest PUBLIC archive photo');
  assert.deepEqual(none.identity, { status: 'UNKNOWN' }, 'identity not read: no claim');
  const empty = buildAgency(buildPortfolio(ws, collections, items, assets), buildMedia(ws, assets, items, collections), { workspaceId: ws, versions: [], assets });
  assert.deepEqual(empty.talent.find((t) => t.id === 'vesper-corvus')!.identity, { status: 'NONE' });
  const broken = buildAgency(buildPortfolio(ws, collections, items, assets), buildMedia(ws, assets, items, collections), { workspaceId: ws, versions: [{ ...idv('vesper-corvus', 1, 'LOCKED', []), workspace_id: 'other' }], assets });
  const b = broken.talent.find((t) => t.id === 'vesper-corvus')!;
  assert.deepEqual(b.identity, { status: 'UNKNOWN' }, 'invalid identity rows: no claim');
  assert.equal(b.portraitPath, `${ws}/a1/original.jpg`, 'portrait still falls back safely');
});

const textIn = (n: ReactTestRenderer['root'] | string): string => (typeof n === 'string' ? n : n.children.map((c) => textIn(c as ReactTestRenderer['root'] | string)).join(''));

test('Agencia page: each pending photo links to its exact campaign and photo; preview only for PUBLIC', async () => {
  const { client } = fakeClient({ raxi_portfolio_collections: collections, raxi_portfolio_items: items, raxi_assets: assets });
  const r = await render(client);
  const review = r.root.findAll((n) => n.type === 'a' && textIn(n) === 'Revisar').map((a) => a.props.href);
  assert.deepEqual(review, ['/fototeca?coleccion=c1&foto=i2&desde=agencia', '/fototeca?coleccion=c1&foto=i1&desde=agencia'], 'QA fix first');
  const cards = r.root.findAll((n) => n.type === 'li' && String(n.props.className).includes('agency-pending'));
  assert.equal(cards[0].findAllByType('img').length, 0, 'NSFW photo: no preview');
  assert.match(textIn(cards[0]), /Sin vista previa/);
  assert.deepEqual(cards[1].findAllByType('img').map((i) => i.props.src), [`https://signed.example/${ws}/a1/original.jpg`]);
  assert.deepEqual(r.root.findAll((n) => n.type === 'a' && textIn(n) === 'Abrir en Fototeca').map((a) => a.props.href), ['/fototeca?coleccion=c1']);
  assert.match(textIn(r.root), /Por corregir/);
});

test('Agencia page: the queue shows 6, and «Ver las N restantes» shows the rest', async () => {
  const many = Array.from({ length: 8 }, (_, n) => item('m' + n, 'c1', n + 1, { asset_id: 'a1' }));
  const { client } = fakeClient({ raxi_portfolio_collections: collections, raxi_portfolio_items: many, raxi_assets: assets });
  const r = await render(client);
  const count = () => r.root.findAll((n) => n.type === 'a' && textIn(n) === 'Revisar').length;
  assert.equal(count(), 6);
  const more = r.root.findAll((n) => n.type === 'button' && textIn(n) === 'Ver las 2 restantes')[0];
  await act(async () => { more.props.onClick(); });
  assert.equal(count(), 8);
  assert.equal(r.root.findAll((n) => n.type === 'button' && textIn(n).startsWith('Ver las')).length, 0);
});

test('Agencia page: talent cards show portrait and identity state, read-only', async () => {
  const all = [...assets, ref('r1', 'vesper-corvus')];
  const { client, calls } = fakeClient({ raxi_portfolio_collections: collections, raxi_portfolio_items: items, raxi_assets: all, raxi_identity_versions: [idv('vesper-corvus', 2, 'LOCKED', ['r1'])] });
  const r = await render(client);
  const card = r.root.findAll((n) => n.type === 'li' && String(n.props.className).includes('talent-card') && textIn(n).includes('Vesper'))[0];
  assert.deepEqual(card.findAllByType('img').map((i) => i.props.src), [`https://signed.example/${ws}/references/vesper-corvus/r1.jpg`]);
  assert.match(textIn(card), /Identidad bloqueada · v2/);
  assert.ok(card.findAllByType('a').some((a) => a.props.href === '/talento/vesper-corvus' && textIn(a) === 'Abrir ficha'));
  const raxi = r.root.findAll((n) => n.type === 'li' && String(n.props.className).includes('talent-card') && textIn(n).includes('Raxi'))[0];
  assert.match(textIn(raxi), /Sin identidad/);
  assert.match(textIn(raxi), /Sin foto pública todavía/);
  assert.deepEqual(calls, ['rpc:raxi_get_workspace']);
});
