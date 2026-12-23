import { GauntletGame } from './gauntlet/game';
import type { PartyGame } from './party';
import type { PartyKind } from './protocol';
import { leaseWobbleDictionary } from './wobble/dictionary';
import { WobbleGame } from './wobble/game';

export interface PartyGameHooks {
  /** The party's code, which players enter it with. */
  code: string;
  /** The game calls this when its player count changes, so the lobby list can be updated. */
  onPlayersChanged: () => void;
}

/** Creates the rules for each kind of party game. Add new kinds here and to PARTY_KINDS. */
const FACTORIES: Record<PartyKind, (hooks: PartyGameHooks) => PartyGame> = {
  wobble: ({ onPlayersChanged }) => {
    const { dictionary, release } = leaseWobbleDictionary();
    return new WobbleGame({ dictionary, onPlayersChanged, onStop: release });
  },
  gauntlet: ({ onPlayersChanged }) => new GauntletGame({ onPlayersChanged }),
};

export function createPartyGame(kind: PartyKind, hooks: PartyGameHooks): PartyGame {
  return FACTORIES[kind](hooks);
}
