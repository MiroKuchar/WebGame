import { cellarCapacity } from '../data/buildings';
import { BUILDING_IDS, type BuildingId } from '../data/buildings';
import { mapResources, RESOURCE_KEYS, zeroResources } from '../data/resources';
import { defaultPlan, type BattlePlan } from '../data/tactics';
import { emptyUnits, UNIT_IDS, type UnitCounts } from '../data/units';
import { addUnits, armySpeed, carryCapacity, describeUnits, hasUnits, subUnits, totalUnits } from './army';
import { applyLeader, planEffects, planProblems } from './combat/modifiers';
import { catapultDamage, ramDamage, simulateBattle, takeLoot } from './combat/simulate';
import { startBuilding } from './construction';
import { backToTheWild, captureVillage, envoyLoyaltyHit, morale, realmPopulation, UNREST_HOURS } from './conquest';
import { allied } from './alliance';
import { whenText } from './calendar';
import { GUARD_EVERY, GUARD_LOYALTY, GUARD_RANGE } from '../data/relics';
import { hasRelicLand } from './guardians';
import { addGuests, garrisonOf, loseTroops, mayStation } from './guests';
import { isSafe } from './restart';
import { hasPact, ownerName, recordGrievance } from './diplomacy';
import { recordClanBattle, recordClanScouting } from './aiIntel';
import { DEFENDING_SCOUT_STRENGTH, observe, recordBattleIntel, recordSnapshot, tierForSurvivors } from './intel';
import { deliverGoods } from './market';
import { tallyBattle } from './worldStats';
import type { Rng } from './rng';
import type { ArmyMission, BattleReport, GameEvent, GameState, Movement, ScoutReport, Village, VillageId } from './types';
import { store } from './village';
import { WARLORD_SPEED } from '../data/warlord';
import { canLead, gainXp, guardBonus, hasTalent, leaderBonus, warlordAt, wound, xpForKills } from './warlord';
import { spoilsFor } from './oasis';
import { applyRealm, mountedSpeedBonus, realmMods, scoutPower } from './realm';
import { ARMY_SIGHT, distance, isExplored, marchHours, reveal } from './world';

export type SendCheck = { /** Game hours on the road. */ travel: number; arriveAt: number } & ({ ok: true } | { ok: false; reason: string });

