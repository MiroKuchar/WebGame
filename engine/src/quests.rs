//! The guide: one goal after another, each with a reward.
use crate::army::{is_soldier, owned_troops};
use crate::data::*;
use crate::kit::*;
use crate::state::*;
use crate::village::store;
use crate::world::Check;
use std::rc::Rc;

/// Has the player done what a goal asks for?
pub fn quest_done(s: &State, index: usize) -> bool {
    let mine = || s.villages_of(PLAYER).iter().map(|v| &s[*v]);
    let built = |b: Building, level: i32| mine().any(|v| v.buildings[b] >= level);
    let fought = |f: &dyn Fn(&BattleReport) -> bool| s.reports.iter().any(|r| matches!(&**r, Report::Battle(r) if r.attacker_owner == PLAYER && f(r)));
    let Some((id, ..)) = QUESTS.get(index) else { return false };
    match *id {
        "firstField" => mine().any(|v| v.fields.0.iter().any(|l| *l >= 1)),
        "allFields" => mine().any(|v| v.fields.0.iter().all(|l| *l >= 2)),
        "hall3" => built(Building::Hall, 3),
        "barracks" => built(Building::Barracks, 1),
        "warband" => mine().map(|v| owned_troops(s, v).iter().filter(|(u, _)| is_soldier(*u)).map(|x| x.1).sum::<f64>()).sum::<f64>() >= 40.0,
        "firstRaid" => fought(&|r| r.attacker_won && r.defender_owner == BARBARIAN),
        "scout" => s.reports.iter().any(|r| matches!(&**r, Report::Scout(r) if r.seen.is_some())),
        "exploit" => fought(&|r| r.attacker_won && r.triggered.iter().any(|t| t.result == Outcome::Exploited)),
        "warlord" => fought(&|r| r.warlord.as_ref().is_some_and(|w| w.side == Fighter::Attacker)),
        "oasis" => mine().any(|v| !s.villages.oases_of(v.id).is_empty()),
        "lodge" => built(Building::Lodge, 1),
        "secondVillage" => s.villages_of(PLAYER).len() >= 2,
        "relics" => s.villages.shrines().any(|v| v.owner == PLAYER || s.intel.get(&v.id).is_some_and(|i| i.troops.is_some())),
        _ => false,
    }
}
/// Collects the reward of the current goal (into the first village, up to its storage) and moves on.
pub fn claim_quest(s: &mut State) -> Check {
    let Some((_, title, reward)) = QUESTS.get(s.quests.current) else { return Err("The guide is complete".into()) };
    if !quest_done(s, s.quests.current) {
        return Err("Not done yet".into());
    }
    let Some(home) = s.villages_of(PLAYER).first().copied() else { return Err("No village".into()) };
    store(&mut s[home], &Res([*reward; 4]));
    let text = format!("Goal reached: {title}. {reward} of each resource delivered to {}.", s[home].name);
    let event = GameEvent::new(s.time, EventKind::Info, text).of(home);
    s.log.push(Rc::new(event));
    s.quests.current += 1;
    Ok(())
}
