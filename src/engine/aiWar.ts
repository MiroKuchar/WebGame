import { watchtowerWarning } from '../data/buildings';
import { defaultPlan, type RetreatAt } from '../data/tactics';
import { DIFFICULTIES, PERSONALITIES, type PersonalityDef } from '../data/tribes';
import { emptyUnits, UNIT_IDS, UNITS, type UnitCounts, type UnitId } from '../data/units';
import { believed, campGarrison, campStores, campWall, isFresh, planOf, sumResources } from './aiIntel';
import { defenseOf, NUKE_READY, nukeReadiness, offenseOf, phaseAtLeast, roleOf } from './aiPlan';
import { armySpeed, attackStrength, carryCapacity, ownedTroops, subUnits, totalUnits } from './army';
import { advise, type Advice } from './combat/advisor';
import { defensePower } from './combat/simulate';
import { morale, realmPopulation } from './conquest';
import { aliveTribes, attitude, hasPact, villagesOf } from './diplomacy';
import { checkSend, sendArmy } from './movement';
import { mountedSpeedBonus, realmMods } from './realm';
import type { BattleMission, ClanPlan, GameState, OperationWave, Owner, Tribe, Village, VillageId } from './types';
import { population } from './village';
import { distance, marchHours } from './world';

/*
 * How a clan fights. It farms barbarian camps with small parties sized to pay, scouts another clan before
 * striking it, strikes with a whole attack army or not at all, joins the armies of several villages when one
 * is not enough, sends its Nobles in right behind a clearing army, and helps its own when they are attacked.
 */

/** Camps are farmed this far away; other clans fought further (that is where rivals live). Nobles, being slow, look closer. */
export const AI_RAID_RANGE = 14;
export const AI_WAR_RANGE = 28;
export const AI_CONQUEST_RANGE = 11;
/** Relic shrines are worth a longer march. */
export const AI_RELIC_RANGE = 18;
/** Forecast battles per plan when a clan weighs an attack, and when it first screens its plans. */
export const AI_SAMPLES = 24;
export const AI_SCREEN_SAMPLES = 6;
/** A clan plans its wars every this many game hours, staggered across clans. */
export const AI_WAR_EVERY = 2;
/** A raiding party outnumbers a camp's guard at least this many times in strength. */
export const FARM_ODDS = 3;
/** Once villages build attack armies, at most this share of one goes farming. */
export const FARM_SHARE = 0.35;
/** No village marches on another clan with fewer troops than this. */
const STRIKE_MIN = 75;
/** An army still growing goes only for prey this easy, and never with fewer troops than this. */
const EASY_PREY_ODDS = 4;
const EASY_PREY_ARMY = 150;
/** Armies of a joint strike land this far apart (game hours: three minutes). */
export const WAVE_GAP = 0.05;
/** Loyalty a clan counts on each Noble to take. */
const NOBLE_HIT = 27;
/** Joint strikes accept this much more loss, as a share of all the troops sent. */
const JOINT_EXTRA_LOSS = 0.25;
/** Most Nobles in one train. */
export const MAX_NOBLE_WAVES = 4;
/** Troops that ride with each Noble, and garrison the village it wins. */
export const NOBLE_ESCORT = 25;
/** Camps this close to the capital are worth more as farms than as villages. */
export const FARM_RADIUS = 8;
/** An attack is remembered this long when a clan picks whom to strike. */
const GRUDGE_HOURS = 48;
/** Scouting parties a clan keeps out at a time. */
const SCOUT_PARTIES = 2;

const goingOut = (kind: string) => kind === 'raid' || kind === 'assault';
const scaled = (u: UnitCounts, f: number): UnitCounts => {
  const out = emptyUnits();
  for (const id of UNIT_IDS) out[id] = Math.floor(u[id] * f);
  return out;
};

// ---------- whom to fight ----------

/** Attack needed against a shrine's defense before a campaign strikes. */
export const RELIC_ODDS = 1.4;

/**
 * The shrine this village's clan is going for: the nearest in reach that it does not hold,
 * from the hour relics matter on this difficulty. A relic racer's shrines come first.
 */
