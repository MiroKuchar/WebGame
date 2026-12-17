import { mapResources, type ResourceKey, type Resources } from '../data/resources';
import type { GameState, Village } from '../engine/types';
import { netProduction, storageCaps } from '../engine/village';
import { msUntil, useClock } from '../store/clock';
import { useGame } from '../store/gameStore';

/**
 * The screen runs ahead of the engine between syncs: resources grow and countdowns fall with the
 * clock. These helpers work out the moment on screen from the last settled state.
 */

/** A village's stock at a game hour, from its last settling and its current rate. */
export function stockAt(game: GameState, v: Village, now: number): Resources {
  const net = netProduction(game, v);
  const caps = storageCaps(v);
  const hours = Math.max(0, now - v.settledAt);
  return mapResources(v.resources, (have, k) => Math.max(0, Math.min(Math.max(caps[k], have), have + net[k] * hours)));
}

/** One resource of a village as it is now on screen, in whole units (re-renders only when the number changes). */
export function useLiveStock(v: Village, k: ResourceKey): number {
  const game = useGame((s) => s.game);
  return useClock((c) => (game ? Math.floor(stockAt(game, v, c.now)[k]) : Math.floor(v.resources[k])));
}

/** All of a village's stock now, floored. Re-renders when any whole number changes. */
export function useLiveStocks(v: Village): Resources {
  const game = useGame((s) => s.game);
  const key = useClock((c) => {
    if (!game) return '';
    const s = stockAt(game, v, c.now);
    return `${Math.floor(s.timber)}|${Math.floor(s.clay)}|${Math.floor(s.ore)}|${Math.floor(s.grain)}`;
  });
  const [timber, clay, ore, grain] = (key || '0|0|0|0').split('|').map(Number);
  return key ? { timber, clay, ore, grain } : mapResources(v.resources, Math.floor);
}

/** Real milliseconds until a game hour on the loaded game's clock, in whole seconds. */
export function useMsUntil(at: number): number {
  const game = useGame((s) => s.game);
  return useClock((c) => (game ? Math.ceil(msUntil(at, c.now, game, c.watch) / 1000) * 1000 : 0));
}

/** Real milliseconds a span of game hours takes on the loaded game's clock. */
export function useRealMs(hours: number): number {
  const game = useGame((s) => s.game);
  const watch = useClock((c) => c.watch);
  return game ? hours / ((game.speed.world * (game.observer ? watch : 1)) / 3_600_000) : 0;
}
