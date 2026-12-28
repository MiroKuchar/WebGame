//! Armies, scouts and merchants on the road: setting out, and what happens when they arrive.
use crate::ai_intel::{record_clan_battle, record_clan_scouting};
use crate::alliance::allied;
use crate::battle::*;
use crate::conquest::*;
use crate::data::*;
use crate::diplomacy::{has_pact, owner_name, record_grievance};
use crate::guardians::has_relic_land;
use crate::guests::{add_guests, garrison_of, lose_troops, may_station};
use crate::hero::*;
use crate::intel::{observe, record_battle_intel, record_snapshot, tier_for_survivors};
use crate::kit::*;
use crate::market::deliver_goods;
use crate::oasis::spoils_for;
use crate::realm::{apply_realm, mounted_speed_bonus, realm_mods, scout_power};
use crate::restart::{is_safe, safe_until};
use crate::state::*;
use crate::village::{cellar_capacity, start_building, store};
use crate::world::*;
use crate::world_stats::tally_battle;
use std::rc::Rc;

/// Quartermaster: armies the Hero leads take this share of the usual time.
pub const QUARTERMASTER_FACTOR: f64 = 0.75;

/// Troops told to go somewhere and do something.
#[derive(Clone, Copy)]
pub struct Order {
    pub from: Vid,
    pub to: Vid,
    pub troops: Units,
    pub mission: March,
    /// For attacks; a plain one when left out.
    pub plan: Option<BattlePlan>,
    /// The Hero leads.
    pub warlord: bool,
}
impl Order {
    pub fn new(from: Vid, to: Vid, troops: Units, mission: March) -> Order {
        Order { from, to, troops, mission, plan: None, warlord: false }
    }
    pub fn plan(self, plan: BattlePlan) -> Order {
        Order { plan: Some(plan), ..self }
    }
    fn attacks(&self) -> bool {
        matches!(self.mission, March::Raid | March::Assault)
    }
}
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SendCheck {
    /// Game hours on the road.
    pub travel: f64,
    pub arrive_at: f64,
    #[serde(flatten, serialize_with = "crate::world::said")]
    pub check: Check,
}

