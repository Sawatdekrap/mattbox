// Draws suspects from the numbers the rules deal (src/game/mugshot/faces.ts), and makes them fidget.
import type { Face, Part, Trait } from '../../src/game/mugshot/faces';

const INK = '#1b1d0e';
const PAPER = '#fff7e3';

/** The shadow side of a colour. */
const shade = (h: string): string =>
  '#' +
  [1, 3, 5]
    .map(i =>
      Math.round(parseInt(h.slice(i, i + 2), 16) * 0.72)
        .toString(16)
        .padStart(2, '0')
    )
    .join('');
const mix = (a: string, b: string): string =>
  '#' +
  [1, 3, 5]
    .map(i =>
      Math.round((parseInt(a.slice(i, i + 2), 16) + parseInt(b.slice(i, i + 2), 16)) / 2)
        .toString(16)
        .padStart(2, '0')
    )
    .join('');
const five = ([a, b, c]: string[]): string[] => [a, mix(a, b), b, mix(b, c), c];
/** Pale to dark, for each skin and hair colour in PARTS. */
const SKIN = [
  ['#ffc4ba', '#f26d60', '#a92c2b'],
  ['#ffd9b3', '#ff9d4d', '#c9560f'],
  ['#fff3b8', '#ffd84f', '#c9960a'],
  ['#d3f7c4', '#86d36b', '#3b8a35'],
  ['#bdf3ee', '#4fc9c4', '#1a7f85'],
  ['#c0e4ff', '#63aef0', '#2a6fbb'],
  ['#e6d8ff', '#b58cf5', '#6d3fbd'],
  ['#ffd6e6', '#ff8dba', '#c93877'],
].map(five);
const HAIR = [
  ['#fbf8f0', '#a5a1ac', '#2f2a35'],
  ['#fff0a0', '#f2b82c', '#a8740a'],
  ['#c99767', '#875231', '#472614'],
  ['#ffb873', '#f07a1c', '#a0450a'],
  ['#ff8a7b', '#d8362a', '#7f121b'],
  ['#ffb3d9', '#ee4f9f', '#941a5c'],
  ['#cfa4ff', '#8446c9', '#451d77'],
  ['#8cc8ff', '#3274d6', '#193884'],
  ['#93dc82', '#37994e', '#14522d'],
].map(five);
// Right half of each head from crown to chin, mirrored. w: half width at the ears, my: mouth height, k: feature spread.
interface Head {
  top: number;
  w: number;
  my: number;
  k: number;
  s: number[][];
}
const HEADS: Head[] = [
  {
    top: 44,
    w: 46,
    my: 168,
    k: 0.88,
    s: [
      [32, 44, 46, 62, 46, 96],
      [46, 120, 46, 140, 46, 158],
      [46, 190, 28, 204, 0, 204],
    ],
  },
  {
    top: 50,
    w: 54,
    my: 163,
    k: 0.94,
    s: [
      [30, 50, 54, 80, 54, 118],
      [54, 162, 32, 196, 0, 196],
    ],
  },
  {
    top: 56,
    w: 62,
    my: 160,
    k: 1,
    s: [
      [34, 56, 62, 86, 62, 122],
      [62, 160, 34, 188, 0, 188],
    ],
  },
  {
    top: 58,
    w: 57,
    my: 160,
    k: 1,
    s: [
      [46, 58, 57, 66, 57, 92],
      [57, 110, 57, 140, 57, 156],
      [57, 180, 44, 188, 0, 188],
    ],
  },
  {
    top: 56,
    w: 62,
    my: 162,
    k: 1,
    s: [
      [42, 54, 68, 72, 64, 108],
      [60, 148, 18, 200, 0, 200],
    ],
  },
  {
    top: 54,
    w: 49,
    my: 162,
    k: 0.92,
    s: [
      [28, 54, 42, 72, 46, 104],
      [50, 126, 70, 136, 70, 160],
      [70, 186, 36, 194, 0, 194],
    ],
  },
  {
    top: 62,
    w: 80,
    my: 157,
    k: 1.15,
    s: [
      [46, 62, 80, 86, 80, 122],
      [80, 160, 46, 182, 0, 182],
    ],
  },
];
// Which drawing each step of a scale uses, for parts whose drawings below aren't in scale order.
const DRAWN: Partial<Record<Part, number[]>> = {
  hair: [0, 8, 9, 6, 5, 4, 1, 2, 7, 3, 10],
  brows: [0, 2, 5, 1, 3, 4],
  eyes: [2, 4, 1, 0, 3, 5],
  nose: [5, 0, 3, 2, 1, 4],
  mouth: [1, 4, 2, 5, 0, 3],
  facial: [0, 5, 1, 2, 3, 4, 6],
  extra: [0, 5, 3, 6, 4, 1, 2],
};
function headPath(h: Head): string {
  const s = h.s;
  let d = `M100 ${h.top}`;
  for (const c of s) d += `C${100 + c[0]} ${c[1]} ${100 + c[2]} ${c[3]} ${100 + c[4]} ${c[5]}`;
  for (let i = s.length - 1; i >= 0; i--) {
    const c = s[i],
      e = i ? [s[i - 1][4], s[i - 1][5]] : [0, h.top];
    d += `C${100 - c[2]} ${c[3]} ${100 - c[0]} ${c[1]} ${100 - e[0]} ${e[1]}`;
  }
  return d + 'Z';
}
// Hair is drawn for a head 58 wide each side with its crown at 0,0, then stretched to fit. [behind, in front]
const P = (d: string, c: string): string => `<path d="${d}" fill="${c}"/>`;
const CURLS = [
  [-54, 30, 17],
  [-42, 6, 20],
  [-16, -8, 22],
  [16, -8, 22],
  [42, 6, 20],
  [54, 30, 17],
];
// Hair size stretches what stands above the crown (up) and hangs below the ears (down), so the hairline stays put.
const stretch = (d: string, up: number, down: number): string =>
  d.replace(
    /(-?[\d.]+) (-?[\d.]+)/g,
    (_, x: string, y: string) => `${x} ${+y < 0 ? +y * up : +y > 60 ? 60 + (+y - 60) * down : y}`
  );
