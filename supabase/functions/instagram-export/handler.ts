// instagram-export: stores an Instagram-ready JPEG as a variant of an original and returns a signed link to it.
// No Deno or npm imports, so the same file is unit-tested under Node. Self-contained: it imports nothing from the app.
// Server gate: only originals whose CURRENT level is PUBLIC ever get a link (NSFW, EXPLICIT and unclassified → 403).

type Format = '4:5' | '1:1' | '9:16';
type Box = { x: number; y: number; w: number; h: number };

export interface OriginalRow { id: string; objectPath: string; parentId: string | null; contentLevel: string | null; characterId: string | null; purpose: string | null }
export interface VariantRow {
  id: string; workspace_id: string; kind: 'OTHER'; parent_asset_id: string; object_path: string; mime_type: 'image/jpeg'; byte_size: number; sha256: string;
  metadata: { purpose: 'instagram'; format: Format; crop: Box; face_detected: boolean; content_level: 'PUBLIC'; character_id: string | null };
}
export interface ExportDependencies {
  verifyUser(token: string): Promise<{ id: string; isAnonymous: boolean } | null>;
  workspaceOf(userId: string): Promise<string | null>;
  /** Always filtered by the caller's workspace: an asset of another workspace is "not found". */
  getAsset(workspaceId: string, assetId: string): Promise<OriginalRow | null>;
  findVariant(workspaceId: string, parentId: string, sha256: string): Promise<{ id: string; objectPath: string } | null>;
  upload(path: string, bytes: Uint8Array): Promise<void>;
  register(row: VariantRow): Promise<void>;
  removeObject(path: string): Promise<void>;
  sign(path: string, seconds: number): Promise<string>;
  /** Never receives the signed URL. */
  audit(e: { workspaceId: string; userId: string; assetId: string; details: Record<string, unknown> }): Promise<void>;
  newId(): string;
  sha256(bytes: Uint8Array): Promise<string>;
  now(): Date;
}

const RATIOS: Record<Format, [number, number]> = { '4:5': [4, 5], '1:1': [1, 1], '9:16': [9, 16] };
const TTLS = new Set([86400, 259200, 604800]);
const MAX_BYTES = 8 * 1024 * 1024; // inclusive, as the client's encodeUnderLimit
const MIN_W = 320; const MAX_W = 1440;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_PUBLIC = 'Solo las fotos públicas se pueden exportar para Instagram.';

/** Reads width and height from the JPEG bytes (baseline SOF0 or progressive SOF2). Never trusts client-sent sizes. */
export function jpegSize(b: Uint8Array): { w: number; h: number } | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 3 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xff) { i += 1; continue; } // fill byte
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { i += 2; continue; } // standalone markers
    if (marker === 0xd9 || marker === 0xda) return null; // end of image or scan data before any frame header
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2) return null;
    if (marker === 0xc0 || marker === 0xc2) {
      if (i + 8 >= b.length || len < 7) return null;
      const h = (b[i + 5] << 8) | b[i + 6]; const w = (b[i + 7] << 8) | b[i + 8];
      return w > 0 && h > 0 ? { w, h } : null;
    }
    i += 2 + len;
  }
  return null;
}

function parseCrop(raw: unknown): Box | null {
  if (typeof raw !== 'string') return null;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const ok = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0;
  return ok(v.x) && ok(v.y) && ok(v.w) && ok(v.h) ? { x: v.x, y: v.y, w: v.w, h: v.h } : null;
}
const parseTtl = (raw: unknown) => (typeof raw === 'string' && /^\d+$/.test(raw) && TTLS.has(Number(raw)) ? Number(raw) : null);
const fitsFormat = (w: number, h: number, format: Format) => {
  const [rw, rh] = RATIOS[format];
  return w >= MIN_W && w <= MAX_W && Math.abs(h - Math.round((w * rh) / rw)) <= 1;
};
const formatFromPath = (path: string): string | null => {
  const m = /\/(\d+)x(\d+)-[0-9a-f]{8}\.jpg$/.exec(path);
  return m ? `${m[1]}:${m[2]}` : null;
};

