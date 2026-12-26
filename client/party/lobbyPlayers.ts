import './lobbyPlayers.css';

/** What every game's players have in common. */
interface LobbyPlayer {
  id: string;
  name: string;
  connected: boolean;
}

export interface LobbyPlayersOptions<P extends LobbyPlayer> {
  /** Draws the player: their icon, then their name in a .nm. */
  draw(look: HTMLElement, player: P): void;
  /** Someone's tile has just been added. */
  added(tile: HTMLElement, player: P): void;
  /** The host chose to kick this player. */
  kick(id: string): void;
  /** A tile was picked or let go, which can change its size. */
  resized?(): void;
}

interface Tile {
  tile: HTMLElement;
  look: HTMLElement;
  pick: HTMLButtonElement;
}

/**
 * The players in the big screen's lobby, the same in every game. Clicking one picks them, connected or
 * not, and shows a Kick button on their tile. Clicking them again lets them go, so it takes two
 * clicks in different places to kick anyone.
 *
 * Tiles and their buttons stay the same elements from state to state, so a click or the focus isn't
 * lost when someone joins at the wrong moment.
 */
export class LobbyPlayers<P extends LobbyPlayer> {
  private readonly tiles = new Map<string, Tile>();
  private picked: string | null = null;

  constructor(
    private readonly box: HTMLElement,
    private readonly options: LobbyPlayersOptions<P>
  ) {}

  render(players: readonly P[]): void {
    const ids = new Set(players.map(player => player.id));
    if (this.picked !== null && !ids.has(this.picked)) this.picked = null;
    for (const [id, { tile }] of this.tiles) {
      if (ids.has(id)) continue;
      tile.remove();
      this.tiles.delete(id);
    }
    for (const player of players) {
      const known = this.tiles.get(player.id);
      const { tile, look, pick } = known ?? this.add(player.id);
      tile.classList.toggle('away', !player.connected);
      pick.setAttribute('aria-label', `${player.name}${player.connected ? '' : ', away'}`);
      this.options.draw(look, player);
      if (!known) this.options.added(tile, player);
    }
    this.showPicked();
  }

  /** Lets go of whoever is picked. Call it when the lobby goes away. */
  letGo(): void {
    this.picked = null;
    this.showPicked();
  }

  private add(id: string): Tile {
    const tile = document.createElement('div');
    tile.className = 'lp';
    const look = document.createElement('span');
    look.className = 'lp-look';
    // Covers the tile, so the whole of it can be clicked.
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'lp-pick';
    pick.addEventListener('click', () => {
      this.picked = this.picked === id ? null : id;
      this.showPicked();
      this.options.resized?.();
    });
    const kick = document.createElement('button');
    kick.type = 'button';
    kick.className = 'lp-kick';
    kick.textContent = 'Kick';
    kick.addEventListener('click', () => this.options.kick(id));
    tile.append(look, pick, kick);
    this.box.append(tile);
    const made = { tile, look, pick };
    this.tiles.set(id, made);
    return made;
  }

  private showPicked(): void {
    for (const [id, { tile, pick }] of this.tiles) {
      tile.classList.toggle('picked', id === this.picked);
      pick.setAttribute('aria-pressed', String(id === this.picked));
    }
  }
}
