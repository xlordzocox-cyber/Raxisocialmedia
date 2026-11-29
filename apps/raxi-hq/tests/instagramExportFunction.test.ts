import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createExportHandler, jpegSize, type ExportDependencies, type OriginalRow } from '../../../supabase/functions/instagram-export/handler';

const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ws = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const parentId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const variantId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const newId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const sha = 'f'.repeat(8) + '0'.repeat(56);
const NOW = new Date('2026-11-29T10:00:00.000Z');
const SIGNED = 'https://staging.example/storage/v1/object/sign/raxi-hq-private/x.jpg?token=secret-token';
const MB8 = 8 * 1024 * 1024;

/** Minimal JPEG: SOI, APP0, a start-of-frame marker with the size, SOS and EOI. Pads to `total` bytes when asked. */
function jpeg(w: number, h: number, marker = 0xc0, total = 0): Uint8Array {
  const head = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
    0xff, marker, 0x00, 0x11, 0x08, h >> 8, h & 0xff, w >> 8, w & 0xff, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
    0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00];
  const out = new Uint8Array(Math.max(total, head.length + 4));
  out.set(head);
  out[out.length - 2] = 0xff; out[out.length - 1] = 0xd9;
  return out;
}
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 4, 0x38, 0, 0, 5, 0x46]);

const original = (over: Partial<OriginalRow> = {}): OriginalRow => ({ id: parentId, objectPath: `${ws}/originals/${parentId}.png`, parentId: null, contentLevel: 'PUBLIC', characterId: 'raxi-vox', purpose: null, ...over });
const variant = (over: Partial<OriginalRow> = {}): OriginalRow => ({ id: variantId, objectPath: `${ws}/instagram/${parentId}/4x5-ffffffff.jpg`, parentId, contentLevel: 'PUBLIC', characterId: 'raxi-vox', purpose: 'instagram', ...over });

function deps(over: Partial<ExportDependencies> = {}, assets: OriginalRow[] = [original()]) {
  const calls: string[] = [];
  const registered: unknown[] = [];
  const audits: unknown[] = [];
  const d: ExportDependencies = {
    async verifyUser(token) { calls.push('verify'); return token === 'good' ? { id: owner, isAnonymous: false } : token === 'anon' ? { id: owner, isAnonymous: true } : null; },
    async workspaceOf(userId) { return userId === owner ? ws : null; },
    async getAsset(workspaceId, assetId) { calls.push(`get:${assetId}`); return workspaceId === ws ? assets.find((a) => a.id === assetId) ?? null : null; },
    async findVariant() { calls.push('find'); return null; },
    async upload(path, bytes) { calls.push(`upload:${path}:${bytes.length}`); },
    async register(row) { calls.push('register'); registered.push(row); },
    async removeObject(path) { calls.push(`remove:${path}`); },
    async sign(path, seconds) { calls.push(`sign:${path}:${seconds}`); return SIGNED; },
    async audit(e) { calls.push('audit'); audits.push(e); },
    newId: () => newId,
    async sha256() { return sha; },
    now: () => NOW,
    ...over,
  };
  return { d, calls, registered, audits };
}

const crop = JSON.stringify({ x: 0, y: 120, w: 1080, h: 1350 });
const exportFields = (over: Record<string, string> = {}) => ({ action: 'export', parent_id: parentId, format: '4:5', crop, face: '1', ttl: '86400', ...over });
function post(fields: Record<string, string>, bytes: Uint8Array | null = jpeg(1080, 1350), token: string | null = 'good') {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  if (bytes) fd.set('file', new File([new Uint8Array(bytes)], 'ig.jpg', { type: 'image/jpeg' }));
  return new Request('https://x/functions/v1/instagram-export', { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: fd });
}
const linkFields = (over: Record<string, string> = {}) => ({ action: 'link', asset_id: variantId, ttl: '259200', ...over });

test('jpegSize lee el tamaño de SOF0 y SOF2 y rechaza lo que no es JPEG', () => {
  assert.deepEqual(jpegSize(jpeg(1080, 1350)), { w: 1080, h: 1350 });
  assert.deepEqual(jpegSize(jpeg(1080, 1920, 0xc2)), { w: 1080, h: 1920 });
  assert.equal(jpegSize(PNG), null);
  assert.equal(jpegSize(new Uint8Array([0xff, 0xd8, 0xff])), null);
  assert.equal(jpegSize(new Uint8Array(0)), null);
});