pub fn check_send(s: &State, o: &Order) -> SendCheck {
    let (from, to) = (s.villages.get(o.from), s.villages.get(o.to));
    let own = o.troops.speed(from.map_or(0.0, |v| mounted_speed_bonus(s, v.owner)));
    let speed = if o.warlord { own.min(WARLORD_SPEED) } else { own };
    let extra = if o.attacks() && o.plan.is_some_and(|p| p.approach == Approach::Siege) { 1.0 } else { 0.0 };
    let quick = if o.warlord && s.warlord.has(Talent::Quartermaster) { QUARTERMASTER_FACTOR } else { 1.0 };
    let travel = from.zip(to).filter(|_| speed.is_finite()).map_or(0.0, |(a, b)| march_hours(s, distance(a, b), speed, extra) * quick);
    SendCheck { travel, arrive_at: s.time + travel, check: may_send(s, o) }
}
fn may_send(s: &State, o: &Order) -> Check {
    use March::*;
    let fail = |why: &'static str| Err(Why::Borrowed(why));
    let Some(from) = s.villages.get(o.from).filter(|v| v.owner != BARBARIAN) else { return fail("You can only send troops from your own village") };
    let Some(to) = s.villages.get(o.to) else { return fail("Unknown target") };
    let (troops, mission, attack) = (&o.troops, o.mission, o.attacks());
    let nobles = troops[Unit::Noble] > 0.0;
    if to.id == from.id {
        return fail("Choose another village as the target");
    }
    if mission == Reinforce && to.owner != from.owner {
        return fail("You can only reinforce your own villages");
    }
    if mission == Support && !may_station(s, from.owner, to.owner) {
        return fail("You can only support your own villages and your allies");
    }
    if mission == Support && nobles {
        return fail("Nobles do not stand guard for others");
    }
    if !matches!(mission, Reinforce | Support) && to.owner == from.owner {
        return fail("That village is yours. Choose Reinforce");
    }
    if attack && is_safe(s, to.owner) {
        let until = when_text(safe_until(s, to.owner).unwrap_or(0.0));
        return Err(format!("{} started again and is protected until {until}", owner_name(s, to.owner)).into());
    }
    if nobles && mission == Assault && to.relic.is_some() && to.owner == BARBARIAN && has_relic_land(s) && distance(from, to) > GUARD_RANGE {
        return Err(format!("Only Nobles from a village within {GUARD_RANGE} tiles can win a shrine from its guardians. Settle nearby first").into());
    }
    if from.owner == PLAYER && !s.world.is_explored(to.x, to.y) {
        return fail("Target is not explored");
    }
    if attack && has_pact(s, from.owner, to.owner) {
        let name = owner_name(s, to.owner);
        return Err(if allied(s, from.owner, to.owner) { format!("{name} is in your alliance") } else { format!("You have a pact with {name}. Break it first (Tribes)") }.into());
    }
    if let Some(oasis) = &to.oasis {
        if mission == Scout {
            return fail("You can count the beasts from here: no need to scout");
        }
        if nobles {
            return fail("Nobles cannot talk to beasts");
        }
        if oasis.holder.and_then(|h| s.villages.get(h)).is_some_and(|h| h.owner == from.owner) {
            return fail("You hold this oasis");
        }
    }
    if o.warlord {
        if from.owner != PLAYER {
            return fail("Only your tribe has a Hero");
        }
        if mission == Scout {
            return fail("The Hero does not scout");
        }
        if mission == Support {
            return fail("The Hero does not stand guard for others");
        }
        can_lead(s, o.from)?;
    }
    if !troops.0.iter().all(|n| n.fract() == 0.0 && *n >= 0.0) {
        return fail("Invalid troop counts");
    }
    let total = troops.total();
    if total == 0.0 && !(o.warlord && mission == Reinforce) {
        return fail("Select some troops");
    }
    if !from.troops.covers(troops) {
        return fail("Not enough troops at home");
    }
    if mission == Scout && total != troops[Unit::Scout] {
        return fail("Only Scouts can scout");
    }
    if attack && total == troops[Unit::Scout] {
        return fail("Scouts cannot fight alone. Choose Scout");
    }
    if mission == Raid && nobles {
        return fail("Nobles only join assaults");
    }
    if attack && let Some(why) = o.plan.and_then(|p| plan_problems(&p, troops).into_iter().next()) {
        return Err(why.into());
    }
    Ok(())
}

/// Takes the troops out of their village, ready to march.
pub fn muster(s: &mut State, o: &Order) -> Result<Movement, Why> {
    let plan = o.attacks().then(|| o.plan.unwrap_or_else(|| default_plan(o.mission)));
    let c = check_send(s, &Order { plan, ..*o });
    c.check?;
    if o.warlord {
        s.warlord.away = true;
    }
    // Whoever goes to war gives up the protection of a new start.
    let owner = s[o.from].owner;
    if o.attacks()
        && s[o.to].owner != BARBARIAN
        && let Some(safe) = &mut s.safe_until
    {
        safe.shift_remove(&owner);
    }
    let from = &mut s[o.from];
    from.troops = from.troops.less(&o.troops);
    Ok(Movement { plan, warlord: o.warlord, ..Movement::new(s.next('m'), o.mission, o.from, o.from, o.to, o.troops, s.time, c.arrive_at) })
}
/// Sends troops on their way. Returns the moment they arrive.
pub fn send_army(s: &mut State, o: &Order) -> Result<f64, Why> {
    let m = muster(s, o)?;
    let at = m.arrive_at;
    s.movements.push(m);
    Ok(at)
}