export function relicGoal(state: GameState, v: Village): Village | null {
  if (v.owner === 'player' || v.owner === 'barbarian' || state.time < DIFFICULTIES[state.difficulty].relicStart) return null;
  let best: Village | null = null;
  let bestScore = Infinity;
  for (const id of state.villageOrder) {
    const t = state.villages[id];
    if (!t.relic || t.owner === v.owner || hasPact(state, v.owner, t.owner)) continue;
    if (t.owner === 'player' && state.time < DIFFICULTIES[state.difficulty].peaceHours) continue;
    const d = distance(v, t);
    if (d > AI_RELIC_RANGE) continue;
    const score = d * (state.relicRace?.owner === t.owner ? 0.3 : 1);
    if (score < bestScore) {
      best = t;
      bestScore = score;
    }
  }
  return best;
}

/** May this owner attack that village at all (peace period, pacts, attitude)? */
export function mayAttack(state: GameState, owner: Owner, def: PersonalityDef, target: Village, odds: number): boolean {
  if (target.owner === owner || hasPact(state, owner, target.owner)) return false;
  if (target.owner === 'barbarian') return true;
  // Whoever races for a relic victory must be stopped, whatever the feelings (after the peace period).
  if (target.relic && state.relicRace?.owner === target.owner && (target.owner !== 'player' || state.time >= DIFFICULTIES[state.difficulty].peaceHours)) {
    return true;
  }
  if (owner === 'player' || owner === 'barbarian') return false;
  if (target.owner === 'player' && state.time < DIFFICULTIES[state.difficulty].peaceHours) return false;
  if (target.owner !== 'player' && state.time < 15) return false;
  const feeling = attitude(state.tribes[owner], target.owner);
  // Cunning clans cannot resist easy prey.
  return feeling < def.hostility || (def.id === 'opportunist' && odds >= 2.5 && feeling < 30);
}

const reachOf = (from: Village[], t: Village): number => from.reduce((d, v) => Math.min(d, distance(v, t)), Infinity);

/** Troops of a village promised to a joint strike that has not set out yet. */
function promised(plan: ClanPlan, id: VillageId): UnitCounts {
  const out = emptyUnits();
  for (const w of plan.operation?.waves ?? []) if (w.villageId === id && !w.sent) for (const u of UNIT_IDS) out[u] += w.troops[u];
  return out;
}

// ---------- farming ----------

interface Party {
  camp: Village;
  troops: UnitCounts;
  /** Resources gained per game hour, after the troops it is likely to cost. */
  rate: number;
}

/** The smallest party of one unit type that earns close to the most this camp can bring, or null if it does not pay. */
function partyFor(state: GameState, plan: ClanPlan, v: Village, camp: Village, unit: UnitId, available: number): Party | null {
  if (available < 1) return null;
  const garrison = campGarrison(plan, camp);
  const def = UNITS[unit];
  const one = { ...emptyUnits(), [unit]: 1 };
  const guard = defensePower(garrison, one, campWall(camp));
  const speed = armySpeed(one, mountedSpeedBonus(state, v.owner));
  const travel = marchHours(state, distance(v, camp), speed);
  const stores = campStores(plan, camp, state.time + travel);
  const worth = sumResources(def.cost);
  const size = (odds: number) => Math.ceil((odds * guard) / def.attack);
  const profit = (n: number): number => {
    const x = Math.pow(guard / (n * def.attack), 1.5);
    const lost = (n * x) / (1 + x);
    return Math.min(stores, (n - lost) * def.carry) - lost * worth;
  };
  const sizes = [FARM_ODDS, 4, 6, 9, 14, 20].map(size).filter((n) => n <= available);
  if (size(FARM_ODDS) <= available) sizes.push(available);
  if (!sizes.length) return null;
  const best = Math.max(...sizes.map(profit));
  if (best <= 0) return null;
  const n = Math.min(...sizes.filter((k) => profit(k) >= 0.85 * best));
  return { camp, troops: { ...emptyUnits(), [unit]: n }, rate: profit(n) / (2 * travel + 0.5) };
}