export function createExportHandler(dependencies: ExportDependencies) {
  return async (request: Request): Promise<Response> => {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Cache-Control': 'no-store' };
    const reply = (status: number, body: unknown) => Response.json(body, { status, headers });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'POST') return reply(405, { error: 'Método no permitido.' });
    const token = /^Bearer ([^\s]+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1];
    if (!token) return reply(401, { error: 'Sesión requerida.' });
    if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BYTES + 64 * 1024) return reply(413, { error: 'La imagen supera 8 MB.' });
    let uploaded: string | null = null;
    try {
      const user = await dependencies.verifyUser(token);
      if (!user || user.isAnonymous) return reply(401, { error: 'Sesión no válida.' });
      const workspaceId = await dependencies.workspaceOf(user.id);
      if (!workspaceId) return reply(403, { error: 'No tienes acceso a este workspace.' });
      let form: FormData;
      try { form = await request.formData(); } catch { return reply(400, { error: 'Solicitud inválida.' }); }
      const action = form.get('action');
      const ttl = parseTtl(form.get('ttl'));
      if (ttl === null) return reply(400, { error: 'Vigencia no válida: elige 24 h, 72 h o 7 días.' });
      const signAndAudit = async (assetId: string, path: string, details: Record<string, unknown>) => {
        const url = await dependencies.sign(path, ttl);
        await dependencies.audit({ workspaceId, userId: user.id, assetId, details: { ttl_seconds: ttl, ...details } });
        return reply(200, { asset_id: assetId, url, expires_at: new Date(dependencies.now().getTime() + ttl * 1000).toISOString() });
      };

      if (action === 'link') {
        const assetId = form.get('asset_id');
        if (typeof assetId !== 'string' || !UUID.test(assetId)) return reply(400, { error: 'Solicitud inválida.' });
        const variant = await dependencies.getAsset(workspaceId, assetId);
        if (!variant) return reply(404, { error: 'No se encontró la variante.' });
        if (variant.purpose !== 'instagram' || !variant.parentId) return reply(400, { error: 'Ese archivo no es una variante para Instagram.' });
        const parent = await dependencies.getAsset(workspaceId, variant.parentId); // the CURRENT level of the original decides
        if (!parent) return reply(404, { error: 'No se encontró la foto original.' });
        if (parent.contentLevel !== 'PUBLIC') return reply(403, { error: NOT_PUBLIC });
        return await signAndAudit(variant.id, variant.objectPath, { format: formatFromPath(variant.objectPath), parent_asset_id: parent.id, reused: true });
      }
      if (action !== 'export') return reply(400, { error: 'Solicitud inválida.' });

      const parentId = form.get('parent_id'); const rawFormat = form.get('format'); const face = form.get('face'); const file = form.get('file');
      if (typeof parentId !== 'string' || !UUID.test(parentId)) return reply(400, { error: 'Solicitud inválida.' });
      if (typeof rawFormat !== 'string' || !Object.hasOwn(RATIOS, rawFormat)) return reply(400, { error: 'Formato no válido.' });
      const format = rawFormat as Format;
      const crop = parseCrop(form.get('crop'));
      if (!crop) return reply(400, { error: 'Recorte no válido.' });
      if (face !== '1' && face !== '0') return reply(400, { error: 'Solicitud inválida.' });
      if (!(file instanceof Blob) || file.size < 1) return reply(400, { error: 'Falta la imagen.' });

      const parent = await dependencies.getAsset(workspaceId, parentId);
      if (!parent) return reply(404, { error: 'No se encontró la foto original.' });
      if (parent.contentLevel !== 'PUBLIC') return reply(403, { error: NOT_PUBLIC });
      if (parent.purpose === 'instagram') return reply(400, { error: 'Exporta desde la foto original.' });

      if (file.size > MAX_BYTES) return reply(413, { error: 'La imagen supera 8 MB.' });
      const bytes = new Uint8Array(await file.arrayBuffer());
      const size = jpegSize(bytes);
      if (!size) return reply(400, { error: 'El archivo no es un JPEG válido.' });
      if (!fitsFormat(size.w, size.h, format)) return reply(400, { error: `La imagen no tiene la proporción ${format} o su ancho no está entre ${MIN_W} y ${MAX_W} px.` });

      const sha256 = await dependencies.sha256(bytes);
      const existing = await dependencies.findVariant(workspaceId, parent.id, sha256);
      if (existing) return await signAndAudit(existing.id, existing.objectPath, { format, parent_asset_id: parent.id, reused: true });

      const id = dependencies.newId();
      const path = `${workspaceId}/instagram/${parent.id}/${format.replace(':', 'x')}-${sha256.slice(0, 8)}.jpg`;
      await dependencies.upload(path, bytes);
      uploaded = path; // only our own upload is ever cleaned up (upsert is off, so a failed upload wrote nothing)
      await dependencies.register({ id, workspace_id: workspaceId, kind: 'OTHER', parent_asset_id: parent.id, object_path: path, mime_type: 'image/jpeg', byte_size: bytes.length, sha256,
        metadata: { purpose: 'instagram', format, crop, face_detected: face === '1', content_level: 'PUBLIC', character_id: parent.characterId } });
      uploaded = null; // registered: a failure from here on must not delete the variant
      return await signAndAudit(id, path, { format, parent_asset_id: parent.id, reused: false });
    } catch {
      if (uploaded) { try { await dependencies.removeObject(uploaded); } catch { /* keep the original error */ } }
      return reply(500, { error: 'No se pudo crear el enlace para Instagram. Inténtalo de nuevo.' });
    }
  };
}