const UP = [0.45, 0.72, 1, 1.22, 1.45],
  CAP = [0.25, 0.6, 1, 1.6, 2.3],
  DOWN = [0.6, 0.8, 1, 1.15, 1.3];
const HAIRS: ((c: string, z: number) => [behind: string, front: string])[] = [
  () => ['', `<path d="M16 10Q30 14 36 26" stroke="#fff7e3" stroke-width="6" fill="none"/>`],
  (c, z) => [
    '',
    P(stretch('M-17 14L-25 -32L-9 -22L0 -46L10 -22L25 -32L17 14Q0 21 -17 14Z', UP[z], 1), c),
  ],
  (c, z) => {
    const k = CURLS.map(([x, y, q]) => [
      x,
      y + [5, 3, 0, -4, -7][z],
      q * [0.78, 0.89, 1, 1.15, 1.3][z],
    ]);
    return [
      '',
      k.map(([x, y, q]) => `<circle cx="${x}" cy="${y}" r="${q}" fill="${c}"/>`).join('') +
        k
          .map(
            ([x, y, q]) => `<circle cx="${x}" cy="${y}" r="${q - 2}" fill="${c}" stroke="none"/>`
          )
          .join(''),
    ];
  },
  (c, z) => [
    P(
      stretch(
        'M-70 112C-84 20 -62 -22 0 -22C62 -22 84 20 70 112Q58 122 44 112L-44 112Q-58 122 -70 112Z',
        CAP[z],
        DOWN[z]
      ),
      c
    ),
    P(
      stretch(
        'M-59 56C-62 4 -32 -15 0 -15C32 -15 62 4 59 56C54 28 44 17 0 17C-44 17 -54 28 -59 56Z',
        CAP[z],
        1
      ),
      c
    ),
  ],
  (c, z) => [
    '',
    P(
      stretch(
        'M-59 40L-76 10L-54 10L-56 -22L-30 -8L-16 -38L2 -12L24 -38L32 -7L58 -20L55 12L76 10L59 40Q48 14 34 18L22 6L8 18L-6 6L-20 18L-34 8Q-50 18 -59 40Z',
        UP[z],
        1
      ),
      c
    ),
  ],
  (c, z) => [
    '',
    P(
      stretch(
        'M-58 42C-68 -4 -42 -20 -18 -17C0 -48 58 -44 60 -14C72 -4 66 22 58 42C54 20 44 10 20 14C-6 18 -44 6 -58 42Z',
        UP[z],
        1
      ),
      c
    ),
  ],
  (c, z) => [
    '',
    P(
      stretch(
        'M-59 46C-68 0 -44 -15 -26 -14C20 -26 68 -8 59 46C54 22 26 16 -26 -2C-34 14 -52 22 -59 46Z',
        CAP[z],
        1
      ),
      c
    ),
  ],
  (c, z) => [
    `<circle cx="0" cy="${[-12, -18, -25, -31, -38][z]}" r="${[12, 16, 21, 26, 31][z]}" fill="${c}"/>`,
    P(
      stretch(
        'M-59 42C-62 0 -34 -12 0 -12C34 -12 62 0 59 42C48 10 20 10 0 0C-20 10 -48 10 -59 42Z',
        [0.6, 0.8, 1, 1.2, 1.4][z],
        1
      ),
      c
    ),
  ],
  (c, z) => [
    '',
    `<path d="${stretch('M-59 44C-60 4 -32 -2 0 -2C32 -2 60 4 59 44C54 24 40 14 0 13C-40 14 -54 24 -59 44Z', CAP[z], 1)}" fill="${c}" fill-opacity=".62" stroke-width="2.5"/>`,
  ],
  (c, z) => [
    '',
    P(
      stretch(
        'M-59 46C-64 0 -34 -12 0 -12C34 -12 64 0 59 46L53 22L40 24L27 14L13 21L0 13L-13 21L-27 14L-40 24L-53 22Z',
        CAP[z],
        1
      ),
      c
    ),
  ],
  (c, z) => [
    P(stretch('M-74 196C-88 40 -66 -22 0 -22C66 -22 88 40 74 196L-74 196Z', CAP[z], DOWN[z]), c),
    P(
      stretch(
        'M-59 74C-66 4 -34 -15 0 -15C34 -15 66 4 59 74C56 34 34 14 0 0C-34 14 -56 34 -59 74Z',
        CAP[z],
        1
      ),
      c
    ),
  ],
];
const line = (d: string, w: number, c: string): string =>
  `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w + 5}"/><path d="${d}" fill="none" stroke="${c}" stroke-width="${w}"/>`;