export function checkSend(
  state: GameState,
  fromId: VillageId,
  toId: VillageId,
  troops: UnitCounts,
  mission: ArmyMission = 'raid',
  plan?: BattlePlan,
  warlord = false,
): SendCheck {
  const from = state.villages[fromId];
  const to = state.villages[toId];
  const ownSpeed = armySpeed(troops, from ? mountedSpeedBonus(state, from.owner) : 0);
  const speed = warlord ? Math.min(WARLORD_SPEED, ownSpeed) : ownSpeed;
  const extra = (mission === 'raid' || mission === 'assault') && plan ? planEffects(plan, []).extraHours : 0;
  const quick = warlord && hasTalent(state.warlord, 'quartermaster') ? QUARTERMASTER_FACTOR : 1;
  const travel = from && to && Number.isFinite(speed) ? marchHours(state, distance(from, to), speed, extra) * quick : 0;
  const base = { travel, arriveAt: state.time + travel };
  const fail = (reason: string): SendCheck => ({ ok: false, reason, ...base });

  if (!from || from.owner === 'barbarian') return fail('You can only send troops from your own village');
  if (!to) return fail('Unknown target');
  if (to.id === from.id) return fail('Choose another village as the target');
  if (mission === 'reinforce' && to.owner !== from.owner) return fail('You can only reinforce your own villages');
  if (mission === 'support' && !mayStation(state, from.owner, to.owner)) return fail('You can only support your own villages and your allies');
  if (mission === 'support' && troops.noble > 0) return fail('Nobles do not stand guard for others');
  if (mission !== 'reinforce' && mission !== 'support' && to.owner === from.owner) return fail('That village is yours. Choose Reinforce');
  if ((mission === 'raid' || mission === 'assault') && isSafe(state, to.owner)) return fail(`${ownerName(state, to.owner)} started again and is protected until ${whenText(state.safeUntil![to.owner]!)}`);
  if (troops.noble > 0 && mission === 'assault' && to.relic && to.owner === 'barbarian' && hasRelicLand(state) && distance(from, to) > GUARD_RANGE) {
    return fail(`Only Nobles from a village within ${GUARD_RANGE} tiles can win a shrine from its guardians. Settle nearby first`);
  }
  if (from.owner === 'player' && !isExplored(state.world, to.x, to.y)) return fail('Target is not explored');
  if ((mission === 'raid' || mission === 'assault') && hasPact(state, from.owner, to.owner)) {
    if (allied(state, from.owner, to.owner)) return fail(`${ownerName(state, to.owner)} is in your alliance`);
    return fail(`You have a pact with ${ownerName(state, to.owner)}. Break it first (Tribes)`);
  }
  if (to.oasis) {
    if (mission === 'scout') return fail('You can count the beasts from here: no need to scout');
    if (troops.noble > 0) return fail('Nobles cannot talk to beasts');
    if (to.oasis.holder && state.villages[to.oasis.holder]?.owner === from.owner) return fail('You hold this oasis');
  }
  if (warlord) {
    if (from.owner !== 'player') return fail('Only your tribe has a Hero');
    if (mission === 'scout') return fail('The Hero does not scout');
    if (mission === 'support') return fail('The Hero does not stand guard for others');
    const lead = canLead(state, fromId);
    if (!lead.ok) return fail(lead.reason);
  }
  if (!UNIT_IDS.every((id) => Number.isInteger(troops[id]) && troops[id] >= 0)) return fail('Invalid troop counts');
  if (totalUnits(troops) === 0 && !(warlord && mission === 'reinforce')) return fail('Select some troops');
  if (!hasUnits(from.troops, troops)) return fail('Not enough troops at home');
  if (mission === 'scout' && totalUnits(troops) !== troops.scout) return fail('Only Scouts can scout');
  if ((mission === 'raid' || mission === 'assault') && troops.scout === totalUnits(troops)) {
    return fail('Scouts cannot fight alone. Choose Scout');
  }
  if (mission === 'raid' && troops.noble > 0) return fail('Nobles only join assaults');
  if ((mission === 'raid' || mission === 'assault') && plan) {
    const problems = planProblems(plan, troops);
    if (problems.length) return fail(problems[0]);
  }
  return { ok: true, ...base };
}

export function sendArmy(
  state: GameState,
  fromId: VillageId,
  toId: VillageId,
  troops: UnitCounts,
  mission: ArmyMission,
  planIn?: BattlePlan,
  warlord = false,
): Movement {
  const plan = mission === 'raid' || mission === 'assault' ? (planIn ?? defaultPlan(mission)) : undefined;
  const check = checkSend(state, fromId, toId, troops, mission, plan, warlord);
  if (!check.ok) throw new Error(check.reason);
  if (warlord) state.warlord.away = true;
  // Whoever goes to war gives up the protection of a new start.
  if ((mission === 'raid' || mission === 'assault') && state.villages[toId].owner !== 'barbarian') delete state.safeUntil?.[state.villages[fromId].owner];
  const from = state.villages[fromId];
  from.troops = subUnits(from.troops, troops);
  const m: Movement = {
    id: `m${state.nextId++}`,
    kind: mission,
    plan,
    homeId: fromId,
    fromId,
    toId,
    troops: { ...troops },
    loot: zeroResources(),
    departAt: state.time,
    arriveAt: check.arriveAt,
    warlord: warlord || undefined,
  };
  state.movements.push(m);
  return m;
}

