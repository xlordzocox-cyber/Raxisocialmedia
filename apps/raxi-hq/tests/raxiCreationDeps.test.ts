import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import * as imagescript from 'imagescript';
import { makeMcpDeps, TAKE_SELECT, type QueryClient } from '../../../supabase/functions/raxi-creation/deps';
import { createReducer, MAX_SIDE, PASS_THROUGH_BYTES } from '../../../supabase/functions/raxi-creation/image';

const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ws = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const other = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const otherWs = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

// ---------------- Fake supabase-js client: records every builder call and answers from a script ----------------
type Call = { table: string; ops: [string, ...unknown[]][] };
function fakeClient(answers: Record<string, unknown>, storage?: { blob: Blob | null; error?: unknown }) {
  const calls: Call[] = [];
  const storageCalls: { bucket: string; path: string }[] = [];
  const rpcCalls: { fn: string; args: unknown }[] = [];
  const inserts: { table: string; row: unknown }[] = [];
  const client = {
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      const result = () => Promise.resolve({ data: answers[table] ?? null, error: answers[`${table}:error`] ?? null });
      const builder: Record<string, unknown> = {};
      for (const op of ['select', 'eq', 'not', 'order', 'limit', 'in', 'is']) builder[op] = (...args: unknown[]) => { call.ops.push([op, ...args]); return builder; };
      builder.maybeSingle = () => { call.ops.push(['maybeSingle']); const d = answers[table]; return Promise.resolve({ data: Array.isArray(d) ? d[0] ?? null : d ?? null, error: answers[`${table}:error`] ?? null }); };
      builder.insert = (row: unknown) => { inserts.push({ table, row }); return Promise.resolve({ error: answers[`${table}:insertError`] ?? null }); };
      builder.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => result().then(ok, ko);
      return builder;
    },
    rpc(fn: string, args: unknown) { rpcCalls.push({ fn, args }); return Promise.resolve({ data: answers[`rpc:${fn}`] ?? null, error: answers[`rpc:${fn}:error`] ?? null }); },
    storage: { from(bucket: string) { return { download(path: string) { storageCalls.push({ bucket, path }); return Promise.resolve({ data: storage?.blob ?? null, error: storage?.error ?? null }); } }; } },
  };
  return { client: client as unknown as QueryClient, calls, storageCalls, rpcCalls, inserts };
}
const identityReduce = async (bytes: Uint8Array, mimeType: string) => ({ bytes, mimeType });
const takeRow = (over: Record<string, unknown> = {}) => ({ id: '10000000-0000-4000-8000-000000000001', status: 'SUCCEEDED', cost_mills: 36, created_at: '2026-11-20T10:00:00Z', object_path: `${ws}/recreate/1.png`,
  raxi_recreations: { character_id: 'vesper-corvus', channel: 'INSTAGRAM', level: 'PUBLIC' }, ...over });

test('mcp deps: takes are read with the user client, recreation takes only, PUBLIC only, newest first, limited', async () => {
  const user = fakeClient({ raxi_sheet_takes: [takeRow()] });
  const server = fakeClient({});
  const deps = makeMcpDeps({ user: user.client, server: server.client, userId: owner, workspaceId: ws, reduce: identityReduce });
  const rows = await deps.takes({ limit: 5, characterId: 'vesper-corvus' });
  assert.deepEqual(rows, [{ id: '10000000-0000-4000-8000-000000000001', characterId: 'vesper-corvus', channel: 'INSTAGRAM', level: 'PUBLIC', status: 'SUCCEEDED', costMills: 36, createdAt: '2026-11-20T10:00:00Z', objectPath: `${ws}/recreate/1.png` }]);
  assert.equal(server.calls.length, 0, 'reads never use the service client');
  const ops = user.calls[0].ops;
  assert.deepEqual(ops[0], ['select', TAKE_SELECT]);
  assert.match(TAKE_SELECT, /raxi_recreations!inner\(character_id,channel,level\)/);
  for (const op of [['eq', 'workspace_id', ws], ['eq', 'raxi_recreations.level', 'PUBLIC'], ['eq', 'raxi_recreations.character_id', 'vesper-corvus'], ['not', 'recreation_id', 'is', null], ['order', 'created_at', { ascending: false }], ['limit', 5]])
    assert.ok(ops.some((o) => JSON.stringify(o) === JSON.stringify(op)), `missing ${JSON.stringify(op)}`);
});

