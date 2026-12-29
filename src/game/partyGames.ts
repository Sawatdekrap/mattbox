import { FuseGame } from './fuse/game';
import { GauntletGame } from './gauntlet/game';
import { MugshotGame } from './mugshot/game';
import type { PartyGame } from './party';
import type { PartyKind } from './protocol';
import { SlapdashGame } from './slapdash/game';
import { SquiggleGame } from './squiggle/game';
import type { DictionaryLease } from './wobble/dictionary';
import { WobbleGame } from './wobble/game';

export interface PartyGameHooks {
  /** The party's code, which players enter it with. */
  code: string;
  /** The game calls this when its player count changes, so the lobby list can be updated. */
  onPlayersChanged: () => void;
}

/** What the games need from where they run: the Node server reads files, a browser fetches. */
export interface PartyGameSources {
  /** Wobble's dictionary, which Fuse uses too, held until the game stops. */
  leaseWobbleDictionary(): DictionaryLease;
}

export type CreatePartyGame = (kind: PartyKind, hooks: PartyGameHooks) => PartyGame;

/** Creates the rules for each kind of party game. Add new kinds here and to PARTY_KINDS. */
export function partyGameFactory(sources: PartyGameSources): CreatePartyGame {
  const factories: Record<PartyKind, (hooks: PartyGameHooks) => PartyGame> = {
    wobble: ({ onPlayersChanged }) => {
      const { dictionary, release } = sources.leaseWobbleDictionary();
      return new WobbleGame({ dictionary, onPlayersChanged, onStop: release });
    },
    gauntlet: ({ onPlayersChanged }) => new GauntletGame({ onPlayersChanged }),
    fuse: ({ onPlayersChanged }) => {
      const { dictionary, release } = sources.leaseWobbleDictionary();
      return new FuseGame({ dictionary, onPlayersChanged, onStop: release });
    },
    slapdash: ({ onPlayersChanged }) => new SlapdashGame({ onPlayersChanged }),
    mugshot: ({ onPlayersChanged }) => new MugshotGame({ onPlayersChanged }),
    squiggle: ({ onPlayersChanged }) => new SquiggleGame({ onPlayersChanged }),
  };
  return (kind, hooks) => factories[kind](hooks);
}