/** Resolves one movement that has arrived (it is already off the road). Mutates state. */
export function resolveArrival(state: GameState, m: Movement, rng: Rng, events: GameEvent[]): void {
  {
    switch (m.kind) {
      case 'return':
        arriveHome(state, m, events);
        break;
      case 'scout':
        arriveScouts(state, m, rng, events);
        break;
      case 'reinforce':
        arriveReinforcement(state, m, events);
        break;
      case 'support':
        arriveSupport(state, m, events);
        break;
      case 'trade': {
        const [delivered, back] = deliverGoods(state, m);
        const to = state.villages[m.toId];
        // What other clans cart about is their own business.
        if (state.villages[m.homeId]?.owner !== 'player') break;
        events.push({
          at: state.time,
          kind: 'trade',
          villageId: m.toId,
          text: `Merchants delivered ${delivered} resources to ${to?.name}${back > 0 ? `; ${back} did not fit and go back` : ''}.`,
        });
        break;
      }
      default:
        arriveAtTarget(state, m, rng, events);
    }
  }
}

function sendHome(state: GameState, m: Movement, from: Village, home: Village, troops: UnitCounts, loot = zeroResources()) {
  // The Hero comes home even when nobody else does.
  if (totalUnits(troops) === 0 && !m.warlord) return;
  const own = armySpeed(troops, mountedSpeedBonus(state, home.owner));
  const speed = m.warlord ? Math.min(WARLORD_SPEED, own) : own;
  state.movements.push({
    id: `m${state.nextId++}`,
    kind: 'return',
    homeId: home.id,
    fromId: from.id,
    toId: home.id,
    troops,
    loot,
    departAt: state.time,
    arriveAt: state.time + marchHours(state, distance(from, home), speed),
    spotted: m.spotted,
    warlord: m.warlord,
  });
}

function arriveHome(state: GameState, m: Movement, events: GameEvent[]): void {
  const home = state.villages[m.homeId];
  if (!home) return;
  if (m.warlord) {
    state.warlord.away = false;
    state.warlord.homeId = home.id;
  }
  store(home, m.loot);
  if (m.merchants) return; // merchants are free again; any unsold goods are back in store
  if (home.barbarian) {
    // War parties rejoin the camp; the camp never grows past its normal size.
    const base = home.barbarian.garrison;
    for (const id of UNIT_IDS) home.troops[id] = Math.min(base[id], home.troops[id] + m.troops[id]);
    return;
  }
  home.troops = addUnits(home.troops, m.troops);
  if (home.owner !== 'player') return;
  const lootTotal = m.loot.timber + m.loot.clay + m.loot.ore + m.loot.grain;
  events.push({
    at: state.time,
    kind: 'army',
    villageId: home.id,
    text: `${describeUnits(m.troops)} returned to ${home.name}${lootTotal > 0 ? ` with ${lootTotal} resources` : ''}.`,
  });
}

/** Reinforcements join the target village for good: it now feeds and commands them. */
function arriveReinforcement(state: GameState, m: Movement, events: GameEvent[]): void {
  const target = state.villages[m.toId];
  const home = state.villages[m.homeId];
  if (!target || !home) return;
  if (target.owner !== home.owner) {
    // The village was lost on the way: turn back.
    sendHome(state, m, target, home, m.troops);
    return;
  }
  target.troops = addUnits(target.troops, m.troops);
  if (m.warlord) {
    state.warlord.away = false;
    state.warlord.homeId = target.id;
  }
  if (target.owner !== 'player') return;
  const who = m.warlord
    ? `${state.warlord.name}${totalUnits(m.troops) > 0 ? ` with ${describeUnits(m.troops)}` : ''}`
    : describeUnits(m.troops);
  events.push({ at: state.time, kind: 'army', villageId: target.id, text: `${who} from ${home.name} ${m.warlord ? 'arrived in' : 'joined'} ${target.name}.` });
}

