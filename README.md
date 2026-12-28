# Emberwild

A single-player tribal strategy game in real time, like a classic browser strategy server: builds,
training and marches run on their own clocks, resources come in all the time, and the world goes on
while the game is closed. The world speed is chosen when a world begins (1× Classic, 5×, 25×, 100×
Blitz, or Custom with separate speeds for building, training, resources and marching). You build an
economy, conquer villages among rival clans on a land of your chosen size (Small 100×100 tiles with about 22
clans, up to Huge 400×400 with over 150), found or join alliances, and win battles by scouting the enemy's weaknesses and
choosing a battle plan. Or choose **Observe a world** on the main menu and watch the clans play it out
on their own, or **Observe the end game** to walk in when one side holds half of the land or 3 relics
(`src/store/endgame.ts`).

## Run

Node 22 is installed locally at `~/.local/node` (it is not on the system PATH):

```sh
export PATH=~/.local/node/bin:$PATH
npm install
npm run dev      # http://localhost:5173
npm test         # engine tests (Vitest)
npm run build
npm run sim -- --hours 300 --seed 1 --difficulty hard --bot   # headless game for balancing
npm run balance -- --seeds 60 --hours 300 --samples 2000      # culture backtest (under half a minute, on 8 cores)
npm run war-stats -- --seed 7 --hours 480                 # how AI clans wage war: army sizes, scouting, farming, captures
```

**The engine** is written in Rust (`engine/`) and runs as WebAssembly. The built engine is part of the project (`src/engine/engine.wasm`), so playing and working on the screens needs no Rust. After changing a rule in `engine/src` or a number in `src/data`, build it again:

```sh
export PATH=~/.cargo/bin:$PATH
npm run engine   # writes the Rust tables from src/data, builds, and copies the result to src/engine/engine.wasm (about 40 s)
```

