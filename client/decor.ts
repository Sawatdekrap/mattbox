/**
 * Faint shapes from the games (dice, hearts, stars, letter tiles) drifting slowly up behind the
 * landing page, so the stage isn't flat. Purely decoration: our own static SVG, no player text.
 * The motion is `drift` in landing.css; with reduced motion they just sit where they're scattered.
 */

const SHAPES = [
  // A die with pips.
  `<rect x="3" y="3" width="18" height="18" rx="5"/>
   <g class="cut"><circle cx="8" cy="8" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="16" cy="16" r="1.7"/></g>`,
  // A heart.
  `<path d="M12 20 C3 13.5 3 6 8.2 6 C10.2 6 11.4 7.4 12 8.6 C12.6 7.4 13.8 6 15.8 6 C21 6 21 13.5 12 20 Z"/>`,
  // A star.
  `<path d="M12 2.5 L14.8 8.6 L21.4 9.3 L16.4 13.8 L17.8 20.3 L12 17 L6.2 20.3 L7.6 13.8 L2.6 9.3 L9.2 8.6 Z"/>`,
  // A letter tile.
  `<rect x="3" y="3" width="18" height="18" rx="5"/><text x="12" y="17" class="cut">A</text>`,
  // A balloon.
  `<ellipse cx="12" cy="10" rx="7" ry="8.5"/><path d="M10.5 18.5 L13.5 18.5 L12 16.5 Z"/>`,
  // A ring.
  `<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="4"/>`,
];

const COUNT = 16;

export function scatterDrift(layer: HTMLElement): void {
  for (let index = 0; index < COUNT; index += 1) {
    const shape = document.createElement('div');
    shape.className = `drifter tint-${index % 3}`;
    const seconds = 34 + random() * 26;
    const style = shape.style;
    style.left = `${((index + random() * 0.8) / COUNT) * 100}%`;
    style.setProperty('--size', `${2.2 + random() * 2.6}rem`);
    style.setProperty('--start', `${random() * 100}dvh`);
    style.setProperty('--spin', `${(random() < 0.5 ? -1 : 1) * (90 + random() * 180)}deg`);
    style.setProperty('--sway', `${(random() - 0.5) * 6}rem`);
    style.animationDuration = `${seconds.toFixed(1)}s`;
    // Already partway through, so the screen starts full rather than filling from the bottom.
    style.animationDelay = `${(-random() * seconds).toFixed(1)}s`;
    shape.innerHTML = `<svg viewBox="0 0 24 24">${SHAPES[index % SHAPES.length]}</svg>`;
    layer.append(shape);
  }
}

/** Where things drift is only decoration, so plain Math.random is fine. */
function random(): number {
  // eslint-disable-next-line sonarjs/pseudo-random -- decoration only
  return Math.random();
}
