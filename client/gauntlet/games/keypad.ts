import { buzz, el, replay, sound } from '../common';

export interface Keypad {
  element: HTMLElement;
  /** The digits typed so far. */
  value(): string;
  clear(): void;
  /** Ignores taps while off, such as after the answer is in. */
  setEnabled(enabled: boolean): void;
}

interface KeypadOptions {
  maxDigits?: number;
  /** Called after every digit or backspace. */
  onChange?(value: string): void;
  /** Called with the digits when the tick is tapped. Not called while nothing's typed. */
  onEnter(value: string): void;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'enter'] as const;

/**
 * A big phone keypad for typing numbers: 1 to 9, backspace, 0 and a tick. Keys react on
 * pointerdown, not click, so fast thumbs aren't slowed by the click delay. The caller shows the
 * value wherever it likes, from onChange.
 */
export function keypad({ maxDigits = 4, onChange, onEnter }: KeypadOptions): Keypad {
  let value = '';
  let enabled = true;
  const element = el('div', 'keypad');
  const change = () => onChange?.(value);
  for (const key of KEYS) {
    let label: string = key;
    if (key === 'back') label = '⌫';
    else if (key === 'enter') label = '✓';
    const button = el(
      'button',
      `key key-${key === 'back' || key === 'enter' ? key : 'digit'}`,
      label
    );
    button.type = 'button';
    button.addEventListener('pointerdown', event => {
      event.preventDefault();
      if (!enabled) return;
      replay(button, 'pressed');
      if (key === 'back') {
        value = value.slice(0, -1);
        sound.blip(-5);
        change();
      } else if (key === 'enter') {
        if (!value) return;
        buzz(12);
        onEnter(value);
      } else if (value.length < maxDigits) {
        value = value === '0' ? key : value + key;
        sound.blip(Number(key));
        buzz(6);
        change();
      }
    });
    element.append(button);
  }
  return {
    element,
    value: () => value,
    clear() {
      value = '';
      change();
    },
    setEnabled(on) {
      enabled = on;
      element.classList.toggle('off', !on);
    },
  };
}
