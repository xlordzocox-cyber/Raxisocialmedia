import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import type { SupabaseClient } from '@supabase/supabase-js';
import { buildMedia, countBySection, filterMedia, groupByDay } from '../src/portfolio/mediaModel';
import { MultimediaPage } from '../src/portfolio/MultimediaPage';

Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { value: true, configurable: true });

const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ws = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const sha = 'a'.repeat(64);
const asset = (n: number, created: string, extra: Record<string, unknown> = {}) => ({
  id: 'a' + n, workspace_id: ws, object_path: `${ws}/a${n}/original.jpg`, mime_type: 'image/jpeg', sha256: sha, byte_size: 2048,
  external_asset_id: `mcp_seedream-${n}.jpg`, metadata: { aria_file: `mcp_seedream-${n}.jpg`, character_id: 'vesper-corvus', content_level: 'PUBLIC' }, created_at: created, ...extra,
});
const assets = [asset(1, '2026-11-15T10:00:00Z'), asset(2, '2026-11-16T21:00:00Z'), asset(3, '2026-11-16T20:00:00Z', { metadata: { character_id: 'raxi-vox', content_level: 'PUBLIC' } }), asset(4, '2026-11-16T22:00:00Z', { metadata: { character_id: 'vesper-corvus', content_level: 'NSFW' } }), asset(5, '2026-11-16T22:30:00Z', { metadata: { character_id: 'vesper-corvus' } })];
const items = [{ workspace_id: ws, asset_id: 'a1', collection_id: 'c1' }];
const collections = [{ id: 'c1', workspace_id: ws, title: 'Noches de archivo' }];

test('media model: newest first, campaign links, filters and day groups', () => {
  const view = buildMedia(ws, assets, items, collections);
  assert.deepEqual(view.assets.map((a) => a.id), ['a5', 'a4', 'a2', 'a3', 'a1']);
  assert.deepEqual(view.assets.find((a) => a.id === 'a1')!.campaigns, ['Noches de archivo']);
  assert.deepEqual(view.characters, ['raxi-vox', 'vesper-corvus']);
  assert.deepEqual(filterMedia(view.assets, { section: 'PUBLIC', character: 'vesper-corvus', onlyLoose: false }).map((a) => a.id), ['a2', 'a1']);
  assert.deepEqual(filterMedia(view.assets, { section: 'PUBLIC', character: 'ALL', onlyLoose: true }).map((a) => a.id), ['a2', 'a3']);
  assert.deepEqual(filterMedia(view.assets, { section: 'HIDDEN', character: 'ALL', onlyLoose: false }).map((a) => a.id), ['a4'], 'NSFW only in hidden');
  assert.deepEqual(filterMedia(view.assets, { section: 'UNCLASSIFIED', character: 'ALL', onlyLoose: false }).map((a) => a.id), ['a5'], 'no level → never public');
  assert.equal(groupByDay(view.assets, 'UTC').length, 2);
});

test('media model: foreign rows, foreign paths, bad hashes are rejected; non-images hidden', () => {
  assert.throws(() => buildMedia(ws, [{ ...assets[0], workspace_id: 'other' }], [], []));
  assert.throws(() => buildMedia(ws, [{ ...assets[0], object_path: 'other/a1/original.jpg' }], [], []));
  assert.throws(() => buildMedia(ws, [{ ...assets[0], sha256: 'bad' }], [], []));
  assert.throws(() => buildMedia(ws, [], [{ ...items[0], workspace_id: 'other' }], collections));
  assert.equal(buildMedia(ws, [{ ...assets[0], mime_type: 'video/mp4' }], [], []).assets.length, 0);
});

const variant = (id: string, parent: string | null, created: string, extra: Record<string, unknown> = {}) => ({
  id, workspace_id: ws, kind: 'OTHER', parent_asset_id: parent, object_path: `${ws}/${id}/instagram.jpg`, mime_type: 'image/jpeg', sha256: sha, byte_size: 1024,
  external_asset_id: null, metadata: { purpose: 'instagram', format: '4:5', content_level: 'PUBLIC', character_id: 'vesper-corvus' }, created_at: created, ...extra,
});

