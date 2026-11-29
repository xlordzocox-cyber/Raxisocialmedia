import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { toolDefinitions, registerAll, lazyTools, SERVER_INSTRUCTIONS } from '../../../supabase/functions/raxi-creation/registry';
import type { ToolResult } from '../../../supabase/functions/raxi-creation/tools';

const UUID = '10000000-0000-4000-8000-000000000001';
type Schema = { safeParse(v: unknown): { success: boolean; data?: unknown } };

test('mcp registry: exactly the 5 read-only tools, with Spanish descriptions and readOnlyHint', () => {
  const defs = toolDefinitions(z);
  assert.deepEqual(defs.map((d) => d.name), ['personajes', 'identidad', 'fotos', 'ver_foto', 'presupuesto']);
  for (const d of defs) {
    assert.equal(d.config.annotations.readOnlyHint, true, d.name);
    assert.equal(d.config.annotations.destructiveHint, false, d.name);
    assert.ok(d.config.description.length > 20, d.name);
    assert.match(d.config.description, /^(Lista|Devuelve|Muestra) /, `${d.name} description starts with a Spanish verb`);
  }
  assert.equal(SERVER_INSTRUCTIONS, 'Raxi HQ (staging). Solo lectura y solo contenido público.');
});

test('mcp registry: input schemas validate what the tools accept', () => {
  const s = Object.fromEntries(toolDefinitions(z).map((d) => [d.name, d.config.inputSchema as Schema]));
  assert.equal(s.personajes.safeParse({}).success, true);
  assert.equal(s.identidad.safeParse({ personaje: 'vesper-corvus' }).success, true);
  assert.equal(s.identidad.safeParse({}).success, false);
  assert.equal(s.identidad.safeParse({ personaje: 'x'.repeat(65) }).success, false);
  assert.equal(s.fotos.safeParse({}).success, true);
  assert.equal(s.fotos.safeParse({ limite: 20, personaje: 'raxi-vox' }).success, true);
  for (const limite of [0, 21, 2.5, '5']) assert.equal(s.fotos.safeParse({ limite }).success, false, String(limite));
  assert.equal(s.ver_foto.safeParse({ id: UUID }).success, true);
  for (const id of ['no-es-un-id', 42, undefined]) assert.equal(s.ver_foto.safeParse({ id }).success, false, String(id));
  assert.equal(s.ver_foto.safeParse({ id: UUID, path: 'x' }).success, true, 'extra keys are ignored, never used');
  assert.deepEqual(s.ver_foto.safeParse({ id: UUID, path: 'x' }).data, { id: UUID }, 'a client path is stripped');
  assert.equal(s.presupuesto.safeParse({}).success, true);
});

test('mcp registry: registerAll wires each tool to the matching tools.ts function with only its parsed args', async () => {
  const calls: [string, unknown][] = [];
  const result: ToolResult = { content: [{ type: 'text', text: 'ok' }] };
  const fake = (name: string) => async (args?: unknown) => { calls.push([name, args]); return result; };
  const tools = { personajes: fake('personajes'), identidad: fake('identidad'), fotos: fake('fotos'), ver_foto: fake('ver_foto'), presupuesto: fake('presupuesto') };
  const registered: { name: string; config: unknown; cb: (args: unknown, extra: unknown) => Promise<unknown> }[] = [];
  registerAll({ registerTool(name, config, cb) { registered.push({ name, config, cb }); } }, toolDefinitions(z), tools);
  assert.equal(registered.length, 5);
  const by = Object.fromEntries(registered.map((r) => [r.name, r]));
  assert.equal(await by.personajes.cb({}, {}), result);
  await by.identidad.cb({ personaje: 'vesper-corvus' }, {});
  await by.fotos.cb({ limite: 5 }, {});
  await by.ver_foto.cb({ id: UUID }, {});
  await by.presupuesto.cb({}, {});
  assert.deepEqual(calls, [['personajes', undefined], ['identidad', { personaje: 'vesper-corvus' }], ['fotos', { personaje: undefined, limite: 5 }], ['ver_foto', { id: UUID }], ['presupuesto', undefined]]);
});

test('mcp index: wiring keeps the security decisions (source check)', () => {
  const src = readFileSync(join(process.cwd(), '../../supabase/functions/raxi-creation/index.ts'), 'utf8');
  assert.match(src, /pipeline\(\[withOAuthProtectedResource\(\), withSupabase\(\{ auth: 'user' \}\)\]/);
  assert.match(src, /npm:zod@4\.3\.6/);
  assert.doesNotMatch(src, /^import[^\n]*imagescript/m, 'ImageScript is never imported at boot (the npm build needs native binaries Edge lacks)');
  assert.match(src, /import\('https:\/\/deno\.land\/x\/imagescript@1\.3\.0\/mod\.ts'\)/, 'the Deno (WASM) build, loaded lazily');
  assert.match(src, /registerAll\(/);
  assert.match(src, /SERVER_INSTRUCTIONS/);
  assert.match(src, /\.eq\('owner_user_id', /, 'workspace is resolved for the verified user');
  assert.match(src, /lazyTools\(/, 'user and workspace are resolved only when a tool runs');
  assert.doesNotMatch(src, /Response\.json/, 'no bare HTTP errors before the MCP handler');
  assert.doesNotMatch(src, /whoami/, 'the proof-of-life tool is gone');
  assert.doesNotMatch(src, /console\.(log|error)\([^)]*(token|key|KEY)/, 'no secrets are logged');
  const config = readFileSync(join(process.cwd(), '../../supabase/config.toml'), 'utf8');
  assert.match(config, /\[functions\.raxi-creation\]\s*\n(#[^\n]*\n)*verify_jwt = false/);
});

test('mcp lazyTools: resolves once, only when a tool runs; refusal or failure becomes a tool error', async () => {
  let resolves = 0;
  const ok: ToolResult = { content: [{ type: 'text', text: 'ok' }] };
  const real = { personajes: async () => ok, identidad: async () => ok, fotos: async () => ok, ver_foto: async () => ok, presupuesto: async () => ok };
  const lazy = lazyTools(async () => { resolves += 1; return real; });
  assert.equal(resolves, 0, 'nothing is resolved before a tool call (initialize, tools/list)');
  assert.equal(await lazy.personajes(), ok);
  assert.equal(await lazy.fotos({}), ok);
  assert.equal(resolves, 1, 'resolved once per request');
  const refused = lazyTools(async () => 'No tienes acceso a Raxi HQ.');
  assert.deepEqual(await refused.presupuesto(), { content: [{ type: 'text', text: 'No tienes acceso a Raxi HQ.' }], isError: true });
  const broken = lazyTools(async () => { throw new Error('secret db detail'); });
  const r = await broken.ver_foto({ id: UUID });
  assert.equal(r.isError, true);
  assert.doesNotMatch(JSON.stringify(r), /secret db detail/);
});