/// One movement has arrived (it is already off the road).
pub fn resolve_arrival(s: &mut State, m: &Movement, rng: &mut Rng, events: &mut Events) {
    match m.kind {
        March::Return => arrive_home(s, m, events),
        March::Scout => arrive_scouts(s, m, rng, events),
        March::Reinforce => arrive_reinforcement(s, m, events),
        March::Support => arrive_support(s, m, events),
        March::Trade => {
            let (delivered, back) = deliver_goods(s, m);
            // What other clans cart about is their own business.
            if s.villages.get(m.home_id).is_none_or(|v| v.owner != PLAYER) {
                return;
            }
            let rest = if back > 0.0 { format!("; {back} did not fit and go back") } else { String::new() };
            let text = format!("Merchants delivered {delivered} resources to {}{rest}.", s[m.to_id].name);
            events.push(GameEvent::new(s.time, EventKind::Trade, text).of(m.to_id));
        }
        March::Raid | March::Assault => arrive_at_target(s, m, rng, events),
    }
}

/// Starts the way back from `m`'s target.
fn send_home(s: &mut State, m: &Movement, troops: Units, loot: Res) {
    // The Hero comes home even when nobody else does.
    if !troops.any() && !m.warlord {
        return;
    }
    let (from, home) = (&s[m.to_id], &s[m.home_id]);
    let own = troops.speed(mounted_speed_bonus(s, home.owner));
    let speed = if m.warlord { own.min(WARLORD_SPEED) } else { own };
    let arrive_at = s.time + march_hours(s, distance(from, home), speed, 0.0);
    let back = Movement { loot, spotted: m.spotted, warlord: m.warlord, ..Movement::new(s.next('m'), March::Return, m.home_id, m.to_id, m.home_id, troops, s.time, arrive_at) };
    s.movements.push(back);
}
fn hero_stays(s: &mut State, home: Vid) {
    s.warlord.away = false;
    s.warlord.home_id = home;
}

fn arrive_home(s: &mut State, m: &Movement, events: &mut Events) {
    let id = m.home_id;
    if s.villages.get(id).is_none() {
        return;
    }
    if m.warlord {
        hero_stays(s, id);
    }
    let time = s.time;
    let home = &mut s[id];
    store(home, &m.loot);
    if m.merchants.is_some_and(|n| n > 0.0) {
        return; // Merchants are free again; any unsold goods are back in store.
    }
    if let Some(b) = &home.barbarian {
        // War parties rejoin the camp; the camp never grows past its normal size.
        home.troops = Units(std::array::from_fn(|u| b.garrison.0[u].min(home.troops.0[u] + m.troops.0[u])));
        return;
    }
    home.troops = home.troops.plus(&m.troops);
    if home.owner == PLAYER {
        let loot = m.loot.sum();
        let with = if loot > 0.0 { format!(" with {loot} resources") } else { String::new() };
        events.push(GameEvent::new(time, EventKind::Army, format!("{} returned to {}{with}.", m.troops.describe(), home.name)).of(id));
    }
}
/// Reinforcements join the target village for good: it now feeds and commands them.
fn arrive_reinforcement(s: &mut State, m: &Movement, events: &mut Events) {
    let Some((target, home)) = s.villages.get(m.to_id).zip(s.villages.get(m.home_id)) else { return };
    if target.owner != home.owner {
        // The village was lost on the way: turn back.
        return send_home(s, m, m.troops, Res::NONE);
    }
    let (mine, from) = (target.owner == PLAYER, home.name.clone());
    s[m.to_id].troops = s[m.to_id].troops.plus(&m.troops);
    if m.warlord {
        hero_stays(s, m.to_id);
    }
    if !mine {
        return;
    }
    let who = match (m.warlord, m.troops.any()) {
        (true, true) => format!("{} with {}", s.warlord.name, m.troops.describe()),
        (true, false) => s.warlord.name.clone(),
        _ => m.troops.describe(),
    };
    let text = format!("{who} from {from} {} {}.", if m.warlord { "arrived in" } else { "joined" }, s[m.to_id].name);
    events.push(GameEvent::new(s.time, EventKind::Army, text).of(m.to_id));
}
/// Troops take up their post in an ally's village, or one of their own. They stay their home's.
fn arrive_support(s: &mut State, m: &Movement, events: &mut Events) {
    let Some((target, home)) = s.villages.get(m.to_id).zip(s.villages.get(m.home_id)) else { return };
    let (host_owner, home_owner) = (target.owner, home.owner);
    if !may_station(s, home_owner, host_owner) {
        return send_home(s, m, m.troops, Res::NONE);
    }
    if m.to_id == m.home_id {
        s[m.home_id].troops = s[m.home_id].troops.plus(&m.troops);
    } else {
        add_guests(s, m.to_id, m.home_id, &m.troops);
    }
    if home_owner != PLAYER && host_owner != PLAYER {
        return;
    }
    let who = m.troops.describe();
    let whose = if home_owner == PLAYER { format!("Your {who}") } else { format!("{who} of {}", owner_name(s, home_owner)) };
    let about = if host_owner == PLAYER { m.to_id } else { m.home_id };
    events.push(GameEvent::new(s.time, EventKind::Army, format!("{whose} now stand guard in {}.", s[m.to_id].name)).of(about));
}