test('media model: Instagram variants group under their original, newest first, outside assets/counts', () => {
  const rows = [...assets, variant('v1', 'a1', '2026-11-17T10:00:00Z'), variant('v2', 'a1', '2026-11-18T10:00:00Z', { metadata: { purpose: 'instagram', format: '1:1' } })];
  const view = buildMedia(ws, rows, items, collections);
  assert.deepEqual(view.assets.map((a) => a.id), ['a5', 'a4', 'a2', 'a3', 'a1']);
  assert.deepEqual(view.variants.a1.map((v) => [v.id, v.format]), [['v2', '1:1'], ['v1', '4:5']]);
  assert.equal(view.variants.a1[0].objectPath, `${ws}/v2/instagram.jpg`);
  assert.equal(view.variants.a1[0].createdAt, '2026-11-18T10:00:00Z');
  assert.deepEqual(countBySection(view.assets), { PUBLIC: 3, HIDDEN: 1, UNCLASSIFIED: 1 });
  assert.deepEqual(view.characters, ['raxi-vox', 'vesper-corvus']);
});

test('media model: orphan or invalid variants are ignored; foreign variants still throw', () => {
  const orphan = variant('v1', 'zz', '2026-11-17T10:00:00Z');
  const badFormat = variant('v2', 'a1', '2026-11-17T10:00:00Z', { metadata: { purpose: 'instagram', format: '16:9' } });
  const noParent = variant('v3', null, '2026-11-17T10:00:00Z');
  const view = buildMedia(ws, [...assets, orphan, badFormat, noParent], items, collections);
  assert.deepEqual(view.variants, {});
  assert.equal(view.assets.length, 5);
  assert.throws(() => buildMedia(ws, [...assets, variant('v4', 'a1', '2026-11-17T10:00:00Z', { workspace_id: 'other' })], [], []));
  assert.throws(() => buildMedia(ws, [...assets, variant('v5', 'a1', '2026-11-17T10:00:00Z', { object_path: 'other/v5/instagram.jpg' })], [], []));
});

test('Multimedia page renders every archived photo read-only (no writes)', async () => {
  const calls: string[] = [];
  const client = {
    rpc: async (name: string) => { calls.push('rpc:' + name); return { data: { id: ws, ownerId: owner, name: 'raxi-hq' }, error: null }; },
    from: (name: string) => ({ select: () => ({ eq: async () => ({ data: name === 'raxi_assets' ? assets : name === 'raxi_portfolio_items' ? items : collections, error: null }) }) }),
    storage: { from: () => ({ createSignedUrls: async (paths: string[]) => ({ data: paths.map((p) => ({ path: p, signedUrl: 'https://signed.example/' + p })), error: null }) }) },
  } as unknown as SupabaseClient;
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<MemoryRouter><MultimediaPage client={client} ownerId={owner} /></MemoryRouter>); await new Promise((r) => setTimeout(r, 20)); });
  const tiles = view.root.findAll((n) => n.type === 'button' && typeof n.props['aria-label'] === 'string' && n.props['aria-label'].startsWith('Foto '));
  assert.equal(tiles.length, 3, 'public section by default: NSFW and unclassified are not shown');
  assert.ok(!JSON.stringify(view.toJSON()).includes('mcp_seedream-4.jpg'), 'NSFW asset not rendered in public view');
  assert.match(tiles[0].props['aria-label'], /mcp_seedream-2/, 'newest first');
  assert.deepEqual(calls, ['rpc:raxi_get_workspace'], 'only the workspace lookup RPC, no write RPCs');
  await act(async () => { tiles[2].props.onClick(); });
  assert.equal(view.root.findAll((n) => n.type === 'a' && n.props.href === '/fototeca?coleccion=c1' && [n.props.children].flat().join('') === 'Noches de archivo').length, 1);
});

