// The colours, brushes and undo under a sketch pad, the same in every game that has one.
import { INKS } from '../../src/game/sketch/shared';
import type { Pad, Tool } from './pad';
import './tools.css';

const TOOLS: { id: Tool; label: string; svg: string }[] = [
  { id: 'thin', label: 'Thin', svg: '<path d="M5 19L19 5" stroke-width="3"/>' },
  { id: 'thick', label: 'Thick', svg: '<path d="M7 17L17 7" stroke-width="9"/>' },
  {
    id: 'fill',
    label: 'Fill',
    svg: '<path d="M4 12L12 4L20 12L12 20Z" fill="currentColor" stroke-width="2"/><path d="M21.5 15v4" stroke-width="3"/>',
  },
];

/** Runs the page's #inks, #brushes and #undo for a pad. */
export function padTools(pad: Pad): void {
  const find = (selector: string): HTMLElement => document.querySelector<HTMLElement>(selector)!;
  const inks = find('#inks');
  const brushes = find('#brushes');

  function renderTools(): void {
    brushes.innerHTML = TOOLS.map(
      t =>
        `<button type="button" role="radio" aria-checked="${t.id === pad.tool}" data-tool="${t.id}" aria-label="${t.label}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${t.svg}</svg></button>`
    ).join('');
    inks
      .querySelectorAll<HTMLElement>('[data-ink]')
      .forEach(el => el.setAttribute('aria-pressed', String(el.dataset.ink === pad.color)));
    const custom = !INKS.includes(pad.color);
    find('#anyInk').classList.toggle('on', custom);
    find('#anyInk').style.setProperty('--ink-now', custom ? pad.color : 'transparent');
  }

  inks.innerHTML =
    INKS.map(
      (c, i) =>
        `<button type="button" data-ink="${c}" style="background:${c}" aria-label="Colour ${i + 1}"></button>`
    ).join('') +
    '<label id="anyInk" class="any"><input type="color" value="#8446c9" aria-label="Any colour"></label>';

  inks.addEventListener('click', e => {
    const ink = (e.target as Element).closest<HTMLElement>('[data-ink]')?.dataset.ink;
    if (!ink) return;
    pad.color = ink;
    renderTools();
  });
  find('#anyInk input').addEventListener('input', e => {
    pad.color = (e.target as HTMLInputElement).value.toLowerCase();
    renderTools();
  });
  brushes.addEventListener('click', e => {
    const tool = (e.target as Element).closest<HTMLElement>('[data-tool]')?.dataset.tool;
    if (!tool) return;
    pad.tool = tool as Tool;
    renderTools();
  });
  find('#undo').addEventListener('click', () => pad.undo());
  renderTools();
}
