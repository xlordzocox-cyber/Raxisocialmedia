import { Link } from 'react-router-dom';
import type { AgencyTalent, IdentityState } from '../agency/agencyModel';
import './talent.css';

export const IDENTITY_LABEL = (i: IdentityState): string =>
  i.status === 'LOCKED' ? `Identidad bloqueada · v${i.version}` : i.status === 'DRAFT' ? 'Borrador sin bloquear' : i.status === 'NONE' ? 'Sin identidad' : '';

/** One model, as Agencia and Talento show her (audit UX-02 / VIS-05). The portrait comes only from the read model,
 *  which never picks an adult reference or an unclassified photo. Without data yet (loading), only name and link. */
export function TalentCard({ talent, url, loading = false, level = 3 }: { talent: Pick<AgencyTalent, 'id' | 'name'> & Partial<AgencyTalent>; url?: string; loading?: boolean; level?: 2 | 3 }) {
  const known = talent.identity !== undefined;
  const Heading = level === 2 ? 'h2' : 'h3';
  return <li className="talent-card agency-card">
    {url
      ? <img src={url} alt={talent.portraitIsReference ? `Retrato de ${talent.name}` : `Foto reciente de ${talent.name}`} className="agency-cover" loading="lazy" decoding="async" />
      : <div className="agency-cover agency-cover-empty" role="img" aria-label={known ? `${talent.name}: sin foto pública archivada` : loading ? `${talent.name}: cargando retrato` : `${talent.name}: sin retrato`}>
          <span>{known ? 'Sin foto pública todavía' : loading ? 'Cargando…' : 'Sin retrato'}</span>
        </div>}
    <Heading className="talent-name">{talent.name}</Heading>
    {known && <>
      {talent.identity!.status !== 'UNKNOWN' && <p className={`agency-tag talent-identity talent-identity-${talent.identity!.status.toLowerCase()}`}>{IDENTITY_LABEL(talent.identity!)}</p>}
      <p className="agency-meta">{talent.photos} {talent.photos === 1 ? 'foto' : 'fotos'} en archivo · {talent.campaigns} {talent.campaigns === 1 ? 'campaña' : 'campañas'}</p>
    </>}
    <Link to={`/talento/${talent.id}`} className="agency-action" aria-label={`Abrir ficha de ${talent.name}`}>Abrir ficha</Link>
  </li>;
}