test('mcp deps: take by id keeps the real level so the tools can refuse it, and a DB error throws', async () => {
  const user = fakeClient({ raxi_sheet_takes: [takeRow({ raxi_recreations: { character_id: 'vesper-corvus', channel: 'FANVUE_FEED', level: 'NSFW' } })] });
  const deps = makeMcpDeps({ user: user.client, server: fakeClient({}).client, userId: owner, workspaceId: ws, reduce: identityReduce });
  assert.equal((await deps.take('10000000-0000-4000-8000-000000000001'))?.level, 'NSFW');
  assert.ok(user.calls[0].ops.some((o) => JSON.stringify(o) === JSON.stringify(['eq', 'workspace_id', ws])));
  const broken = makeMcpDeps({ user: fakeClient({ 'raxi_sheet_takes:error': { message: 'x' } }).client, server: fakeClient({}).client, userId: owner, workspaceId: ws, reduce: identityReduce });
  await assert.rejects(broken.take('10000000-0000-4000-8000-000000000001'));
});

test('mcp deps: characters and identity come from the user client with the latest LOCKED version', async () => {
  const user = fakeClient({
    raxi_character_profiles: [{ character_id: 'vesper-corvus', fixed_prompt: 'Mujer de cabello negro.' }, { character_id: 'raxi-vox', fixed_prompt: 'x' }],
    raxi_identity_versions: [{ character_id: 'vesper-corvus', version: 4 }, { character_id: 'vesper-corvus', version: 2 }],
  });
  const deps = makeMcpDeps({ user: user.client, server: fakeClient({}).client, userId: owner, workspaceId: ws, reduce: identityReduce });
  assert.deepEqual(await deps.characters(), [{ characterId: 'raxi-vox', lockedVersion: null }, { characterId: 'vesper-corvus', lockedVersion: 4 }]);
  assert.ok(user.calls.find((c) => c.table === 'raxi_identity_versions')!.ops.some((o) => JSON.stringify(o) === JSON.stringify(['eq', 'status', 'LOCKED'])));
  assert.deepEqual(await deps.identity('vesper-corvus'), { characterId: 'vesper-corvus', version: 4, fixedPrompt: 'Mujer de cabello negro.' });
  const none = makeMcpDeps({ user: fakeClient({ raxi_character_profiles: [] }).client, server: fakeClient({}).client, userId: owner, workspaceId: ws, reduce: identityReduce });
  assert.equal(await none.identity('otra'), null);
});

test('mcp deps: download uses the service client on the private bucket and reduces the image', async () => {
  const server = fakeClient({}, { blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }) });
  const seen: string[] = [];
  const deps = makeMcpDeps({ user: fakeClient({}).client, server: server.client, userId: owner, workspaceId: ws, reduce: async (b, m) => { seen.push(`${b.length}:${m}`); return { bytes: new Uint8Array([9]), mimeType: 'image/jpeg' }; } });
  const out = await deps.download(`${ws}/recreate/1.png`);
  assert.deepEqual(server.storageCalls, [{ bucket: 'raxi-hq-private', path: `${ws}/recreate/1.png` }]);
  assert.deepEqual(seen, ['3:image/png']);
  assert.deepEqual(out, { bytes: new Uint8Array([9]), mimeType: 'image/jpeg' });
  const failing = makeMcpDeps({ user: fakeClient({}).client, server: fakeClient({}, { blob: null, error: { message: 'gone' } }).client, userId: owner, workspaceId: ws, reduce: identityReduce });
  await assert.rejects(failing.download(`${ws}/recreate/1.png`));
});

