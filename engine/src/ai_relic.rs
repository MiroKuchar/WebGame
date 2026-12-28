//! How alliances win relics. No clan can do it alone: one member near the relic land takes a village there and holds
//! it as the base, the others send it defenders, and their attack armies meet before the shrine.
use crate::ai_plan::defense_of;
use crate::ai_war::*;
use crate::alliance::alliance_of;
use crate::army::{owned_troops, stationed_abroad};
use crate::battle::defense_power;
use crate::data::*;
use crate::guardians::{guard_host, guarded_by, guarded_shrines, has_relic_land};
use crate::guests::{garrison_of, send_guests_home};
use crate::intel::Defenders;
use crate::kit::*;
use crate::movement::{Order, send_army};
use crate::state::*;
use crate::world::*;
use crate::worldgen::middle_of;
use std::rc::Rc;

/// Allies march this far to defend a base or to storm a shrine (tiles).
pub const HELP_RANGE: f64 = 45.0;
/// An alliance smaller than this keeps out of the relic land.
const CAMPAIGN_MEMBERS: usize = 3;
/// Bases an alliance holds in the relic land at a time, captured shrines left out.
const MOST_BASES: usize = 1;
/// For a base, Nobles walk further than for a farm.
pub const BASE_RANGE: f64 = 18.0;
/// The least Nobles worth a storm.
const LEAST_NOBLES: f64 = 2.0;
/// Of its defenders, a village lends its allies this share.
const LENT: f64 = 0.6;
/// Help is not sent in smaller bands than this.
const LEAST_HELP: f64 = 200.0;
/// Defenders a base should have for each attacker's strength it must face.
const SAFE_ODDS: f64 = 2.0;
/// An alliance dares to take a base with this much of it at home.
const BOLD_ODDS: f64 = 1.2;
/// Strength a captured shrine should stand against, its guardians gone.
const SHRINE_WATCH: f64 = 60000.0;

