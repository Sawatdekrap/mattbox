// The memories: a suspect somewhere out in the world, with something in the way. What each scene hides
// comes from src/game/mugshot/photos.ts, so the drawing and the rules agree.
import type { Face } from '../../src/game/mugshot/faces';
import type { Photo, Scene } from '../../src/game/mugshot/photos';
import {
  COVER_EDGES,
  coverStep,
  SCENES,
  STRIP_HEIGHT,
  STRIPS_TOP,
} from '../../src/game/mugshot/photos';
import { drawFace } from './face';

const INK = '#1b1d0e';
// A photo is 300 by 360. X and Y turn a point on the face into a point on the photo.
const S = 1.25,
  X = (x: number) => 150 + (x - 100) * S,
  Y = (y: number) => 190 + (y - 120) * S;

const box = (x: number, y: number, w: number, h: number, c: string, more = '') =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}" ${more}/>`;
const dot = (x: number, y: number, q: number, c: string, more = '') =>
  `<circle cx="${x}" cy="${y}" r="${q}" fill="${c}" ${more}/>`;
const shapeOf = (d: string, c: string, more = '') => `<path d="${d}" fill="${c}" ${more}/>`;
const OUT = `stroke="${INK}" stroke-width="5" stroke-linejoin="round"`;
const many = (n: number, g: (i: number) => string) => [...Array(n).keys()].map(g).join('');
const tree = (x: number, y: number, q: number, c: string) =>
  box(x - 5, y, 10, 70, '#8a6a45') +
  dot(x, y - 10, q, c) +
  dot(x - q * 0.7, y + 6, q * 0.7, c) +
  dot(x + q * 0.7, y + 6, q * 0.7, c);
const city = (c: string, lit: string, base: number) =>
  [
    [0, 120, 52],
    [48, 70, 44],
    [88, 140, 50],
    [134, 50, 48],
    [178, 110, 42],
    [216, 80, 46],
    [258, 130, 48],
  ]
    .map(
      ([x, y, w], n) =>
        box(x, y, w, base - y, c) +
        many(8, i =>
          box(
            x + 9 + (i % 2) * (w - 26),
            y + 14 + Math.floor(i / 2) * 26,
            9,
            13,
            (i * 5 + n * 3) % 4 ? lit : c
          )
        )
    )
    .join('');
const park = () =>
  box(0, 0, 300, 360, '#bfe6f2') +
  dot(245, 55, 24, '#fff3b8') +
  shapeOf('M0 210Q80 150 170 205T300 190V360H0Z', '#a9d98a') +
  tree(40, 150, 30, '#7fbf6a') +
  tree(262, 165, 26, '#7fbf6a') +
  shapeOf('M0 260Q150 220 300 262V360H0Z', '#8fcb72');
interface SceneArt {
  /** Finishes "Seen…". */
  name: string;
  coat: string;
  back: () => string;
  /** What's in the way, given where its edges are on the photo (for strips, the share covered). */
  front: (edge: number, other: number) => string;
}

