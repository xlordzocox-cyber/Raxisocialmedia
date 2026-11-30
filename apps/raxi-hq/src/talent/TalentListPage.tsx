import { AgencyHeader } from '../agency/AgencyHeader';
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { TALENT_ROSTER, type AgencyTalent } from '../agency/agencyModel';
import { loadAgency } from '../agency/AgenciaPage';
import { characterLabel } from '../portfolio/mediaModel';
import { TalentCard } from './TalentCard';
import './talent.css';

type Load = { phase: 'loading' } | { phase: 'error'; message: string } | { phase: 'ready'; talent: AgencyTalent[]; urls: Record<string, string> };

/** Read-only (RLS): the same validated talent view Agencia uses. The roster is listed before the data arrives. */
export function TalentListPage({ client, ownerId }: { client: SupabaseClient; ownerId: string }) {
  const [state, setState] = useState<Load>({ phase: 'loading' });
  useEffect(() => {
    let alive = true;
    loadAgency(client, ownerId, { previews: 0 })
      .then((r) => { if (alive) setState({ phase: 'ready', talent: r.view.talent, urls: r.urls }); })
      .catch((cause) => { if (alive) setState({ phase: 'error', message: cause instanceof Error ? cause.message : 'No se pudo leer el talento.' }); });
    return () => { alive = false; };
  }, [client, ownerId]);
  const roster = TALENT_ROSTER.map((id) => ({ id, name: characterLabel(id) }));

  return <div className="agency">
    <AgencyHeader />
    <main className="agency-main">
      <section className="agency-hero"><p className="agency-eyebrow">Talento</p><h1>Nuestras modelos</h1>
        <p className="agency-lead">Cada ficha guarda su identidad 360: lo que Producción debe respetar en cada foto.</p></section>
      {state.phase === 'error' && <p role="alert">{state.message}</p>}
      <ul className="talent-roster" aria-busy={state.phase === 'loading'}>
        {state.phase === 'ready'
          ? state.talent.map((t) => <TalentCard key={t.id} level={2} talent={t} url={t.portraitPath ? state.urls[t.portraitPath] : undefined} />)
          : roster.map((t) => <TalentCard key={t.id} level={2} talent={t} loading={state.phase === 'loading'} />)}
      </ul>
    </main>
  </div>;
}
