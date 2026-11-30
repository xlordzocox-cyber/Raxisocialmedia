import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer, type ReactTestInstance } from 'react-test-renderer';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import App from '../src/App';
import { AuthProvider } from '../src/auth/AuthProvider';
import { AuthStore } from '../src/auth/authStore';
import { ProtectedRoute } from '../src/auth/AuthRoutes';
import { AgencyHeader } from '../src/agency/AgencyHeader';
import { activityAction, activityTime, activityDetail, StudioActivity } from '../src/studio/StudioActivity';
import { COMPACT_OFFICE_KEY, readCompactOffice, writeCompactOffice } from '../src/studio/compactOffice';
import type { HQState } from '../src/domain/hq';
import type { HQEvent } from '../src/domain/events';

Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { value: true, configurable: true });
const stored = new Map<string, string>();
const localStorage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => { stored.set(k, v); }, removeItem: (k: string) => { stored.delete(k); } };
Object.assign(globalThis, { window: { setInterval: () => 0, clearInterval() {}, addEventListener() {}, removeEventListener() {}, sessionStorage: { getItem: () => null, setItem() {} }, localStorage } });

const flat = (node: ReactTestInstance): string => node.children.map((c) => typeof c === 'string' ? c : flat(c)).join('');

const TASK = '3f2b9c1e-8d4a-4b6f-9e21-7a5c0d1e2f3a';
const runtimeEvent: HQEvent = { id: 'RUNTIME-1', timestamp: '2026-11-30T06:24:11.512Z', type: 'TASK_STARTED', label: 'RUNTIME_ACKNOWLEDGED', actorId: 'agent-1', taskId: TASK, source: 'runtime', verified: true };
function liveState(events: HQEvent[]): HQState {
  return { agents: { 'agent-1': { id: 'agent-1', displayName: 'Producción Aria', role: 'PRODUCTION', status: 'RUNNING', zone: 'WAR_ROOM', capabilities: [], securityState: 'READ_ONLY' } } as unknown as HQState['agents'],
    tasks: {}, campaigns: {}, events, handoffs: [], memorySignals: [], readOnly: true, mockMode: false, mode: 'LIVE_READ_ONLY',
    sourceHealth: { source: 'runtime', mode: 'LIVE_READ_ONLY', connection: 'CONNECTED', eventsLoaded: events.length, agentsLoaded: 1, tasksLoaded: 0 } } as HQState;
}

test('actions are written in Spanish and runtime labels are translated; unknown codes stay as they are', () => {
  assert.equal(activityAction(runtimeEvent), 'empezó una tarea · recibida');
  assert.equal(activityAction({ ...runtimeEvent, type: 'TASK_COMPLETED', label: 'RUNTIME_RESULT_COMMITTED' }), 'terminó una tarea · resultado guardado');
  assert.equal(activityAction({ ...runtimeEvent, type: 'QA_REQUESTED', label: 'QA_REQUESTED' }), 'pidió QA', 'a label equal to the type is not repeated');
  assert.equal(activityAction({ ...runtimeEvent, type: 'HANDOFF_SENT', label: 'Guion aprobado' }), 'envió una entrega · Guion aprobado');
  assert.equal(activityAction({ ...runtimeEvent, label: 'RUNTIME_SOMETHING_NEW' }), 'empezó una tarea · RUNTIME_SOMETHING_NEW');
  assert.equal(activityAction({ ...runtimeEvent, type: 'FUTURE_TYPE' as HQEvent['type'], label: 'FUTURE_TYPE' }), 'FUTURE_TYPE');
});

test('time is the local hour; a bad date is shown as it came', () => {
  assert.match(activityTime(runtimeEvent.timestamp), /^\d{2}:\d{2}$/);
  assert.equal(activityTime('not-a-date'), 'not-a-date');
});

test('a row reads time · agent · action without the task id; the selected row opens Detalles técnicos with everything', () => {
  let selected: string | undefined;
  let view!: ReactTestRenderer;
  act(() => { view = create(<StudioActivity state={liveState([runtimeEvent])} selectedId={undefined} onSelect={(id) => { selected = id; }} />); });
  const row = view.root.findAllByType('button')[0];
  const rowText = flat(row);
  assert.match(rowText, /^\d{2}:\d{2} · Producción Aria · empezó una tarea · recibida$/);
  assert.doesNotMatch(rowText, new RegExp(TASK));
  assert.doesNotMatch(rowText, /TASK_STARTED|RUNTIME_ACKNOWLEDGED|2026-11-30T/);
  assert.equal(view.root.findAllByType('details').length, 0, 'no details until a row is chosen');
  act(() => row.props.onClick());
  assert.equal(selected, 'RUNTIME-1');
  act(() => view.update(<StudioActivity state={liveState([runtimeEvent])} selectedId="RUNTIME-1" onSelect={() => {}} />));
  const details = view.root.findByType('details');
  assert.equal(flat(details.findByType('summary')), 'Detalles técnicos');
  const detailText = flat(details);
  for (const part of [runtimeEvent.timestamp, 'TASK_STARTED', 'RUNTIME_ACKNOWLEDGED', TASK, 'runtime']) assert.ok(detailText.includes(part), `missing ${part}`);
  assert.deepEqual(activityDetail({ ...runtimeEvent, taskId: undefined }).find(([k]) => k === 'Tarea'), ['Tarea', 'Tarea no observada']);
});