export const SCENE_ART: Record<Scene, SceneArt> = {
  hedge: {
    name: 'Behind a hedge',
    coat: '#d9653b',
    back: park,
    front: y =>
      shapeOf(
        `M-10 370V${y + 8}` +
          many(8, i => `Q${i * 40 + 10} ${y - 16} ${i * 40 + 30} ${y + 8}`) +
          'V370Z',
        '#3d8a45',
        OUT
      ) + many(16, i => dot((i * 67) % 300, y + 34 + ((i * 41) % 120), 5, '#6cb865')),
  },
  menu: {
    name: 'Reading the menu',
    coat: '#5d76c4',
    back: () =>
      box(0, 0, 300, 360, '#f0c99a') +
      box(24, 40, 110, 130, '#bfe6f2') +
      box(166, 40, 110, 130, '#bfe6f2') +
      box(0, 250, 300, 110, '#c98f5a') +
      many(
        3,
        i =>
          box(48 + i * 100, 0, 4, 30, '#6b4526') +
          shapeOf(`M${30 + i * 100} 46L${50 + i * 100} 24L${70 + i * 100} 46Z`, '#d9483b')
      ),
    front: y =>
      box(48, y, 204, 380, '#fff7e3', `rx="8" ${OUT}`) +
      box(68, y + 20, 70, 10, '#d9483b') +
      many(7, i => box(68, y + 44 + i * 18, 90 + ((i * 37) % 70), 6, '#cdbf95')) +
      many(2, i => box(i ? 232 : 36, y + 56, 32, 46, '#f4b98a', `rx="14" ${OUT}`)),
  },
  bus: {
    name: 'On the bus',
    coat: '#7b5ab8',
    back: () =>
      box(0, 0, 300, 360, '#7fb7c9') +
      box(0, 40, 300, 8, '#5a8fa1') +
      box(40, 150, 54, 220, '#476f80', 'rx="12"') +
      box(214, 150, 54, 220, '#476f80', 'rx="12"') +
      many(
        4,
        i =>
          box(40 + i * 70, 46, 5, 26, '#d7e6ea') +
          dot(42 + i * 70, 78, 9, 'none', 'stroke="#d7e6ea" stroke-width="5"')
      ),
    front: y =>
      shapeOf(
        `M-5 -5H305V365H-5ZM34 22Q18 22 18 38V${y - 16}Q18 ${y} 34 ${y}H266Q282 ${y} 282 ${y - 16}V38Q282 22 266 22Z`,
        '#d9382f',
        `fill-rule="evenodd" ${OUT}`
      ) +
      box(-5, y + 26, 310, 14, '#fff7e3', OUT) +
      dot(60, 352, 34, '#33343a', OUT) +
      dot(240, 352, 34, '#33343a', OUT),
  },
  rain: {
    name: 'In the rain',
    coat: '#e0a92e',
    back: () =>
      box(0, 0, 300, 360, '#8fa3b8') +
      city('#6d8299', '#e8dfa6', 320) +
      box(0, 300, 300, 60, '#5f7186') +
      many(
        26,
        i =>
          `<path d="M${(i * 53) % 300} ${(i * 83) % 340}l-6 18" stroke="#d3e2ee" stroke-width="3"/>`
      ),
    front: y =>
      `<path d="M262 ${y - 20}V380" stroke="${INK}" stroke-width="13"/><path d="M262 ${y - 20}V380" stroke="#8a6a45" stroke-width="5"/>` +
      shapeOf(
        `M-30 ${y}Q0 ${y - 170} 150 ${y - 180}T330 ${y}Q300 ${y - 22} 270 ${y}Q240 ${y - 22} 210 ${y}Q180 ${y - 22} 150 ${y}Q120 ${y - 22} 90 ${y}Q60 ${y - 22} 30 ${y}Q0 ${y - 22} -30 ${y}Z`,
        '#c93a6b',
        OUT
      ) +
      `<path d="M90 ${y}Q100 ${y - 120} 150 ${y - 180}Q200 ${y - 120} 210 ${y}" fill="none" ${OUT}/>`,
  },
  party: {
    name: 'At a party',
    coat: '#2f8f8a',
    back: () =>
      box(0, 0, 300, 360, '#f6b7c9') +
      many(9, i =>
        shapeOf(
          `M${i * 36 - 6} ${130 + Math.sin(i) * 8}h30l-15 28Z`,
          ['#ffcb3d', '#5fc7c0', '#d9483b'][i % 3]
        )
      ) +
      many(24, i =>
        box((i * 71) % 300, 170 + ((i * 47) % 180), 7, 7, ['#ffcb3d', '#fff7e3', '#8446c9'][i % 3])
      ),
    front: y =>
      box(-5, -5, 310, Math.max(0, y - 60), '#f6b7c9') +
      many(7, i => {
        const x = [10, 62, 116, 168, 222, 276, 140][i],
          q = 40,
          cy = i === 6 ? y - 86 : y - 38 - (i % 2) * 6;
        return (
          `<path d="M${x} ${cy + q}Q${x + 8} ${cy + 90} ${x - 4} 380" stroke="${INK}" stroke-width="2.5" fill="none" opacity=".5"/>` +
          `<ellipse cx="${x}" cy="${cy}" rx="34" ry="${q}" fill="${['#ff5da2', '#ffcb3d', '#3a9be0', '#7fcf5a', '#ff8a3d', '#9a62d8', '#e6473c'][i]}" ${OUT}/><path d="M${x - 14} ${cy - 18}q4 -10 14 -12" stroke="#fff7e3" stroke-width="5" fill="none"/>`
        );
      }),
  },
  thumb: {
    name: 'Thumb over the lens',
    coat: '#4f8fd0',
    back: () =>
      box(0, 0, 300, 360, '#a9e0f5') +
      box(0, 190, 300, 60, '#3fa9c9') +
      box(0, 240, 300, 120, '#f5dc9c') +
      dot(50, 60, 26, '#fff3b8') +
      shapeOf('M210 190l30 -60 4 60Z', '#fff7e3') +
      box(200, 188, 56, 10, '#d9483b'),
    front: y =>
      shapeOf(
        `M-20 -20H320V${y - 70}Q318 ${y + 2} 190 ${y}Q40 ${y + 2} -20 ${y - 46}Z`,
        '#e89a78'
      ) +
      shapeOf(
        `M330 -20V${y - 90}Q300 ${y - 30} 205 ${y - 26}Q120 ${y - 34} 130 ${y - 150}Z`,
        '#f7c3ae'
      ),
  },
  tree: {
    name: 'Behind a tree',
    coat: '#c4473a',
    back: park,
    front: x =>
      shapeOf(`M${x} -10Q${x + 12} 90 ${x} 190T${x - 6} 370H320V-10Z`, '#8a5a35', OUT) +
      many(
        7,
        i =>
          `<path d="M${x + 28 + ((i * 31) % 70)} ${20 + i * 50}q8 16 0 34" stroke="#5e3a1f" stroke-width="6" fill="none" stroke-linecap="round"/>`
      ) +
      dot(x + 70, 175, 15, '#5e3a1f') +
      many(5, i => dot(x + 10 + i * 45, -4, 30, '#4f9a4c', OUT)),
  },
  corner: {
    name: 'Round the corner',
    coat: '#3f9b74',
    back: () =>
      box(0, 0, 300, 360, '#2f3a66') +
      dot(60, 50, 20, '#fff3b8') +
      city('#46548a', '#ffd86b', 330) +
      box(0, 310, 300, 50, '#242c4f'),
    front: x =>
      box(x, -5, 320, 380, '#b5583f', OUT) +
      many(12, r =>
        many(6, i =>
          box(
            x + 5 + i * 46 - (i > 0 ? (r % 2) * 20 : 0),
            r * 31 + 3,
            i === 0 && r % 2 ? 20 : 40,
            24,
            '#cf7355',
            'rx="3"'
          )
        )
      ),
  },
  passerby: {
    name: 'Someone walked past',
    coat: '#8a63c9',
    back: () =>
      box(0, 0, 300, 360, '#f3e3b8') +
      many(
        4,
        i =>
          box(12 + i * 74, 60, 56, 110, ['#d98a5a', '#7fb7c9', '#c9a3d9', '#9cc58a'][i]) +
          shapeOf(`M${8 + i * 74} 60h64l-6 24h-52Z`, '#fff7e3')
      ) +
      box(0, 270, 300, 90, '#cbb98a'),
    front: x =>
      shapeOf(
        `M${x + 4} 380Q${x} 270 ${x + 44} 240Q${x - 2} 220 ${x} 130Q${x + 4} 24 ${x + 96} 20H330V380Z`,
        '#4a3f5e',
        OUT
      ) +
      shapeOf(
        `M${x - 2} 116Q${x + 4} 6 ${x + 110} 4H330V96Q${x + 90} 84 ${x - 2} 116Z`,
        '#d9a02e',
        OUT
      ),
  },
  lift: {
    name: 'Lift doors closing',
    coat: '#d9822e',
    back: () =>
      box(0, 0, 300, 360, '#e6c98f') +
      box(60, 40, 180, 250, '#f3dfb3') +
      box(60, 220, 180, 8, '#a98446') +
      box(0, 300, 300, 60, '#a34a3a'),
    front: (a, b) =>
      box(-10, -10, a + 10, 390, '#a9b3bd', OUT) +
      box(b, -10, 320, 390, '#a9b3bd', OUT) +
      box(a - 16, -10, 8, 390, '#8591a0') +
      box(b + 8, -10, 8, 390, '#8591a0') +
      box(-10, -10, 320, 40, '#6a7583', OUT) +
      box(122, 0, 56, 24, INK, 'rx="5"') +
      `<text x="150" y="20" text-anchor="middle" font-family="Bagel Fat One,sans-serif" font-size="20" fill="#ff5a4e">13</text>`,
  },
  curtains: {
    name: 'Through the curtains',
    coat: '#3a78c2',
    back: () => box(0, 0, 300, 360, '#3f3a63') + dot(150, 190, 150, '#6d63a0'),
    front: (a, b) =>
      [
        [-10, a],
        [b, 310],
      ]
        .map(
          ([l, m], n) =>
            shapeOf(
              n
                ? `M${l} -10Q${l + 10} 180 ${l - 4} 380H320V-10Z`
                : `M-20 -10H${m}Q${m - 10} 180 ${m + 4} 380H-20Z`,
              '#b8293d',
              OUT
            ) +
            many(
              4,
              i =>
                `<path d="M${n ? l + 24 + i * 28 : m - 24 - i * 28} 30Q${n ? l + 32 + i * 28 : m - 32 - i * 28} 180 ${n ? l + 22 + i * 28 : m - 22 - i * 28} 370" stroke="#8c1a2e" stroke-width="7" fill="none"/>`
            )
        )
        .join('') + box(-10, -10, 320, 34, '#ffcb3d', OUT),
  },
  blinds: {
    name: 'Behind the blinds',
    coat: '#a34a6b',
    back: () =>
      box(0, 0, 300, 360, '#ffdf9a') +
      box(200, 60, 70, 90, '#f2b95f') +
      box(222, 150, 8, 140, '#a9793a'),
    front: c =>
      many(14, i => {
        const y = Y(STRIPS_TOP + i * STRIP_HEIGHT);
        return box(-5, y, 310, STRIP_HEIGHT * S * c, '#dfe7ea', `stroke="${INK}" stroke-width="3"`);
      }) +
      box(56, -5, 4, 380, '#8c989e') +
      box(240, -5, 4, 380, '#8c989e'),
  },
};