/// Scouts fight the target's Scouts, who are at home and may have a Watchtower to help. The more survive, the more they see.
fn arrive_scouts(s: &mut State, m: &Movement, rng: &mut Rng, events: &mut Events) {
    let Some((target, home)) = s.villages.get(m.to_id).zip(s.villages.get(m.home_id)) else { return };
    if target.owner == home.owner {
        // The village became ours while they were on the way: nothing to spy on, so they stay.
        return arrive_reinforcement(s, m, events);
    }
    let owner = home.owner;
    let sent = m.troops[Unit::Scout];
    let strength = sent * scout_power(s, owner);
    let guards = target.troops[Unit::Scout];
    let tower = target.buildings[Building::Watchtower];
    let defense = guards * DEFENDING_SCOUT_STRENGTH * (1.0 + 0.1 * tower as f64) * scout_power(s, target.owner);
    let noticed = target.owner == PLAYER && (defense > 0.0 || tower > 0);
    let lost = if strength <= defense {
        sent
    } else {
        let exact = sent * pow15(defense / strength);
        sent.min(exact.floor() + if rng.next() < exact - exact.floor() { 1.0 } else { 0.0 })
    };
    if strength > 2.0 * defense && guards > 0.0 {
        s[m.to_id].troops[Unit::Scout] -= (guards / 2.0).ceil();
    }
    let survivors = sent - lost;
    let tier = tier_for_survivors(survivors);
    let seen = (tier > 0).then(|| observe(&s[m.to_id], tier, s.time, rng));
    let mine = owner == PLAYER;
    if !mine {
        record_clan_scouting(s, owner, m.to_id, seen.as_ref());
    } else if let Some(seen) = &seen {
        record_snapshot(s, m.to_id, seen);
        let (x, y) = s[m.to_id].spot();
        s.world.reveal(x, y, ARMY_SIGHT);
    }
    send_home(s, m, Units::of(&[(Unit::Scout, survivors)]), Res::NONE);
    // Foreign Scouts are only noticed where someone keeps watch.
    if !mine && !noticed && !s.observer {
        return;
    }
    let foreign = noticed && !mine;
    let id = s.next('r');
    let saw = seen.is_some();
    // What foreign Scouts saw of a player's village stays their secret.
    let report = ScoutReport { id, at: s.time, attacker_village_id: m.home_id, target_village_id: m.to_id, sent, lost, seen: seen.filter(|_| !foreign), foreign, read: s.observer };
    s.reports.push(Rc::new(Report::Scout(report)));
    let (target, home) = (&s[m.to_id].name, &s[m.home_id].name);
    if foreign {
        let caught = if lost == 0.0 {
            String::new()
        } else if lost == sent {
            format!(": all of {sent} caught")
        } else {
            format!(": {lost} of {sent} caught")
        };
        let text = format!("Scouts of {} from {home} were seen at {target}{caught}.", owner_name(s, owner));
        events.push(GameEvent::new(s.time, EventKind::Warning, text).of(m.to_id).report(id));
    }
    if mine {
        let text = if saw {
            format!("Scouts reached {target} (intel tier {tier}{}).", if lost > 0.0 { format!(", {lost} lost") } else { String::new() })
        } else {
            format!("No scout came back from {target}.")
        };
        events.push(GameEvent::new(s.time, EventKind::Scout, text).of(m.home_id).report(id));
    }
}