/** Sends raiding parties to the camps that pay best. Riders go first: they are fast and carry the most. */
export function farmCamps(state: GameState, v: Village, plan: ClanPlan): number {
  const role = roleOf(plan, v);
  // A village building an attack army keeps most of it at home; any other lives off its raiders.
  const share = role !== 'defense' && phaseAtLeast(plan, 'buildup') ? FARM_SHARE : 1;
  const out = state.movements.filter((m) => m.homeId === v.id && (m.kind === 'raid' || m.kind === 'return'));
  const limit = DIFFICULTIES[state.difficulty].farmGroups;
  let parties = out.length;
  if (parties >= limit) return 0;
  const owned = ownedTroops(state, v);
  const kept = promised(plan, v.id);
  const free = (u: UnitId) => {
    const away = out.reduce((s, m) => s + m.troops[u], 0);
    return Math.max(0, Math.min(v.troops[u] - kept[u], Math.floor(owned[u] * share) - away));
  };
  const busy = new Set(state.movements.filter((m) => goingOut(m.kind) && state.villages[m.homeId]?.owner === v.owner).map((m) => m.toId));
  const camps = state.villageOrder
    .map((id) => state.villages[id])
    .filter((c) => c.barbarian && !c.relic && !busy.has(c.id) && distance(v, c) <= AI_RAID_RANGE && !((plan.farms[c.id]?.restUntil ?? 0) > state.time));
  let sent = 0;
  while (parties < limit && camps.length) {
    let best: Party | null = null;
    for (const c of camps) {
      for (const u of ['lightCav', 'axe'] as const) {
        const p = partyFor(state, plan, v, c, u, free(u));
        if (p && (!best || p.rate > best.rate)) best = p;
      }
    }
    if (!best) break;
    const { camp, troops } = best;
    camps.splice(camps.indexOf(camp), 1);
    if (!checkSend(state, v.id, camp.id, troops, 'raid', defaultPlan('raid')).ok) continue;
    const m = sendArmy(state, v.id, camp.id, troops, 'raid', defaultPlan('raid'));
    out.push(m);
    // Until the raid reports back, reckon with an emptied camp.
    const old = plan.farms[camp.id];
    const left = Math.max(0, campStores(plan, camp, m.arriveAt) - carryCapacity(troops));
    plan.farms[camp.id] = { ...old, hitAt: m.arriveAt, left };
    parties++;
    sent++;
  }
  return sent;
}

// ---------- scouting ----------

/** Sends Scouts to the villages the clan may want to strike but has not seen lately. Camps are not scouted. */
export function scoutRivals(state: GameState, tribe: Tribe, plan: ClanPlan, def: PersonalityDef): void {
  if (!phaseAtLeast(plan, 'buildup')) return;
  const mine = villagesOf(state, tribe.id);
  const running = state.movements.filter((m) => m.kind === 'scout' && state.villages[m.homeId]?.owner === tribe.id);
  let parties = running.length;
  if (parties >= SCOUT_PARTIES) return;
  const underWay = new Set(running.map((m) => m.toId));
  // With an army ready to strike, the clan wants fresh news; otherwise it looks at each neighbour once a day.
  const armed = mine.some((v) => nukeReadiness(state, v, roleOf(plan, v)) >= NUKE_READY);
  const wanted = state.villageOrder
    .map((id) => state.villages[id])
    .filter((t) => {
      if (t.owner === 'barbarian' || underWay.has(t.id) || !mayAttack(state, tribe.id, def, t, 3)) return false;
      const s = plan.sightings[t.id];
      if (!s) return true;
      if (s.failedAt !== undefined) return state.time - s.failedAt >= 8;
      return armed ? !isFresh(state, s) : state.time - s.at >= 24;
    })
    .map((t) => ({ t, d: reachOf(mine, t) * (hasGrudge(state, plan, t.owner) ? 0.5 : 1) }))
    .filter((x) => reachOf(mine, x.t) <= AI_WAR_RANGE)
    .sort((a, b) => a.d - b.d);
  for (const { t } of wanted) {
    if (parties >= SCOUT_PARTIES) return;
    // Six see everything if nobody stops them; after a failure more go, or none.
    const needed = plan.sightings[t.id]?.failedAt !== undefined ? 12 : 4;
    const spare = (v: Village) => (roleOf(plan, v) === 'defense' ? Math.floor(v.troops.scout / 2) : v.troops.scout);
    const from = mine.filter((v) => spare(v) >= needed).sort((a, b) => distance(a, t) - distance(b, t))[0];
    if (!from) continue;
    const troops = { ...emptyUnits(), scout: Math.min(spare(from), needed === 4 ? 6 : 20) };
    if (!checkSend(state, from.id, t.id, troops, 'scout').ok) continue;
    sendArmy(state, from.id, t.id, troops, 'scout');
    parties++;
  }
}

