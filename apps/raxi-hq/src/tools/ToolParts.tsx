import { useId, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import './tools.css';

/** Shared parts of the paid production tools (design 2026-11-30, Herramientas): Creador, Recrear, Series, Comparar,
 *  and later the video tools. Layout only — no quote, cost or provider logic lives here. */

/** «‹ Vesper Corvus»: the back link above a tool's title. Same destination as before. */
export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return <p className="agency-eyebrow tool-back"><Link to={to}><span aria-hidden="true">‹ </span>{children}</Link></p>;
}

/** A numbered, always-open step. */
export function ToolStep({ n, title, level = 2, children }: { n: number; title: string; level?: 2 | 3; children: ReactNode }) {
  const id = `tool-step-${n}-${useId().replace(/:/g, '')}`; // unique: Creador shows two sheets with their own steps
  const H = level === 3 ? 'h3' : 'h2';
  return <section className="tool-step" aria-labelledby={id}>
    <H id={id} className="tool-step-title"><span className="tool-step-n" aria-hidden="true">{n}</span>{title}</H>
    {children}
  </section>;
}

/** What is about to happen, next to the button that spends: facts, quoted cost and month spend, or why there is no quote yet. */
export function ToolSummary({ facts, meter, reason, error, children }: {
  facts: [string, string][]; meter?: string; reason?: string; error?: string; children: ReactNode;
}) {
  return <div className="tool-summary" role="group" aria-label="Resumen antes de crear">
    <dl className="tool-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    <div className="tool-summary-actions">
      {children}
      {meter && <span className="creator-meter">{meter}</span>}
    </div>
    {error ? <p role="alert" className="tool-summary-why tool-summary-error">{error}</p> : reason && <p className="tool-summary-why">{reason}</p>}
  </div>;
}
