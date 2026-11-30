// Agencia: pure read model for the home page, derived only from the validated Fototeca, Multimedia and Talento views.
import { canApprove, progress, type PortfolioView } from '../portfolio/portfolioModel';
import { characterLabel, type MediaView } from '../portfolio/mediaModel';
import { buildTalentProfile } from '../talent/talentModel';

/** previewPath is the photo only when it is classified PUBLIC; hidden or unclassified photos never get a preview. */
export interface AgencyPending { itemId: string; kind: 'DECIDE' | 'FIX'; collectionId: string; collectionTitle: string; position: number; assetPath: string | null; previewPath: string | null }
/** FIX: a photo is blocked by QA · REVIEW: approvals missing · READY: all approved, none published · PUBLISHING: some published · DONE: all published. */
export type ProductionStage = 'FIX' | 'REVIEW' | 'READY' | 'PUBLISHING' | 'DONE';
export interface AgencyProduction { id: string; title: string; channel: string; character: string; total: number; approved: number; published: number; blocked: number; stage: ProductionStage }
/** UNKNOWN: the identity could not be read or validated; the card then claims nothing about it. */
export type IdentityState = { status: 'LOCKED'; version: number } | { status: 'DRAFT' } | { status: 'NONE' } | { status: 'UNKNOWN' };
/** portraitIsReference: the portrait is the locked identity's front reference (true) or the archive fallback photo (false). */
export interface AgencyTalent { id: string; name: string; photos: number; campaigns: number; coverPath: string | null; portraitPath: string | null; portraitIsReference: boolean; identity: IdentityState }
export interface AgencyView { pending: AgencyPending[]; productions: AgencyProduction[]; talent: AgencyTalent[] }
/** Raw identity rows (raxi_identity_versions) and assets, validated here through the Talento model. */
export interface IdentitySource { workspaceId: string; versions: unknown; assets: unknown }

const FINISHED = new Set(['PUBLISHED', 'ARCHIVED']);
import { TALENT_ROSTER } from '../talent/roster';
export { TALENT_ROSTER };

export function productionStage(p: { total: number; approved: number; published: number; blocked: number }): ProductionStage {
  if (p.blocked > 0) return 'FIX';
  if (p.approved < p.total) return 'REVIEW';
  if (p.published === 0) return 'READY';
  return p.published < p.total ? 'PUBLISHING' : 'DONE';
}

/** Portrait: the general FRONT reference of the locked identity. A failed validation yields no identity data, never a guess. */
function identityOf(source: IdentitySource | undefined, id: string): { identity: IdentityState; portraitPath: string | null } {
  if (!source) return { identity: { status: 'UNKNOWN' }, portraitPath: null };
  try {
    const p = buildTalentProfile(source.workspaceId, id, source.versions, source.assets);
    const front = p.locked && p.references.find((r) => r.angle === 'FRONT' && r.level === 'GENERAL' && p.locked!.referenceIds.includes(r.id));
    const identity: IdentityState = p.locked ? { status: 'LOCKED', version: p.locked.version } : p.draft ? { status: 'DRAFT' } : { status: 'NONE' };
    return { identity, portraitPath: front ? front.objectPath : null };
  } catch { return { identity: { status: 'UNKNOWN' }, portraitPath: null }; }
}

export function buildAgency(portfolio: PortfolioView, media: MediaView, identities?: IdentitySource): AgencyView {
  const publicPaths = new Set(media.assets.filter((a) => a.level === 'PUBLIC').map((a) => a.objectPath));
  const open = portfolio.collections.filter((c) => !FINISHED.has(c.status));
  const pending: AgencyPending[] = open.flatMap((c) => c.items.flatMap((i): AgencyPending[] => {
    if (i.decision !== 'PENDING' || i.status === 'PUBLISHED') return [];
    const blocked = i.qaStatus === 'NEEDS_FIX' || i.qaStatus === 'FAIL';
    if (!blocked && !canApprove(i)) return [];
    const path = i.asset?.objectPath ?? null;
    return [{ itemId: i.id, kind: blocked ? 'FIX' : 'DECIDE', collectionId: c.id, collectionTitle: c.title, position: i.position, assetPath: path, previewPath: path && publicPaths.has(path) ? path : null }];
  }));
  // QA fixes first (they block the campaign), then decisions; stable within each group (campaign order, then position).
  pending.sort((x, y) => (x.kind === y.kind ? 0 : x.kind === 'FIX' ? -1 : 1));
  const productions = open.map((c) => { const p = progress(c.items); return { id: c.id, title: c.title, channel: c.channel, character: characterLabel(c.characterId), ...p, stage: productionStage(p) }; });
  const ids = [...new Set([...TALENT_ROSTER, ...portfolio.collections.map((c) => c.characterId), ...media.characters])].sort();
  const talent = ids.map((id): AgencyTalent => {
    const photos = media.assets.filter((a) => a.characterId === id);
    const coverPath = photos.find((a) => a.level === 'PUBLIC')?.objectPath ?? null; // media.assets is newest first
    const { identity, portraitPath } = identityOf(identities, id);
    return { id, name: characterLabel(id), photos: photos.length, campaigns: portfolio.collections.filter((c) => c.characterId === id).length, coverPath, portraitPath: portraitPath ?? coverPath, portraitIsReference: !!portraitPath, identity };
  });
  return { pending, productions, talent };
}
