import type { HQState } from '../domain/hq';
import type { HQEvent, HQEventType } from '../domain/events';
import { getOwnAgent } from '../domain/agents';

// Estudio design 2026-11-30, item 3: each row says time · agent · action in Spanish; the raw data stays one click away
// in «Detalles técnicos». A code this map does not know is shown exactly as it came: no translation is invented.
const ACTION: Record<HQEventType, string> = {
  AGENT_REGISTERED: 'se registró',
  AGENT_STATUS_CHANGED: 'cambió de estado',
  TASK_ASSIGNED: 'recibió una tarea',
  TASK_STARTED: 'empezó una tarea',
  TASK_COMPLETED: 'terminó una tarea',
  AGENT_BLOCKED: 'quedó bloqueado',
  HANDOFF_SENT: 'envió una entrega',
  HANDOFF_RECEIVED: 'recibió una entrega',
  ASSET_REQUESTED: 'pidió un recurso',
  ASSET_RECEIVED: 'recibió un recurso',
  QA_REQUESTED: 'pidió QA',
  QA_PASS: 'QA aprobó',
  QA_FAIL: 'QA rechazó',
  VISUAL_REVIEW_REQUIRED: 'pide revisión visual',
  APPROVAL_REQUIRED: 'pide aprobación',
  APPROVAL_GRANTED: 'aprobación concedida',
  PUBLISH_SCHEDULED: 'publicación programada',
  MEMORY_SAVE_REQUESTED: 'pidió guardar en memoria',
  MEMORY_ARCHIVED: 'guardó en memoria',
  MEMORY_SAVE_FAILED: 'no pudo guardar en memoria',
  SECURITY_STATE_CHANGED: 'cambió su estado de seguridad',
};
// Runtime receipts carry their own code as the label.
const RUNTIME_LABEL: Record<string, string> = { RUNTIME_ACKNOWLEDGED: 'recibida', RUNTIME_RESULT_COMMITTED: 'resultado guardado' };

export function activityAction(event: HQEvent): string {
  const action = Object.hasOwn(ACTION, event.type) ? ACTION[event.type] : event.type;
  const label = event.label.replaceAll('read-only', 'solo lectura');
  if (!label || label === event.type) return action;
  return `${action} · ${Object.hasOwn(RUNTIME_LABEL, label) ? RUNTIME_LABEL[label] : label}`;
}

const HOUR = new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function activityTime(timestamp: string): string {
  const at = Date.parse(timestamp);
  return Number.isNaN(at) ? timestamp : HOUR.format(at);
}

export function activityDetail(event: HQEvent): [string, string][] {
  return [['Fecha completa', event.timestamp], ['Tipo', event.type], ['Etiqueta original', event.label],
    ['Tarea', event.taskId ?? 'Tarea no observada'], ['Fuente', event.source]];
}

export function StudioActivity({ state, selectedId, onSelect }: { state: HQState; selectedId?: string; onSelect: (id: string, actorId?: string) => void }) {
  const mock = state.mode === 'MOCK';
  const selected = state.events.find((e) => e.id === selectedId);
  return <section className="events">
    <h2>{mock ? 'DEMO · simulación' : state.mode === 'HISTORICAL_REPLAY' ? 'Reproducción histórica · eventos pasados' : 'Actividad en vivo'} · {state.events.length} eventos</h2>
    {mock ? <p>Aria, GitHub, Munder Difflin y Supermemory: stubs sin conexión ni escrituras.</p> : <p>Solo eventos recibidos de una fuente verificada. Sin conexión no se muestra actividad inventada.</p>}
    <div>{state.events.map((event) => <button key={event.id} type="button" aria-pressed={event.id === selectedId} onClick={() => onSelect(event.id, event.actorId)}>
      {mock ? activityAction(event) : <><time dateTime={event.timestamp}>{activityTime(event.timestamp)}</time>{` · ${getOwnAgent(state.agents, event.actorId)?.displayName ?? event.actorId ?? '—'} · ${activityAction(event)}`}</>}
    </button>)}</div>
    {selected && <details className="studio-event-details">
      <summary>Detalles técnicos</summary>
      <dl>{activityDetail(selected).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    </details>}
  </section>;
}
