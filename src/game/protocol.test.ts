import { describe, expect, it } from 'vitest';
import { parseClientMessage } from './protocol';

describe('parseClientMessage', () => {
  it('parses lobby messages and coerces a non-string name to empty', () => {
    expect(parseClientMessage('{"type":"host-party","kind":"wobble","gameName":"Words"}')).toEqual({
      type: 'host-party',
      kind: 'wobble',
      gameName: 'Words',
    });
    expect(parseClientMessage('{"type":"host-party","kind":"gauntlet","gameName":7}')).toEqual({
      type: 'host-party',
      kind: 'gauntlet',
      gameName: '',
    });
    expect(parseClientMessage('{"type":"leave"}')).toEqual({ type: 'leave' });
    expect(parseClientMessage('{"type":"end-party"}')).toEqual({ type: 'end-party' });
  });

  it('parses entering a party, keeping a host token only for big screens', () => {
    expect(
      parseClientMessage('{"type":"enter-party","code":"bc-df","role":"host","hostToken":"abc"}')
    ).toEqual({ type: 'enter-party', code: 'BCDF', role: 'host', hostToken: 'abc' });
    expect(parseClientMessage('{"type":"enter-party","code":"BCDF","role":"host"}')).toEqual({
      type: 'enter-party',
      code: 'BCDF',
      role: 'host',
      hostToken: '',
    });
    expect(
      parseClientMessage('{"type":"enter-party","code":"BCDF","role":"x","hostToken":"abc"}')
    ).toEqual({ type: 'enter-party', code: 'BCDF', role: 'player' });
  });

  it.each([
    'not json',
    'null',
    '"leave"',
    '{"type":"other"}',
    '{"type":"host-party"}',
    '{"type":"host-party","kind":"chess"}',
    '{"type":"host-party","kind":"toString"}',
    '{"type":"enter-party","code":"TOOLONG","role":"player"}',
    '{"type":"party","data":[1]}',
  ])('rejects %s', raw => {
    expect(parseClientMessage(raw)).toBeUndefined();
  });
});