/** Troops take up their post in an ally's village, or one of their own. They stay their home's. */
function arriveSupport(state: GameState, m: Movement, events: GameEvent[]): void {
  const target = state.villages[m.toId];
  const home = state.villages[m.homeId];
  if (!target || !home) return;
  if (!mayStation(state, home.owner, target.owner)) {
    sendHome(state, m, target, home, m.troops);
    return;
  }
  if (target.id === home.id) home.troops = addUnits(home.troops, m.troops);
  else addGuests(state, target, home.id, m.troops);
  if (home.owner !== 'player' && target.owner !== 'player') return;
  const whose = home.owner === 'player' ? `Your ${describeUnits(m.troops)}` : `${describeUnits(m.troops)} of ${ownerName(state, home.owner)}`;
  events.push({ at: state.time, kind: 'army', villageId: target.owner === 'player' ? target.id : home.id, text: `${whose} now stand guard in ${target.name}.` });
}

/**
 * Scouts fight the target's scouts (who have a home advantage and the help of a watchtower).
 * The more scouts survive, the more they see: 1 → troop ranges and wall, 3 → exact troops and
 * stores, 6 → hidden traits too.
 */
function arriveScouts(state: GameState, m: Movement, rng: Rng, events: GameEvent[]): void {
  const target = state.villages[m.toId];
  const home = state.villages[m.homeId];
  if (!target || !home) return;
  if (target.owner === home.owner) {
    // The village became ours while they were on the way: nothing to spy on, so they stay.
    arriveReinforcement(state, m, events);
    return;
  }
  const sent = m.troops.scout;
  const strength = sent * scoutPower(state, home.owner);
  const defense = target.troops.scout * DEFENDING_SCOUT_STRENGTH * (1 + 0.1 * target.buildings.watchtower) * scoutPower(state, target.owner);
  let lost: number;
  if (strength <= defense) lost = sent;
  else {
    const exact = sent * Math.pow(defense / strength, 1.5);
    lost = Math.min(sent, Math.floor(exact) + (rng.next() < exact - Math.floor(exact) ? 1 : 0));
  }
  if (strength > 2 * defense && target.troops.scout > 0) target.troops.scout -= Math.ceil(target.troops.scout / 2);
  const survivors = sent - lost;
  const tier = tierForSurvivors(survivors);
  const seen = tier > 0 ? observe(target, tier as 1 | 2 | 3, state.time, rng) : null;
  const mine = home.owner === 'player';
  if (!mine) recordClanScouting(state, home.owner, target, seen);
  else if (seen) {
    recordSnapshot(state, target.id, seen);
    reveal(state.world, target.x, target.y, ARMY_SIGHT);
  }
  sendHome(state, m, target, home, { ...emptyUnits(), scout: survivors });
  // Foreign Scouts are only noticed where someone keeps watch: Scouts at home or a Watchtower.
  const noticed = target.owner === 'player' && (defense > 0 || target.buildings.watchtower > 0);
  if (!mine && !noticed && !state.observer) return;

  const report: ScoutReport = {
    kind: 'scout',
    id: `r${state.nextId++}`,
    at: state.time,
    attackerVillageId: home.id,
    targetVillageId: target.id,
    sent,
    lost,
    // What foreign Scouts saw of a player's village stays their secret.
    seen: noticed && !mine ? null : seen,
    ...(noticed && !mine ? { foreign: true } : {}),
    read: !!state.observer,
  };
  state.reports.push(report);
  if (noticed && !mine) {
    events.push({
      at: state.time,
      kind: 'warning',
      villageId: target.id,
      reportId: report.id,
      text: `Scouts of ${ownerName(state, home.owner)} from ${home.name} were seen at ${target.name}${lost ? `: ${lost === sent ? 'all' : lost} of ${sent} caught` : ''}.`,
    });
  }
  if (!mine) return;
  events.push({
    at: state.time,
    kind: 'scout',
    villageId: home.id,
    reportId: report.id,
    text: seen
      ? `Scouts reached ${target.name} (intel tier ${tier}${lost ? `, ${lost} lost` : ''}).`
      : `No scout came back from ${target.name}.`,
  });
}