test('mcp deps: month spend uses the verified user as actor; audit inserts AGENT rows with the user id', async () => {
  const server = fakeClient({ 'rpc:raxi_sheet_month_spend': 1234 });
  const deps = makeMcpDeps({ user: fakeClient({}).client, server: server.client, userId: owner, workspaceId: ws, reduce: identityReduce });
  assert.equal(await deps.monthSpendMills(), 1234);
  assert.deepEqual(server.rpcCalls, [{ fn: 'raxi_sheet_month_spend', args: { p_actor: owner } }]);
  await deps.audit('MCP_VER_FOTO', { id: '10000000-0000-4000-8000-000000000001', resultado: 'ok' });
  await deps.audit('MCP_PRESUPUESTO', { resultado: 'ok' });
  assert.deepEqual(server.inserts, [
    { table: 'raxi_audit_events', row: { workspace_id: ws, action: 'MCP_VER_FOTO', actor_kind: 'AGENT', actor_user_id: owner, resource_kind: 'MCP_TOOL', resource_id: '10000000-0000-4000-8000-000000000001', details: { id: '10000000-0000-4000-8000-000000000001', resultado: 'ok' } } },
    { table: 'raxi_audit_events', row: { workspace_id: ws, action: 'MCP_PRESUPUESTO', actor_kind: 'AGENT', actor_user_id: owner, resource_kind: 'MCP_TOOL', resource_id: null, details: { resultado: 'ok' } } },
  ]);
  const broken = makeMcpDeps({ user: fakeClient({}).client, server: fakeClient({ 'raxi_audit_events:insertError': { message: 'x' } }).client, userId: owner, workspaceId: ws, reduce: identityReduce });
  await assert.rejects(broken.audit('MCP_PRESUPUESTO', {}));
});

// ---------------- Image reduction (ImageScript 1.3.1, the same library the Edge Function imports) ----------------
const reduce = createReducer(imagescript);

test('mcp image: small images pass through untouched', async () => {
  const bytes = new Uint8Array(1000).fill(7);
  assert.deepEqual(await reduce(bytes, 'image/png'), { bytes, mimeType: 'image/png' });
});

test('mcp image: a large take becomes a JPEG of at most 1024 px on the long side, keeping the ratio', async () => {
  const img = new imagescript.Image(1152, 2048);
  let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) % 256; // noisy, so the PNG stays large
  for (let y = 1; y <= 2048; y += 1) for (let x = 1; x <= 1152; x += 1) img.setPixelAt(x, y, imagescript.Image.rgbaToColor(rnd(), rnd(), rnd(), 255));
  const png = await img.encode(1);
  assert.ok(png.length > PASS_THROUGH_BYTES, `fixture must be large (${png.length})`);
  const out = await reduce(png, 'image/png');
  assert.equal(out.mimeType, 'image/jpeg');
  assert.deepEqual([out.bytes[0], out.bytes[1]], [0xff, 0xd8]);
  const back = await imagescript.decode(out.bytes) as InstanceType<typeof imagescript.Image>;
  assert.equal(Math.max(back.width, back.height), MAX_SIDE);
  assert.equal(back.width, 576);
  assert.ok(out.bytes.length < png.length);
});

test('mcp image: undecodable or animated input throws', async () => {
  await assert.rejects(reduce(new Uint8Array(PASS_THROUGH_BYTES + 1).fill(1), 'image/png'));
});