test('instagram-export: OPTIONS responde 204 con las mismas cabeceras CORS que talent-reference', async () => {
  const res = await createExportHandler(deps().d)(new Request('https://x', { method: 'OPTIONS' }));
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal(res.headers.get('Access-Control-Allow-Headers'), 'authorization, apikey, content-type, x-client-info');
  assert.equal(res.headers.get('Access-Control-Allow-Methods'), 'POST, OPTIONS');
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.equal((await createExportHandler(deps().d)(new Request('https://x', { method: 'GET' }))).status, 405);
});

test('instagram-export: sin token → 401; usuario anónimo → 401', async () => {
  const a = deps();
  assert.equal((await createExportHandler(a.d)(post(exportFields(), jpeg(1080, 1350), null))).status, 401);
  assert.deepEqual(a.calls, []);
  const b = deps();
  assert.equal((await createExportHandler(b.d)(post(exportFields(), jpeg(1080, 1350), 'anon'))).status, 401);
  assert.ok(!b.calls.some((c) => c.startsWith('upload')));
  assert.equal((await createExportHandler(deps().d)(post(exportFields(), jpeg(1080, 1350), 'bad'))).status, 401);
});

test('instagram-export: original NSFW, EXPLICIT o sin nivel → 403 y no se sube nada', async () => {
  for (const level of ['NSFW', 'EXPLICIT', null]) {
    const x = deps({}, [original({ contentLevel: level })]);
    const res = await createExportHandler(x.d)(post(exportFields()));
    assert.equal(res.status, 403, String(level));
    assert.deepEqual(await res.json(), { error: 'Solo las fotos públicas se pueden exportar para Instagram.' });
    assert.ok(!x.calls.some((c) => c.startsWith('upload') || c === 'register' || c.startsWith('sign') || c === 'audit'), String(level));
  }
});

test('instagram-export: original inexistente o de otro workspace → 404', async () => {
  const x = deps({}, []);
  assert.equal((await createExportHandler(x.d)(post(exportFields()))).status, 404);
  assert.ok(!x.calls.some((c) => c.startsWith('upload')));
});

test('instagram-export: peticiones inválidas → 400', async () => {
  const cases: [string, Record<string, string>, Uint8Array | null][] = [
    ['no es JPEG (PNG)', exportFields(), PNG],
    ['proporción incorrecta 1080×1300 para 4:5', exportFields(), jpeg(1080, 1300)],
    ['ancho 200', exportFields(), jpeg(200, 250)],
    ['ancho 1500', exportFields(), jpeg(1500, 1875)],
    ['ttl 3600', exportFields({ ttl: '3600' }), jpeg(1080, 1350)],
    ['ttl vacío', exportFields({ ttl: '' }), jpeg(1080, 1350)],
    ['formato desconocido', exportFields({ format: '16:9' }), jpeg(1080, 1350)],
    ['crop no es JSON', exportFields({ crop: 'abc' }), jpeg(1080, 1350)],
    ['crop con negativos', exportFields({ crop: JSON.stringify({ x: -1, y: 0, w: 10, h: 10 }) }), jpeg(1080, 1350)],
    ['crop con decimales', exportFields({ crop: JSON.stringify({ x: 0.5, y: 0, w: 10, h: 10 }) }), jpeg(1080, 1350)],
    ['crop incompleto', exportFields({ crop: JSON.stringify({ x: 0, y: 0, w: 10 }) }), jpeg(1080, 1350)],
    ['face inválido', exportFields({ face: 'si' }), jpeg(1080, 1350)],
    ['parent_id no es uuid', exportFields({ parent_id: 'x' }), jpeg(1080, 1350)],
    ['acción desconocida', exportFields({ action: 'borrar' }), jpeg(1080, 1350)],
    ['sin archivo', exportFields(), null],
    ['proporción 1:1 con 9:16', exportFields({ format: '9:16' }), jpeg(1080, 1080)],
  ];
  for (const [name, fields, bytes] of cases) {
    const x = deps();
    const res = await createExportHandler(x.d)(post(fields, bytes));
    assert.equal(res.status, 400, name);
    assert.ok(!x.calls.some((c) => c.startsWith('upload') || c === 'register' || c.startsWith('sign')), name);
  }
  const variantAsParent = deps({}, [variant({ id: parentId })]);
  assert.equal((await createExportHandler(variantAsParent.d)(post(exportFields()))).status, 400, 'una variante no puede ser original');
});

