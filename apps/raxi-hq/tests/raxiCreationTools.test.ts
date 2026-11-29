import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTools, CAP_MILLS as MCP_CAP, MAX_IMAGE_BYTES, NOT_FOUND, type McpDeps, type TakeRow, type ToolResult } from '../../../supabase/functions/raxi-creation/tools';
import { CAP_MILLS as SHEET_CAP } from '../../../supabase/functions/sheet-creator/sheetPlan';

const UUID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const take = (n: number, level: string, over: Partial<TakeRow> = {}): TakeRow => ({
  id: UUID(n), characterId: 'vesper-corvus', channel: level === 'PUBLIC' ? 'INSTAGRAM' : 'FANVUE', level, status: 'SUCCEEDED',
  costMills: 35, createdAt: '2026-11-20T10:00:00.000Z', objectPath: `ws/recreate/${n}.png`, ...over,
});
const TAKES = [take(1, 'PUBLIC'), take(2, 'NSFW'), take(3, 'EXPLICIT'), take(4, 'PUBLIC', { characterId: 'raxi-vox' })];

function setup(over: Partial<McpDeps> = {}) {
  const audits: { action: string; details: Record<string, unknown> }[] = [];
  const downloads: string[] = [];
  const takeCalls: { limit: number; characterId?: string }[] = [];
  const deps: McpDeps = {
    workspaceId: 'ws',
    async characters() { return [{ characterId: 'vesper-corvus', lockedVersion: 4 }, { characterId: 'raxi-vox', lockedVersion: null }]; },
    async identity(id) { return id === 'vesper-corvus' ? { characterId: id, version: 4, fixedPrompt: 'Mujer de cabello negro largo.' } : null; },
    async takes(opts) { takeCalls.push(opts); return TAKES.filter((t) => !opts.characterId || t.characterId === opts.characterId).slice(0, opts.limit); },
    async take(id) { return TAKES.find((t) => t.id === id) ?? null; },
    async download(path) { downloads.push(path); return { bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]), mimeType: 'image/png' }; },
    async monthSpendMills() { return 1234; },
    async audit(action, details) { audits.push({ action, details }); },
    ...over,
  };
  return { tools: createTools(deps), audits, downloads, takeCalls };
}
const text = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');

test('mcp personajes: lists workspace characters with their locked version or «sin identidad bloqueada»', async () => {
  const { tools } = setup();
  const r = await tools.personajes();
  assert.equal(r.isError, undefined);
  assert.match(text(r), /vesper-corvus.*v4/);
  assert.match(text(r), /raxi-vox.*sin identidad bloqueada/);
});

test('mcp identidad: returns the current fixed_prompt and version; unknown or foreign character is rejected', async () => {
  const { tools } = setup();
  const ok = await tools.identidad({ personaje: 'vesper-corvus' });
  assert.match(text(ok), /v4/);
  assert.match(text(ok), /Mujer de cabello negro largo\./);
  const bad = await tools.identidad({ personaje: 'otra' });
  assert.equal(bad.isError, true);
  assert.match(text(bad), /No encontré ese personaje/);
});

test('mcp fotos: only PUBLIC takes ever appear; limit 1-20 with default 10', async () => {
  const { tools, takeCalls } = setup();
  const r = await tools.fotos({});
  assert.equal(takeCalls[0].limit, 10);
  assert.match(text(r), new RegExp(UUID(1)));
  assert.match(text(r), new RegExp(UUID(4)));
  assert.doesNotMatch(text(r), new RegExp(`${UUID(2)}|${UUID(3)}|NSFW|EXPLICIT|FANVUE`));
  const filtered = await tools.fotos({ personaje: 'raxi-vox', limite: 20 });
  assert.deepEqual(takeCalls[1], { limit: 20, characterId: 'raxi-vox' });
  assert.doesNotMatch(text(filtered), new RegExp(UUID(1)));
  for (const limite of [0, 21, 2.5]) assert.equal((await tools.fotos({ limite })).isError, true);
});