// ---------------- RLS: the user client can never see another workspace's takes ----------------
test('mcp RLS: as the owner, the PUBLIC recreation-takes query returns only own takes; another owner sees none of them', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated, service_role; grant execute on function auth.uid() to authenticated;
    create table public.raxi_workspaces(id uuid primary key, owner_user_id uuid not null, slug text not null);
    grant select on public.raxi_workspaces to authenticated;
    create table public.raxi_assets(id uuid primary key, workspace_id uuid, kind text, object_path text, metadata jsonb not null default '{}', created_at timestamptz not null default now(), updated_at timestamptz);
    create table public.raxi_identity_versions(workspace_id uuid, character_id text, version int, status text);
    create table public.raxi_portfolio_collections(id uuid primary key, workspace_id uuid, external_id text, character_id text, title text, channel text, status text, concept text, payload jsonb);
    create table public.raxi_portfolio_items(workspace_id uuid, collection_id uuid, position int, asset_id uuid, payload jsonb);
    insert into public.raxi_workspaces values ('${ws}', '${owner}', 'raxi-hq'), ('${otherWs}', '${other}', 'raxi-hq');`);
  for (const f of ['20261118000000_raxi_hq_sheet_creator.sql', '20261118030000_raxi_hq_continuity_series.sql', '20261118040000_raxi_hq_recreate.sql', '20261118050000_raxi_hq_recreate_fanvue.sql'])
    await db.exec(readFileSync(join(process.cwd(), `../../supabase/migrations/${f}`), 'utf8'));
  const model = (await db.query<{ model: string }>(`select model from public.raxi_provider_prices limit 1`)).rows[0].model;
  const rec = (id: string, w: string, by: string, channel: string, level: string) => `insert into public.raxi_recreations (id, workspace_id, character_id, channel, level, objective_path, identity_version, style, prompt, variants, model, resolution, ceiling_mills, attested_not_real, created_by, adult_text)
    values ('${id}', '${w}', 'vesper-corvus', '${channel}', '${level}', '${w}/recreate/drafts/x.jpg', 4, 'CINEMATIC', 'p', 1, '${model}', '1k', 100, true, '${by}', ${level === 'PUBLIC' ? 'null' : `'adulto'`});`;
  const tk = (id: string, w: string, recId: string) => `insert into public.raxi_sheet_takes (id, workspace_id, recreation_id, variant_no, take_no, prompt, input_count, cost_mills, status, object_path)
    values ('${id}', '${w}', '${recId}', 1, 1, 'p', 1, 36, 'SUCCEEDED', '${w}/recreate/${id}.png');`;
  await db.exec([
    rec('30000000-0000-4000-8000-000000000001', ws, owner, 'INSTAGRAM', 'PUBLIC'), tk('40000000-0000-4000-8000-000000000001', ws, '30000000-0000-4000-8000-000000000001'),
    rec('30000000-0000-4000-8000-000000000002', ws, owner, 'FANVUE_FEED', 'NSFW'), tk('40000000-0000-4000-8000-000000000002', ws, '30000000-0000-4000-8000-000000000002'),
    rec('30000000-0000-4000-8000-000000000003', otherWs, other, 'INSTAGRAM', 'PUBLIC'), tk('40000000-0000-4000-8000-000000000003', otherWs, '30000000-0000-4000-8000-000000000003'),
  ].join('\n'));
  // The SQL PostgREST runs for TAKE_SELECT with an !inner embed and the level filter — deliberately WITHOUT the workspace filter, to prove RLS alone isolates.
  const visible = async (uid: string) => {
    await db.exec(`reset role; select set_config('test.uid', '${uid}', false); set role authenticated;`);
    const r = await db.query<{ id: string }>(`select t.id from public.raxi_sheet_takes t join public.raxi_recreations r on r.id = t.recreation_id where r.level = 'PUBLIC' order by t.id`);
    return r.rows.map((x) => x.id);
  };
  assert.deepEqual(await visible(owner), ['40000000-0000-4000-8000-000000000001']);
  assert.deepEqual(await visible(other), ['40000000-0000-4000-8000-000000000003']);
  await db.exec(`reset role; select set_config('test.uid', '${owner}', false); set role authenticated;`);
  const byId = await db.query(`select id from public.raxi_sheet_takes where id = '40000000-0000-4000-8000-000000000003'`);
  assert.equal(byId.rows.length, 0, 'a foreign take is invisible even by id');
});
