/** The drawings every tutorial shares, so they all look the same. */
import { svg } from '../common';

/** A gloved hand. Its fingertip is at 0,0, and it reaches in from the bottom right. */
export const HAND = `<g transform="rotate(-22)">
      <path class="glove" d="M-11 11 A11 11 0 0 1 11 11 V46 C12 38 29 39 29 50 C31 43 45 45 45 55 C47 50 59 53 59 63 V86 C59 105 47 114 31 114 H15 C4 114 -4 108 -10 98 L-29 71 C-36 60 -23 51 -15 60 L-11 65 Z"/>
      <path class="crease" d="M11 46 V66 M29 50 V68 M45 55 V70"/>
      <rect class="cuff" x="6" y="108" width="48" height="22" rx="7"/>
    </g>`;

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