test('mcp ver_foto: a PUBLIC take of the user returns an image block', async () => {
  const { tools } = setup();
  const r = await tools.ver_foto({ id: UUID(1) });
  const image = r.content.find((c) => c.type === 'image') as { data: string; mimeType: string } | undefined;
  assert.ok(image);
  assert.equal(image.mimeType, 'image/png');
  assert.equal(image.data, 'iVBORw==');
});

test('mcp ver_foto: NSFW, EXPLICIT, foreign, missing or malformed ids all get the same generic error and no download', async () => {
  const { tools, downloads } = setup();
  for (const id of [UUID(2), UUID(3), UUID(99), 'no-es-un-id', UUID(5)]) {
    const r = await tools.ver_foto({ id });
    assert.equal(r.isError, true);
    assert.equal(text(r), NOT_FOUND);
  }
  assert.deepEqual(downloads, []);
});

test('mcp ver_foto: only downloads the path stored on the take row, never a client path', async () => {
  const { tools, downloads } = setup();
  await tools.ver_foto({ id: UUID(1), path: 'otro/workspace/secreto.png' } as never);
  assert.deepEqual(downloads, ['ws/recreate/1.png']);
  const noPath = setup({ async take() { return take(6, 'PUBLIC', { objectPath: null }); } });
  assert.equal(text(await noPath.tools.ver_foto({ id: UUID(6) })), NOT_FOUND);
  assert.deepEqual(noPath.downloads, []);
});

test('mcp presupuesto: month spend against the $10 cap, in dollars with 3 decimals', async () => {
  const { tools } = setup();
  assert.equal(MCP_CAP, SHEET_CAP);
  const r = await tools.presupuesto();
  assert.match(text(r), /\$1\.234/);
  assert.match(text(r), /\$10\.000/);
});

test('mcp audit: every call logs MCP_<TOOL> with summarised args, without images or secrets', async () => {
  const { tools, audits } = setup();
  await tools.personajes();
  await tools.identidad({ personaje: 'vesper-corvus' });
  await tools.fotos({ limite: 5 });
  await tools.ver_foto({ id: UUID(1) });
  await tools.ver_foto({ id: UUID(2) });
  await tools.presupuesto();
  assert.deepEqual(audits.map((a) => a.action), ['MCP_PERSONAJES', 'MCP_IDENTIDAD', 'MCP_FOTOS', 'MCP_VER_FOTO', 'MCP_VER_FOTO', 'MCP_PRESUPUESTO']);
  assert.deepEqual(audits[1].details, { personaje: 'vesper-corvus', resultado: 'ok' });
  assert.deepEqual(audits[2].details, { limite: 5, personaje: null, resultado: 'ok', devueltas: 2 });
  assert.deepEqual(audits[3].details, { id: UUID(1), resultado: 'ok' });
  assert.deepEqual(audits[4].details, { id: UUID(2), resultado: 'no_encontrada' });
  assert.doesNotMatch(JSON.stringify(audits), /iVBOR|http|token|ws\/recreate/i);
});

test('mcp audit failure: the tool fails closed with a generic error', async () => {
  const { tools } = setup({ async audit() { throw new Error('db down'); } });
  const r = await tools.ver_foto({ id: UUID(1) });
  assert.equal(r.isError, true);
  assert.equal(r.content.some((c) => c.type === 'image'), false);
  assert.doesNotMatch(text(r), /db down/);
});

test('mcp outputs never contain keys, tokens or signed Storage URLs', async () => {
  const { tools } = setup({ async identity(id) { return { characterId: id, version: 4, fixedPrompt: 'ok' }; } });
  const all = [await tools.personajes(), await tools.identidad({ personaje: 'vesper-corvus' }), await tools.fotos({}), await tools.ver_foto({ id: UUID(1) }), await tools.presupuesto()];
  for (const r of all) assert.doesNotMatch(text(r), /https?:\/\/|token=|eyJ|service_role|ws\/recreate/i);
});

