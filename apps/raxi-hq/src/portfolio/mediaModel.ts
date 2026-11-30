import { IG_FORMATS, type IgFormat } from '../instagram/exportModel';

// Multimedia: every archived original of the workspace (like Aria "Mis creaciones"), newest first.
// Pure, validated read model: rows come from RLS-scoped owner reads; malformed or foreign rows are rejected.

/** Content level from metadata.content_level. Missing/unknown → null ("Sin clasificar"), never assumed public. */
export type ContentLevel = 'PUBLIC' | 'NSFW' | 'EXPLICIT';
const LEVELS = new Set<ContentLevel>(['PUBLIC', 'NSFW', 'EXPLICIT']);
export type MediaSection = 'PUBLIC' | 'HIDDEN' | 'UNCLASSIFIED';
export const sectionOf = (level: ContentLevel | null): MediaSection => (level === 'PUBLIC' ? 'PUBLIC' : level ? 'HIDDEN' : 'UNCLASSIFIED');

export interface MediaAsset {
  id: string; level: ContentLevel | null; objectPath: string; mimeType: string; byteSize: number; sha256: string;
  ariaFile: string | null; characterId: string | null; createdAt: string; campaigns: string[];
  /** Same campaigns with their Fototeca id, for a verifiable link. */
  campaignRefs: { id: string; title: string }[];
}
/** Instagram export derived from an original (raxi_assets row with metadata.purpose 'instagram' and parent_asset_id). */
export interface IgVariant { id: string; objectPath: string; format: IgFormat; createdAt: string }
export interface MediaView { assets: MediaAsset[]; characters: string[]; variants: Record<string, IgVariant[]> }

const str = (v: unknown, max: number): string => {
  if (typeof v !== 'string' || v.length > max) throw new Error('Multimedia: dato inválido');
  return v;
};
const soft = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);

export function buildMedia(workspaceId: string, rawAssets: unknown, rawItems: unknown, rawCollections: unknown): MediaView {
  if (!Array.isArray(rawAssets) || !Array.isArray(rawItems) || !Array.isArray(rawCollections)) throw new Error('Multimedia: respuesta inválida');
  const titles = new Map<string, string>();
  for (const c of rawCollections as Record<string, unknown>[]) {
    if (c.workspace_id !== workspaceId) throw new Error('Multimedia: colección ajena');
    titles.set(str(c.id, 64), str(c.title, 160));
  }
  const campaignsOf = new Map<string, Set<string>>();
  const refsOf = new Map<string, Map<string, string>>();
  for (const i of rawItems as Record<string, unknown>[]) {
    if (i.workspace_id !== workspaceId) throw new Error('Multimedia: publicación ajena');
    const assetId = soft(i.asset_id, 64); const title = titles.get(String(i.collection_id));
    if (!assetId || !title) continue;
    if (!campaignsOf.has(assetId)) campaignsOf.set(assetId, new Set());
    campaignsOf.get(assetId)!.add(title);
    if (!refsOf.has(assetId)) refsOf.set(assetId, new Map());
    refsOf.get(assetId)!.set(String(i.collection_id), title);
  }
  const metaOf = (a: Record<string, unknown>) => (a.metadata && typeof a.metadata === 'object' ? a.metadata : {}) as Record<string, unknown>;
  const isVariant = (a: Record<string, unknown>) => metaOf(a).purpose === 'instagram';
  const rows = rawAssets as Record<string, unknown>[];
  // Identity references (Talento) are working material, not archive photos; Instagram variants hang under their original.
  const assets = rows.filter((a) => a.kind !== 'REFERENCE' && !isVariant(a)).map((a): MediaAsset => {
    if (a.workspace_id !== workspaceId) throw new Error('Multimedia: asset ajeno');
    const path = str(a.object_path, 400);
    if (path.split('/')[0] !== workspaceId) throw new Error('Multimedia: ruta ajena');
    const sha = str(a.sha256, 64);
    if (!/^[0-9a-f]{64}$/.test(sha)) throw new Error('Multimedia: hash inválido');
    const meta = (a.metadata && typeof a.metadata === 'object' ? a.metadata : {}) as Record<string, unknown>;
    const id = str(a.id, 64);
    return {
      id, level: LEVELS.has(meta.content_level as ContentLevel) ? meta.content_level as ContentLevel : null, objectPath: path, mimeType: str(a.mime_type, 64), byteSize: Number(a.byte_size), sha256: sha,
      ariaFile: soft(meta.aria_file, 200) ?? soft(a.external_asset_id, 200), characterId: soft(meta.character_id, 64),
      createdAt: str(a.created_at, 64), campaigns: [...(campaignsOf.get(id) ?? [])].sort(),
      campaignRefs: [...(refsOf.get(id) ?? new Map()).entries()].map(([cid, title]) => ({ id: cid, title })).sort((x, y) => x.title.localeCompare(y.title)),
    };
  }).filter((a) => a.mimeType.startsWith('image/'));
  assets.sort((x, y) => y.createdAt.localeCompare(x.createdAt));
  const characters = [...new Set(assets.flatMap((a) => (a.characterId ? [a.characterId] : [])))].sort();
  const originals = new Set(assets.map((a) => a.id));
  const variants: Record<string, IgVariant[]> = {};
  for (const a of rows) {
    if (a.kind === 'REFERENCE' || !isVariant(a)) continue;
    if (a.workspace_id !== workspaceId) throw new Error('Multimedia: asset ajeno');
    const path = str(a.object_path, 400);
    if (path.split('/')[0] !== workspaceId) throw new Error('Multimedia: ruta ajena');
    const parent = soft(a.parent_asset_id, 64); const format = metaOf(a).format as IgFormat;
    if (!parent || !originals.has(parent) || typeof format !== 'string' || !Object.prototype.hasOwnProperty.call(IG_FORMATS, format)) continue;
    (variants[parent] ??= []).push({ id: str(a.id, 64), objectPath: path, format, createdAt: str(a.created_at, 64) });
  }
  for (const list of Object.values(variants)) list.sort((x, y) => y.createdAt.localeCompare(x.createdAt));
  return { assets, characters, variants };
}

