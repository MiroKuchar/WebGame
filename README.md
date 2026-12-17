# Emberwild

A single-player tribal strategy game in real time, like a classic browser strategy server: builds,
training and marches run on their own clocks, resources come in all the time, and the world goes on
while the game is closed. The world speed is chosen when a world begins (1× Classic, 5×, 25×, 100×
Blitz, or Custom with separate speeds for building, training, resources and marching). You build an
economy, conquer villages among 20+ rival clans, and win battles by scouting the enemy's weaknesses and
choosing a battle plan. Or choose **Observe a world** on the main menu and watch the clans play it out
on their own.

## Run

Node 22 is installed locally at `~/.local/node` (it is not on the system PATH):

```sh
export PATH=~/.local/node/bin:$PATH
npm install
npm run dev      # http://localhost:5173
npm test         # engine tests (Vitest)
npm run build
npm run sim -- --hours 300 --seed 1 --difficulty hard --bot   # headless game for balancing
npm run balance -- --seeds 60 --hours 300 --samples 2000      # culture backtest (about 10 minutes)
```

`npm run sim` plays a game without the UI. It plays the world game hour by game hour, prints each tribe's standing every `--every` hours (25 by default), counts attacks and captures, times every hour (the median, 95th percentile and slowest), and fails on broken invariants. With `--bot` a simple AI also plays your side; without it you stay idle.

`npm run balance` checks that no culture is overpowered (see [Balance](#balance)). It exits non-zero when a check fails. `src/engine/siege.test.ts` runs a small version of it with every `npm test`.

## Saves

- **Normal games** save themselves as they go. The in-game menu (☰ or Esc) saves to 5 named slots, loads, exports a `.json` file and imports one. Space pauses.
- **Time away**: the live world (the autosave, or an Ironman game) goes on while the game is closed. On Continue the time away is played out, up to 10 game days, with a "While you were away" summary. A named slot or an imported file starts exactly where it was saved.
- **Ironman** (a checkbox at New game) keeps a single save, written after every action. There is no pause, manual save, load, export or import while it runs, and the save is erased when you are defeated. After a victory you can keep playing.
- Saves live in IndexedDB. Saves from older versions of the game show as incompatible and can only be deleted.

## Layout

- `src/data/`: game content (resources, fields, buildings, units, tactics, tribes) and balance numbers
- `src/engine/`: pure, deterministic game engine. `applyAction(state, action)` is the only way to change state
- `src/store/`: Zustand store; `persistence.ts` holds save slots, ironman, export and import
- `src/engine/ai.ts`, `src/engine/diplomacy.ts`: rival tribes (building, training, choosing targets) and pacts, attitude, tribute, coalitions
- `src/ui/`: React screens and components; `src/ui/village/` draws the isometric village, `src/ui/map/mapDraw.ts` the world map and minimap
- `src/engine/time.ts`: real time. `advance(state, to)` moves from event to event (a build or research finishing, an army arriving) and gives the world its turn on every whole game hour; resources and training run continuously in between (`settle`)
- `src/store/clock.ts`: the clock in the browser (world speed, pause, time away, toasts and alerts); `src/data/speed.ts` holds the world speeds
- `src/ui/screens/ObserverView.tsx`, `src/engine/news.ts`: observer mode, and the world news worked out by comparing the world before and after each step
- `scripts/gen-icons.ts` (`npm run icons`): picks the game-icons.net shapes the game uses and writes `src/ui/icons/gameIcons.ts`
- `src/wiki/`: the in-game wiki. Pages are generated from `src/data/*` and engine constants, so numbers stay in step with balance changes; `src/ui/wiki/WikiOverlay.tsx` shows it
- `src/engine/balance.ts`, `scripts/balance.ts`: culture backtest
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
| Norse | +5.5% | 0% | attack +5.5% |
| Slavs | 0% | +3.2% | defense +3.2% |
| Magyars | +2.3% | 0% | attack +4.9% |
| Franks | 0% | 0% | economy, not combat |
| Celts | 0% | +2.6% | defense +5.0% |

Targets: each speciality is worth +3% to +10%, and no culture is more than 3% ahead in both attack and defense.

**Tournament.** 60 games of 300 game hours on Normal with only AI clans (22 per game). Cultures and natures rotate over the start positions. The figures are per clan.

| Culture | Pop. hour 100 | Pop. hour 200 | Pop. hour 300 | Villages | Relics | Wins |
|---|---|---|---|---|---|---|
| Norse | 165 | 303 | 459 | 2.57 | 0.09 | 0 |
| Slavs | 164 | 294 | 442 | 2.45 | 0.11 | 0 |
| Magyars | 161 | 291 | 430 | 2.40 | 0.09 | 0 |
| Franks | 163 | 292 | 428 | 2.42 | 0.08 | 0 |
| Celts | 161 | 290 | 432 | 2.44 | 0.07 | 0 |

Targets: the largest culture is at most 12% larger than the smallest at hour 200 (it is 4.3%), and no culture wins more than 1.5× its fair share. With 22 clans sharing the land, no clan wins within 300 game hours.

**Pace in real time.** One game hour carries the weight one day had under turns, but clans grow about 20% faster per game hour than they did per day (about 295 people at hour 200 against about 240 at day 200). The quick early build levels are not the cause (the same pace without them): builds now take their exact time instead of being rounded up to whole days, and units step out of training as soon as they are paid for.

**Other checks** (`src/engine/growth.test.ts` and the sims):

- **Natural casualties**: with x = (loser's strength ÷ winner's strength)<sup>1.5</sup>, the winner loses at least x of its army in an assault and x ÷ (1 + x) in a raid (Travian's rule). 20 Axemen raiding 5 Spearmen lose about 1; 2000 lose none; an empty village costs nothing.
- **Smithy research** is +3% attack and defense per level. In an even mirror battle, level 1 wins about 62%, level 2 76% and level 3 87%.
- **Seasons** change the yearly grain by less than 3%: autumn's +25% and winter's −25% cancel out.
- **Dominion** needs a quarter of all people. By hour 300 the largest AI clan holds about 7%, so it takes roughly 14 villages on Normal, a late-game goal next to the relic race.
- **Speed:** on Hard (24 clans, about 270 villages) a game hour resolves in about 35 ms (median), 49 ms at the 95th percentile and 58 ms at worst. In play that is nothing (at 25× a game hour lasts 2 min 24 s); playing out 10 game days of time away takes about 8 s.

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