test('mcp ver_foto: a take whose stored path is outside the caller workspace is not found and never downloaded', async () => {
  const foreign = setup({ async take() { return take(7, 'PUBLIC', { objectPath: 'otro-ws/recreate/7.png' }); } });
  assert.equal(text(await foreign.tools.ver_foto({ id: UUID(7) })), NOT_FOUND);
  assert.deepEqual(foreign.downloads, []);
  for (const objectPath of ['ws/../otro-ws/x.png', 'ws/./x.png', 'ws//x.png', 'ws/a\\..\\b.png']) {
    const tricky = setup({ async take() { return take(8, 'PUBLIC', { objectPath }); } });
    assert.equal(text(await tricky.tools.ver_foto({ id: UUID(8) })), NOT_FOUND);
    assert.deepEqual(tricky.downloads, []);
  }
});

test('mcp ver_foto: rejects non-image mime types and images over the size cap', async () => {
  const pdf = setup({ async download() { return { bytes: new Uint8Array([1]), mimeType: 'application/pdf' }; } });
  assert.equal((await pdf.tools.ver_foto({ id: UUID(1) })).isError, true);
  const big = setup({ async download() { return { bytes: new Uint8Array(MAX_IMAGE_BYTES + 1), mimeType: 'image/png' }; } });
  const r = await big.tools.ver_foto({ id: UUID(1) });
  assert.equal(r.isError, true);
  assert.match(text(r), /demasiado grande/);
});

test('mcp ver_foto: base64 of a large image matches Buffer', async () => {
  const bytes = new Uint8Array(1_500_000).map((_, i) => (i * 31) % 256);
  const { tools } = setup({ async download() { return { bytes, mimeType: 'image/jpeg' }; } });
  const image = (await tools.ver_foto({ id: UUID(1) })).content.find((c) => c.type === 'image') as { data: string };
  assert.equal(image.data, Buffer.from(bytes).toString('base64'));
});

test('mcp audit: failing calls are audited as error, and client values are bounded and never raw secrets', async () => {
  const { tools, audits } = setup({ async take() { throw new Error('db down'); } });
  const r = await tools.ver_foto({ id: UUID(1) });
  assert.equal(r.isError, true);
  assert.doesNotMatch(text(r), /db down/);
  assert.deepEqual(audits.at(-1), { action: 'MCP_VER_FOTO', details: { id: UUID(1), resultado: 'error' } });
  await tools.ver_foto({ id: 'eyJhbGciOiJIUzI1NiJ9.' + 'x'.repeat(5000) });
  assert.deepEqual(audits.at(-1)!.details, { id: null, resultado: 'no_encontrada' });
  await tools.identidad({ personaje: 'p'.repeat(500) });
  assert.equal((audits.at(-1)!.details.personaje as string).length, 64);
  await tools.fotos({ limite: { x: 1 } as never });
  assert.deepEqual(audits.at(-1)!.details, { limite: null, personaje: null, resultado: 'invalido' });
  assert.equal((await tools.identidad({ personaje: 42 as never })).isError, true);
});

test('mcp identidad: a character with no locked version does not hand out its draft prompt', async () => {
  const { tools } = setup({ async identity(id) { return { characterId: id, version: null, fixedPrompt: 'borrador' }; } });
  const r = await tools.identidad({ personaje: 'raxi-vox' });
  assert.equal(r.isError, true);
  assert.doesNotMatch(text(r), /borrador/);
  assert.match(text(r), /sin identidad bloqueada/);
});

test('mcp outputs redact URLs and JWT-like tokens that could hide inside stored text', async () => {
  const { tools } = setup({ async identity(id) { return { characterId: id, version: 4, fixedPrompt: 'Ver https://x.supabase.co/storage/v1/object/sign/a?token=eyJabc.def.ghi y fin.' }; } });
  const t = text(await tools.identidad({ personaje: 'vesper-corvus' }));
  assert.doesNotMatch(t, /https?:\/\/|eyJ/);
  assert.match(t, /\[enlace omitido\]/);
  assert.match(t, /y fin\./);
});