test('Multimedia detail offers a continuity series from a loose photo, never from an unclassified one', async () => {
  const client = {
    rpc: async () => ({ data: { id: ws, ownerId: owner, name: 'raxi-hq' }, error: null }),
    from: (name: string) => ({ select: () => ({ eq: async () => ({ data: name === 'raxi_assets' ? assets : name === 'raxi_portfolio_items' ? items : collections, error: null }) }) }),
    storage: { from: () => ({ createSignedUrls: async (paths: string[]) => ({ data: paths.map((p) => ({ path: p, signedUrl: 'https://signed.example/' + p })), error: null }) }) },
  } as unknown as SupabaseClient;
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<MemoryRouter><MultimediaPage client={client} ownerId={owner} /></MemoryRouter>); await new Promise((r) => setTimeout(r, 20)); });
  const tile = (file: string) => view.root.find((n) => n.type === 'button' && n.props['aria-label'] === `Foto mcp_seedream-${file}.jpg`);
  await act(async () => { tile('2').props.onClick(); });
  const links = view.root.findAll((n) => n.type === 'a' && n.props.href === '/series/nueva?base=a2&modelo=vesper-corvus');
  assert.equal(links.length, 1, 'loose public photo → series link');
  const sections = view.root.findAll((n) => n.type === 'button' && /Sin clasificar/.test(String(n.props.children)));
  await act(async () => { sections[0].props.onClick(); });
  await act(async () => { tile('5').props.onClick(); });
  assert.equal(view.root.findAll((n) => n.type === 'a' && String(n.props.href).startsWith('/series/nueva')).length, 0, 'unclassified photo → no series link');
  assert.match(JSON.stringify(view.toJSON()), /Clasifica su nivel/);
  act(() => view.unmount());
});

// ---- Exportar para Instagram ----
type Invoke = [string, FormData];
const igRows = [...assets, variant('v1', 'a2', '2026-11-17T10:00:00Z')];
function igClient(reply: (body: FormData) => { data: unknown; error: unknown } = () => ({ data: { asset_id: 'v9', url: 'https://signed.example/ig.jpg?token=t', expires_at: '2026-11-30T10:00:00Z' }, error: null })) {
  const invokes: Invoke[] = []; let reads = 0;
  const client = {
    rpc: async () => ({ data: { id: ws, ownerId: owner, name: 'raxi-hq' }, error: null }),
    from: (name: string) => ({ select: () => ({ eq: async () => { if (name === 'raxi_assets') reads += 1; return { data: name === 'raxi_assets' ? igRows : name === 'raxi_portfolio_items' ? items : collections, error: null }; } }) }),
    storage: { from: () => ({ createSignedUrls: async (paths: string[]) => ({ data: paths.map((p) => ({ path: p, signedUrl: 'https://signed.example/' + p })), error: null }) }) },
    functions: { invoke: async (name: string, opts: { body: FormData }) => { invokes.push([name, opts.body]); return reply(opts.body); } },
  } as unknown as SupabaseClient;
  return { client, invokes, reads: () => reads };
}
const fakeImg = { naturalWidth: 1152, naturalHeight: 2048 } as unknown as HTMLImageElement;
const igDeps = (face: { x: number; y: number; w: number; h: number } | null = null) => {
  const renders: { crop: unknown; out: { w: number; h: number }; q: number }[] = [];
  return {
    renders,
    deps: {
      detectFace: async () => face,
      loadImage: async () => fakeImg,
      renderJpeg: async (_img: HTMLImageElement, crop: unknown, out: { w: number; h: number }, q: number) => { renders.push({ crop, out, q }); return new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }); },
    },
  };
};
const tick = () => new Promise((r) => setTimeout(r, 20));
const textOf = (r: ReactTestRenderer) => JSON.stringify(r.toJSON());
const button = (r: ReactTestRenderer, label: string) => r.root.findAll((n) => n.type === 'button' && [n.props.children].flat().join('') === label)[0];
async function renderIg(client: SupabaseClient, deps: ReturnType<typeof igDeps>['deps']) {
  let r!: ReactTestRenderer;
  await act(async () => { r = create(<MemoryRouter><MultimediaPage client={client} ownerId={owner} instagram={deps} /></MemoryRouter>); await tick(); });
  return r;
}
const openPhoto = async (r: ReactTestRenderer, file: string) => {
  await act(async () => { r.root.find((n) => n.type === 'button' && n.props['aria-label'] === `Foto mcp_seedream-${file}.jpg`).props.onClick(); });
};