const hasGrudge = (state: GameState, plan: ClanPlan, owner: Owner): boolean => state.time - (plan.attackedBy[owner] ?? -Infinity) <= GRUDGE_HOURS;

// ---------- strikes ----------

type Belief = NonNullable<ReturnType<typeof believed>>;

/** The clan's own forecast, from what it believes about the target. */
function forecast(state: GameState, owner: Owner, troops: UnitCounts, target: Village, belief: Belief, mission: BattleMission, retreatAt: RetreatAt): Advice {
  return advise(
    {
      mission,
      attacker: troops,
      defenders: { sample: () => ({ troops: belief.troops, wall: belief.wall, resources: belief.resources }) },
      traits: [],
      morale: moraleAgainst(state, owner, target),
      realm: realmMods(state, owner, target),
    },
    retreatAt,
    AI_SAMPLES,
    AI_SCREEN_SAMPLES,
  );
}

const moraleAgainst = (state: GameState, owner: Owner, target: Village): number =>
  morale(realmPopulation(state, owner, target), realmPopulation(state, target.owner, target), target.owner);

const oddsOf = (state: GameState, owner: Owner, troops: UnitCounts, target: Village, belief: Belief): number =>
  (attackStrength(troops) * moraleAgainst(state, owner, target)) / defensePower(belief.troops, troops, belief.wall);

interface Clearing {
  village: Village;
  troops: UnitCounts;
  advice: Advice;
}

/**
 * The armies that would clear a target: one if it can do it alone, else several one after another, each
 * weakening the defenders for the next. Null when the clan is not strong enough: then nothing is sent.
 */
function clearingArmies(state: GameState, owner: Owner, def: PersonalityDef, armies: { village: Village; troops: UnitCounts }[], target: Village, belief: Belief, maxLoss: number): Clearing[] | null {
  const byDistance = [...armies].sort((a, b) => distance(a.village, target) - distance(b.village, target));
  for (const a of byDistance) {
    if (oddsOf(state, owner, a.troops, target, belief) < (target.owner === 'barbarian' ? RELIC_ODDS : def.strikeOdds)) continue;
    const advice = forecast(state, owner, a.troops, target, belief, 'assault', 0.75);
    if (advice.prediction.winChance >= def.minWin && advice.prediction.attackerLoss.p50 <= maxLoss) return [{ ...a, advice }];
  }
  // Together: the strongest goes first, against the full garrison.
  const strongest = [...armies].sort((a, b) => attackStrength(b.troops) - attackStrength(a.troops)).slice(0, DIFFICULTIES[state.difficulty].coordinate);
  const total = strongest.reduce((s, a) => s + attackStrength(a.troops), 0);
  if (strongest.length < 2 || total * moraleAgainst(state, owner, target) < defensePower(belief.troops, strongest[0].troops, belief.wall)) return null;
  const out: Clearing[] = [];
  let left = belief;
  let lost = 0;
  let sent = 0;
  for (const a of strongest) {
    const advice = forecast(state, owner, a.troops, target, left, 'assault', 0.75);
    out.push({ ...a, advice });
    const units = totalUnits(a.troops);
    sent += units;
    lost += units * advice.prediction.attackerLoss.p50;
    // The first armies are spent so that the last one wins: together they may lose more than one alone.
    if (advice.prediction.winChance >= def.minWin) return lost / sent <= maxLoss + JOINT_EXTRA_LOSS ? out : null;
    left = { ...left, troops: scaled(left.troops, 1 - advice.prediction.defenderLoss.p50) };
  }
  return null;
}

/**
 * The attack armies at home that are big enough to strike, those promised elsewhere left out. A target that
 * lies open does not have to wait for a full one.
 */
