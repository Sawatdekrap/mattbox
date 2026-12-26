/**
 * Plays a minigame's tutorial on a phone. The minigame underneath is the real one, run on a clock
 * the script controls and played by drawn hands. On top, everything but what matters is dimmed,
 * and a card says what to do. Every tutorial goes through here, so they all look and move alike.
 */
import { MINIGAMES, threshold } from '../../../src/game/gauntlet/minigames';
import { tutorialSteps } from '../../../src/game/gauntlet/tutorials';
import type { TutorialId } from '../../../src/game/gauntlet/tutorials';
import { el, replay, svg, svgEl } from '../common';
import { everyFrame } from '../games/context';
import type { RunningGame } from '../games/context';
import { cross } from './art';
import { gestureLayer } from './gestureLayer';
import { fingerAt, frameAt } from './gestures';
import type { Touch } from './gestures';
import { clockAt, spotOpen, stepAt } from './script';
import type { Anchor, Box, Spot } from './script';
import { SCRIPTS } from './index';
import './tutorial.css';

export interface TutorialOptions {
  game: TutorialId;
  /** When it began, on the same clock as now(). A phone that joins late picks up part way in. */
  startsAt: number;
  now(): number;
}

/** A touch this late, such as after the phone was asleep, is dropped, as its target has moved on. */
const LATE_MS = 300;
/** The gap between the card and what's lit. */
const CARD_GAP = 22;

/**
 * When the minigame thinks its round ends: long after any tutorial. Not Infinity, as some set a
 * timer for it, and a timer that long goes off at once.
 */
const NEVER_MS = 1_000_000_000;
const BOX_CORNER = 18;
/** Fingers on the drawn hands, numbered well clear of real ones. */
const POINTER_ID = 9000;

let masks = 0;

interface Light {
  spot: Spot;
  hole: SVGRectElement;
  ring: SVGRectElement;
  badge: SVGSVGElement | null;
}

const middleOf = (box: Box): [number, number] => [box.x + box.width / 2, box.y + box.height / 2];

/** Sends a pointer event to the minigame, as if a finger had made it. */
function send(target: Element, type: string, pointerId: number, [x, y]: readonly [number, number]) {
  target.dispatchEvent(
    new PointerEvent(type, {
      pointerId,
      pointerType: 'touch',
      isPrimary: true,
      clientX: x,
      clientY: y,
      bubbles: true,
      cancelable: true,
    })
  );
}

