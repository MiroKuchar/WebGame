import { claimQuest } from './quests';
import { RESOURCE_KEYS } from '../data/resources';
import { defaultPlan, DOCTRINE_IDS } from '../data/tactics';
import { cancelTraining, checkTrain, enqueueTraining } from './army';
import { cancelQueueItem, checkUpgrade, enqueueUpgrade } from './construction';
import { checkExchange, checkSendResources, exchange, sendResources } from './market';
import { checkBreakPact, breakPact, checkTribute, ownerName, pactAnswer, payTribute, proposePact } from './diplomacy';
import { ABOUT_MAX, MOTTO_MAX, NAME_MAX } from '../data/allianceTexts';
import { checkEdit, checkFound, checkInvite, checkJoin, checkPost, checkTarget, partWays, playerJoins, setWar, submissionAnswer, submit } from './aiAlliance';
import { allianceOf, foundAlliance, say, sideOf } from './alliance';
import { cleanTag, givePost } from './allianceCharter';
import { sendGuestsHome } from './guests';
import { checkSend, sendArmy } from './movement';
import { checkClaim, checkRelease, claimOasis } from './oasis';
import { checkLearnTalent, checkSpendPoint } from './warlord';
import { advance, MAX_LOG } from './time';
import { cancelResearch, checkResearch, startResearch } from './research';
import type { ActionResult, ConstructionTarget, GameAction, GameEvent, GameState } from './types';

/** A deep copy of plain data (the state is nothing else), several times faster than structuredClone. */
function copy<T>(x: T): T {
  if (typeof x !== 'object' || x === null) return x;
  if (Array.isArray(x)) {
    const out = new Array(x.length);
    for (let i = 0; i < x.length; i++) out[i] = copy(x[i]);
    return out as T;
  }
  const out = { ...x };
  for (const k in out) if (typeof out[k] === 'object') out[k] = copy(out[k]);
  return out;
}

/**
 * The state copied for a change. Reports, log lines and history points never change once written, so the
 * new state shares them (in new arrays) instead of copying them: in a busy world they are most of the state.
 */
export function copyState(state: GameState): GameState {
  const { reports, log, clanHistory, worldHistory, ...rest } = state;
  const next = copy(rest) as GameState;
  next.reports = reports.slice();
  next.log = log.slice();
  if (clanHistory) next.clanHistory = { ...clanHistory };
  if (worldHistory) next.worldHistory = worldHistory;
  return next;
}

type AllianceAction = Extract<GameAction, { type: 'foundAlliance' | 'inviteClan' | 'joinAlliance' | 'leaveAlliance' | 'expelClan' | 'demandSubmission' | 'setWarTarget' | 'editAlliance' | 'givePost' }>;

/** The player's moves around alliances. Returns why one is refused, or null when it is done. Mutates state. */
function changeAlliance(state: GameState, action: AllianceAction, events: GameEvent[]): string | null {
  const mine = allianceOf(state, 'player');
  switch (action.type) {
    case 'foundAlliance': {
      const c = checkFound(state, action.name);
      if (!c.ok) return c.reason;
      const a = foundAlliance(state, 'player', action.name.trim().slice(0, NAME_MAX));
      say(state, events, `You founded ${a.name}. Invite clans to it.`);
      return null;
    }
    case 'inviteClan': {
      const c = checkInvite(state, action.tribeId);
      if (!c.ok) return c.reason;
      playerJoins(state, mine!, action.tribeId, events);
      return null;
    }
    case 'joinAlliance': {
      const c = checkJoin(state, action.allianceId);
      if (!c.ok) return c.reason;
      playerJoins(state, state.alliances[action.allianceId], 'player', events);
      return null;
    }
    case 'leaveAlliance':
      if (!mine) return 'You are in no alliance';
      partWays(state, 'player', events);
      return null;
    case 'expelClan':
      if (mine?.members[0] !== 'player') return 'Only the leader of an alliance sends members away';
      if (!mine.members.includes(action.tribeId)) return 'They are not in your alliance';
      partWays(state, action.tribeId, events);
      return null;
    case 'demandSubmission': {
      if (mine && mine.members[0] !== 'player') return 'Only the leader of an alliance demands submission';
      const side = sideOf(state, 'player');
      const c = submissionAnswer(state, action.tribeId, side);
      if (!c.ok) return c.reason;
      submit(state, action.tribeId, side, events);
      return null;
    }
    case 'setWarTarget': {
      const c = checkTarget(state, action.side);
      if (!c.ok) return c.reason;
      setWar(state, mine!, action.side ?? undefined);
      if (action.side) say(state, events, `You called ${mine!.name} to war with ${ownerName(state, action.side)}.`);
      return null;
    }
    case 'editAlliance': {
      const c = checkEdit(state, action);
      if (!c.ok) return c.reason;
      const line = (text: string, max: number) => text.replace(/\s+/g, ' ').trim().slice(0, max);
      Object.assign(mine!, { name: line(action.name, NAME_MAX), tag: cleanTag(action.tag), motto: line(action.motto, MOTTO_MAX), about: line(action.about, ABOUT_MAX) });
      return null;
    }
    case 'givePost': {
      const c = checkPost(state, action.to);
      if (!c.ok) return c.reason;
      givePost(state, mine!, action.post, action.to ?? undefined);
      return null;
    }
  }
}

