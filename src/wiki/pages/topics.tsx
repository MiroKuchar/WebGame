import { VILLAGE_LEVELS } from '../../data/villageLevels';
import { EXCHANGE_PER_LEVEL, EXCHANGE_RATE, MERCHANT_CAPACITY, MERCHANT_SPEED, storageCapacity, wallBonus } from '../../data/buildings';
import { CULTURE_IDS, CULTURES } from '../../data/cultures';
import { PACT_COOLDOWN, PACT_HOURS, GRIEVANCE, BETRAYAL } from '../../data/tribes';
import { BARBARIAN_TIERS } from '../../engine/worldgen';
import { describeUnits } from '../../engine/army';
import { BASE_VILLAGE_DEFENSE, CASUALTY_EXPONENT, MAX_LUCK, ROUND_NOISE } from '../../engine/combat/simulate';
import { DEFAULT_SAMPLES } from '../../engine/combat/predict';
import { ENVOY_HIT_MAX, ENVOY_HIT_MIN, LOYALTY_AFTER_CAPTURE, LOYALTY_REGEN, morale, UNREST_HOURS } from '../../engine/conquest';
import { MAX_QUEUE } from '../../engine/construction';
import { COALITION_INTERVAL, COALITION_START } from '../../engine/diplomacy';
import { DEFENDING_SCOUT_STRENGTH, SCOUT_TIER_SURVIVORS } from '../../engine/intel';
import { BEAST_REGEN, OASIS_QUIET_HOURS, OASIS_RANGE, OASIS_TIERS } from '../../engine/oasis';
import { MAX_DESERTION } from '../../engine/time';
import { hoursText, whenText } from '../../engine/calendar';
import { levelHours } from '../../engine/construction';
import { MAX_CUSTOM_SPEED, realMs, SPEED_PRESETS, speedLabel } from '../../data/speed';
import { WAR_PARTY_START_HOUR } from '../../engine/barbarians';
import { WORLD_SIZE_IDS, WORLD_SIZES } from '../../data/worldSize';
import { LEADER, MEMBER, POST_IDS, POSTS, SWORN } from '../../data/allianceTexts';
import { ALLIANCE_GROWS_EVERY, ALLIANCE_GROWTH, ALLIANCE_MIN_LIMIT, ALLIANCE_RANGE, ALLIANCE_SHARE, ALLIANCE_SHARE_MAX, ALLIANCE_SETTLES, ALLIANCE_SWAY, ALLIANCE_TRUST, SWAY_COST, SUBMIT_EASE, SUBMIT_EASE_EVERY, SUBMIT_EASE_START, SUBMIT_MEMORY, SUBMIT_RATIO, SUBMIT_RATIO_MIN, SUBMIT_START } from '../../data/alliances';
import { MANUAL_SLOTS } from '../../store/persistence';
import { trainingPointsPerHour, UNITS, type UnitId } from '../../data/units';
import { RESOURCE_INFO, RESOURCE_KEYS } from '../../data/resources';
import { hoursToNextSeason, nextSeason, SEASON_HOURS, SEASON_IDS, SEASONS, seasonOf } from '../../data/seasons';
import { RESEARCH_MAX, RESEARCH_SMITHY, RESEARCH_STEP, researchCost, researchHours } from '../../data/research';
import { ACHIEVEMENT_IDS, ACHIEVEMENTS } from '../../data/achievements';
import { RESEARCHABLE } from '../../engine/research';
import { STAT_EVERY } from '../../engine/chronicle';
import { formatEta, MAX_AWAY_HOURS } from '../../store/clock';
import { pct, pctChange } from '../format';
import { Facts, InYourGame, L, Prose, Res, Table, Tip } from '../parts';
import type { WikiPage } from '../types';
import { Icon } from '../../ui/icons/Icon';

const page = (p: WikiPage): WikiPage => p;

/** The raid casualty floor for a loser of strength `lose` against a winner of strength `win`. */
const raidFloor = (lose: number, win: number) => {
  const x = Math.pow(lose / win, CASUALTY_EXPONENT);
  return x / (1 + x);
};

const SEASON_ROWS = () =>
  SEASON_IDS.map((id) => {
    const s = SEASONS[id];
    const prod = RESOURCE_KEYS.filter((k) => s.production[k] !== 1).map((k) => `${RESOURCE_INFO[k].name} ${pctChange(s.production[k])}`);
    return [
      <span key="n">
        <Icon name={s.icon} /> {s.name}
      </span>,
      `Days ${SEASON_IDS.indexOf(id) * SEASON_HOURS + 1}–${(SEASON_IDS.indexOf(id) + 1) * SEASON_HOURS} of each year`,
      prod.join(', ') || 'no change',
      s.travel ? `+${s.travel} day on the road` : '—',
    ];
  });

