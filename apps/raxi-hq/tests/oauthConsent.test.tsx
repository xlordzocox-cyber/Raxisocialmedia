import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AuthStore } from '../src/auth/authStore';
import { AuthProvider } from '../src/auth/AuthProvider';
import { AuthRoutes, ProtectedRoute, safeReturnPath } from '../src/auth/AuthRoutes';
import { OAuthConsentPage, safeRedirect, type ConsentApi } from '../src/auth/OAuthConsentPage';

Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true });
const ID = 'auth-123';
const DETAILS = { authorization_id: ID, redirect_uri: 'https://claude.ai/api/mcp/auth_callback', scope: 'openid email',
  client: { id: 'c1', name: 'Claude', uri: 'https://claude.ai', logo_uri: '' }, user: { id: 'u1', email: 'luis@example.test' } };

function api(over: Partial<{ details: unknown; detailsError: unknown; decision: unknown; decisionError: unknown }> = {}) {
  const calls: string[] = [];
  const consent: ConsentApi = {
    async getAuthorizationDetails(id) { calls.push(`details:${id}`); return { data: (over.details ?? DETAILS) as never, error: (over.detailsError ?? null) as never }; },
    async approveAuthorization(id, o) { calls.push(`approve:${id}:${o?.skipBrowserRedirect}`); return { data: (over.decision ?? { redirect_url: 'https://claude.ai/api/mcp/auth_callback?code=abc&state=s' }) as never, error: (over.decisionError ?? null) as never }; },
    async denyAuthorization(id, o) { calls.push(`deny:${id}:${o?.skipBrowserRedirect}`); return { data: { redirect_url: 'https://claude.ai/api/mcp/auth_callback?error=access_denied' } as never, error: null as never }; },
  };
  return { consent, calls };
}
async function mount(search: string, consent: ConsentApi) {
  const went: string[] = [];
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<MemoryRouter initialEntries={[`/oauth/consent${search}`]}><Routes><Route path="/oauth/consent" element={<OAuthConsentPage api={consent} go={(u) => went.push(u)} />} /></Routes></MemoryRouter>); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  const text = () => JSON.stringify(view.toJSON());
  const button = (label: string) => view.root.findAllByType('button').find((b) => b.children.join('') === label);
  return { view, text, button, went };
}

test('oauth consent: without a session the route sends you to login, keeping the full URL to come back to', async () => {
  const target = `/oauth/consent?authorization_id=${ID}`;
  // The real app routes: the consent page is gated and the login page is what renders.
  let app!: ReactTestRenderer;
  await act(async () => { app = create(<AuthProvider store={new AuthStore(null)}><MemoryRouter initialEntries={[target]}><AuthRoutes /></MemoryRouter></AuthProvider>); });
  assert.doesNotMatch(JSON.stringify(app.toJSON()), /Claude podrá ver/);
  assert.match(JSON.stringify(app.toJSON()), /RAXI HQ/);
  await act(async () => app.unmount());
  // The gate itself: it lands on /login with state.from = path + query, and Login returns there.
  let seen: { pathname: string; from: unknown } | null = null;
  function Probe() { const l = useLocation(); seen = { pathname: l.pathname, from: (l.state as { from?: unknown } | null)?.from }; return null; }
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<AuthProvider store={new AuthStore(null)}><MemoryRouter initialEntries={[target]}><Routes>
    <Route element={<ProtectedRoute />}><Route path="/oauth/consent" element={<OAuthConsentPage api={api().consent} go={() => {}} />} /></Route>
    <Route path="/login" element={<Probe />} />
  </Routes></MemoryRouter></AuthProvider>); });
  assert.deepEqual(seen, { pathname: '/login', from: target });
  assert.equal(safeReturnPath(seen!.from), target, 'Login sends you back to the same authorization_id');
  await act(async () => view.unmount());
});

test('oauth consent: with details it shows the client, the account, where it returns and a clear warning, then approves', async () => {
  const { consent, calls } = api();
  const m = await mount(`?authorization_id=${ID}`, consent);
  assert.deepEqual(calls, [`details:${ID}`]);
  assert.match(m.text(), /Claude/);
  assert.match(m.text(), /luis@example\.test/);
  assert.match(m.text(), /claude\.ai/);
  assert.match(m.text(), /Claude podrá ver tus personajes y fotos públicas/);
  assert.match(m.text(), /openid/);
  await act(async () => { await m.button('Aprobar')!.props.onClick(); });
  assert.deepEqual(calls, [`details:${ID}`, `approve:${ID}:true`]);
  assert.deepEqual(m.went, ['https://claude.ai/api/mcp/auth_callback?code=abc&state=s']);
});

test('oauth consent: deny calls denyAuthorization and returns to the client with the error', async () => {
  const { consent, calls } = api();
  const m = await mount(`?authorization_id=${ID}`, consent);
  await act(async () => { await m.button('Rechazar')!.props.onClick(); });
  assert.deepEqual(calls.slice(1), [`deny:${ID}:true`]);
  assert.deepEqual(m.went, ['https://claude.ai/api/mcp/auth_callback?error=access_denied']);
});

test('oauth consent: an already-consented request redirects without asking', async () => {
  const { consent } = api({ details: { redirect_url: 'https://claude.ai/api/mcp/auth_callback?code=xyz' } });
  const m = await mount(`?authorization_id=${ID}`, consent);
  assert.deepEqual(m.went, ['https://claude.ai/api/mcp/auth_callback?code=xyz']);
  assert.equal(m.button('Aprobar'), undefined);
});

test('oauth consent: errors and a missing id show an alert and no buttons', async () => {
  const missing = await mount('', api().consent);
  assert.match(missing.text(), /Falta el identificador de la autorización/);
  assert.equal(missing.button('Aprobar'), undefined);
  const failed = await mount(`?authorization_id=${ID}`, api({ detailsError: { message: 'internal detail' } }).consent);
  assert.match(failed.text(), /No se pudo cargar la solicitud/);
  assert.doesNotMatch(failed.text(), /internal detail/);
  assert.equal(failed.button('Aprobar'), undefined);
});

test('oauth consent: a failed decision shows an alert, keeps you on the page and re-enables the buttons', async () => {
  const m = await mount(`?authorization_id=${ID}`, api({ decisionError: { message: 'x' } }).consent);
  await act(async () => { await m.button('Aprobar')!.props.onClick(); });
  assert.match(m.text(), /No se pudo registrar tu decisión/);
  assert.deepEqual(m.went, []);
  assert.equal(m.button('Aprobar')!.props.disabled, false);
});

test('oauth consent: only http(s) redirects are followed', async () => {
  assert.equal(safeRedirect('https://claude.ai/cb?code=1'), 'https://claude.ai/cb?code=1');
  assert.equal(safeRedirect('http://localhost:5173/cb'), 'http://localhost:5173/cb');
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', '//evil.test', '', 42]) assert.equal(safeRedirect(bad), null, String(bad));
  const m = await mount(`?authorization_id=${ID}`, api({ details: { redirect_url: 'javascript:alert(1)' } }).consent);
  assert.deepEqual(m.went, []);
  assert.match(m.text(), /No se pudo cargar la solicitud/);
});


test('oauth consent: two clicks in the same tick send a single decision', async () => {
  const { consent, calls } = api();
  const m = await mount(`?authorization_id=${ID}`, consent);
  const approve = m.button('Aprobar')!.props.onClick;
  await act(async () => { await Promise.all([approve(), approve(), m.button('Rechazar')!.props.onClick()]); });
  assert.deepEqual(calls.slice(1), [`approve:${ID}:true`]);
  assert.equal(m.went.length, 1);
});
