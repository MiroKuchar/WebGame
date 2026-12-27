import { RESOURCE_KEYS } from '../../data/resources';
import { ownedTroops, totalUnits } from '../../engine/army';
import type { GameState } from '../../engine/types';
import { netProduction, population } from '../../engine/village';
import type { Halo } from '../map/mapDraw';
import type { Overlay } from './store';

/** The map overlays: what each measures, its colour and the word for its unit. */
export const OVERLAY_INFO: Record<Overlay, { label: string; icon: string; color: string; unit: string; help: string }> = {
  none: { label: 'None', icon: 'map', color: '#000000', unit: '', help: 'The plain map.' },
  people: { label: 'Size', icon: 'population', color: '#f0c040', unit: 'people', help: 'How many people live in each clan village.' },
  army: { label: 'Army', icon: 'attack', color: '#d8402a', unit: 'troops', help: 'Troops each clan village owns, at home or on the march.' },
  production: { label: 'Production', icon: 'grain', color: '#58b848', unit: 'resources an hour', help: 'What each clan village makes an hour, after upkeep.' },
  wealth: { label: 'Wealth', icon: 'crate', color: '#a26ae8', unit: 'resources in store', help: 'Resources each clan village keeps in store: a tempting target.' },
  fighting: { label: 'Fighting', icon: 'assault', color: '#ff6a1a', unit: 'battles in 10 hours', help: 'Battles at or from each village over the last 10 game hours.' },
};

/** Days of reports the Fighting overlay counts. */
const FIGHTING_HOURS = 10;

/** Each village's value for an overlay, and the largest. */
export function overlayValues(game: GameState, overlay: Overlay): { values: Map<string, number>; max: number; top?: string } {
  const raw = new Map<string, number>();
  if (overlay === 'fighting') {
    for (const r of game.reports) {
      if (r.kind !== 'battle' || r.at < game.time - FIGHTING_HOURS) continue;
      for (const id of [r.attackerVillageId, r.defenderVillageId]) raw.set(id, (raw.get(id) ?? 0) + 1);
    }
  } else if (overlay !== 'none') {
    for (const id of game.villageOrder) {
      const v = game.villages[id];
      if (v.owner === 'barbarian' || v.owner === 'player') continue;
      const value =
        overlay === 'people'
          ? population(v)
          : overlay === 'army'
            ? totalUnits(ownedTroops(game, v))
            : overlay === 'production'
              ? RESOURCE_KEYS.reduce((n, k) => n + Math.max(0, netProduction(game, v)[k]), 0)
              : RESOURCE_KEYS.reduce((n, k) => n + v.resources[k], 0);
      raw.set(id, value);
    }
  }
  let max = 0;
  let top: string | undefined;
  for (const [id, x] of raw)
    if (x > max) {
      max = x;
      top = id;
    }
  return { values: raw, max, top };
}

/** The halos to draw for an overlay: values scaled to the largest. */
export function overlayHalo(values: Map<string, number>, max: number, overlay: Overlay): Halo | null {
  if (overlay === 'none' || max <= 0) return null;
  const scaled = new Map<string, number>();
  for (const [id, x] of values) scaled.set(id, x / max);
  return { values: scaled, color: OVERLAY_INFO[overlay].color };
}
