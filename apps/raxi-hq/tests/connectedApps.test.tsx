import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ConnectedApps, type GrantsApi } from '../src/connections/ConnectedApps';

Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true });
const CLAUDE = { client: { id: 'c-claude', name: 'Claude', uri: 'https://claude.ai', logo_uri: '' }, scopes: ['openid', 'email', 'offline_access'], granted_at: '2026-11-30T00:09:23Z' };

function fakeApi(over: Partial<{ grants: unknown[]; listError: unknown; revokeError: unknown; throwList: boolean }> = {}) {
  const calls: string[] = [];
  let grants = over.grants ?? [CLAUDE];
  const api: GrantsApi = {
    async listGrants() { calls.push('list'); if (over.throwList) throw new Error('net'); return { data: (over.listError ? null : grants) as never, error: (over.listError ?? null) as never }; },
    async revokeGrant({ clientId }) { calls.push(`revoke:${clientId}`); if (!over.revokeError) grants = grants.filter((g) => (g as typeof CLAUDE).client.id !== clientId); return { data: (over.revokeError ? null : {}) as never, error: (over.revokeError ?? null) as never }; },
  };
  return { api, calls };
}
async function mount(api: GrantsApi) {
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<ConnectedApps api={api} />); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  const text = () => JSON.stringify(view.toJSON());
  const button = (label: string) => view.root.findAllByType('button').find((b) => b.children.join('') === label);
  return { view, text, button };
}

test('connected apps: lists each app with its permissions and date', async () => {
  const { api } = fakeApi();
  const m = await mount(api);
  assert.match(m.text(), /Aplicaciones conectadas/);
  assert.match(m.text(), /Claude/);
  assert.match(m.text(), /offline_access/);
  assert.ok(m.button('Revocar'));
});

test('connected apps: revoking asks for confirmation first, then revokes by client id and reloads', async () => {
  const { api, calls } = fakeApi();
  const m = await mount(api);
  await act(async () => { m.button('Revocar')!.props.onClick(); });
  assert.deepEqual(calls, ['list'], 'nothing is revoked on the first click');
  assert.match(m.text(), /Claude dejará de poder leer Raxi HQ/);
  await act(async () => { m.button('Cancelar')!.props.onClick(); });
  assert.ok(m.button('Revocar'), 'cancel goes back');
  await act(async () => { m.button('Revocar')!.props.onClick(); });
  await act(async () => { await m.button('Sí, revocar')!.props.onClick(); });
  assert.deepEqual(calls, ['list', 'revoke:c-claude', 'list']);
  assert.match(m.text(), /Acceso revocado/);
  assert.match(m.text(), /Ninguna aplicación tiene acceso/);
});

test('connected apps: a failed revoke shows an alert and keeps the app listed', async () => {
  const { api } = fakeApi({ revokeError: { message: 'internal' } });
  const m = await mount(api);
  await act(async () => { m.button('Revocar')!.props.onClick(); });
  await act(async () => { await m.button('Sí, revocar')!.props.onClick(); });
  assert.match(m.text(), /No se pudo revocar el acceso/);
  assert.doesNotMatch(m.text(), /internal/);
  assert.match(m.text(), /Claude/);
});

test('connected apps: empty list and load errors', async () => {
  assert.match((await mount(fakeApi({ grants: [] }).api)).text(), /Ninguna aplicación tiene acceso/);
  for (const over of [{ listError: { message: 'x' } }, { throwList: true }]) {
    const m = await mount(fakeApi(over).api);
    assert.match(m.text(), /No se pudieron leer las aplicaciones conectadas/);
    assert.equal(m.button('Revocar'), undefined);
  }
});

test('connected apps: Conexiones shows the section with the session client', () => {
  const src = readFileSync(join(process.cwd(), 'src/connections/ConexionesPage.tsx'), 'utf8');
  assert.match(src, /<ConnectedApps api=\{client\.auth\?\.oauth\}/);
});
