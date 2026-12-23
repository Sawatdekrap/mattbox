import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * A big screen runs the game rules in the browser (client/party/localHost.ts), so everything under
 * src/game must work there too. The client typecheck can't catch Node APIs, because Vite's types
 * pull in Node's, so this checks the source for them instead.
 */
const NODE_ONLY = new Set(['server.ts', path.join('wobble', 'dictionaryFile.ts')]);
const FORBIDDEN: [RegExp, string][] = [
  [/from '(node:[^']+|ws|express|bunyan)'/, 'a Node-only import'],
  // timers.ts's unref() helper calls it only where it exists.
  [/(?<!\btimer)\.unref\(\)/, "timer.unref() (use unref() from './timers')"],
  [/\bBuffer\b/, 'Buffer (use Uint8Array)'],
  [/\bprocess\./, 'process'],
  [/\bNodeJS\./, 'NodeJS types (use ReturnType<typeof setTimeout>)'],
  [/\b__dirname\b/, '__dirname'],
  [/from '\.\.\/logger'|from '\.\.\/\.\.\/logger'/, 'the Node logger'],
];

function sources(dir: string, base = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full, base);
    const relative = path.relative(base, full);
    return entry.name.endsWith('.ts') &&
      !entry.name.endsWith('.test.ts') &&
      !NODE_ONLY.has(relative)
      ? [relative]
      : [];
  });
}

describe('game code', () => {
  const root = __dirname;
  it.each(sources(root))('%s runs in a browser', file => {
    const text = readFileSync(path.join(root, file), 'utf8');
    for (const [pattern, what] of FORBIDDEN) {
      expect(pattern.test(text), `${file} uses ${what}`).toBe(false);
    }
  });
});