test('Instagram export button: PUBLIC only; unclassified explains why; NSFW shows nothing', async () => {
  const { client } = igClient();
  const r = await renderIg(client, igDeps().deps);
  await openPhoto(r, '2');
  assert.ok(button(r, 'Exportar para Instagram'), 'public photo → export button');
  await act(async () => { button(r, 'Sin clasificar (1)').props.onClick(); });
  await openPhoto(r, '5');
  assert.equal(button(r, 'Exportar para Instagram'), undefined);
  assert.match(textOf(r), /Clasifica su nivel para exportarla/);
  await act(async () => { button(r, '🔒 Ocultas · NSFW (1)').props.onClick(); });
  await act(async () => { button(r, 'Ver ocultas').props.onClick(); await tick(); });
  await openPhoto(r, '4');
  assert.equal(button(r, 'Exportar para Instagram'), undefined);
  assert.doesNotMatch(textOf(r), /para exportarla|Exportar para Instagram/);
  act(() => r.unmount());
});

test('Instagram export: no face → notice, export still works in 4:5 with 24 h, link shown, archive reloaded', async () => {
  const { client, invokes, reads } = igClient();
  const { deps, renders } = igDeps(null);
  const r = await renderIg(client, deps);
  await openPhoto(r, '2');
  await act(async () => { button(r, 'Exportar para Instagram').props.onClick(); await tick(); });
  assert.match(textOf(r), /No encontré la cara; ajusta el recorte/);
  assert.equal(r.root.findAllByType('dialog').length, 1, 'native <dialog>');
  const before = reads();
  await act(async () => { button(r, 'Exportar y crear enlace').props.onClick(); await tick(); });
  assert.equal(invokes.length, 1);
  const [name, body] = invokes[0];
  assert.equal(name, 'instagram-export');
  assert.deepEqual([body.get('action'), body.get('parent_id'), body.get('format'), body.get('ttl'), body.get('face')], ['export', 'a2', '4:5', '86400', '0']);
  assert.ok(body.get('file') instanceof Blob);
  assert.equal(body.get('sha256'), null, 'no client hash: the server computes its own');
  // 1152×2048 portrait → widest 4:5 crop is 1152×1440, default focus y=0.35 → round(716.8 - 720) clamped to the top edge
  assert.deepEqual(JSON.parse(String(body.get('crop'))), { x: 0, y: 0, w: 1152, h: 1440 });
  assert.deepEqual(renders[0].out, { w: 1080, h: 1350 });
  assert.equal(renders[0].q, 0.9);
  const text = textOf(r);
  assert.match(text, /https:\/\/signed\.example\/ig\.jpg\?token=t/);
  assert.ok(button(r, 'Copiar enlace'));
  assert.match(text, /Descargar JPEG/);
  assert.match(text, /Caduca/);
  assert.ok(reads() > before, 'onExported reloads the archive so the new variant appears');
  act(() => r.unmount());
});

test('Instagram export: a detected face centers the crop and is reported; 9:16 says Solo Story', async () => {
  const { client, invokes } = igClient();
  const r = await renderIg(client, igDeps({ x: 500, y: 300, w: 200, h: 200 }).deps);
  await openPhoto(r, '2');
  await act(async () => { button(r, 'Exportar para Instagram').props.onClick(); await tick(); });
  assert.doesNotMatch(textOf(r), /No encontré la cara/);
  assert.ok(button(r, 'Recentrar en la cara'));
  await act(async () => { button(r, '9:16').props.onClick(); });
  assert.match(textOf(r), /Solo Story/);
  await act(async () => { button(r, '7 días').props.onClick(); });
  await act(async () => { button(r, 'Exportar y crear enlace').props.onClick(); await tick(); });
  const body = invokes[0][1];
  assert.deepEqual([body.get('format'), body.get('ttl'), body.get('face')], ['9:16', '604800', '1']);
  // full 1152×2048 is 9:16 exactly
  assert.deepEqual(JSON.parse(String(body.get('crop'))), { x: 0, y: 0, w: 1152, h: 2048 });
  act(() => r.unmount());
});