function arriveAtTarget(state: GameState, m: Movement, rng: Rng, events: GameEvent[]): void {
  const target = state.villages[m.toId];
  const home = state.villages[m.homeId];
  if (!target || !home || (m.kind !== 'raid' && m.kind !== 'assault')) return;
  const mission = m.kind;

  if (target.owner === home.owner) {
    // The target became ours while the army marched (e.g. captured): the troops join it.
    arriveReinforcement(state, m, events);
    return;
  }

  if (hasPact(state, home.owner, target.owner)) {
    // A pact was sworn while the army marched: it turns back without a fight.
    if (home.owner === 'player') {
      events.push({ at: state.time, kind: 'army', villageId: home.id, text: `Your army reached ${target.name} but turned back: you are now at peace with ${ownerName(state, target.owner)}.` });
    }
    sendHome(state, m, target, home, m.troops);
    return;
  }

  // The player's troops standing guard in an ally's village fight there too.
  const helping = target.owner !== 'player' && Object.keys(target.guests ?? {}).some((id) => state.villages[id].owner === 'player');
  const involvesPlayer = home.owner === 'player' || target.owner === 'player' || helping;
  const plan = m.plan ?? defaultPlan(mission);
  const doctrine = target.owner === 'player' ? target.doctrine : 'hold';
  const effects = planEffects(plan, target.traits, doctrine);
  const realm = realmMods(state, home.owner, target);
  applyRealm(effects, realm);
  const moraleFactor = morale(realmPopulation(state, home.owner, home), realmPopulation(state, target.owner, target), target.owner);
  effects.all.att *= moraleFactor;
  // The Warlord: leading the attack, or standing with the defenders of their village.
  const w = state.warlord;
  const leads = !!m.warlord;
  const defends = !leads && target.owner === 'player' && warlordAt(state, target.id);
  if (leads) applyLeader(effects, leaderBonus(w, target));
  effects.all.def *= guardBonus(state, target);
  const defenders = { ...garrisonOf(target) };
  const outcome = simulateBattle(
    { mission, attacker: m.troops, defender: defenders, wallLevel: target.buildings.wall, effects, retreatAt: plan.retreatAt },
    rng,
  );
  loseTroops(state, target, outcome.defenderLosses);
  const survivors = subUnits(m.troops, outcome.attackerLosses);

  // Rams and catapults leave lasting damage after a won assault.
  const siege = mission === 'assault' && outcome.attackerWon ? siegeDamage(target, survivors, effects.ramFactor, plan, rng) : undefined;
  // Builders whose work was wrecked take up what waits in the queue.
  if (siege) startBuilding(target, state.time);

  // Nobles talk to the survivors: each lowers loyalty. At 0 the village changes hands.
  let loyalty: BattleReport['loyalty'];
  let captured = false;
  if (mission === 'assault' && outcome.attackerWon && survivors.noble > 0) {
    const before = target.loyalty;
    target.loyalty = Math.max(0, before - envoyLoyaltyHit(rng, survivors.noble, realm.envoy));
    target.unrestUntil = state.time + UNREST_HOURS;
    loyalty = { before, after: target.loyalty };
    captured = target.loyalty <= 0;
  }

  // The guardians come to drive settlers out: beaten twice, a village goes back to the wild.
  const wrath = home.relic !== undefined && home.owner === 'barbarian';
  if (wrath && outcome.attackerWon) {
    const before = target.loyalty;
    target.loyalty = Math.max(0, before - GUARD_LOYALTY);
    target.unrestUntil = state.time + GUARD_EVERY + 2;
    loyalty = { before, after: target.loyalty };
    captured = target.loyalty <= 0;
  }

  const loot =
    outcome.attackerWon && !captured && totalUnits(survivors) > 0
      ? takeLoot(target.resources, survivors, effects.lootFactor, effects.carryFactor, cellarCapacity(target.buildings.cellar))
      : zeroResources();
  target.resources = mapResources(target.resources, (have, k) => have - loot[k]);

  // Slain beasts leave hides and meat, as much as the survivors can carry.
  let spoils = 0;
  if (target.oasis) {
    const s = spoilsFor(outcome.defenderLosses);
    const room = Math.floor(carryCapacity(survivors) * effects.carryFactor) - RESOURCE_KEYS.reduce((t, k) => t + loot[k], 0);
    const total = RESOURCE_KEYS.reduce((t, k) => t + s[k], 0);
    const factor = total > 0 ? Math.max(0, Math.min(1, room / total)) : 0;
    for (const k of RESOURCE_KEYS) {
      const add = Math.floor(s[k] * factor);
      loot[k] += add;
      spoils += add;
    }
    if (totalUnits(target.troops) === 0) target.oasis.clearedAt = state.time;
  }

  // The Hero gains experience for the enemies slain and takes wounds for the losses.
  let warlordNote: BattleReport['warlord'];
  if (leads || (defends && outcome.result !== 'undefended')) {
    const mine = leads ? m.troops : defenders;
    const lost = leads ? outcome.attackerLosses : outcome.defenderLosses;
    const escaped = leads && totalUnits(survivors) === 0;
    const share = escaped ? 1 : totalUnits(mine) > 0 ? totalUnits(lost) / totalUnits(mine) : 0;
    const dmg = wound(w, share, rng);
    const xp = xpForKills(leads ? outcome.defenderLosses : outcome.attackerLosses);
    const levelsGained = gainXp(state, xp, events);
    warlordNote = { side: leads ? 'attacker' : 'defender', xp, wound: dmg, levelsGained, escaped };
  }

  // What the player learns.
  let discovered: BattleReport['discovered'] = [];
  if (home.owner === 'player') {
    reveal(state.world, target.x, target.y, ARMY_SIGHT);
    const shown = outcome.result === 'undefended' ? [] : effects.triggered.map((t) => t.trait);
    discovered = recordBattleIntel(state, target.id, defenders, target.buildings.wall, shown, target.loyalty, target.unrestUntil);
    if (target.barbarian) target.barbarian.grudge += mission === 'assault' ? 1.5 : 1;
  }
  recordGrievance(state, home.owner, target.owner, captured ? 'capture' : mission);
  recordClanBattle(state, home.owner, target, target.owner, defenders, loot, outcome.attackerLosses);
  const attackerOwner = home.owner;

  if (!involvesPlayer && !state.observer) {
    // Battles between other tribes and camps are not reported to the player (an observer sees them all).
    if (captured && attackerOwner !== 'barbarian') captureVillage(state, target, attackerOwner, { ...survivors, noble: 0 }, rng, events);
    else {
      if (captured) backToTheWild(state, target, rng, events);
      sendHome(state, m, target, home, survivors, loot);
    }
    return;
  }

  const report: BattleReport = {
    kind: 'battle',
    id: `r${state.nextId++}`,
    at: state.time,
    mission,
    plan,
    doctrine,
    result: outcome.result,
    rounds: outcome.rounds,
    triggered: outcome.result === 'undefended' ? [] : effects.triggered,
    discovered,
    morale: moraleFactor,
    loyalty,
    captured,
    warlord: warlordNote,
    siege,
    spoils: spoils || undefined,
    wave: m.wave,
    attackerVillageId: home.id,
    defenderVillageId: target.id,
    attackerOwner: home.owner,
    defenderOwner: target.owner,
    attackerTroops: { ...m.troops },
    attackerLosses: outcome.attackerLosses,
    defenderTroops: defenders,
    defenderLosses: outcome.defenderLosses,
    wallLevel: target.buildings.wall,
    attackPower: outcome.attackPower,
    defensePower: outcome.defensePower,
    luck: outcome.luck,
    attackerWon: outcome.attackerWon,
    loot,
    read: !involvesPlayer,
  };
  state.reports.push(report);
  if (state.observer) tallyBattle(state, report);

  const missionName = mission === 'raid' ? 'Raid' : 'Assault';
  if (helping && home.owner !== 'player') {
    events.push({ at: state.time, kind: 'battle', villageId: target.id, reportId: report.id, text: `Your troops fought for ${ownerName(state, target.owner)} at ${target.name}: ${outcome.attackerWon ? 'the village was overrun' : 'the attack was beaten off'}.` });
  } else if (involvesPlayer) events.push(
    target.owner === 'player'
      ? {
          at: state.time,
          kind: outcome.attackerWon ? 'warning' : 'battle',
          villageId: target.id,
          reportId: report.id,
          text: `${home.name}${home.owner !== 'barbarian' ? ` (${ownerName(state, home.owner)})` : ''} attacked ${target.name}: ${outcome.attackerWon ? (captured ? (wrath ? 'its people were driven out' : 'the village fell') : 'the village was plundered') : 'the attack was beaten off'}.`,
        }
      : {
          at: state.time,
          kind: 'battle',
          villageId: home.id,
          reportId: report.id,
          text: `${missionName} on ${target.name}: ${outcome.attackerWon ? 'victory' : 'defeat'}${loyalty && !captured ? ` · loyalty ${loyalty.before} → ${loyalty.after}` : ''}${discovered.length ? ` · discovered ${discovered.length} trait${discovered.length > 1 ? 's' : ''}` : ''}.`,
        },
  );

  if (captured && attackerOwner !== 'barbarian') {
    // The Nobles stay to govern; the rest of the army garrisons the new village.
    captureVillage(state, target, attackerOwner, { ...survivors, noble: 0 }, rng, events);
    if (leads) {
      w.away = false;
      w.homeId = target.id;
    }
    return;
  }
  if (captured) backToTheWild(state, target, rng, events);
  sendHome(state, m, target, home, survivors, loot);
}

