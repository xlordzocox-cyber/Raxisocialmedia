// raxi-creation — tool logic, pure and injectable (no Deno or npm imports, so it is unit-tested under Node).
// Read-only and PUBLIC-only: content at NSFW or EXPLICIT level does not exist for the MCP.
// Every call is audited before it answers; if the audit fails, the call fails closed.

export const CAP_MILLS = 10_000; // $10 USD per month; must equal sheet-creator's CAP_MILLS (pinned by a test)
export const NOT_FOUND = 'No encontré esa foto.';
const GENERIC = 'No se pudo completar la consulta. Inténtalo de nuevo.';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface TakeRow {
  id: string; characterId: string; channel: string; level: string; status: string;
  costMills: number; createdAt: string; objectPath: string | null;
}
export interface McpDeps {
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

const ok = (...content: Content[]): ToolResult => ({ content });
const fail = (message: string): ToolResult => ({ content: [{ type: 'text', text: message }], isError: true });
const usd = (mills: number) => `$${(mills / 1000).toFixed(3)}`;

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function createTools(deps: McpDeps) {
  /** Audits, then answers. Any thrown error (deps or audit) becomes a generic error with no details. */
  const run = async (action: string, body: () => Promise<{ result: ToolResult; details: Record<string, unknown> }>): Promise<ToolResult> => {
    try {
      const { result, details } = await body();
      await deps.audit(action, details);
      return result;
    } catch {
      return fail(GENERIC);
    }
  };

  return {
    personajes: () => run('MCP_PERSONAJES', async () => {
      const list = await deps.characters();
      const lines = list.map((c) => `- ${c.characterId}: ${c.lockedVersion === null ? 'sin identidad bloqueada' : `identidad v${c.lockedVersion}`}`);
      return { result: ok({ type: 'text', text: lines.length ? lines.join('\n') : 'No hay personajes en el workspace.' }), details: { resultado: 'ok', devueltos: list.length } };
    }),

    identidad: ({ personaje }: { personaje: string }) => run('MCP_IDENTIDAD', async () => {
      const found = await deps.identity(personaje);
      if (!found) return { result: fail('No encontré ese personaje.'), details: { personaje, resultado: 'no_encontrado' } };
      const version = found.version === null ? 'sin identidad bloqueada' : `v${found.version}`;
      return { result: ok({ type: 'text', text: `${found.characterId} (${version})\n\n${found.fixedPrompt}` }), details: { personaje, resultado: 'ok' } };
    }),

    fotos: ({ personaje, limite }: { personaje?: string; limite?: number }) => run('MCP_FOTOS', async () => {
      const limit = limite ?? 10;
      if (!Number.isInteger(limit) || limit < 1 || limit > 20) return { result: fail('El límite debe ser un entero entre 1 y 20.'), details: { limite: limite ?? null, personaje: personaje ?? null, resultado: 'invalido' } };
      const rows = (await deps.takes(personaje ? { limit, characterId: personaje } : { limit })).filter((t) => t.level === 'PUBLIC');
      const lines = rows.map((t) => `- ${t.id} · ${t.characterId} · ${t.channel} · ${t.status} · ${usd(t.costMills)} · ${t.createdAt}`);
      return { result: ok({ type: 'text', text: lines.length ? lines.join('\n') : 'No hay fotos públicas.' }), details: { limite: limit, personaje: personaje ?? null, resultado: 'ok', devueltas: rows.length } };
    }),

    ver_foto: ({ id }: { id: string }) => run('MCP_VER_FOTO', async () => {
      const notFound = { result: fail(NOT_FOUND), details: { id, resultado: 'no_encontrada' } };
      if (typeof id !== 'string' || !UUID.test(id)) return notFound;
      const row = await deps.take(id);
      if (!row || row.level !== 'PUBLIC' || !row.objectPath) return notFound;
      const file = await deps.download(row.objectPath);
      return { result: ok({ type: 'image', data: base64(file.bytes), mimeType: file.mimeType }), details: { id, resultado: 'ok' } };
    }),

    presupuesto: () => run('MCP_PRESUPUESTO', async () => {
      const spent = await deps.monthSpendMills();
      return { result: ok({ type: 'text', text: `Gastado este mes: ${usd(spent)} de ${usd(CAP_MILLS)}.` }), details: { resultado: 'ok' } };
    }),
  };
}