function readyArmies(state: GameState, tribe: Tribe, plan: ClanPlan, target: Village, belief: Belief): { village: Village; troops: UnitCounts }[] {
  const camp = target.owner === 'barbarian';
  const commit = target.owner === 'player' ? DIFFICULTIES[state.difficulty].commit : 1;
  return villagesOf(state, tribe.id)
    .filter((v) => distance(v, target) <= AI_WAR_RANGE)
    .filter((v) => !plan.operation?.waves.some((w) => w.villageId === v.id && !w.sent))
    .map((v) => ({ village: v, troops: scaled(offenseOf(v.troops), commit) }))
    .filter(({ village, troops }) => {
      const n = totalUnits(troops);
      if (n < (camp ? 1 : STRIKE_MIN)) return false;
      return camp || nukeReadiness(state, village, roleOf(plan, village)) >= NUKE_READY || (n >= EASY_PREY_ARMY && oddsOf(state, tribe.id, troops, target, belief) >= EASY_PREY_ODDS);
    });
}

const travelOf = (state: GameState, v: Village, target: Village, troops: UnitCounts, extra: number, at: number): number =>
  marchHours(state, distance(v, target), armySpeed(troops, mountedSpeedBonus(state, v.owner)), extra, at);

/** When to set out to arrive at `landAt`, or null if the season turns in a way that makes it unsure. */
function departFor(state: GameState, v: Village, target: Village, troops: UnitCounts, extra: number, landAt: number): number | null {
  const first = landAt - travelOf(state, v, target, troops, extra, state.time);
  const travel = travelOf(state, v, target, troops, extra, first);
  const departAt = landAt - travel;
  if (departAt < state.time - 1e-9 || Math.abs(travelOf(state, v, target, troops, extra, departAt) - travel) > 1e-9) return null;
  return Math.max(state.time, departAt);
}

interface NobleArmy {
  village: Village;
  troops: UnitCounts;
}

/** Times the clearing armies and the Nobles behind them to land minutes apart. Sets the clan's operation. */
function launch(state: GameState, plan: ClanPlan, target: Village, clearing: Clearing[], nobles: NobleArmy[]): boolean {
  const parts = [
    ...clearing.map((c) => ({ village: c.village, troops: c.troops, plan: c.advice.plan, extra: c.advice.prediction.effects.extraHours, kind: 'clear' as const })),
    ...nobles.map((n) => ({ village: n.village, troops: n.troops, plan: defaultPlan('assault'), extra: 0, kind: 'noble' as const })),
  ];
  const slowest = Math.max(...parts.map((p) => travelOf(state, p.village, target, p.troops, p.extra, state.time)));
  // If winter is about to slow some of the armies down, meet a little later instead.
  for (const wait of [0.1, 1.5, 3]) {
    const landAt = state.time + slowest + wait;
    const waves: OperationWave[] = [];
    for (const [i, p] of parts.entries()) {
      const at = landAt + i * WAVE_GAP;
      const departAt = departFor(state, p.village, target, p.troops, p.extra, at);
      if (departAt === null) break;
      waves.push({ villageId: p.village.id, kind: p.kind, troops: p.troops, plan: p.plan, departAt, landAt: at });
    }
    if (waves.length < parts.length) continue;
    plan.operation = { targetId: target.id, targetOwner: target.owner, landAt, waves };
    sendDueWaves(state);
    return true;
  }
  return false;
}

/** The hour the next army of any joint strike sets out. */
export function nextWaveAt(state: GameState): number {
  let t = Infinity;
  for (const id of state.tribeOrder) {
    for (const w of state.tribes[id].ai?.operation?.waves ?? []) if (!w.sent && w.departAt < t) t = w.departAt;
  }
  return t;
}

