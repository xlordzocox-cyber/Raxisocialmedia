import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { TileImage } from '../src/portfolio/TileImage';

Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true });
async function mount(src?: string) {
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<button type="button" className="foto-tile"><TileImage src={src} alt="Foto 1" /></button>); });
  return view;
}
const placeholder = (v: ReactTestRenderer) => v.root.findAll((n) => n.props.className === 'tile-placeholder');

test('VIS-01 tile image: a photo still downloading stays invisible behind a neutral placeholder (never drawn half way)', async () => {
  const v = await mount('https://x.test/a.jpg');
  const img = v.root.findByType('img');
  assert.equal(img.props.className, 'is-loading');
  assert.equal(img.props.loading, 'lazy');
  assert.equal(img.props.decoding, 'async');
  assert.equal(img.props.alt, 'Foto 1');
  assert.equal(placeholder(v).length, 1);
  assert.equal(placeholder(v)[0].props['aria-hidden'], 'true');
});

test('VIS-01 tile image: once loaded the whole photo appears and the placeholder goes', async () => {
  const v = await mount('https://x.test/a.jpg');
  await act(async () => { v.root.findByType('img').props.onLoad(); });
  assert.equal(v.root.findByType('img').props.className, 'is-ready');
  assert.equal(placeholder(v).length, 0);
});

test('VIS-01 tile image: a failed load says so instead of leaving an empty tile', async () => {
  const v = await mount('https://x.test/a.jpg');
  await act(async () => { v.root.findByType('img').props.onError(); });
  assert.match(JSON.stringify(v.toJSON()), /No se pudo cargar/);
  assert.equal(v.root.findByType('img').props.className, 'is-loading');
});

test('VIS-01 tile image: a new src starts hidden again; no src shows the loading text', async () => {
  let v!: ReactTestRenderer;
  await act(async () => { v = create(<TileImage src="https://x.test/a.jpg" alt="Foto" />); });
  await act(async () => { v.root.findByType('img').props.onLoad(); });
  await act(async () => { v.update(<TileImage src="https://x.test/b.jpg" alt="Foto" />); });
  assert.equal(v.root.findByType('img').props.className, 'is-loading');
  const none = await mount(undefined);
  assert.equal(none.root.findAllByType('img').length, 0);
  assert.match(JSON.stringify(none.toJSON()), /Cargando…/);
});

test('VIS-01: Archivo and Fototeca grids use TileImage, and the CSS hides a loading photo', () => {
  for (const f of ['src/portfolio/MultimediaPage.tsx', 'src/portfolio/FototecaPage.tsx']) assert.match(readFileSync(join(process.cwd(), f), 'utf8'), /<TileImage /, f);
  const css = readFileSync(join(process.cwd(), 'src/portfolio/fototeca.css'), 'utf8');
  assert.match(css, /\.foto-tile img\.is-loading \{[^}]*opacity: 0/);
  assert.match(css, /prefers-reduced-motion/);
});

test('VIS-01 tile image: a refreshed signed token for the same photo keeps it visible (no blank, no re-hide)', async () => {
  let v!: ReactTestRenderer;
  await act(async () => { v = create(<TileImage src="https://x.test/ws/a.jpg?token=one" alt="Foto" />); });
  await act(async () => { v.root.findByType('img').props.onLoad(); });
  await act(async () => { v.update(<TileImage src="https://x.test/ws/a.jpg?token=two" alt="Foto" />); });
  assert.equal(v.root.findByType('img').props.className, 'is-ready');
  assert.equal(v.root.findByType('img').props.src, 'https://x.test/ws/a.jpg?token=two');
});

test('VIS-01 tile image: an image that already settled before the handlers is caught by the ref (loaded or failed)', async () => {
  for (const [naturalWidth, expected] of [[1080, 'is-ready'], [0, 'is-loading']] as const) {
    let v!: ReactTestRenderer;
    await act(async () => { v = create(<TileImage src="https://x.test/a.jpg" alt="Foto" />, { createNodeMock: () => ({ complete: true, naturalWidth }) }); });
    assert.equal(v.root.findByType('img').props.className, expected);
    if (naturalWidth === 0) assert.match(JSON.stringify(v.toJSON()), /No se pudo cargar/);
  }
});