/**
 * The single entry point for changing the game. Pure: it returns a new state
 * and never mutates the input.
 */
export function applyAction(state: GameState, action: GameAction): ActionResult {
  if (state.outcome && !state.observer && !(state.playOn && state.outcome.kind !== 'defeat') && action.type !== 'markReportRead' && action.type !== 'markAllReportsRead' && action.type !== 'playOn') {
    return { ok: false, error: 'The game is over' };
  }
  const next = copyState(state);
  const fail = (error: string): ActionResult => ({ ok: false, error });
  const ownVillage = (id: string) => {
    const v = next.villages[id];
    return v && v.owner === 'player' ? v : undefined;
  };

  switch (action.type) {
    case 'upgradeField':
    case 'upgradeBuilding': {
      const v = ownVillage(action.villageId);
      if (!v) return fail('Unknown village');
      let target: ConstructionTarget;
      if (action.type === 'upgradeField') {
        if (!RESOURCE_KEYS.includes(action.kind)) return fail('Unknown field');
        target = { type: 'field', kind: action.kind };
      } else {
        target = { type: 'building', id: action.buildingId };
      }
      const check = checkUpgrade(next, v, target);
      if (!check.ok) return fail(check.reason);
      enqueueUpgrade(next, v, target);
      return { ok: true, state: next };
    }
    case 'cancelQueueItem': {
      const v = ownVillage(action.villageId);
      if (!v?.queue[action.index]) return fail('Nothing to cancel');
      cancelQueueItem(v, action.index, next.time);
      return { ok: true, state: next };
    }
    case 'train': {
      const v = ownVillage(action.villageId);
      if (!v) return fail('Unknown village');
      const check = checkTrain(next, v, action.unitId, action.count);
      if (!check.ok) return fail(check.reason);
      enqueueTraining(next, v, action.unitId, action.count);
      return { ok: true, state: next };
    }
    case 'cancelTraining': {
      const v = ownVillage(action.villageId);
      if (!v?.training[action.building]?.[action.index]) return fail('Nothing to cancel');
      cancelTraining(next, v, action.building, action.index);
      return { ok: true, state: next };
    }
    case 'sendArmy': {
      if (!ownVillage(action.fromId)) return fail('You can only send troops from your own village');
      const battle = action.mission === 'raid' || action.mission === 'assault';
      const plan = battle ? (action.plan ?? defaultPlan(action.mission as 'raid' | 'assault')) : undefined;
      const check = checkSend(next, action.fromId, action.toId, action.troops, action.mission, plan, !!action.warlord);
      if (!check.ok) return fail(check.reason);
      sendArmy(next, action.fromId, action.toId, action.troops, action.mission, plan, !!action.warlord);
      return { ok: true, state: next };
    }
    case 'recallTroops': {
      const host = next.villages[action.hostId];
      if (!ownVillage(action.homeId) || !host?.guests?.[action.homeId]) return fail('No troops of yours stand guard there');
      sendGuestsHome(next, host, action.homeId);
      return { ok: true, state: next };
    }
    case 'sendResources': {
      const check = checkSendResources(next, action.fromId, action.toId, action.resources);
      if (!check.ok) return fail(check.reason);
      sendResources(next, action.fromId, action.toId, action.resources);
      return { ok: true, state: next };
    }
    case 'exchange': {
      const v = ownVillage(action.villageId);
      if (!v) return fail('Unknown village');
      const check = checkExchange(v, action.give, action.get, action.amount);
      if (!check.ok) return fail(check.reason);
      exchange(v, action.give, action.get, action.amount);
      return { ok: true, state: next };
    }
    case 'setDoctrine': {
      const v = ownVillage(action.villageId);
      if (!v || !DOCTRINE_IDS.includes(action.doctrine)) return fail('Invalid doctrine');
      v.doctrine = action.doctrine;
      return { ok: true, state: next };
    }
    case 'markReportRead': {
      // Reports are shared with the previous state: replace the one that changes, never mutate it.
      if (!next.reports.some((x) => x.id === action.reportId)) return fail('Unknown report');
      next.reports = next.reports.map((x) => (x.id === action.reportId ? { ...x, read: true } : x));
      return { ok: true, state: next };
    }
    case 'markAllReportsRead':
      next.reports = next.reports.map((r) => (r.read ? r : { ...r, read: true }));
      return { ok: true, state: next };
    case 'renameVillage': {
      const v = ownVillage(action.villageId);
      const name = action.name.trim().slice(0, 24);
      if (!v || !name) return fail('Invalid name');
      v.name = name;
      return { ok: true, state: next };
    }
    case 'proposePact': {
      const answer = pactAnswer(next, action.tribeId);
      if (!answer.ok) return fail(answer.reason);
      const events: GameEvent[] = [];
      proposePact(next, action.tribeId, events);
      next.log = [...next.log, ...events].slice(-MAX_LOG);
      return { ok: true, state: next };
    }
    case 'breakPact': {
      const check = checkBreakPact(next, action.tribeId);
      if (!check.ok) return fail(check.reason);
      const events: GameEvent[] = [];
      breakPact(next, action.tribeId, events);
      next.log = [...next.log, ...events].slice(-MAX_LOG);
      return { ok: true, state: next };
    }
    case 'foundAlliance':
    case 'inviteClan':
    case 'joinAlliance':
    case 'leaveAlliance':
    case 'expelClan':
    case 'demandSubmission':
    case 'setWarTarget':
    case 'editAlliance':
    case 'givePost': {
      const events: GameEvent[] = [];
      const reason = changeAlliance(next, action, events);
      if (reason) return fail(reason);
      next.log = [...next.log, ...events].slice(-MAX_LOG);
      return { ok: true, state: next };
    }
    case 'sendTribute': {
      const check = checkTribute(next, action.villageId, action.tribeId, action.resources);
      if (!check.ok) return fail(check.reason);
      const events: GameEvent[] = [];
      payTribute(next, action.villageId, action.tribeId, action.resources, events);
      next.log = [...next.log, ...events].slice(-MAX_LOG);
      return { ok: true, state: next };
    }
    case 'spendPoint': {
      const check = checkSpendPoint(next.warlord, action.stat);
      if (!check.ok) return fail(check.reason);
      next.warlord.points -= 1;
      next.warlord.stats[action.stat] += 1;
      return { ok: true, state: next };
    }
    case 'learnTalent': {
      const check = checkLearnTalent(next.warlord, action.talent);
      if (!check.ok) return fail(check.reason);
      next.warlord.talents.push(action.talent);
      return { ok: true, state: next };
    }
    case 'claimOasis': {
      const check = checkClaim(next, action.villageId, action.oasisId);
      if (!check.ok) return fail(check.reason);
      claimOasis(next, action.villageId, action.oasisId);
      return { ok: true, state: next };
    }
    case 'releaseOasis': {
      const check = checkRelease(next, action.oasisId);
      if (!check.ok) return fail(check.reason);
      next.villages[action.oasisId].oasis!.holder = null;
      return { ok: true, state: next };
    }
    case 'research': {
      const v = ownVillage(action.villageId);
      if (!v) return fail('Unknown village');
      const check = checkResearch(next, v.id, action.unitId);
      if (!check.ok) return fail(check.reason);
      startResearch(next, v.id, action.unitId);
      return { ok: true, state: next };
    }
    case 'cancelResearch':
      return cancelResearch(next, 'player') ? { ok: true, state: next } : fail('No research under way');
    case 'claimQuest': {
      const r = claimQuest(next);
      return r.ok ? { ok: true, state: next } : fail(r.reason);
    }
    case 'toggleQuests':
      next.quests.hidden = !next.quests.hidden;
      return { ok: true, state: next };
    case 'playOn':
      if (!next.outcome || next.outcome.kind === 'defeat' || next.outcome.kind === 'relicLoss' || next.outcome.kind === 'dominionLoss') return fail('Nothing to play on from');
      next.playOn = true;
      return { ok: true, state: next };
    case 'advance':
      if (next.paused) return fail('The world is paused');
      advance(next, action.to);
      return { ok: true, state: next };
    case 'setPaused':
      if (next.ironman && action.paused) return fail('Ironman worlds never pause');
      next.paused = action.paused || undefined;
      return { ok: true, state: next };
  }
}