test('DEMO keeps its simulation heading', () => {
  const state = { ...liveState([{ ...runtimeEvent, source: 'mock' }]), mode: 'MOCK', mockMode: true } as HQState;
  let view!: ReactTestRenderer;
  act(() => { view = create(<StudioActivity state={state} selectedId={undefined} onSelect={() => {}} />); });
  assert.match(flat(view.root.findByType('h2')), /^DEMO · simulación/);
});

test('compact office choice is remembered in this browser and fails closed to the normal office', () => {
  stored.clear();
  assert.equal(readCompactOffice(), false);
  writeCompactOffice(true);
  assert.equal(stored.get(COMPACT_OFFICE_KEY), '1');
  assert.equal(readCompactOffice(), true);
  writeCompactOffice(false);
  assert.equal(readCompactOffice(), false);
  const broken = { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); } };
  const w = (globalThis as unknown as { window: { localStorage: unknown } }).window;
  w.localStorage = broken;
  try { assert.equal(readCompactOffice(), false); assert.doesNotThrow(() => writeCompactOffice(true)); }
  finally { w.localStorage = localStorage; }
});

test('the Estudio uses the shared header, keeps REAL/DEMO in the office bar and toggles the compact office', async () => {
  stored.clear();
  const user = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' } as User;
  const auth = new AuthStore({ getUser: async () => ({ data: { user }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: async () => ({ error: null }) } as unknown as SupabaseClient['auth']);
  const repository = () => ({ findWorkspace: async () => null, createWorkspace: async () => { throw Error('forbidden'); }, listIdeas: async () => [], createIdea: async () => { throw Error('forbidden'); } });
  const oldFetch = globalThis.fetch; globalThis.fetch = async () => { throw Error('forbidden'); };
  let view!: ReactTestRenderer;
  try {
    await act(async () => { view = create(<AuthProvider store={auth}><MemoryRouter initialEntries={['/estudio']}><Routes><Route element={<ProtectedRoute />}><Route path="/estudio" element={<App showDemo ideaRepository={repository} />} /></Route></Routes></MemoryRouter></AuthProvider>); });
    assert.equal(view.root.findAllByType(AgencyHeader).length, 1, 'shared header');
    assert.equal(view.root.findAllByProps({ className: 'hq-command-header studio-header' }).length, 0, 'old header removed');
    assert.equal(view.root.findAllByProps({ 'aria-label': 'Secciones de la agencia' }).length, 1, 'one navigation only');
    const salir = view.root.findAllByType('button').filter((b) => flat(b) === 'Salir');
    assert.equal(salir.length, 1, 'Salir comes from the shared header');
    const caption = view.root.findByProps({ className: 'hq-office-caption' });
    assert.doesNotMatch(flat(caption), /CONNECTED|DISCONNECTED|DEGRADED/, 'no raw connection code in the caption');
    assert.match(flat(caption), /Conectada|Sin conexión|Degradada/);
    const controls = caption.findByProps({ 'aria-label': 'Controles de la oficina' });
    const labels = controls.findAllByType('button').map(flat);
    assert.deepEqual(labels, ['REAL', 'DEMO', 'Oficina compacta']);
    const office = () => view.root.findByProps({ 'aria-label': 'Oficina fija de Raxi HQ' });
    const host = office().findByProps({ className: 'canvas-host' });
    assert.doesNotMatch(office().props.className, /compact/);
    const compact = controls.findAllByType('button')[2];
    assert.equal(compact.props['aria-pressed'], false);
    await act(async () => compact.props.onClick());
    assert.match(office().props.className, /hq-fixed-office--compact/);
    assert.equal(stored.get(COMPACT_OFFICE_KEY), '1');
    assert.equal(office().findByProps({ className: 'canvas-host' }), host, 'the scene host is not recreated');
    const demo = controls.findAllByType('button')[1];
    await act(async () => { demo.props.onClick(); await Promise.resolve(); });
    assert.equal(controls.findAllByType('button')[1].props['aria-pressed'], true, 'DEMO still switches the campus');
  } finally {
    await act(async () => view?.unmount());
    globalThis.fetch = oldFetch;
  }
});

test('without DEMO enabled the office bar shows only the compact toggle', async () => {
  const user = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' } as User;
  const auth = new AuthStore({ getUser: async () => ({ data: { user }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: async () => ({ error: null }) } as unknown as SupabaseClient['auth']);
  const repository = () => ({ findWorkspace: async () => null, createWorkspace: async () => { throw Error('forbidden'); }, listIdeas: async () => [], createIdea: async () => { throw Error('forbidden'); } });
  const oldFetch = globalThis.fetch; globalThis.fetch = async () => { throw Error('forbidden'); };
  let view!: ReactTestRenderer;
  try {
    await act(async () => { view = create(<AuthProvider store={auth}><MemoryRouter initialEntries={['/estudio']}><Routes><Route element={<ProtectedRoute />}><Route path="/estudio" element={<App showDemo={false} ideaRepository={repository} />} /></Route></Routes></MemoryRouter></AuthProvider>); });
    const controls = view.root.findByProps({ 'aria-label': 'Controles de la oficina' });
    assert.deepEqual(controls.findAllByType('button').map(flat), ['Oficina compacta']);
  } finally {
    await act(async () => view?.unmount());
    globalThis.fetch = oldFetch;
  }
});
