import { emptyUnits, UNIT_IDS, type UnitCounts } from '../data/units';
import { zeroResources } from '../data/resources';
import { allied } from './alliance';
import { addUnits, armySpeed, totalUnits } from './army';
import { mountedSpeedBonus } from './realm';
import type { GameState, Owner, Village, VillageId } from './types';
import { distance, marchHours } from './world';

/*
 * Support: troops stationed in another village, an ally's or one's own. They fight for the village they stand
 * in, but still belong to the one that sent them, which feeds them and may call them back.
 */

/** Everyone who defends a village: its own troops and the guests stationed there. */
export function garrisonOf(v: Village): UnitCounts {
  if (!v.guests) return v.troops;
  return Object.values(v.guests).reduce(addUnits, v.troops);
}

/** Troops of a village stationed elsewhere, by where they stand. */
export const stationedAbroad = (state: GameState, home: Village): { host: Village; troops: UnitCounts }[] =>
  (home.abroad ?? []).flatMap((id) => {
    const host = state.villages[id];
    const troops = host?.guests?.[home.id];
    return troops ? [{ host, troops }] : [];
  });

export function addGuests(state: GameState, host: Village, homeId: VillageId, troops: UnitCounts): void {
  host.guests = { ...host.guests, [homeId]: addUnits(host.guests?.[homeId] ?? emptyUnits(), troops) };
  const home = state.villages[homeId];
  if (!home.abroad?.includes(host.id)) home.abroad = [...(home.abroad ?? []), host.id];
}

/** Takes one village's guests out of another, and returns them. */
function takeGuests(state: GameState, host: Village, homeId: VillageId): UnitCounts | null {
  const troops = host.guests?.[homeId];
  if (!troops) return null;
  const { [homeId]: _, ...rest } = host.guests!;
  host.guests = Object.keys(rest).length ? rest : undefined;
  const home = state.villages[homeId];
  const abroad = home?.abroad?.filter((id) => id !== host.id) ?? [];
  if (home) home.abroad = abroad.length ? abroad : undefined;
  return troops;
}

/** Guests set out for home. Mutates state. */
export function sendGuestsHome(state: GameState, host: Village, homeId: VillageId): void {
  const troops = takeGuests(state, host, homeId);
  const home = state.villages[homeId];
  if (!troops || !home || totalUnits(troops) === 0) return;
  const speed = armySpeed(troops, mountedSpeedBonus(state, home.owner));
  state.movements.push({
    id: `m${state.nextId++}`,
    kind: 'return',
    homeId,
    fromId: host.id,
    toId: homeId,
    troops,
    loot: zeroResources(),
    departAt: state.time,
    arriveAt: state.time + marchHours(state, distance(host, home), speed),
  });
}

/** The dead of a battle, shared out between a village's own troops and its guests by their numbers. Mutates state. */
export function loseTroops(state: GameState, v: Village, losses: UnitCounts): void {
  const groups = [v.troops, ...Object.values(v.guests ?? {})].map((g) => ({ ...g }));
  for (const u of UNIT_IDS) {
    let left = losses[u];
    if (!left) continue;
    const total = groups.reduce((s, g) => s + g[u], 0);
    const shares = groups.map((g) => Math.min(g[u], Math.floor((losses[u] * g[u]) / total)));
    shares.forEach((n, i) => ((groups[i][u] -= n), (left -= n)));
    for (const g of groups) {
      const n = Math.min(left, g[u]);
      g[u] -= n;
      left -= n;
    }
  }
  v.troops = groups[0];
  Object.keys(v.guests ?? {}).forEach((homeId, i) => {
    if (totalUnits(groups[i + 1]) > 0) v.guests![homeId] = groups[i + 1];
    else takeGuests(state, v, homeId);
  });
}

/** A village changes hands: its guests go home, and its own troops abroad answer to `heir` or scatter. Mutates state. */
export function partGuests(state: GameState, v: Village, heir: Village | undefined): void {
  for (const homeId of Object.keys(v.guests ?? {})) sendGuestsHome(state, v, homeId);
  for (const hostId of v.abroad ?? []) {
    const host = state.villages[hostId];
    const troops = takeGuests(state, host, v.id);
    if (!troops || !heir) continue;
    if (host.id === heir.id) heir.troops = addUnits(heir.troops, troops);
    else addGuests(state, host, heir.id, troops);
  }
}

/** May troops of `a` stand guard in a village of `b`? */
export const mayStation = (state: GameState, a: Owner, b: Owner): boolean => a === b || allied(state, a, b);

/** Guests leave villages whose owner is no longer an ally. Mutates state. */
export function dismissStrangers(state: GameState, settled: readonly Village[]): void {
  for (const v of settled) {
    for (const homeId of Object.keys(v.guests ?? {})) if (!mayStation(state, state.villages[homeId].owner, v.owner)) sendGuestsHome(state, v, homeId);
  }
}