/// Those who stand with an owner, itself included.
fn members(s: &State, owner: Owner) -> Vec<Owner> {
    alliance_of(s, owner).map_or(vec![owner], |a| a.members.clone())
}
/// Villages of these owners in sight of a guarded shrine: from there their Nobles can win it.
fn bases_of(s: &State, owners: &[Owner]) -> Vec<Vid> {
    let near = guarded_shrines(s).flat_map(|v| s.villages.near(&[v.id], GUARD_RANGE));
    near.filter(|v| owners.contains(&s[*v].owner)).collect::<Set<Vid>>().into_iter().collect()
}
fn campaigning(s: &State) -> bool {
    s.time >= s.difficulty().relic_start
}
/// Should this clan take a village in sight of a shrine now, as its alliance's base?
pub fn wants_base(s: &State, clan: Owner) -> bool {
    let Some(a) = alliance_of(s, clan) else { return false };
    if a.members.len() < CAMPAIGN_MEMBERS || !campaigning(s) || guarded_shrines(s).next().is_none() {
        return false;
    }
    let bases: Vec<Vid> = bases_of(s, &a.members).into_iter().filter(|v| s[*v].relic.is_none()).collect();
    bases.len() < MOST_BASES && !bases.iter().any(|v| s[*v].owner == clan)
}
/// Have the allies in reach enough defenders between them to stand the guardians' next host?
pub fn could_hold_base(s: &State, clan: Owner) -> bool {
    let middle = middle_of(&s.world);
    let host = guard_host(s.time);
    let mut troops = Units::NONE;
    for o in members(s, clan).into_iter().filter(|o| *o != PLAYER) {
        for v in s.villages_of(o).iter().map(|v| &s[*v]).filter(|v| distance(*v, &middle) <= HELP_RANGE) {
            troops = troops.plus(&defense_of(&v.troops));
        }
    }
    defense_power(&troops.map(|n| n * LENT), &host, 3.0) >= BOLD_ODDS * host.attack()
}
/// The member of an alliance that wants a base and lives nearest to the middle of the land: the one to work its way there.
pub fn leads_the_way(s: &State, clan: Owner) -> bool {
    if !wants_base(s, clan) {
        return false;
    }
    let middle = middle_of(&s.world);
    let reach = |o: Owner| earliest(s.villages_of(o).iter().map(|v| distance(&s[*v], &middle)));
    let mine = reach(clan);
    members(s, clan).into_iter().all(|o| o == PLAYER || o == clan || reach(o) >= mine)
}
/// Is this village one of a clan's bases, so that its Nobles wait for the shrine?
pub fn is_base(s: &State, v: &Village) -> bool {
    campaigning(s) && guarded_by(s, v).is_some()
}
/// The nearest shrine a base can win.
fn goal_from(s: &State, bases: &[Vid]) -> Option<Vid> {
    let pairs = guarded_shrines(s).flat_map(|v| bases.iter().map(move |b| (v.id, distance(&s[*b], v))));
    least_by(pairs.filter(|p| p.1 <= GUARD_RANGE), |p| p.1).map(|p| p.0)
}
/// The clan that leads the way brings its Nobles to its village nearest to a possible base, once that is near enough.
pub fn gather_for_base(s: &mut State, clan: Owner) {
    if !leads_the_way(s, clan) {
        return;
    }
    let mut front = None;
    let mut front_d = BASE_RANGE;
    for v in s.villages_of(clan).iter().copied() {
        for t in s.villages.near(&[v], BASE_RANGE) {
            let t = &s[t];
            let d = distance(&s[v], t);
            if t.owner == BARBARIAN && t.oasis.is_none() && t.relic.is_none() && d < front_d && guarded_by(s, t).is_some() {
                (front, front_d) = (Some(v), d);
            }
        }
    }
    if let Some(front) = front {
        gather_nobles(s, clan, front);
    }
}
/// Attack armies of the whole alliance that can march into the relic land (the player commands their own).
pub fn allied_armies(s: &State, clan: Owner, goal: Vid) -> (Defenders, Vec<Army>) {
    // Reckon with a little more than the eye can see: a storm that fails costs the whole alliance dearly.
    let g = &s[goal];
    let belief = Defenders { troops: g.troops.map(|n| (n * 1.15).ceil()), wall: g.buildings[Building::Wall], resources: g.resources };
    let armies = members(s, clan).into_iter().filter(|o| o.is_clan()).flat_map(|o| ready_armies(s, o, goal, &belief, HELP_RANGE, true)).collect();
    (belief, armies)
}
/// Nobles gather at the base, a guard with each.
fn gather_nobles(s: &mut State, clan: Owner, base: Vid) {
    let coming: f64 = s.movements.to(base).filter(|m| m.kind == March::Reinforce).map(|m| m.troops[Unit::Noble]).sum();
    let mut have = s[base].troops[Unit::Noble] + coming;
    let most = MAX_NOBLE_WAVES as f64;
    for id in s.villages_of(clan).to_vec() {
        if have >= most {
            return;
        }
        let v = &s[id];
        if id == base || v.troops[Unit::Noble] == 0.0 || guarded_by(s, v).is_some() || distance(v, &s[base]) > HELP_RANGE {
            continue;
        }
        let Some(guard) = escort(&v.troops, &[Unit::Axe, Unit::Spear]) else { continue };
        let nobles = v.troops[Unit::Noble].min(most - have).min((v.troops[guard] / NOBLE_ESCORT).floor());
        let troops = Units::of(&[(Unit::Noble, nobles), (guard, nobles * NOBLE_ESCORT)]);
        if send_army(s, &Order::new(id, base, troops, March::Reinforce)).is_ok() {
            have += nobles;
        }
    }
}
/// The clan with a base leads the storm on its shrine; its allies' armies come along.
pub fn plan_relic(s: &mut State, clan: Owner, def: &PersonalityDef) {
    if !campaigning(s) {
        return;
    }
    let bases = bases_of(s, &[clan]);
    let Some(goal) = goal_from(s, &bases) else { return clear_for_player(s, clan, def) };
    let near: Vec<Vid> = bases.into_iter().filter(|b| distance(&s[*b], &s[goal]) <= GUARD_RANGE).collect();
    // Nobles only come to a base that can stand the next host.
    if near.iter().all(|b| short_of(s, &s[*b]).0 > 0.0 && s[*b].troops[Unit::Noble] == 0.0) {
        return;
    }
    let Some(court) = least_by(near.iter().copied(), |b| -s[*b].troops[Unit::Noble]) else { return };
    gather_nobles(s, clan, court);
    if crate::ai_intel::plan_of(s, clan).operation.is_some() {
        return;
    }
    let mut nobles = Vec::new();
    for b in near {
        add_nobles(&mut nobles, &s[b], &[Unit::Axe, Unit::Spear, Unit::Sword]);
    }
    if (nobles.len() as f64) < LEAST_NOBLES.min((s[goal].loyalty / NOBLE_HIT).ceil()) {
        return;
    }
    let (belief, armies) = allied_armies(s, clan, goal);
    if let Some(clearing) = clearing_armies(s, clan, def, &without_escorts(armies, &nobles), goal, &belief, def.max_loss.max(0.6), RELIC_ARMIES) {
        launch(s, clan, goal, &clearing, &nobles);
    }
}
/// When the player holds the base, their allies break the guard of the shrine, and leave the Nobles to the player.
fn clear_for_player(s: &mut State, clan: Owner, def: &PersonalityDef) {
    let all = members(s, clan);
    if crate::ai_intel::plan_of(s, clan).operation.is_some() || all.iter().find(|o| **o != PLAYER) != Some(&clan) || !all.contains(&PLAYER) {
        return;
    }
    let Some(goal) = goal_from(s, &bases_of(s, &[PLAYER])) else { return };
    let g = &s[goal];
    if g.barbarian.as_ref().is_none_or(|b| g.troops.total() < 0.4 * b.garrison.total()) || s.movements.to(goal).any(|m| m.kind == March::Assault) {
        return;
    }
    let (belief, armies) = allied_armies(s, clan, goal);
    let Some(clearing) = clearing_armies(s, clan, def, &armies, goal, &belief, def.max_loss.max(0.6), RELIC_ARMIES) else { return };
    if launch(s, clan, goal, &clearing, &[]) {
        let at = crate::ai_intel::plan_of(s, clan).operation.as_ref().map_or(s.time, |op| op.land_at);
        let armies = if clearing.len() == 1 { "army" } else { "armies" };
        let text = format!("Your allies storm {} on {} with {} {armies}. Send your Nobles in right behind them.", s[goal].name, when_text(at), clearing.len());
        let event = GameEvent::new(s.time, EventKind::Diplomacy, text).of(goal);
        s.log.push(Rc::new(event));
    }
}