/**
 * Lasting damage from a won assault: surviving Rams knock levels off the wall, surviving
 * Catapults off the building the plan names (or a random one). Mutates the village.
 */
function siegeDamage(target: Village, survivors: UnitCounts, ramFactor: number, plan: BattlePlan, rng: Rng): BattleReport['siege'] {
  if (target.oasis) return undefined;
  const out: NonNullable<BattleReport['siege']> = {};
  const wall = target.buildings.wall;
  const ramLevels = Math.floor(ramDamage(survivors.ram, wall, ramFactor));
  if (ramLevels > 0) {
    target.buildings.wall = wall - ramLevels;
    out.wall = { before: wall, after: target.buildings.wall };
    dropQueued(target, 'wall');
  }
  if (survivors.catapult > 0) {
    const built = BUILDING_IDS.filter((id) => target.buildings[id] > 0 && id !== 'wall');
    const wanted = plan.catapultTarget && plan.catapultTarget !== 'random' ? plan.catapultTarget : null;
    const id: BuildingId | undefined = wanted && target.buildings[wanted] > 0 ? wanted : built.length ? rng.pick(built) : undefined;
    if (id) {
      const before = target.buildings[id];
      // The Main Building never falls below level 1.
      const floor = id === 'hall' ? 1 : 0;
      const after = Math.max(floor, before - catapultDamage(survivors.catapult, before));
      if (after < before) {
        target.buildings[id] = after;
        out.building = { id, before, after };
        dropQueued(target, id);
      }
    }
  }
  return out.wall || out.building ? out : undefined;
}

/** A damaged building's queued upgrades are lost (their levels no longer follow). */
function dropQueued(v: Village, id: BuildingId): void {
  v.queue = v.queue.filter((q) => !(q.target.type === 'building' && q.target.id === id));
}
/** Quartermaster: armies the Hero leads take this share of the usual time. */
export const QUARTERMASTER_FACTOR = 0.75;