This needs Rust with the browser target: install it from [rustup.rs](https://rustup.rs), then `rustup target add wasm32-unknown-unknown`. `npm test` and `npm run build` stop with a message when the Rust tables no longer match `src/data`.

`npm run sim` plays a game without the UI. It plays the world game hour by game hour, prints each tribe's standing every `--every` hours (25 by default), counts attacks and captures (`--size small|medium|large|huge` picks the land), times every hour (the median, 95th percentile and slowest), and fails on broken invariants. With `--bot` a simple AI also plays your side; without it you stay idle.

`npm run balance` checks that no culture is overpowered (see [Balance](#balance)). It exits non-zero when a check fails. `src/engine/siege.test.ts` runs a small version of it with every `npm test`.

## How to win

A **side** is a whole alliance, or a clan (or you) standing alone. A side wins together. The numbers are in `src/data/alliances.ts` and `src/data/relics.ts`; the game shows them, with every side's progress, on Tribes → Victory (observers: Ledger → Victory).

- **Rule the land:** hold 80% of all settled villages for 24 game hours in a row. Settled villages belong to a clan or to you; barbarian villages, guarded shrines and oases don't count.
- **Hold the relics:** hold 4 of the 5 relics for 24 game hours in a row.
- **Defeat:** another side wins first. Whoever loses their last village starts again: a new village somewhere else, alone, and protected from attack for 24 game hours (or until they attack someone). Only in Ironman does losing the last village end the game.

**The relic land.** The five shrines stand in the middle of the map, where nobody starts; you choose the part of the land you start in (N, NE, … or anywhere) at New game. Only Nobles from a village within 10 tiles can win a guarded shrine, so someone has to settle there first. The guardians (Shrine Wardens and Relic Knights, units nobody else has) ride out every 24 hours at any clan's village within 10 tiles, and each won attack takes 50 loyalty. Holding such a base takes a whole alliance: allies send **support**, troops that stand guard in another village and still belong to their home. Computer clans do the same for each other. The numbers are in `src/data/relics.ts`.

**Alliances** can be founded from the first moment of a world, and some clans have already done so when it begins. Members never attack each other and share one war target. Up to 4 clans may join one at the start; over the first 48 hours that climbs to 15% of the clans (at least 4), then by 5% every 5 days, up to 50%. Every alliance has a page (click its name): tag, motto and description, a leader with a Second, a Marshal and an Envoy, relations, members, a chronicle and, for observers, growth charts. The posts carry rights: the Marshal may pick the war, the Envoy may invite. A clan leaves another alliance for the player's if it trusts them 20 points more than an invitation usually takes. A clan submits to a side that attacked it in the last 72 hours and has 1.8 times the people of its own side (from day 21 on this falls by 0.1 every 2 days, down to 1.1). Clans that submitted take no place.

## Saves

- **Normal games** save themselves as they go. The in-game menu (☰ or Esc) saves to 5 named slots, loads, exports a `.json` file and imports one. Space pauses.
- **Time away**: the live world (the autosave, or an Ironman game) goes on while the game is closed. On Continue the time away is played out, up to 10 game days, with a "While you were away" summary. A named slot or an imported file starts exactly where it was saved.
- **Ironman** (a checkbox at New game) keeps a single save, written after every action. There is no pause, manual save, load, export or import while it runs, and the save is erased when you are defeated. After a victory you can keep playing.
- Saves live in IndexedDB. Saves from version 10 on (M14 to M18) are brought up to date when they are opened (`engine/src/migrate.rs`); older ones show as incompatible and can only be deleted.

## Layout

- `src/data/`: game content (resources, fields, buildings, units, tactics, tribes) and balance numbers
- `engine/`: the game engine in Rust: pure and deterministic. `state.rs` is the world, `actions.rs` what can be done in it, `bridge.rs` the way in and out, `patch.rs` tells the screens what changed
- `src/engine/`: the way to the engine from TypeScript. `core.ts` loads it and keeps the screens' copy of the world up to date; the other files ask it questions, by subject. `applyAction(state, action)` is the only way to change the world; `drills.ts` holds single steps for tests and scripts
- `scripts/gen-engine-data.ts` (`npm run engine:data`): writes `engine/src/data.rs` from `src/data`, so that every number is written down once
- `src/store/`: Zustand store; `persistence.ts` holds save slots, ironman, export and import
- `engine/src/ai*.rs`, `engine/src/diplomacy.rs`: rival tribes (building, training, choosing targets) and pacts, attitude, tribute, coalitions
- `src/ui/`: React screens and components; `src/ui/village/` draws the isometric village, `src/ui/map/mapDraw.ts` the world map and minimap
- `engine/src/time.rs`: real time. `advance` moves from event to event (a build or research finishing, an army arriving) and gives the world its turn on every whole game hour; resources and training run continuously in between (`settle`)
- `src/store/clock.ts`: the clock in the browser (world speed, pause, time away, toasts and alerts); `src/data/speed.ts` holds the world speeds
- `src/ui/screens/ObserverView.tsx`, `src/engine/news.ts`: observer mode, and the world news worked out by comparing the world before and after each step
- `scripts/gen-icons.ts` (`npm run icons`): picks the game-icons.net shapes the game uses and writes `src/ui/icons/gameIcons.ts`
- `src/wiki/`: the in-game wiki. Pages are generated from `src/data/*` and engine constants, so numbers stay in step with balance changes; `src/ui/wiki/WikiOverlay.tsx` shows it
- `engine/src/guardians.rs`, `guests.rs`, `restart.rs`, `ai_relic.rs`: the shrines' guardians, support troops, starting again, and how alliances of computer clans go for the relics; `src/data/regions.ts`: where a game can start
- `src/engine/balance.ts`, `scripts/balance.ts`: culture backtest
- `docs/why-rust.txt`: why the engine is Rust and the screens TypeScript, with measurements before and after
- `scripts/sim.ts`: headless simulation

## Balance

All cultures share one roster. Each has two small bonuses:

| Culture | Bonuses |
|---|---|
| Norse | infantry attack +8%, troops carry 20% more |
| Slavs | Wall counts 30% higher, Wall costs 20% less |
| Magyars | cavalry and mounted archer attack +6%, mounted units 1 tile/hour faster |
| Franks | construction 10% faster, Nobles take 15% more loyalty |
| Celts | archer defense +10%, Scouts count double in the scout clash |

`npm run balance` (60 seeds, 300 game hours, 2000 battles per pairing) gives the tables below.

**Combat.** Equal-cost armies: axes, light cavalry and rams attack spears, swords and archers behind Wall 5. "Worth" is how much bigger a neutral army must be to match the culture. The speciality column uses an army that plays to the culture's strength.

| Culture | Attack worth | Defense worth | Speciality |
|---|---|---|---|
| Norse | +5.2% | 0% | attack +5.2% |
| Slavs | 0% | +3.5% | defense +3.5% |
| Magyars | +2.2% | 0% | attack +4.2% |
| Franks | 0% | 0% | economy, not combat |
| Celts | 0% | +2.7% | defense +4.9% |

Targets: each speciality is worth +3% to +10%, and no culture is more than 3% ahead in both attack and defense.

**Tournament.** 60 games of 300 game hours on Normal with only AI clans (22 per game). Cultures and natures rotate over the start positions. The figures are per clan.

| Culture | Pop. hour 100 | Pop. hour 200 | Pop. hour 300 | Villages | Relics | Wins |
|---|---|---|---|---|---|---|
| Norse | 179 | 260 | 428 | 2.15 | 0.00 | 0 |
| Slavs | 167 | 244 | 383 | 1.92 | 0.00 | 0 |
| Magyars | 164 | 243 | 384 | 1.91 | 0.00 | 0 |
| Franks | 167 | 244 | 384 | 1.90 | 0.00 | 0 |
| Celts | 165 | 241 | 374 | 1.81 | 0.00 | 0 |

Targets: the largest culture is at most 12% larger than the smallest at hour 200 (it is 8.0%), and no culture wins more than 1.5× its fair share. With 22 clans sharing the land, nobody wins within 300 game hours.

**Pace.** Clans hold about 245 people at hour 200 and 390 at hour 300. The first barbarian villages are captured around hour 190.

**Army sizes.** By hour 480 a clan owns about 5,500 to 6,000 troops (the largest about 8,800), six times as many as before M19. Later on, one village in ten holds over 3,000 to 3,900, and the largest 6,000 to 7,000.

**Other checks** (`src/engine/growth.test.ts` and the sims):

- **Natural casualties**: with x = (loser's strength ÷ winner's strength)<sup>1.5</sup>, the winner loses at least x of its army in an assault and x ÷ (1 + x) in a raid (Travian's rule). 20 Axemen raiding 5 Spearmen lose about 1; 2000 lose none; an empty village costs nothing.
- **Smithy research** is +3% attack and defense per level. In an even mirror battle, level 1 wins about 62%, level 2 76% and level 3 87%.
- **Seasons** change the yearly grain by less than 3%: autumn's +25% and winter's −25% cancel out.
- **Victory** (11 games with only clans, Normal: three on Small, three on Medium, five on Large): every one was won between hour 450 and 843, eight by ruling the land and three by relics, always by an alliance.
- **Clan wars** (`npm run war-stats`, Normal, Small, seeds 3 and 7): from hour 384 on, a strike on another clan has a median of 1,150–1,550 troops and up to about 2,900, nearly always after scouting, and 98–100% of them win. Farming parties have about 40–65 troops.
- **The player** in simulated games of 480 hours, with a simple bot in charge that never joins an alliance (seed 7 on Small): no clan attacks on Easy, 4 on Normal and 19 on Hard. It kept its village in all three.
- **Speed:** clans take their turns spread over the hour, a few at a time. Late in a Large world (hour 600) a live update takes about 4 ms and the longest pause is about 8 ms. Catching up takes 7.6 ms per game hour there, 9 ms in a Huge world (hour 480) and 1.5 ms in a Small one.

## Credits

- Icons: [game-icons.net](https://game-icons.net) by Lorc, Delapouite and contributors, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). `npm run icons` copies the ones the game uses into `src/ui/icons/gameIcons.ts`; the mapping is in `scripts/gen-icons.ts`.
- Fonts: Cinzel (Natanael Gama) and Source Sans 3 (Adobe), SIL Open Font License, bundled through Fontsource.
- Everything else (village, map, crest, interface glyphs) is drawn in code.

## Debugging

In dev builds the store is on `window.__emberwild` (the wiki's on `window.__emberwild_wiki`) (e.g. `__emberwild.getState().game`), which is handy for setting up test scenarios in the browser.

## Status

- [x] M0 Scaffold: seeded RNG, game state, save/load, End Turn
- [x] M1 One village: 16 resource fields, 6 buildings, build queue (2 slots), storage caps, grain upkeep
- [x] M2 Army & map: 4 units, Muster Yard/Horse Pens training, 50×50 generated map with fog, 30 barbarian camps (4 tiers), raids/assaults with auto-resolve, battle reports, loot, famine desertion
- [x] M3 Tactics: Pathfinder scouting (3 intel tiers), 10 hidden traits, Battle Planner (approach, opening, cards, retreat point), Monte Carlo forecast, Advisor + auto-resolve, War Council cards, defensive doctrines, barbarian war parties + Watchtower warnings
- [x] M4 Expansion: Envoys + loyalty conquest (Elders' Lodge, expansion slots), several villages with switcher and rename, reinforce mission, Trading Post (merchants + exchange), scavenging, morale
- [x] M5 Rivals: 2–4 rival tribes by difficulty (Warlike, Settled, Cunning), AI that builds, trains, trades, raids and conquers with the same rules and forecast as the player, attitude and grievances, pacts and tribute, coalitions against the leading tribe, Tribes screen, defeat; unrest after Envoy visits
- [x] M6 Warlord & wilds: a Warlord who leads one army (Might, Guard, Cunning), gains XP from kills, takes wounds and escapes when the army falls; talents every 3 levels (three unlock new plan cards: Ambush, Rally Horn, Smoke Pots); 12 items in 4 slots found in lairs and strongholds; 18 beast lairs (oases) of wolves, boars and bears that refill when left alone, give hides and meat, and, once claimed (Longhall 5/10/15), +25–50% to one resource
- [x] M7 Endgame & polish: 3 playable cultures (Ashen Riders, Stonewardens, Thornkin) with their own unit and strengths, also given to rival tribes; 5 relic shrines with guardians that grow stronger, relic effects, relic victory (hold 3 for 20 days) and dominion victory (half of all people), rivals that campaign for relics and gang up on a relic racer, victory and defeat screens with "keep playing"; economy pass (faster fields, two builders at once, third at Longhall 10, cheaper Elders' Lodge and Envoys); a 13-step guide with rewards; art pass (crest, map terrain marks, shrine stars, warmer panels)
- [x] M8 Plain names & lean rules: plain historical names (Wood, Clay, Iron, Grain; Main Building, Barracks, Stable, Academy, Wall, Hero, Oasis…); one field per resource (level 1–20) instead of 16; a shared 11-unit roster with infantry, cavalry and archer attacks and three defense values per unit, Rams that lower the Wall and Catapults that damage a building, trained at the new Workshop; 5 European cultures (Norse, Slavs, Magyars, Franks, Celts) with two small, backtested bonuses each and no units of their own; save slots, export and import, and an ironman mode; the village drawn as one picture; every screen fits the window without scrolling; scavenging, plan cards (and the War Council) and Hero items removed
- [x] M9 Wiki: an in-game wiki (📖 in the top bar or on the main menu, key H) with about 90 pages across 8 categories: every unit, building, field, culture, trait, plan choice, doctrine, relic, talent, rival nature and difficulty, plus guides to the economy, combat, scouting, the forecast, conquest, oases, diplomacy, victory and saves. Numbers and level tables come from the game data; search, back and forward, cross-links, and “In your game” notes; ⓘ links across the game open the matching page; fits the window without scrolling
- [x] M10 Look, live days & growth: a parchment, wood and brass theme with drawn icons instead of emoji; live days with pause, 1×/2×/4× and auto-pause on danger; the whole map visible from the start, 100×100 with 20/22/24 clans, about 120 barbarian villages and 70 oases, zoom, drag, a minimap and armies moving along their roads; an isometric village where buildings grow with their level; Smithy research (3 levels per unit), Hiding Place, seasons (spring, summer, autumn, winter), a Chronicle screen with charts and 22 achievements; a win-chance dial in the war room and power and luck bars in reports; dominion lowered to a quarter of all people
- [x] M11 Observer & polish: observer mode (a world of 21–25 AI clans and no player, watched at up to 16×, with standings, a followed clan and news of the land); reports laid out as two side cards, a rounds chart and the place's history; game-icons.net icons (CC BY 3.0) in place of the hand-drawn set; screens load on demand (main bundle 670 → 440 KB) and render without a flash once fetched; a calmer live clock and village redraw; faster battle maths; the interface grows with large windows; a Hero screen with a level road and its battles
- [x] M12 Details & observer tools: a details window for every village and clan (fog of war kept: other villages show only what scouts and battles revealed, with the day seen); every village and clan name in reports, the Tribes screen and the Hero's battles opens it; report filters (kind, clan, village) and 300 reports kept; observers get a report for every battle (600 kept), an observer map with all armies and overlays (size, army, production, wealth, fighting), a clan ledger (economy, military, battles), charts over time for up to 8 clans, and a world page with totals, resource scarcity, leaders and trends
- [x] M13 Real time: no more turns. Builds, training, research and marches finish at their own moment; resources and training run continuously; the world takes its turn every game hour and goes on while the game is closed (time away played out on Continue, up to 10 game days, with a summary). World speed at New game: 1×, 5×, 25×, 100× or Custom per part. Pause (not in Ironman), toasts for finished jobs, alerts and a flashing tab title for attacks, the next job in the tab title. Natural casualties: every defender who fights takes some of the winners with them (Travian's (loser ÷ winner)^1.5 rule), so only an empty village is free. Quartermaster is now +25% march speed. Reports open the newest report; travel shown in real time; wiki page Time and speed
- [x] M14 Clans that play like people: AI clans go through phases (opening, farming, building up, expanding), give each village a job (attack, defense), farm barbarian camps with small right-sized parties, scout a rival before striking it and decide only by what the Scouts saw, strike with a whole attack army or not at all, time joint strikes and Noble trains to the minute, lend defenders to threatened villages, and send resources to their young villages. Difficulty scales what they commit against you. You are warned when foreign Scouts are caught or seen. Observers get a Villages tab and can walk into any village's own screen (read-only), see each clan's plan in the ledger, and filter farming apart from wars; the news shows proper times again. The behaviour follows guides by Tribal Wars players: the Tribal Wars Pocket Bible, Karmalot's guide, Openeye's farming guide and the InnoGames knowledge base
- [x] M15 Map & news: villages on the map are drawn as pictures that grow through six levels by their people (Hamlet, Village, Large village, Town, Large town, City; barbarian villages have four of their own), and shrink to dots sized by level from far away; the news of the land is a feed to explore: related events are gathered into stories, a click opens the story with its armies, battles and a countdown, marks it on the map and leads to the report, the village or the clan; topic, Followed and Live filters
- [x] M16 Engine: about four times faster (a game hour late in a Hard world takes 12 ms instead of 47, copying the state 1 ms instead of 3.5), with an index of who owns what and which armies belong where (now `engine/src/lookup.rs`). Fixed: other clans' merchants filled the player's chronicle; builds stuck in the queue after a siege; stock above a damaged Warehouse thrown away; the wrong season paid out at its turn; armies coming home in the very moment their village fell joined the conqueror; the Watchtower noticing armies up to an hour late; custom resource speeds changing how many people the land feeds. Each has a test in `src/engine/integrity.test.ts`
- [x] M17 Wide lands & alliances: four world sizes, from 100×100 tiles to 400×400 with over 150 clans and 2,700 villages (Large, 300×300, by default); alliances with a war target, invitations, joining, submission of beaten clans and mergers; victory by holding 80% of all settled villages or 4 relics for a day, alone or as an alliance; a Victory view with every condition and each side's progress, and an Alliances view with members, both in the ledger and on the Tribes screen; map colours by alliance; saves from M14 to M16 still open. The engine works from event queues and indexes, forecasts battles without playing them out, and spreads the clans' turns over the hour; the map paints only the land in view
- [x] M18 Living alliances: founded from the start of the world, with a page each (tag, motto, description, posts with rights, relations, members, chronicle, growth), written by the clans in their own voice or by the player; clans can be won over from other alliances; lists that stay readable with over 100 clans
- [x] M19 Relic land & armies of thousands: choose the part of the map you start in; the five shrines in the middle, where nobody starts, with guardians (two units of their own) that attack whoever settles nearby; Nobles win a shrine only from a base within 10 tiles; support troops for allies and your own villages, with recall; computer alliances that settle, hold and supply such a base together; whoever loses their last village starts again under protection (not in Ironman); soldiers at a fifth of their old cost and a tenth of their upkeep, so developed villages hold thousands; two even alliances can no longer deadlock the end; saves from M14 to M18 still open
- [x] M20 Rust engine: all the rules rewritten in Rust and run as WebAssembly, checked against the old engine step by step; the screens stay in TypeScript and are told only what changed. Ten game days away on a Large world catch up in 1.5 seconds instead of 8.5