test('Instagram export: dragging the preview moves the crop inside the image', async () => {
  const { client, invokes } = igClient();
  const r = await renderIg(client, igDeps(null).deps);
  await openPhoto(r, '2');
  await act(async () => { button(r, 'Exportar para Instagram').props.onClick(); await tick(); });
  await act(async () => { button(r, '1:1').props.onClick(); });
  const preview = r.root.find((n) => n.props['aria-label'] === 'Vista previa del recorte' && typeof n.props.onPointerDown === 'function');
  await act(async () => { preview.props.onPointerDown({ clientX: 100, clientY: 100, pointerId: 1, currentTarget: {} }); });
  await act(async () => { preview.props.onPointerMove({ clientX: 100, clientY: -10000, pointerId: 1 }); });
  await act(async () => { preview.props.onPointerUp({ pointerId: 1 }); });
  await act(async () => { button(r, 'Exportar y crear enlace').props.onClick(); await tick(); });
  // dragging the photo up moves the crop down; clamped to the bottom edge (2048 - 1152)
  assert.deepEqual(JSON.parse(String(invokes[0][1].get('crop'))), { x: 0, y: 896, w: 1152, h: 1152 });
  act(() => r.unmount());
});

test('Instagram export: a 403 shows the server message as an alert inside the dialog', async () => {
  const forbidden = { context: { status: 403, json: async () => ({ error: 'Solo se pueden exportar fotos públicas.' }) } };
  const { client } = igClient(() => ({ data: null, error: forbidden }));
  const r = await renderIg(client, igDeps(null).deps);
  await openPhoto(r, '2');
  await act(async () => { button(r, 'Exportar para Instagram').props.onClick(); await tick(); });
  await act(async () => { button(r, 'Exportar y crear enlace').props.onClick(); await tick(); });
  const dialog = r.root.findByType('dialog');
  const alerts = dialog.findAll((n) => n.props.role === 'alert');
  assert.equal(alerts.length, 1);
  assert.match([alerts[0].props.children].flat().join(''), /Solo se pueden exportar fotos públicas/);
  assert.doesNotMatch(textOf(r), /Copiar enlace/);
  act(() => r.unmount());
});

test('Instagram variants: list format and date; «Nuevo enlace» asks the TTL and links without cropping', async () => {
  const { client, invokes } = igClient();
  const { deps, renders } = igDeps(null);
  const r = await renderIg(client, deps);
  await openPhoto(r, '2');
  assert.match(textOf(r), /Variantes para Instagram/);
  assert.match(textOf(r), /4:5/);
  await act(async () => { button(r, 'Nuevo enlace').props.onClick(); });
  await act(async () => { button(r, '72 h').props.onClick(); });
  await act(async () => { button(r, 'Crear enlace').props.onClick(); await tick(); });
  assert.equal(invokes.length, 1);
  const [name, body] = invokes[0];
  assert.equal(name, 'instagram-export');
  assert.deepEqual([body.get('action'), body.get('asset_id'), body.get('ttl')], ['link', 'v1', '259200']);
  assert.equal(renders.length, 0, 'no re-crop');
  assert.match(textOf(r), /https:\/\/signed\.example\/ig\.jpg\?token=t/);
  assert.ok(button(r, 'Copiar enlace'));
  act(() => r.unmount());
});

test('Instagram variants: switching between two public photos shows only the current photo’s variants (no stale sections)', async () => {
  const rows = [...assets, variant('v1', 'a2', '2026-11-17T10:00:00Z'), variant('v7', 'a1', '2026-11-18T10:00:00Z', { metadata: { purpose: 'instagram', format: '1:1', content_level: 'PUBLIC', character_id: 'vesper-corvus' } })];
  const client = {
    rpc: async () => ({ data: { id: ws, ownerId: owner, name: 'raxi-hq' }, error: null }),
    from: (name: string) => ({ select: () => ({ eq: async () => ({ data: name === 'raxi_assets' ? rows : name === 'raxi_portfolio_items' ? items : collections, error: null }) }) }),
    storage: { from: () => ({ createSignedUrls: async (paths: string[]) => ({ data: paths.map((p) => ({ path: p, signedUrl: 'https://signed.example/' + p })), error: null }) }) },
    functions: { invoke: async () => ({ data: null, error: null }) },
  } as unknown as SupabaseClient;
  const errors: string[] = [];
  const prevError = console.error;
  console.error = (...args: unknown[]) => { errors.push(args.map(String).join(' ')); };
  try {
    const r = await renderIg(client, igDeps(null).deps);
    await openPhoto(r, '2');
    await openPhoto(r, '1');
    const sections = r.root.findAll((n) => n.type === 'section' && n.props['aria-label'] === 'Variantes para Instagram');
    assert.equal(sections.length, 1, 'exactly one variants section');
    const strings = (n: (typeof sections)[number]): string => n.children.map((c) => (typeof c === 'string' ? c : strings(c))).join(' ');
    const sectionText = strings(sections[0]);
    assert.match(sectionText, /1:1/);
    assert.doesNotMatch(sectionText, /4:5/, 'A’s variant is not listed');
    assert.equal(r.root.findAll((n) => n.type === 'button' && [n.props.children].flat().join('') === 'Nuevo enlace').length, 1, 'only B’s variant');
    act(() => r.unmount());
  } finally { console.error = prevError; }
  assert.ok(!errors.some((e) => /same key/i.test(e)), 'no duplicate-key error: ' + errors.join('\n'));
});

