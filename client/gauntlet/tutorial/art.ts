/** The drawings every tutorial shares, so they all look the same. */
import { svg } from '../common';
import { HAND } from './hand';

export const hand = (): SVGSVGElement =>
  svg(`<svg viewBox="0 0 10 10">${HAND}</svg>`, 'tut-hand-art');

/** The cross on anything you shouldn't touch. */
export const cross = (): SVGSVGElement =>
  svg(
    `<svg viewBox="-20 -20 40 40" width="44" height="44"><circle r="16"/><path d="M-6 -6 L6 6 M6 -6 L-6 6"/></svg>`,
    'tut-cross'
  );

/** A phone being tapped, for the big screen while everyone watches theirs. */
export const phone = (): SVGSVGElement =>
  svg(
    `<svg viewBox="0 0 200 240">
      <rect class="body" x="30" y="8" width="118" height="214" rx="20"/>
      <rect class="glass" x="40" y="24" width="98" height="182" rx="8"/>
      <circle class="ring" cx="90" cy="104" r="26"/>
      <circle class="dot" cx="90" cy="104" r="14"/>
    </svg>`,
    'tut-phone'
  );