const BROWS: ((c: string, gap: number) => string)[] = [
  c => line('M-12 0H12', 2, c),
  c => line('M-12 0H13', 8, c),
  c => line('M-13 4Q2 -13 14 4', 3.5, c),
  c => P('M-16 5L-13 -5L-8 -3L-4 -9L1 -4L6 -9L9 -3L16 -5L15 4L8 3L4 7L-2 3L-7 7Z', c),
  (c, g) => line(`M${-g - 1} 0H13`, 7, c),
  c => line('M-14 0H-2', 7, c) + line('M11 0H15', 7, c),
];
const white = (rx: number, ry: number): string =>
    `<ellipse rx="${rx}" ry="${ry}" fill="${PAPER}"/>`,
  pupil = (x: number, y: number, r: number): string =>
    `<circle class="pu" cx="${x}" cy="${y}" r="${r}" fill="${INK}" stroke="none"/>`;
const EYES: ((skin: string[]) => string)[] = [
  () => white(11, 11) + pupil(0, 0, 5),
  s => white(11, 11) + pupil(0, 4, 4.5) + P('M-11 1A11 11 0 0 1 11 1Z', s[1]),
  () => pupil(0, 0, 6),
  () => white(11, 11) + pupil(-5, 1, 4.5),
  () => white(13, 6) + pupil(0, 0, 4.5),
  () =>
    `<path d="M3 -10L6 -18M8 -7L15 -14M10 -2L19 -6" fill="none"/>` + white(11, 11) + pupil(0, 0, 5),
];
const NOSES: ((c: string) => string)[] = [
  c => `<circle r="7.5" fill="${c}"/>`,
  c => P('M-4 -26L-9 5Q0 16 9 5L4 -26', c),
  c => P('M-3 -24C17 -14 21 2 13 10C5 13 -7 13 -7 4', c),
  c => P('M0 -15L14 9H-14Z', c),
  c =>
    `<circle cx="-10" cy="3" r="6" fill="${c}"/><circle cx="10" cy="3" r="6" fill="${c}"/><circle r="10.5" fill="${c}"/>`,
  () => pupil(-5, 3, 3) + pupil(5, 3, 3),
];
const MOUTHS = [
  `<path d="M-19 -4Q0 17 19 -4" fill="none"/>`,
  `<path d="M-19 7Q0 -14 19 7" fill="none"/>`,
  `<path d="M-18 1H18" fill="none"/>`,
  `<path d="M-20 -6H20Q17 14 0 14Q-17 14 -20 -6Z" fill="${PAPER}"/><path d="M-7 -6V13M7 -6V13M-18 3H18" fill="none" stroke-width="2.5"/>`,
  `<ellipse rx="9" ry="11" fill="#7c1f35"/><ellipse cy="6" rx="5" ry="3.5" fill="#ff6fb5" stroke="none"/>`,
  `<path d="M-16 5Q8 8 18 -9" fill="none"/>`,
];
const OPEN =
    '<ellipse rx="10" ry="12" fill="#7c1f35"/><ellipse cy="7" rx="6" ry="3.5" fill="#ff6fb5" stroke="none"/>',
  SHUT = '<path d="M-13 1H13" fill="none"/>';
