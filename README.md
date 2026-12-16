# Emberwild

A single-player, turn-based tribal strategy game. You build an economy, conquer villages,
and win battles by scouting the enemy's weaknesses and choosing a battle plan.

## Run

Node 22 is installed locally at `~/.local/node` (it is not on the system PATH):

```sh
export PATH=~/.local/node/bin:$PATH
npm install
npm run dev      # http://localhost:5173
npm test         # engine tests (Vitest)
npm run build
npm run sim -- --turns 300 --seed 1 --difficulty hard --bot   # headless game for balancing
npm run balance -- --seeds 60 --turns 300 --samples 2000      # culture backtest (about 2 minutes)
```

`npm run sim` plays a game without the UI. It prints each tribe's standing every `--every` turns (25 by default), counts attacks and captures, and fails on broken invariants. With `--bot` a simple AI also plays your side; without it you stay idle.

`npm run balance` checks that no culture is overpowered (see [Balance](#balance)). It exits non-zero when a check fails. `src/engine/siege.test.ts` runs a small version of it with every `npm test`.

## Saves

- **Normal games** autosave after every action. The in-game menu (☰ or Esc) saves to 5 named slots, loads, exports a `.json` file and imports one.
- **Ironman** (a checkbox at New game) keeps a single save, written after every action. There is no manual save, load, export or import while it runs, and the save is erased when you are defeated. After a victory you can keep playing.
- Saves live in IndexedDB. Saves from older versions of the game show as incompatible and can only be deleted.

## Layout

- `src/data/`: game content (resources, fields, buildings, units, tactics, tribes) and balance numbers
- `src/engine/`: pure, deterministic game engine. `applyAction(state, action)` is the only way to change state
- `src/store/`: Zustand store; `persistence.ts` holds save slots, ironman, export and import
- `src/engine/ai.ts`, `src/engine/diplomacy.ts`: rival tribes (building, training, choosing targets) and pacts, attitude, tribute, coalitions
- `src/ui/`: React screens and components
- `src/engine/balance.ts`, `scripts/balance.ts`: culture backtest
- `scripts/sim.ts`: headless simulation

## Balance

All cultures share one roster. Each has two small bonuses:

| Culture | Bonuses |
|---|---|
| Norse | infantry attack +8%, troops carry 20% more |
| Slavs | Wall counts 30% higher, Wall costs 20% less |
| Magyars | cavalry and mounted archer attack +6%, mounted units 1 tile/turn faster |
| Franks | construction 10% faster, Nobles take 15% more loyalty |
| Celts | archer defense +10%, Scouts count double in the scout clash |

`npm run balance` (60 seeds, 300 days, 2000 battles per pairing) gives the tables below.

**Combat.** Equal-cost armies: axes, light cavalry and rams attack spears, swords and archers behind Wall 5. "Worth" is how much bigger a neutral army must be to match the culture. The speciality column uses an army that plays to the culture's strength.

| Culture | Attack worth | Defense worth | Speciality |
|---|---|---|---|
| Norse | +5.6% | 0% | attack +5.6% |
| Slavs | 0% | +3.3% | defense +3.3% |
| Magyars | +1.8% | 0% | attack +3.9% |
| Franks | 0% | 0% | economy, not combat |
| Celts | 0% | +2.5% | defense +5.3% |

Targets: each speciality is worth +3% to +10%, and no culture is more than 3% ahead in both attack and defense.

**Tournament.** 60 games of 300 days with only AI tribes. Cultures and natures rotate over the start positions.

| Culture | Pop. day 100 | Pop. day 200 | Pop. day 300 | Villages | Relics | Wins |
|---|---|---|---|---|---|---|
| Norse | 153 | 265 | 427 | 2.36 | 1.17 | 0 |
| Slavs | 144 | 245 | 373 | 2.06 | 0.86 | 1 |
| Magyars | 144 | 252 | 468 | 2.56 | 1.31 | 1 |
| Franks | 134 | 243 | 412 | 2.25 | 1.03 | 2 |
| Celts | 147 | 261 | 370 | 1.94 | 0.83 | 0 |

Targets: the largest culture is at most 12% larger than the smallest at day 200 (it is 9%), and no culture wins more than 1.5× its fair share.

## Debugging

In dev builds the store is on `window.__emberwild` (e.g. `__emberwild.getState().game`), which is handy for setting up test scenarios in the browser.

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
