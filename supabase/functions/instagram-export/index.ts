import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { createExportHandler } from './handler.ts';

const url = Deno.env.get('SUPABASE_URL')!;
const auth = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
// Service credential exists only in the managed Edge runtime. It is never returned or logged.
// Every asset query is filtered by the caller's workspace, so ownership holds even with the service role.
const server = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
const BUCKET = 'raxi-hq-private';
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const text = (v: unknown) => (typeof v === 'string' ? v : null);

Deno.serve(createExportHandler({
  async verifyUser(token) { const { data, error } = await auth.auth.getUser(token); return error || !data.user ? null : { id: data.user.id, isAnonymous: data.user.is_anonymous === true }; },
  async workspaceOf(userId) {
    const { data, error } = await server.from('raxi_workspaces').select('id').eq('owner_user_id', userId).eq('slug', 'raxi-hq').maybeSingle();
    if (error) throw new Error('workspace');
    return (data?.id as string | undefined) ?? null;
  },
  async getAsset(workspaceId, assetId) {
    const { data, error } = await server.from('raxi_assets').select('id,object_path,parent_asset_id,metadata').eq('workspace_id', workspaceId).eq('id', assetId).maybeSingle();
    if (error) throw new Error('asset');
    if (!data) return null;
    const row = data as { id: string; object_path: string; parent_asset_id: string | null; metadata: Record<string, unknown> | null };
    const metadata = row.metadata ?? {};
    return { id: row.id, objectPath: row.object_path, parentId: row.parent_asset_id ?? null, contentLevel: text(metadata.content_level), characterId: text(metadata.character_id), purpose: text(metadata.purpose) };
  },
  async findVariant(workspaceId, parentId, sha256) {
    const { data, error } = await server.from('raxi_assets').select('id,object_path').eq('workspace_id', workspaceId).eq('parent_asset_id', parentId).eq('sha256', sha256).eq('metadata->>purpose', 'instagram').limit(1);
    if (error) throw new Error('lookup');
    const row = data?.[0] as { id: string; object_path: string } | undefined;
    return row ? { id: row.id, objectPath: row.object_path } : null;
  },
  async upload(path, bytes) { const { error } = await server.storage.from(BUCKET).upload(path, bytes, { contentType: 'image/jpeg', upsert: false }); if (error) throw new Error('upload'); },
  async register(row) { const { error } = await server.from('raxi_assets').insert({ ...row, bucket_id: BUCKET }); if (error) throw new Error('register'); },
  async removeObject(path) { await server.storage.from(BUCKET).remove([path]); },
  async sign(path, seconds) {
    const { data, error } = await server.storage.from(BUCKET).createSignedUrl(path, seconds);
    if (error || !data?.signedUrl) throw new Error('sign');
    return data.signedUrl;
  },
  async audit(e) {
    const { error } = await server.from('raxi_audit_events').insert({ workspace_id: e.workspaceId, action: 'INSTAGRAM_LINK_CREATED', actor_kind: 'HUMAN', actor_user_id: e.userId, resource_kind: 'ASSET', resource_id: e.assetId, details: e.details });
    if (error) throw new Error('audit');
  },
  newId: () => crypto.randomUUID(),
  async sha256(bytes) { return hex(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes))); },
  now: () => new Date(),
}));