test('loadMultimedia selects parent_asset_id from raxi_assets', async () => {
  const { loadMultimedia } = await import('../src/portfolio/MultimediaPage');
  const selects: Record<string, string> = {};
  const client = {
    rpc: async () => ({ data: { id: ws, ownerId: owner, name: 'raxi-hq' }, error: null }),
    from: (name: string) => ({ select: (cols: string) => { selects[name] = cols; return { eq: async () => ({ data: name === 'raxi_assets' ? igRows : name === 'raxi_portfolio_items' ? items : collections, error: null }) }; } }),
  } as unknown as SupabaseClient;
  const view = await loadMultimedia(client, owner);
  assert.ok(selects.raxi_assets.split(',').includes('parent_asset_id'), selects.raxi_assets);
  assert.deepEqual(view.variants.a2.map((v) => v.id), ['v1']);
});

test('Instagram export: in 4:5 a face centred at y≈1200 centres the crop (y = 480), not the top edge', async () => {
  const { client, invokes } = igClient();
  const r = await renderIg(client, igDeps({ x: 476, y: 1100, w: 200, h: 200 }).deps);
  await openPhoto(r, '2');
  await act(async () => { button(r, 'Exportar para Instagram').props.onClick(); await tick(); });
  await act(async () => { button(r, 'Exportar y crear enlace').props.onClick(); await tick(); });
  const body = invokes[0][1];
  assert.deepEqual([body.get('format'), body.get('face')], ['4:5', '1']);
  // centre 1200 − 1440/2 = 480
  assert.deepEqual(JSON.parse(String(body.get('crop'))), { x: 0, y: 480, w: 1152, h: 1440 });
  act(() => r.unmount());
});

// ---- Archivo (diseño 2026-11-30): carga segura, filtros en la URL, panel con anterior/siguiente ----
import { parseMediaSection } from '../src/portfolio/mediaModel';
import { useLocation } from 'react-router-dom';

function archiveClient(signed: string[][]) {
  return {
    rpc: async () => ({ data: { id: ws, ownerId: owner, name: 'raxi-hq' }, error: null }),
    from: (name: string) => ({ select: () => ({ eq: async () => ({ data: name === 'raxi_assets' ? assets : name === 'raxi_portfolio_items' ? items : collections, error: null }) }) }),
    storage: { from: () => ({ createSignedUrls: async (paths: string[]) => { signed.push(paths); return { data: paths.map((p) => ({ path: p, signedUrl: 'https://signed.example/' + p })), error: null }; } }) },
  } as unknown as SupabaseClient;
}
function Where() { const l = useLocation(); return <output data-search={l.search} />; }
async function openArchive(client: SupabaseClient, url = '/multimedia') {
  let r!: ReactTestRenderer;
  await act(async () => { r = create(<MemoryRouter initialEntries={[url]}><MultimediaPage client={client} ownerId={owner} /><Where /></MemoryRouter>); await tick(); });
  return r;
}
const signedFiles = (signed: string[][]) => signed.flat().map((p) => p.split('/')[1]);
const archiveTiles = (r: ReactTestRenderer) => r.root.findAll((n) => n.type === 'button' && String(n.props['aria-label'] ?? '').startsWith('Foto ')).map((n) => n.props['aria-label'] as string);
const where = (r: ReactTestRenderer) => r.root.findByType('output').props['data-search'] as string;

