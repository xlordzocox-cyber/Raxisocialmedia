// raxi-creation — tool logic, pure and injectable (no Deno or npm imports, so it is unit-tested under Node).
// Read-only and PUBLIC-only: content at NSFW or EXPLICIT level does not exist for the MCP.
// Every call is audited before it answers; if the audit fails, the call fails closed.

export const CAP_MILLS = 10_000; // $10 USD per month; must equal sheet-creator's CAP_MILLS (pinned by a test)
export const NOT_FOUND = 'No encontré esa foto.';
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // larger takes are reduced by the real deps (Tarea 4) before reaching here
const IMAGE_MIME = /^image\/(png|jpeg|webp)$/;
const GENERIC = 'No se pudo completar la consulta. Inténtalo de nuevo.';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface TakeRow {
  id: string; characterId: string; channel: string; level: string; status: string;
  costMills: number; createdAt: string; objectPath: string | null;
}
export interface McpDeps {
  /** The caller's workspace id: every downloaded path must live under `${workspaceId}/`. */
  workspaceId: string;
  /** Characters of the caller's workspace, with their latest LOCKED identity version (null if none). */
  characters(): Promise<{ characterId: string; lockedVersion: number | null }[]>;
  /** null when the character does not exist or is not the caller's. */
  identity(characterId: string): Promise<{ characterId: string; version: number | null; fixedPrompt: string } | null>;
  /** Recent Recrear takes, newest first. Real deps already filter PUBLIC; the tools filter again. */
  takes(opts: { limit: number; characterId?: string }): Promise<TakeRow[]>;
  /** Read with the caller's RLS client: null when missing or not the caller's. */
  take(id: string): Promise<TakeRow | null>;
  /** Server-side download of a path that came from a take row, never from the client. */
  download(path: string): Promise<{ bytes: Uint8Array; mimeType: string }>;
  monthSpendMills(): Promise<number>;
  audit(action: string, details: Record<string, unknown>): Promise<void>;
}

export type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };
export interface ToolResult { content: Content[]; isError?: true }

const ok = (...content: Content[]): ToolResult => ({ content: content.map((c) => (c.type === 'text' ? { type: 'text', text: redact(c.text) } : c)) });
const fail = (message: string): ToolResult => ({ content: [{ type: 'text', text: message }], isError: true });
const usd = (mills: number) => `$${(mills / 1000).toFixed(3)}`;
/** Stored text is echoed to Claude: strip anything that looks like a URL or a JWT so no link or token can leak. */
const redact = (s: string) => s.replace(/https?:\/\/\S+/gi, '[enlace omitido]').replace(/eyJ[\w-]*\.[\w-]*\.?[\w-]*/g, '[enlace omitido]');
/** Client values that reach the audit log: strings are truncated, anything else is dropped. */
const clip = (v: unknown) => (typeof v === 'string' ? v.slice(0, 64) : null);
class ToolError extends Error {}

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function createTools(deps: McpDeps) {
  /** Audits, then answers. Any thrown error (deps or audit) becomes a generic error with no details. */
  const run = async (action: string, base: Record<string, unknown>, body: () => Promise<{ result: ToolResult; details: Record<string, unknown> }>): Promise<ToolResult> => {
    let outcome: { result: ToolResult; details: Record<string, unknown> };
    try {
      outcome = await body();
    } catch (e) {
      outcome = { result: fail(e instanceof ToolError ? e.message : GENERIC), details: { ...base, resultado: 'error' } };
    }
    try {
      await deps.audit(action, outcome.details);
    } catch {
      return fail(GENERIC);
    }
    return outcome.result;
  };

  return {
    personajes: () => run('MCP_PERSONAJES', {}, async () => {
      const list = await deps.characters();
      const lines = list.map((c) => `- ${c.characterId}: ${c.lockedVersion === null ? 'sin identidad bloqueada' : `identidad v${c.lockedVersion}`}`);
      return { result: ok({ type: 'text', text: lines.length ? lines.join('\n') : 'No hay personajes en el workspace.' }), details: { resultado: 'ok', devueltos: list.length } };
    }),

    identidad: ({ personaje }: { personaje: string }) => run('MCP_IDENTIDAD', { personaje: clip(personaje) }, async () => {
      const details = (resultado: string) => ({ personaje: clip(personaje), resultado });
      if (typeof personaje !== 'string' || !personaje) return { result: fail('No encontré ese personaje.'), details: details('invalido') };
      const found = await deps.identity(personaje);
      if (!found) return { result: fail('No encontré ese personaje.'), details: details('no_encontrado') };
      if (found.version === null) return { result: fail(`${redact(found.characterId)}: sin identidad bloqueada.`), details: details('sin_bloquear') };
      return { result: ok({ type: 'text', text: `${found.characterId} (v${found.version})\n\n${found.fixedPrompt}` }), details: details('ok') };
    }),

    fotos: ({ personaje, limite }: { personaje?: string; limite?: number }) => run('MCP_FOTOS', { limite: Number.isInteger(limite) ? limite : null, personaje: clip(personaje) }, async () => {
      const limit = limite ?? 10;
      if (!Number.isInteger(limit) || limit < 1 || limit > 20) return { result: fail('El límite debe ser un entero entre 1 y 20.'), details: { limite: Number.isInteger(limit) ? limit : null, personaje: clip(personaje), resultado: 'invalido' } };
      if (personaje !== undefined && (typeof personaje !== 'string' || !personaje)) return { result: fail('No encontré ese personaje.'), details: { limite: limit, personaje: null, resultado: 'invalido' } };
      const rows = (await deps.takes(personaje ? { limit, characterId: personaje } : { limit })).filter((t) => t.level === 'PUBLIC');
      const lines = rows.map((t) => `- ${t.id} · ${t.characterId} · ${t.channel} · ${t.status} · ${usd(t.costMills)} · ${t.createdAt}`);
      return { result: ok({ type: 'text', text: lines.length ? lines.join('\n') : 'No hay fotos públicas.' }), details: { limite: limit, personaje: clip(personaje), resultado: 'ok', devueltas: rows.length } };
    }),

    ver_foto: ({ id }: { id: string }) => run('MCP_VER_FOTO', { id: typeof id === 'string' && UUID.test(id) ? id : null }, async () => {
      const valid = typeof id === 'string' && UUID.test(id);
      const notFound = { result: fail(NOT_FOUND), details: { id: valid ? id : null, resultado: 'no_encontrada' } };
      if (!valid) return notFound;
      const row = await deps.take(id);
      if (!row || row.level !== 'PUBLIC' || !row.objectPath || !row.objectPath.startsWith(`${deps.workspaceId}/`) || /(^|\/)\.\.?(\/|$)|\/\/|\\/.test(row.objectPath)) return notFound;
      const file = await deps.download(row.objectPath);
      if (!IMAGE_MIME.test(file.mimeType)) throw new ToolError('Esa foto no tiene un formato de imagen compatible.');
      if (file.bytes.length > MAX_IMAGE_BYTES) throw new ToolError('La foto es demasiado grande para mostrarla aquí.');
      return { result: ok({ type: 'image', data: base64(file.bytes), mimeType: file.mimeType }), details: { id, resultado: 'ok' } };
    }),

    presupuesto: () => run('MCP_PRESUPUESTO', {}, async () => {
      const spent = await deps.monthSpendMills();
      return { result: ok({ type: 'text', text: `Gastado este mes: ${usd(spent)} de ${usd(CAP_MILLS)}.` }), details: { resultado: 'ok' } };
    }),
  };
}