function front(photo: Photo): string {
  const step = coverStep(photo.level),
    { front: draw } = SCENE_ART[photo.scene];
  switch (SCENES[photo.scene]) {
    case 'bottom':
      return draw(Y(COVER_EDGES.bottom[step]), 0);
    case 'top':
      return draw(Y(COVER_EDGES.top[step]), 0);
    case 'side':
      return draw(X(COVER_EDGES.side[step]), 0);
    case 'sides':
      return draw(X(COVER_EDGES.sides[step][0]), X(COVER_EDGES.sides[step][1]));
    case 'strips':
      return draw(COVER_EDGES.strips[step], 0);
  }
}

let uid = 0;
/** A memory as SVG. `face` should be without its decoration (photoFace in the rules). */
export function drawPhoto(face: Face, photo: Photo): string {
  const { name, coat, back } = SCENE_ART[photo.scene],
    id = `ph${uid++}`;
  const frame = `x="${X(0)}" y="${Y(-90)}" width="${200 * S}" height="${390 * S}"`;
  const cover = photo.flip
    ? `<g transform="translate(300 0) scale(-1 1)">${front(photo)}</g>`
    : front(photo);
  return `<svg viewBox="0 0 300 360" role="img" aria-label="${name}"><defs><clipPath id="${id}"><path d="M0 0H300V360H0Z"/></clipPath></defs><g clip-path="url(#${id})">${back()}${drawFace(face, { coat, frame })}${cover}</g></svg>`;
}