test('instagram-export: el límite de 8 MB es inclusivo', async () => {
  const big = deps();
  assert.equal((await createExportHandler(big.d)(post(exportFields(), jpeg(1080, 1350, 0xc0, MB8 + 1)))).status, 413);
  assert.ok(!big.calls.some((c) => c.startsWith('upload')));
  const exact = deps();
  assert.equal((await createExportHandler(exact.d)(post(exportFields(), jpeg(1080, 1350, 0xc0, MB8)))).status, 200);
  const header = deps();
  const req = new Request('https://x', { method: 'POST', headers: { Authorization: 'Bearer good', 'Content-Length': String(MB8 + 64 * 1024 + 1) }, body: 'x' });
  assert.equal((await createExportHandler(header.d)(req)).status, 413);
});

test('instagram-export: acepta proporciones de ±1 px y originales pequeños sin ampliar', async () => {
  assert.equal((await createExportHandler(deps().d)(post(exportFields(), jpeg(800, 1000)))).status, 200, '800×1000 para 4:5');
  assert.equal((await createExportHandler(deps().d)(post(exportFields(), jpeg(1080, 1351)))).status, 200, '+1 px');
  assert.equal((await createExportHandler(deps().d)(post(exportFields(), jpeg(1080, 1352)))).status, 400, '+2 px');
  assert.equal((await createExportHandler(deps().d)(post(exportFields({ format: '1:1' }), jpeg(1080, 1080)))).status, 200);
  assert.equal((await createExportHandler(deps().d)(post(exportFields({ format: '9:16' }), jpeg(1080, 1920, 0xc2)))).status, 200);
  assert.equal((await createExportHandler(deps().d)(post(exportFields(), jpeg(320, 400)))).status, 200, 'ancho mínimo');
  assert.equal((await createExportHandler(deps().d)(post(exportFields(), jpeg(1440, 1800)))).status, 200, 'ancho máximo');
});

test('instagram-export: export válido guarda la variante, firma 24 h y audita sin la URL', async () => {
  const x = deps();
  const res = await createExportHandler(x.d)(post(exportFields({ face: '1' })));
  assert.equal(res.status, 200);
  const path = `${ws}/instagram/${parentId}/4x5-ffffffff.jpg`;
  assert.deepEqual(await res.json(), { asset_id: newId, url: SIGNED, expires_at: '2026-11-30T10:00:00.000Z' });
  assert.deepEqual(x.calls.filter((c) => !c.startsWith('get') && c !== 'verify'), ['find', `upload:${path}:${jpeg(1080, 1350).length}`, 'register', `sign:${path}:86400`, 'audit']);
  assert.deepEqual(x.registered, [{
    id: newId, workspace_id: ws, kind: 'OTHER', parent_asset_id: parentId, object_path: path, mime_type: 'image/jpeg', byte_size: jpeg(1080, 1350).length, sha256: sha,
    metadata: { purpose: 'instagram', format: '4:5', crop: { x: 0, y: 120, w: 1080, h: 1350 }, face_detected: true, content_level: 'PUBLIC', character_id: 'raxi-vox' },
  }]);
  assert.deepEqual(x.audits, [{ workspaceId: ws, userId: owner, assetId: newId, details: { ttl_seconds: 86400, format: '4:5', parent_asset_id: parentId, reused: false } }]);
  assert.ok(!JSON.stringify(x.audits).includes('secret-token') && !JSON.stringify(x.audits).includes('http'), 'la auditoría no guarda la URL');
  const noFace = deps();
  await createExportHandler(noFace.d)(post(exportFields({ face: '0', format: '9:16', ttl: '604800' }), jpeg(1080, 1920)));
  const row = noFace.registered[0] as { object_path: string; metadata: { face_detected: boolean; format: string } };
  assert.equal(row.metadata.face_detected, false);
  assert.equal(row.object_path, `${ws}/instagram/${parentId}/9x16-ffffffff.jpg`);
  assert.ok(noFace.calls.includes(`sign:${row.object_path}:604800`));
});

test('instagram-export: el mismo sha256 reutiliza la variante sin subir ni registrar', async () => {
  const existingPath = `${ws}/instagram/${parentId}/4x5-ffffffff.jpg`;
  const x = deps({ async findVariant(w, p, s) { x.calls.push(`find:${w}:${p}:${s}`); return { id: variantId, objectPath: existingPath }; } });
  const res = await createExportHandler(x.d)(post(exportFields()));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).asset_id, variantId);
  assert.ok(x.calls.includes(`find:${ws}:${parentId}:${sha}`));
  assert.ok(!x.calls.some((c) => c.startsWith('upload') || c === 'register'));
  assert.ok(x.calls.includes(`sign:${existingPath}:86400`));
  assert.deepEqual(x.audits, [{ workspaceId: ws, userId: owner, assetId: variantId, details: { ttl_seconds: 86400, format: '4:5', parent_asset_id: parentId, reused: true } }]);
});