/** The lines on the wall behind a lineup. They're part of each drawing, so height can be judged. */
const RULER = `<g stroke="#c9bd86" stroke-width="3.5">${[...Array(13).keys()].map(i => `<path d="M0 ${-78 + i * 30}H200"/>`).join('')}</g>`;

export interface DrawOptions {
  /** The number on their card, in a lineup. */
  label?: number;
  /** What they're wearing in a memory, in place of stripes in front of the wall. */
  coat?: string;
  /** Extra attributes for the <svg>, to place it inside another. */
  frame?: string;
}

let uid = 0;
/** A suspect as SVG, 200 by 390 units with the crown of an average head at about y 56. */
export function drawFace(face: Face, { label, coat, frame = '' }: DrawOptions = {}): string {
  const f = { ...face };
  for (const [part, order] of Object.entries(DRAWN) as [Part, number[]][]) f[part] = order[f[part]];
  const h = HEADS[f.shape],
    s0 = SKIN[f.skin][f.skinTone],
    s = [s0, SKIN[f.skin][f.skinTone + 2] || shade(s0)],
    c = HAIR[f.hairColor][f.hairTone],
    id = 'h' + uid++,
    d = headPath(h),
    my = h.my;
  const gap = [16, 20, 24, 28, 33][f.eyeGap] * h.k,
    ez = [0.6, 0.8, 1, 1.2, 1.42][f.eyeSize],
    ey = 112,
    by = [-33, -28, -24, -20, -15][f.browY] + ey,
    nz = [0.6, 0.8, 1, 1.22, 1.48][f.noseSize],
    mz = [0.55, 0.77, 1, 1.22, 1.45][f.mouthSize];
  const bz = [0.62, 0.8, 1, 1.2, 1.42][f.browSize],
    fz = [0.6, 0.8, 1, 1.2, 1.42][f.facialSize],
    rz = [0.55, 0.77, 1, 1.28, 1.58][f.earSize],
    hz = [0.84, 0.92, 1, 1.07, 1.14][f.headSize],
    up = [22, 11, 0, -11, -22][f.height],
    neck = [-10, -5, 0, 8, 16][f.height],
    size = [0.88, 0.94, 1, 1.05, 1.1][f.build];
  const tilt = [-24, -12, 0, 12, 24][f.browTilt],
    joinY = by - gap * Math.sin((tilt * Math.PI) / 180);
  const [back, front] = HAIRS[f.hair](c, f.hairSize),
    hair = (g: string) => `<g transform="translate(100 ${h.top}) scale(${h.w / 58} 1)">${g}</g>`;
  const both = (g: [number, string, (q: number) => string]) =>
    [-1, 1]
      .map(
        q =>
          `<g transform="translate(${100 + q * gap} ${g[0]}) scale(${q} 1) ${g[1]}">${g[2](q)}</g>`
      )
      .join('');
  const mir = (g: string) => `<g>${g}</g><g transform="scale(-1 1)">${g}</g>`,
    at = (x: number, y: number, g: string, z = 1) =>
      `<g transform="translate(${x} ${y}) scale(${z})">${g}</g>`;
  const edge = [13, 7, 0, -6, -12][f.facialSize];
  const facial = [
    '',
    at(100, my - 14, mir(P('M0 -5C10 -9 25 -3 29 9C16 10 7 7 0 3', c)), fz),
    at(100, my - 13, mir(line('M1 0C14 8 28 8 32 -2C33 -10 24 -11 24 -5', 4, c)), fz),
    at(
      100,
      my + 15,
      P(`M-13 0Q0 5 13 0Q12 22 0 ${h.top + 190 - my > 60 ? 34 : 28}Q-12 22 -13 0Z`, c),
      fz
    ),
    `<g clip-path="url(#${id})"><path d="M0 ${124 + edge}C40 ${132 + edge} 54 ${146 + edge} 100 ${my - 14 + edge * 0.6}C146 ${146 + edge} 160 ${132 + edge} 200 ${124 + edge}V240H0Z" fill="${c}"/></g><ellipse cx="100" cy="${my + 1}" rx="${24 * mz}" ry="${13 * Math.max(mz, 0.8)}" fill="${s[0]}" stroke="none"/>`,
    `<g clip-path="url(#${id})" fill="${INK}" stroke="none">${[...Array(44).keys()]
      .map(i => {
        const x = 36 + (i % 11) * 12.8 + (Math.floor(i / 11) % 2) * 6,
          y = my - 8 + Math.floor(i / 11) * 10;
        return Math.abs(x - 100) < 26 * mz && y < my + 13
          ? ''
          : `<circle cx="${x}" cy="${y}" r="${[1, 1.5, 2, 2.6, 3.3][f.facialSize]}"/>`;
      })
      .join('')}</g>`,
    P(
      `M${100 - h.w} 128C${100 - h.w + 12} 146 ${100 - 34} ${my - 10} 100 ${my - 13}C${100 + 34} ${my - 10} ${100 + h.w - 12} 146 ${100 + h.w} 128C${100 + h.w + 10} ${my + 20} ${100 + 38} ${my + 52 * fz} 100 ${my + 62 * fz}C${100 - 38} ${my + 52 * fz} ${100 - h.w - 10} ${my + 20} ${100 - h.w} 128Z`,
      c
    ) +
      `<ellipse cx="100" cy="${my + 1}" rx="${24 * mz}" ry="${13 * Math.max(mz, 0.8)}" fill="${s[0]}" stroke="none"/>`,
  ][f.facial];
  const r = Math.min(18, gap - 1),
    ringY = 124 + 14 * rz + 5;
  const extra = [
    '',
    `<g fill="none" stroke-width="5"><circle cx="${100 - gap}" cy="${ey}" r="${r}"/><circle cx="${100 + gap}" cy="${ey}" r="${r}"/><path d="M${100 - gap + r} ${ey}H${100 + gap - r}M${100 - gap - r} ${ey}L${100 - h.w} ${ey - 4}M${100 + gap + r} ${ey}L${100 + h.w} ${ey - 4}"/></g>`,
    `<g clip-path="url(#${id})"><path d="M30 ${ey + 18}L${100 + gap} ${ey - 6}L190 ${ey - 34}" fill="none" stroke-width="5"/></g><ellipse cx="${100 + gap}" cy="${ey}" rx="17" ry="16" fill="${INK}"/>`,
    at(
      100 - 36 * h.k,
      142,
      `<path d="M-7 -12L6 12M-9 -2L3 -8M-4 7L8 1" fill="none" stroke-width="3.5"/>`
    ),
    `<circle cx="${100 + h.w + 5}" cy="${ringY}" r="8" fill="none" stroke-width="9"/><circle cx="${100 + h.w + 5}" cy="${ringY}" r="8" fill="none" stroke="#ffcb3d" stroke-width="4"/>`,
    `<circle cx="${100 + 32 * h.k}" cy="146" r="4.5" fill="${INK}" stroke="none"/>`,
    at(
      100 - 35 * h.k,
      143,
      `<g transform="rotate(-28)"><rect x="-15" y="-6" width="30" height="12" rx="6" fill="#ffe2bd" stroke-width="3"/><path d="M-4 -5V5M4 -5V5" stroke-width="2"/></g>`
    ),
  ][f.extra];
  // An open mouth shuts when it talks, and a shut one opens.
  const mouth = `<g class="m"><g class="main">${MOUTHS[f.mouth]}</g><g class="alt talk">${f.mouth === 3 || f.mouth === 4 ? SHUT : OPEN}</g><g class="alt yawn">${OPEN}</g></g>`;
  const head = (g: string) =>
    `<g transform="translate(100 ${196 - neck}) scale(${hz}) translate(-100 -196)"><g class="hd">${g}</g></g>`;
  return `<svg ${frame} viewBox="0 -90 200 390" overflow="visible" aria-hidden="true"><defs><clipPath id="${id}"><path d="${d}"/></clipPath></defs>${coat ? '' : RULER}
 <g class="lift" stroke="${INK}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(100 300) scale(${size}) translate(-100 ${up - 300})"><g class="fig"><g class="br">
 ${head(hair(back))}<path d="M80 ${170 - neck}V224H120V${170 - neck}" fill="${s[1]}"/><path d="M14 274C16 226 58 214 78 212Q100 230 122 212C142 214 184 226 186 274V430H14Z" fill="${coat ?? PAPER}"/>${coat ? '' : `<path d="M33 240H167M20 260H180M19 280H181M19 300H181M19 320H181M19 340H181M19 360H181M19 380H181" stroke-width="9"/>`}
 ${head(`${at(100 - h.w, 124, `<ellipse rx="11" ry="14" fill="${s[0]}"/>`, rz)}${at(100 + h.w, 124, `<ellipse rx="11" ry="14" fill="${s[0]}"/>`, rz)}
 <path d="${d}" fill="${s[0]}"/>${facial}${f.facial === 4 || f.facial === 5 ? `<path d="${d}" fill="none"/>` : ''}${both([ey, `scale(${ez})`, q => `<g class="e ${q < 0 ? 'l' : ''}" style="--d:${q}"><g class="main">${EYES[f.eyes](s)}</g><g class="alt lid"><path d="M-11 0Q0 7 11 0" fill="none"/></g></g>`])}${f.extra === 2 ? extra : ''}
 ${at(100, 134, NOSES[f.nose](s[1]), nz)}${at(100, my, mouth, mz)}${f.extra === 2 ? '' : extra}${hair(front)}
 ${both([by, `rotate(${tilt}) scale(${bz})`, () => BROWS[f.brows](c, gap / bz)])}${f.brows === 4 ? `<path d="M${100 - 6 * bz} ${joinY}H${100 + 5 * bz}" stroke="${c}" stroke-width="${7 * bz}"/>` : ''}`)}
 </g></g></g>${label ? `<rect class="card" x="66" y="250" width="68" height="46" rx="9" fill="#ffcb3d"/><text x="100" y="285" text-anchor="middle" font-family="Bagel Fat One,Baloo 2,sans-serif" font-size="34" fill="${INK}" stroke="none">${label}</text>` : ''}</g></svg>`;
}

