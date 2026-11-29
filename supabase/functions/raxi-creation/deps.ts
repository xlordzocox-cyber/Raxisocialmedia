// raxi-creation — real deps for tools.ts.
// Reads use the USER client handed over by withSupabase (RLS owner_read), so the database itself hides other
// workspaces. The service client is used only for: downloading the one path a RLS-confirmed take row holds,
// the month spend RPC with the verified user as actor, and the audit insert (authenticated can't insert there).
// No Deno or npm imports: the client type is structural so the file is unit-tested under Node.
import type { McpDeps, TakeRow } from './tools.ts';
import { MAX_INPUT_BYTES } from './image.ts';

const BUCKET = 'raxi-hq-private';
/** PostgREST select: recreation takes only, with the recreation's character, channel and level. */
export const TAKE_SELECT = 'id,status,cost_mills,created_at,object_path,raxi_recreations!inner(character_id,channel,level)';

type Result<T> = PromiseLike<{ data: T | null; error: unknown }>;
interface Builder<T = unknown> extends Result<T> {
  select(columns: string): Builder<T>;
  eq(column: string, value: unknown): Builder<T>;
  not(column: string, operator: string, value: unknown): Builder<T>;
  order(column: string, options: { ascending: boolean }): Builder<T>;
  limit(n: number): Builder<T>;
  maybeSingle(): Result<T>;
  insert(row: Record<string, unknown>): PromiseLike<{ error: unknown }>;
}
/** The slice of supabase-js that these deps use. */
export interface QueryClient {
  from(table: string): Builder;
  rpc(fn: string, args: Record<string, unknown>): Result<unknown>;
  storage: { from(bucket: string): { download(path: string): Result<Blob> } };
}

type TakeDb = { id: string; status: string; cost_mills: number; created_at: string; object_path: string | null;
  raxi_recreations: { character_id: string; channel: string; level: string } | { character_id: string; channel: string; level: string }[] | null };

function toTake(r: TakeDb): TakeRow | null {
  const rec = Array.isArray(r.raxi_recreations) ? r.raxi_recreations[0] : r.raxi_recreations;
  if (!rec) return null;
  return { id: r.id, characterId: rec.character_id, channel: rec.channel, level: rec.level, status: r.status,
    costMills: Number(r.cost_mills), createdAt: r.created_at, objectPath: r.object_path ?? null };
}

export function makeMcpDeps(o: {
  user: QueryClient; server: QueryClient; userId: string; workspaceId: string;
  /** Always returns a JPEG of at most 1024 px (image.ts). */
  reduce(bytes: Uint8Array): Promise<{ bytes: Uint8Array; mimeType: string }>;
}): McpDeps {
  const ws = o.workspaceId;
  const lockedVersions = async () => {
    const { data, error } = await o.user.from('raxi_identity_versions').select('character_id,version').eq('workspace_id', ws).eq('status', 'LOCKED');
    if (error) throw new Error('identity');
    const best = new Map<string, number>();
    for (const r of (data as { character_id: string; version: number }[] | null) ?? []) best.set(r.character_id, Math.max(best.get(r.character_id) ?? 0, Number(r.version)));
    return best;
  };
  return {
    workspaceId: ws,
    async characters() {
      const { data, error } = await o.user.from('raxi_character_profiles').select('character_id,fixed_prompt').eq('workspace_id', ws);
      if (error) throw new Error('characters');
      const locked = await lockedVersions();
      const ids = [...new Set(((data as { character_id: string }[] | null) ?? []).map((r) => r.character_id))].sort();
      return ids.map((characterId) => ({ characterId, lockedVersion: locked.get(characterId) ?? null }));
    },
    async identity(characterId) {
      const { data, error } = await o.user.from('raxi_character_profiles').select('character_id,fixed_prompt').eq('workspace_id', ws).eq('character_id', characterId).maybeSingle();
      if (error) throw new Error('identity');
      const row = data as { character_id: string; fixed_prompt: string | null } | null;
      if (!row) return null;
      const locked = await lockedVersions();
      return { characterId: row.character_id, version: locked.get(row.character_id) ?? null, fixedPrompt: row.fixed_prompt ?? '' };
    },
    async takes({ limit, characterId }) {
      let q = o.user.from('raxi_sheet_takes').select(TAKE_SELECT).eq('workspace_id', ws).not('recreation_id', 'is', null).eq('raxi_recreations.level', 'PUBLIC');
      if (characterId) q = q.eq('raxi_recreations.character_id', characterId);
      const { data, error } = await q.order('created_at', { ascending: false }).limit(limit);
      if (error) throw new Error('takes');
      return ((data as TakeDb[] | null) ?? []).map(toTake).filter((t): t is TakeRow => t !== null);
    },
    async take(id) {
      // PUBLIC filter here too (defence in depth): tools.ts refuses non-PUBLIC rows as well.
      const { data, error } = await o.user.from('raxi_sheet_takes').select(TAKE_SELECT).eq('workspace_id', ws).eq('id', id).eq('raxi_recreations.level', 'PUBLIC').maybeSingle();
      if (error) throw new Error('take');
      return data ? toTake(data as TakeDb) : null;
    },
    async download(path) {
      // Service-role download: repeat the path guard instead of trusting the caller.
      if (!path.startsWith(`${ws}/`) || /(^|\/)\.\.?(\/|$)|\/\/|\\/.test(path)) throw new Error('path');
      const { data, error } = await o.server.storage.from(BUCKET).download(path);
      if (error || !data) throw new Error('download');
      if (data.size > MAX_INPUT_BYTES) throw new Error('too big'); // before reading it into memory
      return o.reduce(new Uint8Array(await data.arrayBuffer()));
    },
    async monthSpendMills() {
      const { data, error } = await o.server.rpc('raxi_sheet_month_spend', { p_actor: o.userId });
      if (error) throw new Error('spend');
      return Number(data ?? 0);
    },
    async audit(action, details) {
      const resourceId = typeof details.id === 'string' ? details.id : null;
      const { error } = await o.server.from('raxi_audit_events').insert({ workspace_id: ws, action, actor_kind: 'AGENT', actor_user_id: o.userId, resource_kind: 'MCP_TOOL', resource_id: resourceId, details });
      if (error) throw new Error('audit');
    },
  };
}