test('instagram-export: si register falla se borra el objeto y responde 500 sin detalles', async () => {
  const x = deps({ async register() { throw new Error('db down: duplicate key raxi_assets'); } });
  const res = await createExportHandler(x.d)(post(exportFields()));
  assert.equal(res.status, 500);
  const text = await res.text();
  assert.ok(!text.includes('db down') && !text.includes('raxi_assets'));
  assert.equal(x.calls.at(-1), `remove:${ws}/instagram/${parentId}/4x5-ffffffff.jpg`);
  assert.ok(!x.calls.some((c) => c.startsWith('sign') || c === 'audit'));
  const failedUpload = deps({ async upload() { throw new Error('exists'); } });
  assert.equal((await createExportHandler(failedUpload.d)(post(exportFields()))).status, 500);
  assert.ok(!failedUpload.calls.some((c) => c.startsWith('remove')), 'una subida fallida no borra nada ajeno');
  const failedSign = deps({ async sign() { throw new Error('sign'); } });
  assert.equal((await createExportHandler(failedSign.d)(post(exportFields()))).status, 500);
  assert.ok(!failedSign.calls.some((c) => c.startsWith('remove')), 'la variante registrada se conserva');
});

test('instagram-export link: válido → 200 con sign(path, ttl) y auditoría', async () => {
  const x = deps({}, [original(), variant()]);
  const res = await createExportHandler(x.d)(post(linkFields(), null));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { asset_id: variantId, url: SIGNED, expires_at: '2026-12-02T10:00:00.000Z' });
  assert.ok(x.calls.includes(`get:${variantId}`) && x.calls.includes(`get:${parentId}`), 'lee la variante y el original');
  assert.ok(x.calls.includes(`sign:${variant().objectPath}:259200`));
  assert.ok(!x.calls.some((c) => c.startsWith('upload') || c === 'register'));
  assert.deepEqual(x.audits, [{ workspaceId: ws, userId: owner, assetId: variantId, details: { ttl_seconds: 259200, format: '4:5', parent_asset_id: parentId, reused: true } }]);
  assert.ok(!JSON.stringify(x.audits).includes('secret-token') && !JSON.stringify(x.audits).includes('http'), 'la auditoría no guarda la URL');
});

test('instagram-export link: el nivel se lee del original, no de la copia de la variante', async () => {
  for (const level of ['NSFW', 'EXPLICIT', null]) {
    const x = deps({}, [original({ contentLevel: level }), variant({ contentLevel: 'PUBLIC' })]);
    const res = await createExportHandler(x.d)(post(linkFields(), null));
    assert.equal(res.status, 403, String(level));
    assert.deepEqual(await res.json(), { error: 'Solo las fotos públicas se pueden exportar para Instagram.' });
    assert.ok(!x.calls.some((c) => c.startsWith('sign') || c === 'audit'));
  }
});

test('instagram-export link: no variante → 400, inexistente → 404, ttl inválido → 400', async () => {
  const notVariant = deps({}, [original({ id: variantId })]);
  assert.equal((await createExportHandler(notVariant.d)(post(linkFields(), null))).status, 400);
  const otherPurpose = deps({}, [original(), variant({ purpose: 'thumbnail' })]);
  assert.equal((await createExportHandler(otherPurpose.d)(post(linkFields(), null))).status, 400);
  const orphan = deps({}, [original(), variant({ parentId: null })]);
  assert.equal((await createExportHandler(orphan.d)(post(linkFields(), null))).status, 400);
  const missing = deps({}, [original()]);
  assert.equal((await createExportHandler(missing.d)(post(linkFields(), null))).status, 404);
  const missingParent = deps({}, [variant()]);
  assert.equal((await createExportHandler(missingParent.d)(post(linkFields(), null))).status, 404);
  const badTtl = deps({}, [original(), variant()]);
  assert.equal((await createExportHandler(badTtl.d)(post(linkFields({ ttl: '3600' }), null))).status, 400);
  assert.equal((await createExportHandler(badTtl.d)(post(linkFields({ asset_id: 'nope' }), null))).status, 400);
  assert.ok(!badTtl.calls.some((c) => c.startsWith('sign')));
});