/// How much more defense a base or a captured shrine needs, and against whom. 0 or less = it stands.
fn short_of(s: &State, v: &Village) -> (f64, Units) {
    let (against, strength) = match v.wrath_at {
        Some(at) => (guard_host(at), guard_host(at).attack()),
        None => (Units::of(&[(Unit::Axe, 700.0), (Unit::LightCav, 380.0)]), SHRINE_WATCH),
    };
    let coming = s.movements.to(v.id).filter(|m| matches!(m.kind, March::Support | March::Reinforce)).fold(garrison_of(v), |sum, m| sum.plus(&m.troops));
    (SAFE_ODDS * strength - defense_power(&coming, &against, v.buildings[Building::Wall] as f64), against)
}
fn needs_help(s: &State, v: &Village) -> bool {
    has_relic_land(s) && (v.wrath_at.is_some() || (v.relic.is_some() && v.owner != BARBARIAN))
}
/// Sends defenders to the alliance's villages in the relic land, and calls them home when nothing is left to guard.
pub fn help_allies(s: &mut State, clan: Owner) {
    let mine = s.villages_of(clan).to_vec();
    for v in &mine {
        let idle: Vec<Vid> = stationed_abroad(s, &s[*v]).map(|x| x.0).filter(|host| !needs_help(s, &s[*host])).collect();
        for host in idle {
            send_guests_home(s, host, *v);
        }
    }
    // The base that already stands best comes first: help spread thin saves none of them.
    let mut hosts: Vec<Vid> = members(s, clan).into_iter().flat_map(|o| s.villages_of(o)).copied().filter(|v| needs_help(s, &s[*v])).collect();
    hosts.sort_by(|a, b| by(garrison_of(&s[*b]).total(), garrison_of(&s[*a]).total()));
    for host in hosts {
        let (mut missing, against) = short_of(s, &s[host]);
        if missing <= 0.0 {
            continue;
        }
        let far = |v: &Vid| distance(&s[*v], &s[host]);
        let mut donors: Vec<Vid> = mine.iter().copied().filter(|v| *v != host && !needs_help(s, &s[*v]) && far(v) <= HELP_RANGE).collect();
        donors.sort_by(|a, b| by(far(a), far(b)));
        for id in donors {
            if missing <= 0.0 {
                break;
            }
            let v = &s[id];
            let all = defense_of(&owned_troops(s, v));
            let there = stationed_abroad(s, v).fold(Units::NONE, |sum, x| sum.plus(x.1));
            let away = s.movements.from(id).filter(|m| m.kind == March::Support).fold(there, |sum, m| sum.plus(&m.troops));
            let troops = Units(std::array::from_fn(|u| v.troops.0[u].min((LENT * all.0[u]).floor() - away.0[u]).max(0.0)));
            if troops.total() < LEAST_HELP || send_army(s, &Order::new(id, host, troops, March::Support)).is_err() {
                continue;
            }
            missing -= defense_power(&troops, &against, s[host].buildings[Building::Wall] as f64);
        }
    }
}
