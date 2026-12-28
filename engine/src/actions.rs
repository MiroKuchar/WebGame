//! Everything the player can do. Each action is checked in full before anything changes.
use crate::ai_alliance::*;
use crate::alliance::*;
use crate::army::{cancel_training, enqueue_training};
use crate::battle::default_plan;
use crate::charter::{clean_tag, give_post};
use crate::data::*;
use crate::diplomacy::*;
use crate::guests::send_guests_home;
use crate::hero::{check_learn_talent, check_spend_point};
use crate::kit::*;
use crate::market::{exchange, send_resources};
use crate::movement::{Order, send_army};
use crate::oasis::{check_claim, check_release, set_holder};
use crate::quests::claim_quest;
use crate::research::{cancel_research, start_research};
use crate::state::*;
use crate::time::{add_to_log, advance};
use crate::village::{cancel_queue_item, enqueue_upgrade};
use crate::world::Check;
use serde::Deserialize;
use std::rc::Rc;

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Action {
    UpgradeField {
        village_id: Vid,
        kind: Resource,
    },
    UpgradeBuilding {
        village_id: Vid,
        building_id: Building,
    },
    CancelQueueItem {
        village_id: Vid,
        index: usize,
    },
    Train {
        village_id: Vid,
        unit_id: Unit,
        count: f64,
    },
    CancelTraining {
        village_id: Vid,
        building: Yard,
        index: usize,
    },
    RecallTroops {
        home_id: Vid,
        host_id: Vid,
    },
    SendArmy {
        from_id: Vid,
        to_id: Vid,
        troops: Units,
        mission: March,
        plan: Option<BattlePlan>,
        #[serde(default)]
        warlord: bool,
    },
    SendResources {
        from_id: Vid,
        to_id: Vid,
        resources: Res,
    },
    Exchange {
        village_id: Vid,
        give: Resource,
        get: Resource,
        amount: f64,
    },
    SetDoctrine {
        village_id: Vid,
        doctrine: Doctrine,
    },
    MarkReportRead {
        report_id: Key,
    },
    MarkAllReportsRead,
    RenameVillage {
        village_id: Vid,
        name: String,
    },
    ProposePact {
        tribe_id: Owner,
    },
    BreakPact {
        tribe_id: Owner,
    },
    FoundAlliance {
        name: String,
    },
    InviteClan {
        tribe_id: Owner,
    },
    JoinAlliance {
        alliance_id: Aid,
    },
    LeaveAlliance,
    EditAlliance {
        name: String,
        tag: String,
        motto: String,
        about: String,
    },
    GivePost {
        post: Post,
        to: Option<Owner>,
    },
    ExpelClan {
        tribe_id: Owner,
    },
    DemandSubmission {
        tribe_id: Owner,
    },
    /// The leader names the alliance's enemy (null for peace).
    SetWarTarget {
        side: Option<Side>,
    },
    SendTribute {
        village_id: Vid,
        tribe_id: Owner,
        resources: Res,
    },
    SpendPoint {
        stat: Stat,
    },
    LearnTalent {
        talent: Talent,
    },
    ClaimOasis {
        village_id: Vid,
        oasis_id: Vid,
    },
    ReleaseOasis {
        oasis_id: Vid,
    },
    Research {
        village_id: Vid,
        unit_id: Unit,
    },
    CancelResearch,
    ClaimQuest,
    ToggleQuests,
    PlayOn,
    /// Lets time pass up to a game hour.
    Advance {
        to: f64,
    },
    SetPaused {
        paused: bool,
    },
}

fn own(s: &State, id: Vid, why: &'static str) -> Check {
    if s.villages.get(id).is_some_and(|v| v.owner == PLAYER) { Ok(()) } else { Err(why.into()) }
}
/// Longer runs of blanks become one, and what is too long is cut.
fn line(text: &str, max: usize) -> String {
    head(&text.split_whitespace().collect::<Vec<_>>().join(" "), max)
}