/** Sends the armies of joint strikes whose hour has come, and calls off strikes that make no sense any more. */
export function sendDueWaves(state: GameState): void {
  for (const id of state.tribeOrder) {
    const plan = state.tribes[id].ai;
    const op = plan?.operation;
    if (!plan || !op) continue;
    const target = state.villages[op.targetId];
    const off = !target || target.owner !== op.targetOwner || hasPact(state, id, target.owner);
    if (off || op.waves.every((w) => w.sent)) {
      plan.operation = undefined;
      continue;
    }
    for (const [i, w] of op.waves.entries()) {
      if (w.sent || w.departAt > state.time + 1e-9) continue;
      const v = state.villages[w.villageId];
      const troops = emptyUnits();
      if (v?.owner === id) for (const u of UNIT_IDS) troops[u] = Math.min(w.troops[u], v.troops[u]);
      const weak = w.kind === 'noble' ? troops.noble < 1 : attackStrength(troops) < 0.5 * attackStrength(w.troops);
      if (weak || !checkSend(state, w.villageId, op.targetId, troops, 'assault', w.plan).ok) {
        plan.operation = undefined;
        break;
      }
      const m = sendArmy(state, w.villageId, op.targetId, troops, 'assault', w.plan);
      m.arriveAt = Math.max(m.arriveAt, w.landAt);
      if (op.waves.length > 1) m.wave = { n: i + 1, of: op.waves.length, noble: op.waves.some((x) => x.kind === 'noble') };
      w.sent = true;
    }
  }
}

/** How much a clan would like to rule a village: the classic score of good fields, an Academy, a Smithy and barracks. */
export function conquestScore(plan: ClanPlan, capital: Village, target: Village): number {
  const s = plan.sightings[target.id];
  const b = s?.buildings;
  let worth = population(target) / 4 + (b?.lodge ? 30 : 0) + 1.5 * (b?.smithy ?? 0) + 0.75 * ((b?.barracks ?? 0) + (b?.stable ?? 0));
  // Loyalty already shaken: finish what was begun.
  if (s) worth += 100 - s.loyalty;
  if (target.relic) worth = 5 * worth + 200;
  // An enemy's village is worth more than a camp: it comes with armies' worth of buildings, and the enemy loses it.
  else if (target.owner !== 'barbarian') worth = 2.5 * worth + 100;
  // Camps on the doorstep feed the clan better as farms.
  else if (target.owner === 'barbarian' && distance(capital, target) < FARM_RADIUS) worth *= 0.5;
  return worth;
}

/** Sends a clearing army and a Noble train after the village the clan wants most and can take. */
export function planConquest(state: GameState, tribe: Tribe, plan: ClanPlan, def: PersonalityDef): boolean {
  if (plan.operation) return false;
  const mine = villagesOf(state, tribe.id);
  const courts = mine.filter((v) => v.troops.noble > 0);
  if (!courts.length) return false;
  const goal = relicGoal(state, courts[0]);
  const options = state.villageOrder
    .map((id) => state.villages[id])
    .filter((t) => !t.oasis && t.owner !== tribe.id && (!t.relic || t.id === goal?.id))
    .map((t) => ({ t, d: reachOf(courts, t) }))
    .filter(({ t, d }) => {
      // Far away, only a train that can win the village in one go makes sense: loyalty would recover before the next.
      const train = courts.filter((c) => distance(c, t) <= AI_WAR_RANGE).reduce((n, c) => n + c.troops.noble, 0);
      const oneGo = train * NOBLE_HIT >= (plan.sightings[t.id]?.loyalty ?? 100);
      return d <= (oneGo ? AI_WAR_RANGE : t.relic ? AI_RELIC_RANGE : AI_CONQUEST_RANGE) && mayAttack(state, tribe.id, def, t, 1);
    })
    .map(({ t, d }) => ({ t, score: conquestScore(plan, mine[0], t) / (marchHours(state, d, UNITS.noble.speed) + 3) }))
    .sort((a, b) => b.score - a.score);
  for (const { t } of options.slice(0, 5)) {
    const belief = believed(state, plan, t);
    if (!belief) continue;
    const nobles: NobleArmy[] = [];
    for (const c of courts.filter((v) => distance(v, t) <= AI_WAR_RANGE)) {
      const guard = c.troops.axe >= NOBLE_ESCORT ? 'axe' : c.troops.spear >= NOBLE_ESCORT ? 'spear' : null;
      if (!guard) continue;
      const trains = Math.min(c.troops.noble, Math.floor(c.troops[guard] / NOBLE_ESCORT), MAX_NOBLE_WAVES - nobles.length);
      for (let i = 0; i < trains; i++) nobles.push({ village: c, troops: { ...emptyUnits(), noble: 1, [guard]: NOBLE_ESCORT } });
    }
    if (!nobles.length) continue;
    // The escorts are not there to clear the way.
    const armies = readyArmies(state, tribe, plan, t, belief)
      .map((a) => ({ ...a, troops: nobles.filter((n) => n.village.id === a.village.id).reduce((u, n) => subUnits(u, { ...n.troops, noble: 0 }), a.troops) }))
      .filter((a) => totalUnits(a.troops) > 0);
    const clearing = clearingArmies(state, tribe.id, def, armies, t, belief, t.relic ? Math.max(def.maxLoss, 0.6) : def.maxLoss);
    if (clearing && launch(state, plan, t, clearing, nobles)) return true;
  }
  return false;
}