fn arrive_at_target(s: &mut State, m: &Movement, rng: &mut Rng, events: &mut Events) {
    let (to, from) = (m.to_id, m.home_id);
    let Some((target, home)) = s.villages.get(to).zip(s.villages.get(from)) else { return };
    let (attacker, defender) = (home.owner, target.owner);
    if defender == attacker {
        // The target became ours while the army marched: the troops join it.
        return arrive_reinforcement(s, m, events);
    }
    if has_pact(s, attacker, defender) {
        // A pact was sworn while the army marched: it turns back without a fight.
        if attacker == PLAYER {
            let text = format!("Your army reached {} but turned back: you are now at peace with {}.", target.name, owner_name(s, defender));
            events.push(GameEvent::new(s.time, EventKind::Army, text).of(from));
        }
        return send_home(s, m, m.troops, Res::NONE);
    }
    let mission = m.kind;
    let assault = mission == March::Assault;
    // The player's troops standing guard in an ally's village fight there too.
    let helping = defender != PLAYER && target.guests.iter().flat_map(Map::keys).any(|id| s[*id].owner == PLAYER);
    let involves_player = attacker == PLAYER || defender == PLAYER || helping;
    let plan = m.plan.unwrap_or_else(|| default_plan(mission));
    let doctrine = if defender == PLAYER { target.doctrine } else { Doctrine::Hold };
    let mut effects = plan_effects(&plan, &target.traits, doctrine);
    let realm = realm_mods(s, attacker, defender);
    apply_realm(&mut effects, &realm);
    let morale = morale_between(s, attacker, home, target);
    effects.all.att *= morale;
    // The Hero leads the attack, or stands with the defenders of their village.
    let leads = m.warlord;
    let defends = !leads && defender == PLAYER && warlord_at(s, to);
    if leads {
        apply_leader(&mut effects, &leader_bonus(&s.warlord, target));
    }
    effects.all.def *= guard_bonus(s, target);
    let defenders = garrison_of(target);
    let battle = Battle::new(mission, &m.troops, &defenders, target.buildings[Building::Wall], &effects, plan.retreat_at);
    let reported = involves_player || s.observer;
    let o = battle.fight(rng, reported);
    let undefended = o.result == BattleResult::Undefended;
    lose_troops(s, to, &o.defender_losses);
    let survivors = m.troops.less(&o.attacker_losses);

    // Rams and Catapults leave lasting damage after a won assault. Builders whose work was wrecked take up what waits.
    let time = s.time;
    let siege = if assault && o.attacker_won { siege_damage(&mut s[to], &survivors, effects.ram_factor, &plan, rng) } else { None };
    if siege.is_some() {
        start_building(&mut s[to], time);
    }

    // Nobles talk to the survivors: each lowers loyalty. At 0 the village changes hands.
    let mut loyalty = None;
    let mut shake = |v: &mut Village, hit: f64, unrest: f64| {
        let before = v.loyalty;
        v.loyalty = (before - hit).max(0.0);
        v.unrest_until = Some(time + unrest);
        loyalty = Some(Change { before, after: v.loyalty });
        v.loyalty <= 0.0
    };
    let mut captured = false;
    if assault && o.attacker_won && survivors[Unit::Noble] > 0.0 {
        captured = shake(&mut s[to], noble_loyalty_hit(rng, survivors[Unit::Noble], realm.noble), UNREST_HOURS);
    }
    // The guardians come to drive settlers out: beaten twice, a village goes back to the wild.
    let wrath = attacker == BARBARIAN && s[from].relic.is_some();
    if wrath && o.attacker_won {
        captured = shake(&mut s[to], GUARD_LOYALTY, GUARD_EVERY + 2.0);
    }

    let target = &mut s[to];
    let mut loot = Res::NONE;
    if o.attacker_won && !captured && survivors.any() {
        loot = take_loot(&target.resources, &survivors, effects.loot_factor, effects.carry_factor, cellar_capacity(target.buildings[Building::Cellar]));
        target.resources = target.resources.minus(&loot);
    }
    // Slain beasts leave hides and meat, as much as the survivors can carry.
    let mut spoils = 0.0;
    if target.oasis.is_some() {
        let found = spoils_for(&o.defender_losses);
        let room = (survivors.carry() * effects.carry_factor).floor() - loot.sum();
        let factor = if found.sum() > 0.0 { (room / found.sum()).clamp(0.0, 1.0) } else { 0.0 };
        let taken = found.map(|n| (n * factor).floor());
        loot = loot.plus(&taken);
        spoils = taken.sum();
        if !target.troops.any()
            && let Some(oasis) = &mut target.oasis
        {
            oasis.cleared_at = Some(time);
        }
    }

    // The Hero gains experience for the enemies slain and takes wounds for the losses.
    let mut deeds = None;
    if leads || (defends && !undefended) {
        let (mine, lost, slain) = if leads { (&m.troops, &o.attacker_losses, &o.defender_losses) } else { (&defenders, &o.defender_losses, &o.attacker_losses) };
        let escaped = leads && !survivors.any();
        let share = if escaped {
            1.0
        } else if mine.any() {
            lost.total() / mine.total()
        } else {
            0.0
        };
        let hurt = wound(&mut s.warlord, share, rng);
        let xp = xp_for_kills(slain);
        let levels_gained = gain_xp(s, xp, events);
        deeds = Some(HeroDeeds { side: if leads { Fighter::Attacker } else { Fighter::Defender }, xp, wound: hurt, levels_gained, escaped });
    }

    // What the player learns.
    let triggered = if undefended { vec![] } else { effects.triggered };
    let mut discovered = vec![];
    if attacker == PLAYER {
        let v = &s[to];
        let (x, y, wall, now, unrest) = (v.x, v.y, v.buildings[Building::Wall], v.loyalty, v.unrest_until);
        s.world.reveal(x, y, ARMY_SIGHT);
        let shown: Vec<Trait> = triggered.iter().map(|t| t.r#trait).collect();
        discovered = record_battle_intel(s, to, &defenders, wall, &shown, now, unrest);
        if let Some(b) = &mut s[to].barbarian {
            b.grudge += if assault { 1.5 } else { 1.0 };
        }
    }
    record_grievance(
        s,
        attacker,
        defender,
        if captured {
            GRIEVANCE_CAPTURE
        } else if assault {
            GRIEVANCE_ASSAULT
        } else {
            GRIEVANCE_RAID
        },
    );
    record_clan_battle(s, attacker, to, defender, &defenders, &loot, &o.attacker_losses);

    if reported {
        let id = s.next('r');
        let v = &s[to];
        let found = discovered.len();
        let report = BattleReport {
            id,
            at: time,
            mission,
            plan,
            doctrine,
            result: o.result,
            rounds: o.rounds,
            triggered,
            discovered,
            morale,
            loyalty,
            captured,
            warlord: deeds,
            siege,
            spoils: (spoils > 0.0).then_some(spoils),
            wave: m.wave,
            attacker_village_id: from,
            defender_village_id: to,
            attacker_owner: attacker,
            defender_owner: defender,
            attacker_troops: m.troops,
            attacker_losses: o.attacker_losses,
            defender_troops: defenders,
            defender_losses: o.defender_losses,
            wall_level: v.buildings[Building::Wall],
            attack_power: o.attack_power,
            defense_power: o.defense_power,
            luck: o.luck,
            attacker_won: o.attacker_won,
            loot,
            read: !involves_player,
        };
        if s.observer {
            tally_battle(s, &report);
        }
        s.reports.push(Rc::new(Report::Battle(report)));
        if involves_player {
            let (name, home) = (&s[to].name, &s[from].name);
            let (kind, about, text) = if helping && attacker != PLAYER {
                let end = if o.attacker_won { "the village was overrun" } else { "the attack was beaten off" };
                (EventKind::Battle, to, format!("Your troops fought for {} at {name}: {end}.", owner_name(s, defender)))
            } else if defender == PLAYER {
                let whose = if attacker != BARBARIAN { format!(" ({})", owner_name(s, attacker)) } else { String::new() };
                let end = match (o.attacker_won, captured) {
                    (false, _) => "the attack was beaten off",
                    (true, false) => "the village was plundered",
                    (true, true) if wrath => "its people were driven out",
                    (true, true) => "the village fell",
                };
                (if o.attacker_won { EventKind::Warning } else { EventKind::Battle }, to, format!("{home}{whose} attacked {name}: {end}."))
            } else {
                let shaken = loyalty.filter(|_| !captured).map_or(String::new(), |l| format!(" · loyalty {} → {}", l.before, l.after));
                let learned = if found > 0 { format!(" · discovered {found} trait{}", if found > 1 { "s" } else { "" }) } else { String::new() };
                let what = if assault { "Assault" } else { "Raid" };
                (EventKind::Battle, from, format!("{what} on {name}: {}{shaken}{learned}.", if o.attacker_won { "victory" } else { "defeat" }))
            };
            events.push(GameEvent::new(time, kind, text).of(about).report(id));
        }
    }

    if captured && attacker != BARBARIAN {
        // The Nobles stay to govern; the rest of the army garrisons the new village.
        capture_village(s, to, attacker, &survivors, rng, events);
        if leads {
            hero_stays(s, to);
        }
        return;
    }
    if captured {
        back_to_the_wild(s, to, rng, events);
    }
    send_home(s, m, survivors, loot);
}

/// Lasting damage from a won assault: surviving Rams knock levels off the wall, surviving Catapults off the building
/// the plan names (or a random one).
fn siege_damage(v: &mut Village, survivors: &Units, ram_factor: f64, plan: &BattlePlan, rng: &mut Rng) -> Option<SiegeDamage> {
    if v.oasis.is_some() {
        return None;
    }
    let mut out = SiegeDamage { wall: None, building: None };
    let wall = v.buildings[Building::Wall];
    let rammed = ram_damage(survivors[Unit::Ram], wall as f64, ram_factor).floor() as i32;
    if rammed > 0 {
        v.buildings[Building::Wall] = wall - rammed;
        out.wall = Some(Change { before: wall as f64, after: (wall - rammed) as f64 });
        drop_queued(v, Building::Wall);
    }
    let catapults = survivors[Unit::Catapult];
    if catapults > 0.0 {
        let built: Vec<Building> = Building::ALL.iter().copied().filter(|b| *b != Building::Wall && v.buildings[*b] > 0).collect();
        let wanted = plan.catapult_target.and_then(|aim| aim.0).filter(|b| v.buildings[*b] > 0);
        if let Some(id) = wanted.or_else(|| (!built.is_empty()).then(|| *rng.pick(&built))) {
            let before = v.buildings[id];
            // The Main Building never falls below level 1.
            let floor = i32::from(id == Building::Hall);
            let after = floor.max(before - catapult_damage(catapults, before as f64) as i32);
            if after < before {
                v.buildings[id] = after;
                out.building = Some(BuildingChange { id, before: before as f64, after: after as f64 });
                drop_queued(v, id);
            }
        }
    }
    (out.wall.is_some() || out.building.is_some()).then_some(out)
}
/// A damaged building's queued upgrades are lost (their levels no longer follow).
fn drop_queued(v: &mut Village, id: Building) {
    v.queue.retain(|q| q.target != Target::Building { id });
}