/// The single entry point for changing the game. When it refuses, nothing has changed.
pub fn apply(s: &mut State, action: Action) -> Check {
    use Action::*;
    let decided = s.outcome.as_ref().is_some_and(|o| !s.observer && !(s.play_on && o.kind != Ending::Defeat));
    if decided && !matches!(action, MarkReportRead { .. } | MarkAllReportsRead | PlayOn) {
        return Err("The game is over".into());
    }
    let mut events = Events::new();
    match action {
        UpgradeField { village_id, kind } => {
            own(s, village_id, "Unknown village")?;
            enqueue_upgrade(s, village_id, Target::Field { kind })?;
        }
        UpgradeBuilding { village_id, building_id: id } => {
            own(s, village_id, "Unknown village")?;
            enqueue_upgrade(s, village_id, Target::Building { id })?;
        }
        CancelQueueItem { village_id, index } => {
            own(s, village_id, "Nothing to cancel")?;
            if index >= s[village_id].queue.len() {
                return Err("Nothing to cancel".into());
            }
            let time = s.time;
            cancel_queue_item(&mut s[village_id], index, time);
            s.villages.build_changed(village_id);
        }
        Train { village_id, unit_id, count } => {
            own(s, village_id, "Unknown village")?;
            enqueue_training(s, village_id, unit_id, count)?;
        }
        CancelTraining { village_id, building, index } => {
            own(s, village_id, "Nothing to cancel")?;
            if index >= s[village_id].training[building].len() {
                return Err("Nothing to cancel".into());
            }
            cancel_training(&mut s[village_id], building, index);
        }
        SendArmy { from_id, to_id, troops, mission, plan, warlord } => {
            own(s, from_id, "You can only send troops from your own village")?;
            if matches!(mission, March::Return | March::Trade) {
                return Err("Unknown mission".into());
            }
            let plan = matches!(mission, March::Raid | March::Assault).then(|| plan.unwrap_or_else(|| default_plan(mission)));
            send_army(s, &Order { from: from_id, to: to_id, troops, mission, plan, warlord })?;
        }
        RecallTroops { home_id, host_id } => {
            const NONE: &str = "No troops of yours stand guard there";
            own(s, home_id, NONE)?;
            if s.villages.get(host_id).and_then(|v| v.guests.as_ref()).is_none_or(|g| !g.contains_key(&home_id)) {
                return Err(NONE.into());
            }
            send_guests_home(s, host_id, home_id);
        }
        SendResources { from_id, to_id, resources } => send_resources(s, from_id, to_id, &resources)?,
        Exchange { village_id, give, get, amount } => {
            own(s, village_id, "Unknown village")?;
            exchange(&mut s[village_id], give, get, amount)?;
        }
        SetDoctrine { village_id, doctrine } => {
            own(s, village_id, "Invalid doctrine")?;
            s[village_id].doctrine = doctrine;
        }
        MarkReportRead { report_id } => {
            let Some(r) = s.reports.iter_mut().find(|r| r.id() == report_id) else { return Err("Unknown report".into()) };
            *Rc::make_mut(r).read() = true;
        }
        MarkAllReportsRead => {
            for r in s.reports.iter_mut().filter(|r| !r.is_read()) {
                *Rc::make_mut(r).read() = true;
            }
        }
        RenameVillage { village_id, name } => {
            let name = head(name.trim(), 24);
            own(s, village_id, "Invalid name")?;
            if name.is_empty() {
                return Err("Invalid name".into());
            }
            s[village_id].name = name.into();
        }
        ProposePact { tribe_id } => {
            pact_answer(s, tribe_id).check?;
            propose_pact(s, tribe_id, &mut events);
        }
        BreakPact { tribe_id } => {
            check_break_pact(s, tribe_id)?;
            break_pact(s, tribe_id, &mut events);
        }
        SendTribute { village_id, tribe_id, resources } => pay_tribute(s, village_id, tribe_id, &resources, &mut events)?,
        FoundAlliance { name } => {
            check_found(s, &name)?;
            let id = found_alliance(s, PLAYER, &head(name.trim(), NAME_MAX));
            say(s, &mut events, format!("You founded {}. Invite clans to it.", s.alliances[&id].name));
        }
        InviteClan { tribe_id } => {
            check_invite(s, tribe_id)?;
            if let Some(mine) = s.player_alliance {
                player_joins(s, mine, tribe_id, &mut events);
            }
        }
        JoinAlliance { alliance_id } => {
            check_join(s, alliance_id)?;
            player_joins(s, alliance_id, PLAYER, &mut events);
        }
        LeaveAlliance => {
            if alliance_of(s, PLAYER).is_none() {
                return Err("You are in no alliance".into());
            }
            part_ways(s, PLAYER, &mut events);
        }
        ExpelClan { tribe_id } => {
            let Some(mine) = alliance_of(s, PLAYER).filter(|a| a.members[0] == PLAYER) else { return Err("Only the leader of an alliance sends members away".into()) };
            if !mine.members.contains(&tribe_id) {
                return Err("They are not in your alliance".into());
            }
            part_ways(s, tribe_id, &mut events);
        }
        DemandSubmission { tribe_id } => {
            if alliance_of(s, PLAYER).is_some_and(|a| a.members[0] != PLAYER) {
                return Err("Only the leader of an alliance demands submission".into());
            }
            let side = side_of(s, PLAYER);
            submission_answer(s, tribe_id, side)?;
            submit(s, tribe_id, side, &mut events);
        }
        SetWarTarget { side } => {
            check_target(s, side)?;
            if let Some(mine) = s.player_alliance {
                set_war(s, mine, side);
                if let Some(side) = side {
                    say(s, &mut events, format!("You called {} to war with {}.", s.alliances[&mine].name, owner_name(s, side)));
                }
            }
        }
        EditAlliance { name, tag, motto, about } => {
            check_edit(s, &name, &tag)?;
            if let Some(a) = s.player_alliance.and_then(|id| s.alliances.get_mut(&id)) {
                a.name = line(&name, NAME_MAX);
                a.tag = clean_tag(&tag);
                a.motto = line(&motto, MOTTO_MAX);
                a.about = line(&about, ABOUT_MAX);
            }
        }
        GivePost { post, to } => {
            check_post(s, to)?;
            if let Some(mine) = s.player_alliance {
                give_post(s, mine, post, to);
            }
        }
        SpendPoint { stat } => {
            check_spend_point(&s.warlord)?;
            s.warlord.points -= 1;
            s.warlord.stats[stat] += 1.0;
        }
        LearnTalent { talent } => {
            check_learn_talent(&s.warlord, talent)?;
            s.warlord.talents.push(talent);
        }
        ClaimOasis { village_id, oasis_id } => {
            check_claim(s, village_id, oasis_id)?;
            set_holder(s, oasis_id, Some(village_id));
        }
        ReleaseOasis { oasis_id } => {
            check_release(s, oasis_id)?;
            set_holder(s, oasis_id, None);
        }
        Research { village_id, unit_id } => {
            own(s, village_id, "Unknown village")?;
            start_research(s, village_id, unit_id)?;
        }
        CancelResearch => {
            if !cancel_research(s, PLAYER) {
                return Err("No research under way".into());
            }
        }
        ClaimQuest => claim_quest(s)?,
        ToggleQuests => s.quests.hidden = !s.quests.hidden,
        PlayOn => {
            if !s.outcome.as_ref().is_some_and(|o| matches!(o.kind, Ending::Dominion | Ending::RelicWin)) {
                return Err("Nothing to play on from".into());
            }
            s.play_on = true;
        }
        Advance { to } => {
            if s.paused {
                return Err("The world is paused".into());
            }
            advance(s, to);
        }
        SetPaused { paused } => {
            if s.ironman && paused {
                return Err("Ironman worlds never pause".into());
            }
            s.paused = paused;
        }
    }
    add_to_log(s, events);
    Ok(())
}