test('media model: the section in the URL is only public or unclassified, never hidden', () => {
  assert.equal(parseMediaSection('sinclasificar'), 'UNCLASSIFIED');
  assert.equal(parseMediaSection('publicas'), 'PUBLIC');
  assert.equal(parseMediaSection('ocultas'), 'PUBLIC');
  assert.equal(parseMediaSection(null), 'PUBLIC');
  assert.deepEqual(buildMedia(ws, assets, items, collections).assets.find((a) => a.id === 'a1')!.campaignRefs, [{ id: 'c1', title: 'Noches de archivo' }]);
});

test('Archivo: on «Públicas» only public photos are signed; hidden ones only after «Ver ocultas», and dropped on leaving', async () => {
  const signed: string[][] = [];
  const r = await openArchive(archiveClient(signed));
  assert.deepEqual(signedFiles(signed).sort(), ['a1', 'a2', 'a3'], 'no NSFW or unclassified URL is requested');
  await act(async () => { button(r, '🔒 Ocultas · NSFW (1)').props.onClick(); });
  assert.ok(button(r, 'Ver ocultas'), 'own confirmation dialog');
  await act(async () => { button(r, 'Cancelar').props.onClick(); await tick(); });
  assert.ok(!signedFiles(signed).includes('a4'), 'cancel signs nothing');
  assert.equal(archiveTiles(r).length, 3);
  await act(async () => { button(r, '🔒 Ocultas · NSFW (1)').props.onClick(); });
  await act(async () => { button(r, 'Ver ocultas').props.onClick(); await tick(); });
  assert.ok(signedFiles(signed).includes('a4'));
  assert.deepEqual(archiveTiles(r), ['Foto mcp_seedream-4.jpg']);
  assert.doesNotMatch(where(r), /ocultas/, 'hidden never goes to the URL');
  await act(async () => { button(r, 'Públicas (3)').props.onClick(); await tick(); });
  assert.ok(!JSON.stringify(r.toJSON()).includes('/a4/'), 'hidden URLs are dropped');
});

test('Archivo: filters and the open photo live in the URL; ?nivel=ocultas opens Públicas', async () => {
  const r = await openArchive(archiveClient([]), '/multimedia?modelo=vesper-corvus&foto=a1');
  assert.deepEqual(archiveTiles(r), ['Foto mcp_seedream-2.jpg', 'Foto mcp_seedream-1.jpg']);
  assert.equal(r.root.findAll((n) => n.type === 'article').length, 1);
  await act(async () => { button(r, 'Sin campaña').props.onClick(); await tick(); });
  assert.match(where(r), /suelta=1/);
  const h = await openArchive(archiveClient([]), '/multimedia?nivel=ocultas');
  assert.equal(archiveTiles(h).length, 3, 'public section');
  const u = await openArchive(archiveClient([]), '/multimedia?nivel=sinclasificar');
  assert.deepEqual(archiveTiles(u), ['Foto mcp_seedream-5.jpg']);
});

test('Archivo inspector: previous / next follow the filter; campaigns link to the Fototeca', async () => {
  const r = await openArchive(archiveClient([]), '/multimedia?foto=a2');
  const navTo = async (label: RegExp) => { await act(async () => { r.root.findAll((n) => n.type === 'button' && label.test([n.props.children].flat().join('')))[0].props.onClick(); await tick(); }); };
  await navTo(/Siguiente/);
  await navTo(/Siguiente/);
  assert.match(where(r), /foto=a1/);
  const link = r.root.findAll((n) => n.type === 'a' && n.props.href === '/fototeca?coleccion=c1');
  assert.equal(link.length, 1);
});

test('Archivo: a filter closes a hidden photo for good (it does not reopen when the filter is undone)', async () => {
  const r = await openArchive(archiveClient([]));
  await act(async () => { button(r, '🔒 Ocultas · NSFW (1)').props.onClick(); });
  await act(async () => { button(r, 'Ver ocultas').props.onClick(); await tick(); });
  await act(async () => { r.root.find((n) => n.type === 'button' && n.props['aria-label'] === 'Foto mcp_seedream-4.jpg').props.onClick(); });
  assert.equal(r.root.findAll((n) => n.type === 'article').length, 1);
  await act(async () => { button(r, 'Raxi Vox').props.onClick(); await tick(); });
  await act(async () => { button(r, 'Todas').props.onClick(); await tick(); });
  assert.equal(r.root.findAll((n) => n.type === 'article').length, 0);
  assert.doesNotMatch(where(r), /a4/);
});
