import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BackLink, ToolStep, ToolSummary } from '../src/tools/ToolParts';
import { NewComparePage } from '../src/compare/ComparePage';

Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { value: true, configurable: true });
const mounted: ReactTestRenderer[] = [];
after(() => { for (const r of mounted) act(() => r.unmount()); });
const settle = () => new Promise((res) => setTimeout(res, 20));
async function render(node: React.ReactElement) {
  let r!: ReactTestRenderer;
  await act(async () => { r = create(<MemoryRouter>{node}</MemoryRouter>); await settle(); });
  mounted.push(r); return r;
}
const text = (r: ReactTestRenderer) => JSON.stringify(r.toJSON());

test('tools: back link keeps its destination; steps are numbered and labelled', async () => {
  const r = await render(<><BackLink to="/talento/vesper-corvus">Vesper Corvus</BackLink><ToolStep n={2} title="Prompt"><p>x</p></ToolStep></>);
  assert.equal(r.root.findByType('a').props.href, '/talento/vesper-corvus');
  const step = r.root.findByType('section');
  assert.equal(step.props['aria-labelledby'], step.findByType('h2').props.id);
  assert.match(step.props['aria-labelledby'], /^tool-step-2-/);
  assert.match(text(r), /"Prompt"/);
});

test('tools: the summary shows the facts and, without a quote, why; a server error is an alert next to the button', async () => {
  const why = await render(<ToolSummary facts={[['Modelo', 'Vesper Corvus'], ['Nivel', 'Público']]} reason="Escribe al menos una escena."><button disabled>Crear</button></ToolSummary>);
  assert.match(text(why), /Vesper Corvus/);
  assert.match(text(why), /Escribe al menos una escena/);
  assert.equal(why.root.findAll((n) => n.props.role === 'alert').length, 0);
  const err = await render(<ToolSummary facts={[]} reason="x" error="Ese modelo no está disponible todavía."><button disabled>Crear</button></ToolSummary>);
  assert.equal(err.root.findAll((n) => n.type === 'p' && n.props.role === 'alert').length, 1);
  assert.doesNotMatch(text(err), /"x"/);
});

test('Comparar: a quote error is shown inside the summary, next to the disabled button', async () => {
  const client = { functions: { invoke: async (_n: string, opts: { body: Record<string, unknown> }) =>
    (opts.body.action === 'MODELTEST_QUOTE' ? { data: null, error: { message: 'Ese modelo no está disponible todavía.', context: undefined } } : { data: null, error: null }) } } as unknown as SupabaseClient;
  const r = await render(<NewComparePage client={client} characterId="vesper-corvus" />);
  const summary = r.root.find((n) => n.props.className === 'tool-summary');
  assert.ok(summary.findAll((n) => n.props.id === 'cmp-start').length === 1, 'button inside the summary');
  assert.equal(summary.findAll((n) => n.type === 'p' && n.props.role === 'alert').length, 1);
});

test('tools: the four pages use the back link and the summary, and no inline maxWidth styles remain', () => {
  for (const p of ['creator/SheetCreatorPage.tsx', 'recreate/RecreatePage.tsx', 'series/SeriesPage.tsx', 'compare/ComparePage.tsx']) {
    const src = readFileSync(join(process.cwd(), 'src', p), 'utf8');
    assert.match(src, /<ToolSummary/, p);
    assert.doesNotMatch(src, /style=\{\{ maxWidth/, p);
    assert.doesNotMatch(src, /className="agency-eyebrow"><Link/, p);
  }
});