/** Just the head and shoulders against the wall, behind bars if they've been caught. */
export function drawMugshot(face: Face, caught = false): string {
  const bars = [30, 65, 100, 135, 170].map(x => `<path d="M${x} -10V250"/>`).join('');
  return `<svg class="mugshot" viewBox="5 -5 190 240" aria-hidden="true"><path d="M0 -10H200V240H0Z" fill="#e9dfb4"/>${drawFace(face, { frame: 'x="0" y="-90" width="200" height="390"' })}${caught ? `<g stroke="${INK}" stroke-width="13">${bars}</g><g stroke="#9aa08a" stroke-width="7">${bars}</g>` : ''}</svg>`;
}

/** The suspect in the logo. */
export const LOGO_FACE: Face = {
  height: 2,
  build: 2,
  skin: 6,
  skinTone: 2,
  shape: 2,
  headSize: 2,
  earSize: 2,
  hair: 4,
  hairSize: 2,
  hairColor: 3,
  hairTone: 2,
  brows: 3,
  browSize: 2,
  browTilt: 1,
  browY: 2,
  eyes: 3,
  eyeSize: 2,
  eyeGap: 2,
  nose: 1,
  noseSize: 2,
  mouth: 3,
  mouthSize: 2,
  facial: 1,
  facialSize: 2,
  extra: 3,
};