export function runTutorial(root: HTMLElement, options: TutorialOptions): RunningGame {
  const { game, startsAt, now } = options;
  const steps = tutorialSteps(game);
  const script = SCRIPTS[game]();

  // The same frame as the real thing: the title bar, the time bar and the stage.
  const stage = el('div', `stage game-${game}`);
  const header = el(
    'header',
    'play-hud',
    el('span', 'play-title', MINIGAMES[game].title),
    el('span', 'tut-tag', 'How to play')
  );
  const timebar = el('div', 'timebar', el('i'));

  masks += 1;
  const maskId = `tut-mask-${masks}`;
  const shade = svg('<svg></svg>', 'tut-shade');
  const mask = svgEl('mask', { id: maskId, maskUnits: 'userSpaceOnUse' });
  const holes = svgEl('g');
  const rings = svgEl('g');
  mask.append(svgEl('rect', { width: '100%', height: '100%', fill: '#fff' }), holes);
  shade.append(
    mask,
    svgEl('rect', { class: 'dim', width: '100%', height: '100%', mask: `url(#${maskId})` }),
    rings
  );
  const title = el('b');
  const text = el('span');
  const dots = steps.map(() => el('i'));
  const card = el('div', 'tut-card', title, text, el('div', 'tut-dots', ...dots));
  const hands = gestureLayer();
  const handSheet = svg('<svg></svg>', 'tut-hands');
  handSheet.append(hands.node);
  const overlay = el('div', 'tut-overlay', shade, card, handSheet);
  const frame = el('div', 'tut', header, timebar, stage, overlay);
  root.prepend(frame);

  let clock = clockAt(script.steps[steps[0].id].clock, 0);
  const running = script.run({
    stage,
    game,
    // The script brings its own plan, so the round's own settings don't come into it.
    seed: 0,
    level: 0,
    threshold: threshold(game, 0),
    startsAt: 0,
    endsAt: NEVER_MS,
    now: () => clock,
    report() {},
    event() {},
  });

  let shown = -1;
  let lights: Light[] = [];
  /** Touches that have started, by their place in the step, and what each landed on until it ends. */
  const begun = new Set<number>();
  const fingers = new Map<number, Element>();
  let lastSpots = new Map<number, readonly [number, number]>();
  /**
   * Touches that have landed, with their places fixed from then on. A drag that starts on a box
   * would otherwise start wherever the box has been dragged to.
   */
  const fixed = new Map<number, Touch>();

  const light = (spot: Spot): Light => {
    const hole = svgEl('rect', { fill: '#000' });
    const ring = svgEl('rect', { class: `ring ${spot.tone}` });
    holes.append(hole);
    rings.append(ring);
    const badge = spot.tone === 'dont' ? cross() : null;
    if (badge) rings.append(badge);
    return { spot, hole, ring, badge };
  };

  /**
   * Puts the card next to everything the step lights up, on whichever side has more room. If it has
   * to go up over the title bar, it's narrower, to leave the skip button clear.
   */
  const placeCard = (index: number) => {
    const area = overlay.getBoundingClientRect();
    const boxes = script.steps[steps[index].id].spots.flatMap(spot => spot.on(stage) ?? []);
    const top = Math.min(area.bottom, ...boxes.map(box => box.y)) - area.y;
    const bottom = Math.max(area.y, ...boxes.map(box => box.y + box.height)) - area.y;
    const above = top > area.height - bottom;
    const place = () => {
      const y = above ? top - CARD_GAP - card.offsetHeight : bottom + CARD_GAP;
      return Math.max(8, Math.min(area.height - card.offsetHeight - 8, y));
    };
    card.classList.remove('beside-skip');
    card.classList.toggle('beside-skip', place() < header.offsetHeight);
    card.style.top = `${place()}px`;
  };

  const showStep = (index: number) => {
    shown = index;
    // A finger still down when the step ends comes up.
    for (const [finger, target] of fingers)
      send(target, 'pointerup', POINTER_ID + finger, lastSpots.get(finger)!);
    fingers.clear();
    lastSpots = new Map();
    begun.clear();
    fixed.clear();
    title.textContent = steps[index].title;
    text.textContent = steps[index].text;
    for (const [dot, mark] of dots.entries()) mark.classList.toggle('on', dot <= index);
    holes.replaceChildren();
    rings.replaceChildren();
    lights = script.steps[steps[index].id].spots.map(light);
    placeCard(index);
    replay(card, 'pop-in');
  };

  const drawLight = ({ spot, hole, ring, badge }: Light, ms: number, area: DOMRect) => {
    const box = spot.on(stage);
    const open = box ? spotOpen(spot, ms) : 0;
    ring.style.opacity = String(open);
    // Something that has gone, such as a button that hides once tapped, leaves no light behind.
    hole.style.opacity = box ? '1' : '0';
    if (badge) badge.style.opacity = String(open);
    if (!box) return;
    const [x, y] = middleOf(box);
    const [width, height] = [box.width * open, box.height * open];
    const round = spot.shape === 'box' ? BOX_CORNER : Infinity;
    for (const shape of [hole, ring]) {
      shape.setAttribute('x', String(x - area.x - width / 2));
      shape.setAttribute('y', String(y - area.y - height / 2));
      shape.setAttribute('width', String(width));
      shape.setAttribute('height', String(height));
      shape.setAttribute('rx', String(Math.min(round, width / 2, height / 2)));
    }
    // On the ring's shoulder, up and to the right.
    badge?.setAttribute('x', String(x - area.x + width * 0.35 - 22));
    badge?.setAttribute('y', String(y - area.y - height * 0.35 - 22));
  };

  /** Finds where each touch is now. One whose place isn't on screen is left out. */
  const locate = (touches: readonly Touch<Anchor>[]): (Touch | null)[] =>
    touches.map((on, finger) => {
      const landed = fixed.get(finger);
      if (landed) return landed;
      const path = on.path.flatMap(anchor => {
        const box = anchor(stage);
        return box ? [middleOf(box)] : [];
      });
      return path.length === on.path.length ? { ...on, path } : null;
    });

  /** Does to the minigame what the drawn fingers are doing. */
  const touchGame = (on: Touch, finger: number, ms: number) => {
    const pointerId = POINTER_ID + finger;
    const at = fingerAt(on, Math.min(ms, on.up));
    if (ms >= on.down && !begun.has(finger)) {
      begun.add(finger);
      fixed.set(finger, on);
      if (ms - on.down > LATE_MS) return;
      const target = document.elementsFromPoint(...at).find(node => stage.contains(node));
      if (!target) return;
      fingers.set(finger, target);
      lastSpots.set(finger, at);
      send(target, 'pointerdown', pointerId, at);
    }
    const target = fingers.get(finger);
    if (!target) return;
    const last = lastSpots.get(finger)!;
    if (Math.hypot(at[0] - last[0], at[1] - last[1]) > 0.5) {
      send(target, 'pointermove', pointerId, at);
      lastSpots.set(finger, at);
    }
    if (ms < on.up) return;
    fingers.delete(finger);
    send(target, 'pointerup', pointerId, at);
    // A real tap clicks too, which is what plain buttons listen for.
    if (on.kind === 'tap') target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  };

  const draw = () => {
    const at = stepAt(steps, now() - startsAt);
    if (at.index !== shown) showStep(at.index);
    const step = script.steps[steps[at.index].id];
    clock = clockAt(step.clock, at.ms);
    const area = overlay.getBoundingClientRect();
    for (const lit of lights) drawLight(lit, at.ms, area);
    const touches = locate(step.hand);
    for (const [finger, on] of touches.entries()) if (on) touchGame(on, finger, at.ms);
    hands.draw(
      frameAt(
        touches.flatMap(on =>
          on ? [{ ...on, path: on.path.map(([x, y]) => [x - area.x, y - area.y] as const) }] : []
        ),
        at.ms
      )
    );
  };
  const stop = everyFrame(draw);
  const onResize = () => shown >= 0 && placeCard(shown);
  addEventListener('resize', onResize);
  // Nothing may be tapped through the overlay.
  overlay.addEventListener('pointerdown', event => event.preventDefault());

  return {
    destroy() {
      stop();
      removeEventListener('resize', onResize);
      running.destroy();
      frame.remove();
    },
  };
}