export const TOPIC_PAGES: WikiPage[] = [
  page({
    id: 'topic:start',
    title: 'Getting started',
    icon: 'sprout',
    category: 'basics',
    summary: 'Your first hours: fields, storage, a barracks, a first raid.',
    keywords: ['start', 'begin', 'new', 'tutorial', 'first', 'help', 'guide'],
    sections: [
      {
        heading: 'The first hours',
        body: () => (
          <Prose>
            <ol>
              <li>Upgrade your four fields: <L to="field:timber">Woodcutter</L>, <L to="field:clay">Clay Pit</L>, <L to="field:ore">Iron Mine</L> and <L to="field:grain">Farm</L>. Click them in the village picture.</li>
              <li>Raise the <L to="building:hall">Main Building</L>: it speeds up everything you build.</li>
              <li>Build the <L to="building:warehouse">Warehouse</L> and <L to="building:granary">Granary</L> before your stores fill up.</li>
              <li>Build the <L to="building:barracks">Barracks</L>, train <L to="unit:axe">Axemen</L> and <L to="unit:scout">Scouts</L>.</li>
              <li>Scout a weak barbarian village on the map, then <L to="topic:plan">raid</L> it for loot.</li>
            </ol>
            <Tip>Press <b>Space</b> to pause. The goal banner above the village gives one step at a time, with a reward.</Tip>
          </Prose>
        ),
      },
      {
        heading: 'Where to look',
        body: () => (
          <Prose>
            <ul>
              <li><b>Village</b>: the picture of your village; the side tabs show the selected building, troops, queue and log. New buildings start from the Main Building's list.</li>
              <li><b>Map</b>: explore, scout, raid and conquer. Click a tile, then choose an action to open the war room.</li>
              <li><b>Reports</b>: every battle and scout report, with rounds, losses and what you learned.</li>
              <li><b>Tribes</b>: rival tribes, pacts, tribute and the relic race.</li>
              <li><b>Hero</b>: your leader's stats and talents.</li>
              <li><b>Chronicle</b>: your tribe's history and <L to="topic:chronicle">achievements</L>.</li>
              <li><b>ⓘ</b> buttons across the game open the page about that thing.</li>
            </ul>
          </Prose>
        ),
      },
    ],
  }),
  page({
    id: 'topic:time',
    title: 'Time and speed',
    icon: 'hourglass',
    category: 'basics',
    summary: 'The world runs in real time at the speed chosen when it began, and goes on while you are away.',
    keywords: ['time', 'day', 'hour', 'pause', 'speed', 'world speed', 'real time', 'clock', 'offline', 'away', 'classic', 'blitz', 'custom'],
    sections: [
      {
        heading: 'Real time',
        body: () => (
          <Prose>
            <ul>
              <li>
                There are no turns. Builds, training, research and marches each finish at their own moment; resources come in all the time and stop at
                your storage limit. Countdowns show the real time left.
              </li>
              <li>
                The world's clock counts game hours and days (Day 3 · 14:20). Rivals, recovery, famine and the Watchtower's look-out happen every game
                hour; a season lasts one game day.
              </li>
              <li>
                Finished builds, trained troops and research pop up in the corner; an attack spotted, a village lost or attacked shows a red warning
                and makes the tab title flash.
              </li>
            </ul>
          </Prose>
        ),
      },
      {
        heading: 'World speed',
        body: () => (
          <>
            <Prose>
              <p>
                Chosen when a world begins and fixed from then on, like a server's speed. The world clock runs that many times faster than real time,
                and everything with it.
              </p>
            </Prose>
            <Table
              head={['Speed', 'A game hour', 'Field level 1', 'An Axeman', '10 tiles on foot']}
              rows={SPEED_PRESETS.map((p) => [
                p.name,
                formatEta(realMs(1, p.speed)),
                formatEta(realMs(levelHours({ type: 'field', kind: 'timber' }, 1, 1), p.speed)),
                formatEta(realMs(UNITS.axe.trainPoints / trainingPointsPerHour(1), p.speed)),
                formatEta(realMs(10 / UNITS.axe.speed, p.speed)),
              ])}
            />
            <Prose>
              <p>
                <b>Custom</b> sets the world clock and, separately, building, training, resources and marching, from 1× to {MAX_CUSTOM_SPEED}×: for
                example a slow world with quick builds.
              </p>
              <InYourGame render={(g) => `This world runs at ${speedLabel(g.speed)}: a game hour every ${formatEta(realMs(1, g.speed))} of real time.`} />
            </Prose>
          </>
        ),
      },
      {
        heading: 'Pause and time away',
        body: () => (
          <Prose>
            <ul>
              <li>
                The world goes on while the game is closed. When you come back, the time away is played out, up to {MAX_AWAY_HOURS / 24} game days,
                and a summary shows what happened. Longer absences are cut short: the world waited for you beyond that.
              </li>
              <li>
                <b>Space</b> pauses and resumes, except in Ironman, where time never stops. A world paused when you leave stays paused.
              </li>
              <li>By choice (in the menu), the game pauses itself when an attack on you is spotted.</li>
            </ul>
            <Tip>Before you leave, fill the build queue and send long raids: the world works for you while you are away.</Tip>
          </Prose>
        ),
      },
    ],
  }),
  page({
    id: 'topic:seasons',
    title: 'Seasons',
    icon: 'spring',
    category: 'basics',
    summary: 'Four seasons, each one game day long: spring growth, autumn harvest, winter hunger and snow.',
    keywords: ['season', 'spring', 'summer', 'autumn', 'winter', 'harvest', 'snow', 'year', 'weather'],
    sections: [
      {
        heading: 'The year',
        body: () => (
          <>
            <Table head={['Season', 'When', 'Production', 'Travel']} rows={SEASON_ROWS()} />
            <Prose>
              <ul>
                <li>A season lasts {SEASON_HOURS} game hours, a year {SEASON_IDS.length} game days. Over a whole year grain comes out even: the autumn harvest pays for the winter.</li>
                <li>Travel time is set when an army or merchant sets out: leave before the snow and you arrive on time.</li>
                <li>Checks for new buildings and troops use the year's average grain, so autumn does not tempt you into a famine and winter does not block growth. Watch your stores: a village that only just feeds itself will go hungry in winter.</li>
              </ul>
              <InYourGame render={(g) => `${whenText(g.time)}: ${seasonOf(g.time).name}, ${hoursText(hoursToNextSeason(g.time))} until ${nextSeason(seasonOf(g.time)).name.toLowerCase()}.`} />
            </Prose>
          </>
        ),
      },
    ],
  }),
  page({
    id: 'topic:research',
    title: 'Research',
    icon: 'research',
    category: 'army',
    summary: `The Smithy makes one kind of soldier stronger for your whole tribe: +${RESEARCH_STEP * 100}% per level, up to level ${RESEARCH_MAX}.`,
    keywords: ['research', 'smithy', 'upgrade', 'weapons', 'armour', 'technology', 'improve'],
    sections: [
      {
        heading: 'How it works',
        body: () => (
          <Prose>
            <ul>
              <li>Build a <L to="building:smithy">Smithy</L>, select it, and choose a soldier to research. You pay up front from that village.</li>
              <li>Each level adds {RESEARCH_STEP * 100}% attack and {RESEARCH_STEP * 100}% defense to that soldier, in every village and army of your tribe.</li>
              <li>One research at a time for the whole tribe. Levels 1, 2 and 3 need a Smithy of level {RESEARCH_SMITHY.join(', ')}: your biggest Smithy counts, and a bigger one works faster.</li>
              <li>Cancelling refunds everything. Rival clans research too.</li>
              <li>The forecast in the war room counts your research and the target's.</li>
            </ul>
            <InYourGame
              render={(g) => {
                const r = g.research.player;
                const done = Object.entries(r?.levels ?? {}).filter(([, l]) => (l ?? 0) > 0);
                return done.length ? done.map(([u, l]) => `${UNITS[u as UnitId].plural} ${l}`).join(' · ') : 'nothing researched yet.';
              }}
            />
          </Prose>
        ),
      },
      {
        heading: 'Costs and times',
        body: () => (
          <>
            <Table
              head={['Soldier', 'Level 1', 'Level 2', 'Level 3']}
              rows={RESEARCHABLE.map((u) => [UNITS[u].name, ...[1, 2, 3].map((l) => <Res key={l} r={researchCost(u, l)} />)])}
            />
            <p className="muted small">
              Days with a level-1 Smithy: {[1, 2, 3].map((l) => researchHours(l, 1)).join(', ')}; with a level-10 Smithy: {[1, 2, 3].map((l) => researchHours(l, 10)).join(', ')}.
            </p>
          </>
        ),
      },
    ],
  }),
  page({
    id: 'topic:chronicle',
    title: 'Chronicle and achievements',
    icon: 'chronicle',
    category: 'basics',
    summary: `Your tribe's story in numbers, and ${ACHIEVEMENT_IDS.length} achievements to earn.`,
    keywords: ['chronicle', 'statistics', 'stats', 'achievement', 'history', 'graph', 'medal'],
    sections: [
      {
        heading: 'The Chronicle',
        body: () => (
          <Prose>
            <ul>
              <li>The Chronicle tab (key <b>6</b>) charts your people, army, villages and production over time, and counts your battles, loot and losses.</li>
              <li>A point is recorded every {STAT_EVERY} game hours.</li>
            </ul>
          </Prose>
        ),
      },
      {
        heading: 'Achievements',
        body: () => (
          <Table
            head={['', 'Achievement', 'How']}
            rows={ACHIEVEMENT_IDS.map((id) => [<Icon key="i" name={ACHIEVEMENTS[id].icon} />, ACHIEVEMENTS[id].name, ACHIEVEMENTS[id].description])}
          />
        ),
      },
    ],
  }),
  page({
    id: 'topic:economy',
    title: 'Economy',
    icon: 'grain',
    category: 'basics',
    summary: 'Production, storage, people, grain upkeep and the build queue.',
    keywords: ['resources', 'production', 'grain', 'food', 'upkeep', 'famine', 'storage', 'queue', 'builders', 'population'],
    sections: [
      {
        heading: 'Resources',
        body: () => (
          <Prose>
            <ul>
              <li>Resources come in all the time, a little every moment. The top bar shows what each field makes an hour and when the store is full.</li>
              <li>Four resources: wood, clay, iron and grain. Each comes from one field per village, and rises with its level.</li>
              <li>Stores are capped by the <L to="building:warehouse">Warehouse</L> and <L to="building:granary">Granary</L>: {storageCapacity(0)} at level 0, {storageCapacity(10)} at level 10, {storageCapacity(20)} at 20. Anything above is lost.</li>
              <li>Loot from raids, merchants and the market top up your stores.</li>
            </ul>
            <InYourGame render={(g) => `${whenText(g.time)}, at ${speedLabel(g.speed)}.`} />
          </Prose>
        ),
      },
      {
        heading: 'Grain and people',
        body: () => (
          <Prose>
            <ul>
              <li>Every field and building level adds people. Each person eats 1 grain an hour.</li>
              <li>Troops eat too (Spearman 1, cavalry 2–3, Noble 4), also while away from home.</li>
              <li><L to="topic:seasons">Seasons</L> change production: more grain in autumn, less in winter.</li>
              <li>An upgrade that would leave grain production below zero is blocked: raise the <L to="field:grain">Farm</L> first.</li>
              <li>If grain runs out, up to {pct(MAX_DESERTION)} of the troops at home desert each hour.</li>
            </ul>
          </Prose>
        ),
      },
      {
        heading: 'Building',
        body: () => (
          <Prose>
            <ul>
              <li>You pay when you queue an upgrade. The queue holds {MAX_QUEUE} jobs; 2 builders work at once, 3 from Main Building 10.</li>
              <li>Cancelling refunds everything, or 75% once work has started.</li>
              <li>Each <L to="building:hall">Main Building</L> level makes building 5% faster.</li>
            </ul>
          </Prose>
        ),
      },
    ],
  }),
  page({
    id: 'topic:map',
    title: 'Map and travel',
    icon: 'map',
    category: 'basics',
    summary: 'The open map, travel time, barbarian villages and war parties.',
    keywords: ['map', 'travel', 'distance', 'speed', 'clans', 'barbarian', 'camp', 'war party', 'zoom', 'minimap', 'village size', 'town', 'city', 'hamlet', 'winter', 'details', 'village details', 'reports', 'filter'],
    sections: [
      {
        heading: 'Moving around',
        body: () => (
          <Prose>
            <ul>
              <li>The whole land is in view from the start. You pick its size at New game: {WORLD_SIZE_IDS.map((id) => `${WORLD_SIZES[id].name} ${WORLD_SIZES[id].tiles}×${WORLD_SIZES[id].tiles}`).join(', ')}. What a village hides (troops, stores, weaknesses) still takes scouts.</li>
              <li>At New game you may also pick the part of the land you start in, such as the south-west. Chance decides the exact place. Nobody starts in the middle: see <L to="topic:relics">Relics and shrines</L>.</li>
              <li>Drag to move the map and use the wheel or the + and − buttons to zoom. The minimap in the corner shows the whole land: click or drag it to jump there. The banner button colours the map by alliance instead of by clan.</li>
              <li>
                Villages grow on the map with their people, in six sizes: {VILLAGE_LEVELS.map((l, i) => `${i + 1} ${l.name}${i ? ` (from ${l.people} people)` : ''}`).join(', ')}. The number beside
                the name is the size. Roofs, ring and flag carry the clan's colour.
              </li>
              <li>An army moves at the speed of its slowest unit; travel takes distance ÷ speed game hours (tiles an hour). Armies that set out in winter take an hour longer.</li>
              <li>Troops return home on their own after a raid or assault, with any loot. Armies on the move are drawn along their road.</li>
            </ul>
          </Prose>
        ),
      },
      {
        heading: 'Village and clan details',
        body: () => (
          <Prose>
            <p>
              Every village and clan name you see underlined (in reports, on the Tribes screen, in a village's battles) opens its <b>details</b>, and so does
              the Details button on the map. Back steps to the last one you looked at, Esc closes them, and the day stands still while they are open.
            </p>
            <ul>
              <li>
                <b>Your own villages</b> show everything: loyalty, wall, buildings and fields, stores and what they make an hour, troops at home, armies out and
                armies coming.
              </li>
              <li>
                <b>Other villages</b> show only their size until you learn more. Scouts and battles reveal their troops and wall, a closer look adds stores and
                buildings, and a full report their weaknesses. Each fact says on which day you saw it, so you know how old it is.
              </li>
              <li>You never see armies leave someone else's village, and only the attacks on you that your Watchtower has spotted.</li>
              <li>
                <b>Reports</b> can be narrowed to battles, farming (raids on camps), captures or scouting, to one clan, or to a village by name. Up to 300 are kept; the oldest go first.
              </li>
            </ul>
          </Prose>
        ),
      },
      {
        heading: 'Barbarian villages',
        body: () => (
          <>
            <Prose>
              <p>Barbarian villages grow stronger the further they are from any clan's capital: the wilds between clans hold the toughest. Their garrisons regrow after you beat them. Raid them too often and they send war parties back (from game hour {WAR_PARTY_START_HOUR}).</p>
            </Prose>
            <Table
              head={['Strength', 'Garrison', 'Wall']}
              rows={Object.entries(BARBARIAN_TIERS).map(([tier, t]) => [tier, describeUnits(t.garrison), t.wall])}
            />
            <p className="muted small">Garrisons vary a little from village to village. Barbarian villages have no morale protection.</p>
          </>
        ),
      },
    ],
  }),
  page({
    id: 'topic:trade',
    title: 'Trade',
    icon: 'trade',
    category: 'basics',
    summary: 'Merchants between your villages, and swapping resources.',
    keywords: ['trade', 'market', 'merchant', 'exchange', 'swap', 'send resources'],
    sections: [
      {
        heading: 'Marketplace',
        body: () => (
          <Prose>
            <ul>
              <li><b>Merchants</b>: one per <L to="building:market">Marketplace</L> level, each carrying {MERCHANT_CAPACITY}. They travel {MERCHANT_SPEED} tiles an hour to another of your villages and come back. What doesn't fit at the other end comes home.</li>
              <li><b>Traders</b>: swap one resource for another at {pct(EXCHANGE_RATE)}, up to {EXCHANGE_PER_LEVEL} per Marketplace level each hour.</li>
            </ul>
            <Tip>Swap your fullest store into what blocks your next upgrade, rather than let it overflow.</Tip>
          </Prose>
        ),
      },
    ],
  }),
  page({
    id: 'topic:saves',
    title: 'Saves and Ironman',
    icon: 'chronicle',
    category: 'basics',
    summary: 'Autosave, save slots, export and import, and Ironman mode.',
    keywords: ['save', 'load', 'ironman', 'export', 'import', 'backup', 'slot'],
    sections: [
      {
        heading: 'Saving',
        body: () => (
          <Prose>
            <ul>
              <li>
                Every game saves itself as it goes. <b>Continue</b> on the main menu opens the latest save, and the world plays out the time you were
                away.
              </li>
              <li>A game loaded from a named slot or an imported file starts exactly where it was saved: a slot is a moment kept on purpose.</li>
              <li>The menu (☰ or Esc) saves to {MANUAL_SLOTS.length} named slots, loads, and exports the game to a .json file you can import later.</li>
              <li><b>Ironman</b> (chosen at New game): one save written after every action, with no pause, saving, loading, export or import. Defeat erases it; after a victory you can keep playing.</li>
              <li>Saves are kept in this browser on this device.</li>
            </ul>
            <InYourGame render={(g) => (g.ironman ? 'this is an Ironman game.' : 'this game can be saved and loaded freely.')} />
          </Prose>
        ),
      },
    ],
  }),
  page({
    id: 'topic:shortcuts',
    title: 'Keyboard shortcuts',
    icon: 'info',
    category: 'basics',
    summary: 'Keys for the most common actions.',
    keywords: ['keys', 'keyboard', 'shortcut', 'hotkey'],
    sections: [
      {
        heading: 'Keys',
        body: () => (
          <Facts
            items={[
              ['Space', 'Pause or resume (not in Ironman)'], ['+ / −', 'Observer: watch faster or slower'],
              ['1 – 6', 'Village, Map, Reports, Tribes, Hero, Chronicle'],
              ['L', 'Show every name in the village picture'],
              ['H', 'Open the wiki'],
              ['Esc', 'Close a window, or open the menu'],
              ['Alt + ← / →', 'Back and forward in the wiki'],
            ]}
          />
        ),
      },
    ],
  }),
  page({
    id: 'topic:observer',
    title: 'Observer mode',
    icon: 'eye',
    category: 'basics',
    summary: 'Watch a world of clans play itself, with no tribe of your own.',
    keywords: ['observer', 'observe', 'watch', 'spectate', 'spectator', 'ai', 'news', 'follow', 'ledger', 'charts', 'overlay', 'economy', 'scarcity', 'world'],
    sections: [
      {
        heading: 'Watching a world',
        body: () => (
          <Prose>
            <p>
              Choose <b>Observe a world</b> on the main menu. You get the same land as a new game, but with no tribe of your own: every village that
              would have been yours belongs to one more clan, and all of them play by the same rules the rivals use against you. The world size and the difficulty
              set how many clans there are, and a seed gives the same world again.
            </p>
            <ul>
              <li>
                <b>Time</b> runs at the world speed chosen on the menu, and you can watch up to 16× faster on top of it. Pause with Space, change the
                watch speed with + and −.
              </li>
              <li>
                <b>Follow a clan</b> by clicking it in the standings or one of its villages on the map. Its card shows its culture, nature, villages, troops at
                home and on the march, research, pacts and relics.
              </li>
              <li>
                <b>News of the land</b> tells what clans do, as it happens. Point at a line to see its villages and roads light up on the map. Click it to open the story: who is in it, how the
                battle went, when the army lands, and buttons to read the report or follow the clan. When many clans do the same thing, they share one story.
              </li>
              <li>
                Pick one kind of news (war, land, pacts, relics, clans), or only the followed clan's. <b>Live</b> takes the map to each new battle, capture and march by itself.
              </li>
              <li>
                When a side meets a condition of <L to="topic:victory">victory</L> it has won; Ledger, then Victory, shows how near each one is. The game pauses to tell you, then the world goes on as long as you like. Dominion by people
                is off here, so the relics decide.
              </li>
              <li>You can only watch. An observed world is never saved; Leave goes back to the main menu.</li>
            </ul>
          </Prose>
        ),
      },
      {
        heading: 'Tools for watching',
        body: () => (
          <Prose>
            <p>Six tabs at the top, keys 1 to 6. Every clan and village name opens its details, where an observer sees everything.</p>
            <ul>
              <li>
                <b>Map</b>: every army on the march in its clan's colour. An overlay draws a halo around each village by size, army, production, wealth (stores)
                or fighting (battles in the last 10 game hours); the bigger the halo, the more of it.
              </li>
              <li>
                <b>Villages</b>: every village in one table, to sort and to filter by clan, role or name. Click one to walk in: you see the village as its ruler
                does, with its buildings, live stores, queues, training and armies, what the clan uses it for and how far the clan's plan has come. The arrows
                go to the clan's other villages. A double click on the map or <b>Open village</b> in the details leads there too.
              </li>
              <li>
                <b>Ledger</b>: every clan in one table, in four views. Economy has each resource made an hour, stores and how full they are, and grain upkeep;
                Military has troops at home and away, research and might; Battles has wins, losses, loot and captures; Plans has each clan's phase, its attack and defense villages, and a joint strike under way. Click a heading to sort.
              </li>
              <li>
                <b>Charts</b>: people, army, villages, production, each resource, stores or research over time, a point every 5 game hours. Compare up to 8 clans;
                hover for the values at a moment.
              </li>
              <li>
                <b>Reports</b>: every battle and scouting in the land. It opens on the wars between clans; the everyday farming of barbarian camps and the scouting
                have filters of their own. A number like 2/4 marks an army of a joint strike.
              </li>
              <li>
                <b>World</b>: the land's totals, each resource made and kept with the scarcest marked (fewest hours of output in store), which clan leads in
                what, and battles, loot, people and troops over time.
              </li>
            </ul>
          </Prose>
        ),
      },
    ],
  }),
  page({
    id: 'topic:credits',
    title: 'Credits',
    icon: 'medal',
    category: 'basics',
    summary: 'Who made the art and the fonts.',
    keywords: ['credits', 'license', 'icons', 'fonts', 'attribution', 'art'],
    sections: [
      {
        heading: 'Art and fonts',
        body: () => (
          <Prose>
            <ul>
              <li>
                <b>Icons</b> by Lorc, Delapouite and the other artists of <a href="https://game-icons.net" target="_blank" rel="noreferrer">game-icons.net</a>, used under{' '}
                <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noreferrer">CC BY 3.0</a>. Their shapes are unchanged; the game only colours them.
              </li>
              <li>
                <b>Fonts:</b> Cinzel by Natanael Gama and Source Sans 3 by Paul D. Hunt (Adobe), both under the SIL Open Font License.
              </li>
              <li>The village, the map, the crest and the small interface glyphs are drawn in code for this game.</li>
            </ul>
          </Prose>
        ),
      },
    ],
  }),
  page({
    id: 'topic:combat',
    title: 'Combat explained',
    icon: 'attack',
    category: 'battle',
    summary: 'How attack, defense, the wall, rounds and luck decide a battle.',
    keywords: ['combat', 'battle', 'fight', 'attack', 'defense', 'wall', 'luck', 'rounds', 'formula', 'loot', 'losses', 'casualties', 'blood price'],
    sections: [
      {
        heading: 'Attack and defense',
        body: () => (
          <Prose>
            <ul>
              <li>Attack comes in three kinds: <b>infantry</b> (also Rams, Catapults and beasts), <b>cavalry</b> and <b>archer</b>.</li>
              <li>Every unit has three defense values, one against each kind. A defender counts each value in proportion to the attack: against 70% infantry and 30% cavalry, a Spearman defends with 0.7 × {UNITS.spear.defInf} + 0.3 × {UNITS.spear.defCav}.</li>
              <li>Defense = (village base {BASE_VILLAGE_DEFENSE} + defenders) × the <L to="building:wall">Wall</L> bonus. The Wall adds {pctChange(wallBonus(1))} per level, compounding: {pctChange(wallBonus(10))} at 10, {pctChange(wallBonus(20))} at 20.</li>
              <li><L to="unit:ram">Rams</L> lower the wall before the fight; a <L to="approach:flank">Flank</L> halves it.</li>
            </ul>
          </Prose>
        ),
      },
      {
        heading: 'Rounds',
        body: () => (
          <Prose>
            <ul>
              <li>A battle is fought in rounds. The first is the <L to="opening:advance">opening</L>; your opening choice applies there.</li>
              <li>Each round, both sides lose a share of what is left. The stronger side loses less, and the gap grows quickly: twice the power costs far less than half the losses.</li>
              <li>The battle ends when the defenders break, the attackers break, your <L to="topic:plan">retreat point</L> is reached, or time runs out.</li>
              <li>Luck moves the whole battle by up to ±{pct(MAX_LUCK)}, and each round by ±{pct(ROUND_NOISE)} more.</li>
            </ul>
          </Prose>
        ),
      },
      {
        heading: 'The price of winning',
        body: () => (
          <Prose>
            <p>Every defender who fights takes some of the winners with them. Only an empty village is taken for free.</p>
            <ul>
              <li>
                Let x = (the loser's strength ÷ the winner's strength)<sup>{CASUALTY_EXPONENT}</sup>. In an <b>assault</b> the winner loses at least x of
                their army; in a <b>raid</b>, at least x ÷ (1 + x).
              </li>
              <li>Strength is the opening's attack against the whole defense, village base and Wall included.</li>
              <li>
                20 Axemen ({20 * UNITS.axe.attack} attack) raiding 5 Spearmen: x = ({5 * UNITS.spear.defInf + BASE_VILLAGE_DEFENSE} ÷ {20 * UNITS.axe.attack})
                <sup>{CASUALTY_EXPONENT}</sup> ≈ {pct(raidFloor(5 * UNITS.spear.defInf + BASE_VILLAGE_DEFENSE, 20 * UNITS.axe.attack))}: about one Axeman
                stays behind. 2000 Axemen lose no one.
              </li>
            </ul>
            <Tip>Send enough: a big army loses a far smaller share than a small one. Doubling the army cuts the losses by almost two-thirds.</Tip>
          </Prose>
        ),
      },
      {
        heading: 'After the battle',
        body: () => (
          <Prose>
            <ul>
              <li><b>Raid</b>: the losers flee; the winners carry off what they can (each unit's carry).</li>
              <li><b>Assault</b>: losing defenders are wiped out. Then Rams damage the wall, <L to="unit:catapult">Catapults</L> a building, and <L to="unit:noble">Nobles</L> lower loyalty.</li>
              <li>Defending riders cut down part of a retreating or routed attacker.</li>
              <li>
                <b>Morale</b>: attacking a much smaller tribe weakens you, to {pct(morale(1000, 0, 'player'))} at worst. Your attack × (0.3 + 0.7 × their people ÷ yours), never above 100%. Barbarians have no morale.
              </li>
            </ul>
          </Prose>
        ),
      },
    ],
  }),
  page({
    id: 'topic:scouting',
    title: 'Scouting and intel',
    icon: 'scout',
    category: 'battle',
    summary: 'How Scouts reveal troops, stores and hidden traits.',
    keywords: ['scout', 'intel', 'spy', 'traits', 'reveal', 'information'],
    sections: [
      {
        heading: 'What Scouts learn',
        body: () => (
          <>
            <Table
              head={['Scouts back', 'You learn']}
              rows={[
                [SCOUT_TIER_SURVIVORS[1], 'Rough troop counts (a range)'],
                [SCOUT_TIER_SURVIVORS[2], 'Exact troops, stores and buildings'],
                [SCOUT_TIER_SURVIVORS[3], 'All of that, and every hidden trait'],
              ]}
            />
            <Prose>
              <ul>
                <li>Your Scouts first fight the target's Scouts, who count ×{DEFENDING_SCOUT_STRENGTH} at home. Send enough to come back with the tier you need.</li>
                <li>Intel ages: the map shows how old it is, and the forecast widens its ranges for old or rough reports.</li>
                <li>Battles teach you too: after a fight you know the exact defenders, the wall and any trait that showed itself.</li>
                <li>See the 10 <L to="trait:rottenPalisade">traits</L>. <L to="culture:celts">Celtic</L> Scouts count double.</li>
              </ul>
            </Prose>
          </>
        ),
      },
      {
        heading: 'Being scouted',
        body: () => (
          <Prose>
            <ul>
              <li>Rival clans scout you before they strike, and decide by what their Scouts saw. An empty village invites them; a strong one makes them look elsewhere.</li>
              <li>You notice foreign Scouts only with Scouts at home or a <L to="building:watchtower">Watchtower</L>. Then a warning names the clan and the village they came from.</li>
              <li>Scouts at home catch foreign ones. If none gets back, the clan learned nothing and has to try again.</li>
              <li>What they saw grows old: troops you add afterwards are a surprise to them.</li>
            </ul>
          </Prose>
        ),
      },
    ],
  }),
  page({
    id: 'topic:forecast',
    title: 'Forecast and Advisor',
    icon: 'target',
    category: 'battle',
    summary: 'What the win chance means, and how the Advisor picks a plan.',
    keywords: ['forecast', 'prediction', 'win chance', 'percent', 'advisor', 'auto-resolve', 'odds'],
    sections: [
      {
        heading: 'The forecast',
        body: () => (
          <Prose>
            <ul>
              <li>The war room fights the battle {DEFAULT_SAMPLES} times with your troops and plan against what you know of the target, and shows how often you win, your losses, theirs, the loot and the chance to capture.</li>
              <li>It is only as good as your intel. With rough intel the defenders are drawn from the range your Scouts saw; with none, from a typical garrison of that strength.</li>
              <li><b>Traits you haven't found are not in it.</b> A warning shows when the report was not a full one.</li>
              <li>Your culture, relics and Smithy research count, as do the target's Hiding Place (what it hides cannot be looted) and the morale between you.</li>
            </ul>
          </Prose>
        ),
      },
      {
        heading: 'Advisor and auto-resolve',
        body: () => (
          <Prose>
            <ul>
              <li><b>Ask Advisor</b> tries every allowed approach and opening against what you know (keeping your retreat point), and picks the plan with the best mix of win chance, losses and loot.</li>
              <li><b>Auto-resolve</b> takes the Advisor's plan and sends the army at once.</li>
            </ul>
            <Tip>A full scout report first turns the Advisor from a good guess into a sure thing.</Tip>
          </Prose>
        ),
      },
    ],
  }),
  page({
    id: 'topic:conquest',
    title: 'Conquest',
    icon: 'noble',
    category: 'growth',
    summary: 'Taking villages with Nobles: loyalty, unrest and expansion slots.',
    keywords: ['conquer', 'capture', 'noble', 'loyalty', 'expand', 'expansion', 'village', 'slots', 'unrest'],
    sections: [
      {
        heading: 'How to take a village',
        body: () => (
          <Prose>
            <ol>
              <li>Build an <L to="building:lodge">Academy</L> and train a <L to="unit:noble">Noble</L>. Each village you hold beyond the first needs a free expansion slot.</li>
              <li>Win an <b>assault</b> with Nobles in the army. Each surviving Noble lowers loyalty by {ENVOY_HIT_MIN}–{ENVOY_HIT_MAX}.</li>
              <li>Loyalty recovers {LOYALTY_REGEN} an hour, but not for {UNREST_HOURS} hours after a Noble's visit, so keep coming.</li>
              <li>At 0 the village is yours, with its fields and buildings. Your surviving attackers stay as its garrison, and loyalty starts at {LOYALTY_AFTER_CAPTURE}.</li>
            </ol>
            <Tip>The forecast shows the capture chance, including the loyalty the village recovers while you march.</Tip>
          </Prose>
        ),
      },
      {
        heading: 'Running several villages',
        body: () => (
          <Prose>
            <ul>
              <li>Switch villages in the top bar; ✎ renames one. Each has its own fields, buildings, troops, doctrine and queues.</li>
              <li>Send troops between your villages with <b>Reinforce</b> (they stay), and resources with merchants (see <L to="topic:trade">Trade</L>).</li>
              <li><b>Support</b> works too, and for allies as well: see <L to="topic:support">Support</L>.</li>
              <li>Your own villages can be taken the same way: watch loyalty in the top bar.</li>
            </ul>
          </Prose>
        ),
      },
    ],
  }),
  page({
    id: 'topic:oases',
    title: 'Oases',
    icon: 'wolf',
    category: 'growth',
    summary: 'Clear wild beasts, claim the oasis, and boost a resource.',
    keywords: ['oasis', 'oases', 'beast', 'lair', 'wolf', 'boar', 'bear', 'bonus', 'claim'],
    sections: [
      {
        heading: 'Clearing and claiming',
        body: () => (
          <>
            <Prose>
              <ul>
                <li>Oases are the diamonds on the map, coloured by the resource they boost. You can count their beasts without Scouts.</li>
                <li>Wipe out the beasts with an assault; they leave spoils your army carries home.</li>
                <li>A cleared oasis within {OASIS_RANGE} tiles can be claimed for +25% (some +50%) to one resource. A village holds one oasis at Main Building 5, two at 10, three at 15.</li>
                <li>Unheld oases refill by {pct(BEAST_REGEN)} an hour once left alone for {OASIS_QUIET_HOURS} hours.</li>
              </ul>
            </Prose>
            <Table head={['Strength', 'Beasts']} rows={Object.entries(OASIS_TIERS).map(([tier, b]) => [tier, Object.entries(b).map(([u, n]) => `${n} ${UNITS[u as keyof typeof UNITS].plural}`).join(', ')])} />
          </>
        ),
      },
    ],
  }),
  page({
    id: 'topic:diplomacy',
    title: 'Diplomacy',
    icon: 'loyalty',
    category: 'world',
    summary: 'Attitude, pacts, tribute, grievances and coalitions.',
    keywords: ['diplomacy', 'pact', 'peace', 'tribute', 'attitude', 'grievance', 'coalition', 'alliance', 'betray'],
    sections: [
      {
        heading: 'Rivals and you',
        body: () => (
          <Prose>
            <ul>
              <li>Each rival has an <b>attitude</b> towards you, shown on the Tribes screen. It drifts back to its nature's starting point over time.</li>
              <li><b>Grievances</b> lower it: a raid −{GRIEVANCE.raid}, an assault −{GRIEVANCE.assault}, a captured village −{GRIEVANCE.capture}.</li>
              <li><b>Tribute</b> raises it; how much depends on the tribe's <L to="nature:opportunist">nature</L>.</li>
              <li>A <b>pact</b> lasts {PACT_HOURS} game hours: neither side attacks the other. A tribe only signs if it likes you enough. After a refusal, wait {PACT_COOLDOWN} days before asking the same tribe again.</li>
              <li>Attacking a pact partner is a betrayal: −{BETRAYAL.victim} with them, −{BETRAYAL.others} with everyone else.</li>
              <li>From hour {COALITION_START}, every {COALITION_INTERVAL} hours, tribes sign pacts against whoever pulls far ahead, you included.</li>
            </ul>
          </Prose>
        ),
      },
    ],
  }),
  page({
    id: 'topic:support',
    title: 'Support',
    icon: 'reinforce',
    category: 'army',
    summary: 'Troops that stand guard in another village, yours or an ally’s, and still belong to you.',
    keywords: ['support', 'reinforce', 'guard', 'ally', 'defend', 'station', 'recall', 'help'],
    sections: [
      {
        heading: 'How it works',
        body: () => (
          <Prose>
            <ul>
              <li><b>Send it</b> from the map: pick one of your villages or an ally's, then <b>Support</b>. Any unit can go, except Nobles and the Hero.</li>
              <li><b>In a battle</b> they defend the village with everyone else there, and losses are shared by numbers.</li>
              <li><b>They stay yours:</b> their home village feeds them, and you can recall them at any time.</li>
              <li><b>Reinforce</b> is different: those troops move in for good, and only between your own villages.</li>
              <li>They come home by themselves when the village changes hands or the alliance ends.</li>
            </ul>
            <Tip>A base in sight of a <L to="topic:relics">relic shrine</L> needs it: its guardians come every day.</Tip>
          </Prose>
        ),
      },
    ],
  }),
  page({
    id: 'topic:alliances',
    title: 'Alliances',
    icon: 'tribes',
    category: 'world',
    summary: 'Clans that keep the peace, share a war and win together. Found one, join one, or beat others into it.',
    keywords: ['alliance', 'ally', 'member', 'invite', 'join', 'leave', 'submit', 'submission', 'war', 'target', 'league', 'side'],
    sections: [
      {
        heading: 'What it does',
        body: () => (
          <Prose>
            <ul>
              <li>Members never attack each other, and their villages and relics count together towards <L to="topic:victory">victory</L>.</li>
              <li>The leader picks one side to be at war with. Every member's armies may then strike it, whatever they felt about it before.</li>
              <li>Troops and merchants still move only between a clan's own villages.</li>
              <li>
                <b>Places:</b> {ALLIANCE_MIN_LIMIT} clans may join one alliance at the start. Over the first {ALLIANCE_SETTLES} game hours that climbs to {Math.round(ALLIANCE_SHARE * 100)}% of the land's clans (never fewer than {ALLIANCE_MIN_LIMIT}). Every {ALLIANCE_GROWS_EVERY / 24} days that rises by{' '}
                {Math.round(ALLIANCE_GROWTH * 100)}%, up to {Math.round(ALLIANCE_SHARE_MAX * 100)}%. Clans that submitted take no place.
              </li>
            </ul>
          </Prose>
        ),
      },
      {
        heading: 'Found, join, leave',
        body: () => (
          <Prose>
            <ul>
              <li><b>Found one</b> at any time on the Tribes screen, then invite clans within {ALLIANCE_RANGE} tiles.</li>
              <li><b>Win one over:</b> a clan in another alliance comes to yours if it trusts you {ALLIANCE_SWAY} points more than that. Its leader and its sworn clans never do, and those left behind like you {SWAY_COST} points less.</li>
              <li><b>Join one</b> that has a free place within {ALLIANCE_RANGE} tiles, if its leader trusts you.</li>
              <li><b>Trust:</b> a clan must like you {ALLIANCE_TRUST} points better than a <L to="topic:diplomacy">pact</L> takes. Tribute helps.</li>
              <li><b>Leaving</b>, or sending a member away, costs 25 points with those left behind.</li>
              <li>The computer's clans do the same from the first hour. Each starts looking for allies at a time of its own in the first {ALLIANCE_SETTLES} game hours, so ask your neighbours early. Smaller alliances may unite later on.</li>
            </ul>
          </Prose>
        ),
      },
      {
        heading: 'Page and ranks',
        body: () => (
          <Prose>
            <p>Click an alliance's name anywhere to open its page: motto and description, ranks, wars and pacts, members and a chronicle. The leader writes it. If that is you, use <b>Edit the page</b>, and hand out ranks under <b>Members</b>.</p>
            <ul>
              {[LEADER, ...POST_IDS.map((p) => POSTS[p]), MEMBER, SWORN].map((r) => (
                <li key={r.name}><Icon name={r.icon} /> <b>{r.name}:</b> {r.duty}</li>
              ))}
            </ul>
            <p>One clan holds each post. In an alliance led by a clan, the biggest free member becomes Second, the strongest of the rest Marshal and the longest-standing Envoy, and that can be you. A Marshal of the computer picks a war only when you have picked none.</p>
          </Prose>
        ),
      },
      {
        heading: 'Submission',
        body: () => (
          <Prose>
            <p>A beaten clan joins the side that beats it, and brings its villages along. All of this must be true:</p>
            <ul>
              <li>It is {whenText(SUBMIT_START)} or later.</li>
              <li>Your side attacked that clan in the last {SUBMIT_MEMORY} game hours.</li>
              <li>Your side has at least {SUBMIT_RATIO} times the people of its whole side. From {whenText(SUBMIT_EASE_START)} on this falls by {SUBMIT_EASE} every {SUBMIT_EASE_EVERY / 24} days, down to {SUBMIT_RATIO_MIN}: the longer the wars last, the sooner clans give in.</li>
            </ul>
            <p>Use <b>Demand submission</b> on the clan's card on the Tribes screen; hover it to see what is still missing. If you stand alone, this founds an alliance led by you. Clans submit to each other by the same rules, but never to you unasked.</p>
          </Prose>
        ),
      },
    ],
  }),
  page({
    id: 'topic:balance',
    title: 'Balance',
    icon: 'trade',
    category: 'cultures',
    summary: 'How the cultures are kept fair.',
    keywords: ['balance', 'fair', 'backtest', 'overpowered', 'culture'],
    sections: [
      {
        heading: 'Fair by test',
        body: () => (
          <Prose>
            <ul>
              <li>No culture has units of its own; each has two small bonuses.</li>
              <li>A battle backtest pits each culture against a side without bonuses, with equal-cost armies. Each culture's strength is worth about 3–6% more army, and none is ahead on both attack and defense.</li>
              <li>Hundreds of full games between computer tribes check that no culture grows much faster or wins much more often than the others.</li>
            </ul>
            <ul className="plain">
              {CULTURE_IDS.map((c) => (
                <li key={c}>
                  <L to={`culture:${c}`}><Icon name={CULTURES[c].icon} /> {CULTURES[c].name}</L>: {CULTURES[c].perks.join('; ')}
                </li>
              ))}
            </ul>
          </Prose>
        ),
      },
    ],
  }),
];