/** Strikes the most tempting clan village its Scouts found weak enough, with a whole attack army or several. */
export function planStrike(state: GameState, tribe: Tribe, plan: ClanPlan, def: PersonalityDef): Village | null {
  const mine = villagesOf(state, tribe.id);
  const ownPeople = realmPopulation(state, tribe.id, mine[0]);
  const busy = new Set(state.movements.filter((m) => goingOut(m.kind) && state.villages[m.homeId]?.owner === tribe.id).map((m) => m.toId));
  if (plan.operation) busy.add(plan.operation.targetId);
  const options: { t: Village; value: number; belief: Belief }[] = [];
  for (const id of state.villageOrder) {
    const t = state.villages[id];
    if (t.owner === 'barbarian' || t.owner === tribe.id || busy.has(id)) continue;
    const d = reachOf(mine, t);
    if (d > AI_WAR_RANGE) continue;
    const belief = believed(state, plan, t);
    if (!belief) continue;
    const armies = readyArmies(state, tribe, plan, t, belief);
    if (!armies.length) continue;
    const odds = Math.max(...armies.map((a) => oddsOf(state, tribe.id, a.troops, t, belief)));
    if (!mayAttack(state, tribe.id, def, t, odds)) continue;
    const grudge = hasGrudge(state, plan, t.owner);
    const theirPeople = realmPopulation(state, t.owner, t);
    const hated = Math.max(0, -attitude(tribe, t.owner)) * 10;
    let value = sumResources(belief.resources) + hated + 300;
    if (grudge) value *= 2;
    // Equals are left in peace unless they started it: the war would cost both dearly.
    else if (Math.abs(theirPeople / ownPeople - 1) <= 0.2) value *= 0.5;
    if (t.relic) value += state.relicRace?.owner === t.owner ? 20000 : 1500;
    // The weakest neighbour first.
    value *= Math.min(3, Math.max(0.3, odds / def.strikeOdds)) / (d / UNITS.axe.speed + 2);
    options.push({ t, value, belief });
  }
  for (const { t, belief } of options.sort((a, b) => b.value - a.value).slice(0, 3)) {
    const clearing = clearingArmies(state, tribe.id, def, readyArmies(state, tribe, plan, t, belief), t, belief, t.relic ? Math.max(def.maxLoss, 0.6) : def.maxLoss);
    if (!clearing) continue;
    if (clearing.length === 1) {
      const c = clearing[0];
      if (!checkSend(state, c.village.id, t.id, c.troops, 'assault', c.advice.plan).ok) continue;
      sendArmy(state, c.village.id, t.id, c.troops, 'assault', c.advice.plan);
      return t;
    }
    if (!plan.operation && launch(state, plan, t, clearing, [])) return t;
  }
  return null;
}

// ---------- defence ----------

/** What a watchtower lets a clan guess about an army on its way (attack strength). */
function guessStrength(troops: UnitCounts, watchtower: number): number {
  if (watchtower >= 6) return attackStrength(troops);
  const n = totalUnits(troops);
  return UNITS.axe.attack * (watchtower >= 3 ? n : n < 20 ? 15 : n < 80 ? 60 : 150);
}