// ---------------------------------------------------------------- fidgeting

type Act = 'breathe' | 'blink' | Exclude<Trait, ''>;
/** How long each lasts, then the shortest and longest rest before it comes round again, in seconds. */
const ACTS: Record<Act, [length: number, least: number, most: number]> = {
  breathe: [4.4, 2, 7],
  blink: [0.13, 2, 6],
  sway: [4.6, 4, 10],
  twitch: [0.45, 3, 8],
  shake: [1.5, 0.6, 2.2],
  talk: [1.6, 2, 6],
  shifty: [2.2, 3, 7],
  yawn: [2.4, 6, 12],
  chew: [2.1, 3, 7],
  wink: [0.4, 4, 9],
};

function keepUp(svg: Element, act: Act, first: boolean): void {
  const [length, least, most] = ACTS[act];
  const rest = (least + Math.random() * (most - least)) * (first ? Math.random() : 1);
  setTimeout(() => {
    // Gone from the page: this stops here.
    if (!svg.isConnected) return;
    svg.classList.add(`a-${act}`);
    setTimeout(() => {
      svg.classList.remove(`a-${act}`);
      keepUp(svg, act, false);
    }, length * 1000);
  }, rest * 1000);
}

/** Has a drawn suspect breathe, blink and show their trait now and then, until it leaves the page. */
export function enliven(svg: Element, trait: Trait = ''): void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  keepUp(svg, 'breathe', true);
  keepUp(svg, 'blink', true);
  if (trait) keepUp(svg, trait, true);
}