export type MediaFilter = { section: MediaSection; character: string | 'ALL'; onlyLoose: boolean };
/** Levels never mix: each section shows only its own photos (public view never includes NSFW/EXPLICIT or unclassified). */
export const filterMedia = (assets: MediaAsset[], f: MediaFilter): MediaAsset[] =>
  assets.filter((a) => sectionOf(a.level) === f.section && (f.character === 'ALL' || a.characterId === f.character) && (!f.onlyLoose || a.campaigns.length === 0));
export const countBySection = (assets: MediaAsset[]): Record<MediaSection, number> => {
  const c: Record<MediaSection, number> = { PUBLIC: 0, HIDDEN: 0, UNCLASSIFIED: 0 };
  for (const a of assets) c[sectionOf(a.level)] += 1;
  return c;
};
export const LEVEL_LABEL: Record<ContentLevel, string> = { PUBLIC: 'Público', NSFW: 'NSFW · Fanvue feed', EXPLICIT: 'EXPLICIT · Fanvue chatting' };

/** Groups by local day (YYYY-MM-DD) keeping newest-first order, like a camera roll. */
export function groupByDay(assets: MediaAsset[], timeZone?: string): { day: string; assets: MediaAsset[] }[] {
  const fmt = new Intl.DateTimeFormat('es-MX', { timeZone, day: 'numeric', month: 'long', year: 'numeric' });
  const groups: { day: string; assets: MediaAsset[] }[] = [];
  for (const a of assets) {
    const d = new Date(a.createdAt); const day = Number.isNaN(d.getTime()) ? 'Sin fecha' : fmt.format(d);
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.assets.push(a); else groups.push({ day, assets: [a] });
  }
  return groups;
}

export const characterLabel = (id: string): string =>
  ({ 'vesper-corvus': 'Vesper Corvus', 'raxi-vox': 'Raxi Vox' } as Record<string, string>)[id] ?? id;

/** Section from the URL. Hidden (NSFW / EXPLICIT) is never read from a link: it always needs an explicit confirmation. */
export const parseMediaSection = (v: string | null): MediaSection => (v === 'sinclasificar' ? 'UNCLASSIFIED' : 'PUBLIC');