/** Calls help to villages about to be attacked, saves attack armies that cannot hold, and sends borrowed troops home. */
export function defendVillages(state: GameState, tribe: Tribe, plan: ClanPlan): void {
  const mine = villagesOf(state, tribe.id);
  const threats = new Map<VillageId, { at: number; strength: number }>();
  for (const m of state.movements) {
    if (!goingOut(m.kind)) continue;
    const t = state.villages[m.toId];
    if (t?.owner !== tribe.id || m.arriveAt - state.time > watchtowerWarning(t.buildings.watchtower)) continue;
    const old = threats.get(t.id);
    const strength = guessStrength(m.troops, t.buildings.watchtower);
    threats.set(t.id, { at: Math.min(old?.at ?? Infinity, m.arriveAt), strength: Math.max(old?.strength ?? 0, strength) });
  }

  plan.loans = plan.loans.filter((l) => {
    if (l.until > state.time || threats.has(l.toId)) return true;
    const from = state.villages[l.fromId];
    const to = state.villages[l.toId];
    if (from?.owner !== tribe.id || to?.owner !== tribe.id) return false;
    const troops = emptyUnits();
    for (const u of UNIT_IDS) troops[u] = Math.min(l.troops[u], to.troops[u]);
    if (checkSend(state, to.id, from.id, troops, 'reinforce').ok) sendArmy(state, to.id, from.id, troops, 'reinforce');
    return false;
  });

  const lend = (from: Village, to: Village, troops: UnitCounts, until: number): boolean => {
    if (!checkSend(state, from.id, to.id, troops, 'reinforce').ok) return false;
    sendArmy(state, from.id, to.id, troops, 'reinforce');
    plan.loans.push({ fromId: from.id, toId: to.id, troops, until });
    return true;
  };

  for (const [id, threat] of threats) {
    const v = state.villages[id];
    if (plan.loans.some((l) => l.toId === id || l.fromId === id)) continue;
    const typical = { ...emptyUnits(), axe: 2, lightCav: 1 };
    let holds = defensePower(v.troops, typical, v.buildings.wall);
    if (holds >= threat.strength) continue;
    const helpers = mine
      .filter((h) => h.id !== id && !threats.has(h.id) && roleOf(plan, h) !== 'offense')
      .map((h) => ({ h, troops: scaled(defenseOf(h.troops), 0.5) }))
      .filter(({ h, troops }) => totalUnits(troops) >= 10 && state.time + travelOf(state, h, v, troops, 0, state.time) < threat.at)
      .sort((a, b) => distance(a.h, v) - distance(b.h, v))
      .slice(0, DIFFICULTIES[state.difficulty].support);
    for (const { h, troops } of helpers) {
      if (holds >= 1.2 * threat.strength) break;
      if (lend(h, v, troops, threat.at + 2)) holds += defensePower(troops, typical, v.buildings.wall);
    }
    // An attack army is worth little in defense: out of the way with it when the village cannot hold.
    if (threat.strength < 1.5 * holds) continue;
    const army = subUnits(offenseOf(v.troops), promised(plan, id));
    if (totalUnits(army) < 10) continue;
    const refuge = mine.filter((o) => o.id !== id && !threats.has(o.id)).sort((a, b) => distance(a, v) - distance(b, v))[0];
    if (refuge) lend(v, refuge, army, threat.at + 1);
    else {
      const camp = state.villageOrder
        .map((c) => state.villages[c])
        .filter((c) => c.barbarian && !c.relic && distance(c, v) <= AI_RAID_RANGE && attackStrength(army) >= FARM_ODDS * defensePower(campGarrison(plan, c), army, campWall(c)))
        .sort((a, b) => distance(b, v) - distance(a, v))[0];
      if (camp && checkSend(state, id, camp.id, army, 'raid').ok) sendArmy(state, id, camp.id, army, 'raid');
    }
  }
}

/** A stable small number per clan, so they don't all plan their wars in the same hour. */
const stagger = (id: string): number => [...id].reduce((s, c) => s + c.charCodeAt(0), 0);

/** Every clan looks to its defence each hour, farms, and every other hour weighs scouting, conquest and war. */
export function warTurn(state: GameState): void {
  sendDueWaves(state);
  for (const tribe of aliveTribes(state)) {
    const def = PERSONALITIES[tribe.personality];
    const plan = planOf(tribe);
    defendVillages(state, tribe, plan);
    if ((Math.round(state.time) + stagger(tribe.id)) % AI_WAR_EVERY === 0) {
      planConquest(state, tribe, plan, def);
      planStrike(state, tribe, plan, def);
      scoutRivals(state, tribe, plan, def);
    }
    for (const v of villagesOf(state, tribe.id)) farmCamps(state, v, plan);
  }
}
