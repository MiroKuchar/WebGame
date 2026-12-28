//! Single steps of the engine, for the tests and the balance scripts: the game itself never asks for these.
use crate::ai::{build, supply, train};
use crate::ai_alliance::alliance_turn;
use crate::ai_intel::{believed, camp_garrison, plan_of};
use crate::ai_plan::*;
use crate::ai_war::*;
use crate::alliance::*;
use crate::barbarians::barbarian_turn;
use crate::bridge::write_json;
use crate::conquest::capture_village;
use crate::data::*;
use crate::diplomacy::diplomacy_turn;
use crate::guests::{add_guests, lose_troops};
use crate::kit::*;
use crate::realm::check_victory;
use crate::state::*;
use crate::time::{advance, settle, trim_world_reports};
use crate::village::{enqueue_upgrade, net_production, store};
use crate::world::Rng;
use serde::Serialize;

/// Does one step. The answer is [what it says, what happened, the state of chance].
pub fn drill(s: &mut State, name: &str, args: &str, out: &mut Vec<u8>) -> Option<Result<(), String>> {
    let mut events = Events::new();
    let mut chance = 0;
    macro_rules! steps {
        ($($name:literal => |$($arg:ident: $type:ty),*| $value:expr),* $(,)?) => {
            match name {
                $($name => match serde_json::from_str::<($($type,)*)>(args) {
                    Ok(($($arg,)*)) => tell(out, &$value, &events, chance),
                    Err(e) => return Some(Err(e.to_string())),
                },)*
                _ => return None,
            }
        };
    }
    fn tell(out: &mut Vec<u8>, said: &impl Serialize, events: &Events, chance: u32) {
        write_json(out, &(said, events, chance));
    }
    let def = |p: Personality| &PERSONALITIES[p.i()];
    steps! {
        "advance" => |to: f64| advance(s, to),
        "settle" => |v: Vid, time: f64| settle(s, v, time, &mut events),
        "enqueueUpgrade" => |v: Vid, t: Target| match enqueue_upgrade(s, v, t) { Ok(()) => (), Err(why) => return Some(Err(why.into())) },
        "store" => |v: Vid, goods: Res| store(&mut s[v], &goods),
        "aiBuild" => |v: Vid, p: Personality| { let net = net_production(s, &s[v], None); build(s, v, def(p), &net) },
        "aiTrain" => |v: Vid, p: Personality, saving: Option<Res>| train(s, v, def(p), saving),
        "aiSupply" => |clan: Owner| supply(s, clan),
        "farmCamps" => |v: Vid| { let before = s.movements.len(); farm_camps(s, v); s.movements.len() - before },
        "farmAs" => |v: Vid, plan: ClanPlan| {
            // The player has no clan of its own to keep a plan in: one stands in for as long as this takes.
            let mut stand_in = s.tribes.values().next().cloned();
            if let Some(t) = &mut stand_in { t.id = PLAYER; t.ai = Some(plan); }
            stand_in.and_then(|t| {
                s.tribes.insert(PLAYER, t);
                farm_camps(s, v);
                s.tribes.take_out(PLAYER).and_then(|t| t.ai)
            })
        },
        "scoutRivals" => |clan: Owner, p: Personality| scout_rivals(s, clan, def(p)),
        "planStrike" => |clan: Owner, p: Personality| plan_strike(s, clan, def(p)),
        "planConquest" => |clan: Owner, p: Personality| { plan_conquest(s, clan, def(p)); plan_of(s, clan).operation.is_some() },
        "defendVillages" => |clan: Owner| defend_villages(s, clan),
        "reviewPlan" => |clan: Owner, p: Personality| review_plan(s, clan, def(p)),
        "mayAttack" => |clan: Owner, p: Personality, target: Vid, odds: f64| may_attack(s, clan, def(p), &s[target], odds),
        "believed" => |clan: Owner, target: Vid| believed(plan_of(s, clan), &s[target], s.time),
        "campGarrison" => |clan: Owner, camp: Vid| camp_garrison(plan_of(s, clan), &s[camp]),
        "nukeReadiness" => |v: Vid, role: Role, troops: Units| nuke_readiness(s, &s[v], role, &troops),
        "barbarianTurn" => |state: u32| { let mut rng = Rng(state); barbarian_turn(s, &mut rng); chance = rng.0; },
        "captureVillage" => |v: Vid, owner: Owner, garrison: Units, state: u32| { let mut rng = Rng(state); capture_village(s, v, owner, &garrison, &mut rng, &mut events); chance = rng.0; },
        "diplomacyTurn" => | | diplomacy_turn(s, &mut events),
        "allianceTurn" => | | alliance_turn(s, &mut events),
        "foundAlliance" => |founder: Owner, name: String| found_alliance(s, founder, &name),
        "joinAlliance" => |id: Aid, owner: Owner, beaten: bool, from: Option<String>| join_alliance(s, id, owner, match &from {
            Some(name) => Entry::With(name, beaten),
            None if beaten => Entry::Beaten,
            None => Entry::Freely,
        }),
        "leaveAlliance" => |owner: Owner, how: Happening| leave_alliance(s, owner, how),
        "gainXp" => |amount: f64| crate::hero::gain_xp(s, amount, &mut events),
        "checkVictory" => | | check_victory(s, &mut events),
        "addGuests" => |host: Vid, home: Vid, troops: Units| add_guests(s, host, home, &troops),
        "loseTroops" => |v: Vid, losses: Units| lose_troops(s, v, &losses),
        "trimWorldReports" => | | trim_world_reports(&mut s.reports),
        "reveal" => |x: i32, y: i32, radius: i32| s.world.reveal(x, y, radius),
    }
    Some(Ok(()))
}
