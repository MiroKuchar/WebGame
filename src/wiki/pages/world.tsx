import { CULTURE_IDS, CULTURES, type CultureId } from '../../data/cultures';
import { DOMINION_HOLD_HOURS, DOMINION_SHARE } from '../../data/alliances';
import { WORLD_SIZE_IDS, WORLD_SIZES, clansIn, SAFE_HOURS, START_MARGIN } from '../../data/worldSize';
import { RELIC_HOLD_HOURS, RELIC_IDS, RELICS, RELICS_TO_WIN, GUARD_EVERY, GUARD_GROWTH, GUARD_GROWTH_EVERY, GUARD_GROWTH_MAX, GUARD_LOYALTY, GUARD_RANGE, GUARDED_LOYALTY, SHRINE_GARRISON, SHRINE_HOST, SHRINE_WALL, type RelicId } from '../../data/relics';
import { DIFFICULTIES, DIFFICULTY_IDS, PERSONALITIES, PERSONALITY_IDS, type Difficulty, type Personality } from '../../data/tribes';
import { describeUnits } from '../../engine/army';
import {
  HEAL_PER_HOUR,
  MIN_HEALTH_TO_LEAD,
  POINTS_PER_LEVEL,
  START_POINTS,
  STAT_IDS,
  STATS,
  TALENT_IDS,
  TALENT_LEVELS,
  TALENTS,
  WARLORD_SPEED,
  xpToNext,
  type TalentId,
} from '../../data/warlord';
import { RELIC_ARMIES } from '../../engine/aiRelic';
import { MAX_NOBLE_WAVES } from '../../engine/aiWar';
import { guardHost, hasRelicLand, shrineGarrison } from '../../engine/guardians';
import { relicHolder } from '../../engine/realm';
import { ownerName } from '../../engine/diplomacy';
import { pct } from '../format';
import { Facts, InYourGame, L, Prose, Table, Tip } from '../parts';
import type { WikiPage } from '../types';
import { Icon } from '../../ui/icons/Icon';

// ---------------------------------------------------------------- cultures

const CULTURE_PLAY: Record<CultureId, string> = {
  norse: 'Raid often with Axemen: the bonus works in every attack, and bigger hauls feed a faster economy.',
  slavs: 'Build the Wall early and high. Rivals need far more Rams and men to break you, so you can grow in peace.',
  magyars: 'Strike far and fast with Light Cavalry and Mounted Archers, and be home before anyone answers.',
  franks: 'Out-build everyone and take villages with fewer Noble trips.',
  celts: 'Know every target before you fight it: your Scouts win the scout clash, and archers hold your walls.',
};

function culturePage(id: CultureId): WikiPage {
  const c = CULTURES[id];
  return {
    id: `culture:${id}`,
    title: c.name,
    icon: c.icon,
    category: 'cultures',
    summary: c.tagline,
    keywords: ['culture', 'people', 'tribe', 'bonus', c.adjective],
    sections: [
      {
        heading: 'Overview',
        body: () => (
          <>
            <Facts items={[['Bonuses', <ul key="perks" className="plain">{c.perks.map((p) => <li key={p}>{p}</li>)}</ul>], ['Play', CULTURE_PLAY[id]], ['Villages', `${c.placeStart[0]}${c.placeEnd[0]}, ${c.placeStart[1]}${c.placeEnd[1]}, …`]]} />
            <Prose>
              <p>
                All cultures train the same <L to="topic:units">units</L>. A culture's two bonuses are small by design: the{' '}
                <L to="topic:balance">balance backtest</L> keeps each one worth about 3–6% of an army. Rival tribes have cultures too.
              </p>
            </Prose>
            <InYourGame render={(g) => (g.culture === id ? `you play the ${c.name}.` : null)} />
          </>
        ),
      },
    ],
  };
}

// ---------------------------------------------------------------- relics

function relicPage(id: RelicId): WikiPage {
  const r = RELICS[id];
  return {
    id: `relic:${id}`,
    title: r.name,
    icon: r.icon,
    category: 'world',
    summary: `${r.effect}. Kept at ${r.shrine}.`,
    keywords: ['relic', 'shrine', 'victory', r.shrine],
    sections: [
      {
        heading: 'Overview',
        body: () => (
          <>
            <Facts items={[['Effect', `${r.effect}, while you hold it`], ['Shrine', r.shrine], ['Guarded by', `${describeUnits(SHRINE_GARRISON)} at the start, more as time goes by`], ['Wall', SHRINE_WALL]]} />
            <Prose>
              <p>
                Take the shrine with an <L to="topic:plan">assault</L> and <L to="unit:noble">Nobles</L>: the relic belongs to whoever holds the village. Settle within {GUARD_RANGE} tiles first: see <L to="topic:relics">Relics and shrines</L>.
                Hold {RELICS_TO_WIN} relics for {RELIC_HOLD_HOURS} game hours to <L to="topic:victory">win</L>.
              </p>
            </Prose>
            <InYourGame
              render={(g) => {
                const v = relicHolder(g, id);
                return v ? `held by ${v.owner === 'player' ? 'you' : ownerName(g, v.owner)} (${v.name}).` : 'its shrine is still unclaimed, if you have found it.';
              }}
            />
          </>
        ),
      },
    ],
  };
}

export const RELICS_TOPIC: WikiPage = {
  id: 'topic:relics',
  title: 'Relics and shrines',
  icon: 'relic',
  category: 'world',
  summary: `Five relics in guarded shrines. Hold ${RELICS_TO_WIN} for ${RELIC_HOLD_HOURS} game hours to win.`,
  keywords: ['relic', 'shrine', 'endgame'],
  sections: [
    {
      heading: 'The relics',
      body: () => (
        <Prose>
          <ul>
            {RELIC_IDS.map((r) => (
              <li key={r}>
                <L to={`relic:${r}`}><Icon name={RELICS[r].icon} /> {RELICS[r].name}</L> at {RELICS[r].shrine}: {RELICS[r].effect}.
              </li>
            ))}
          </ul>
          <p>Shrines show as glowing stars in the middle of the map. A red ring shows how far their guardians look.</p>
        </Prose>
      ),
    },
    {
      heading: 'The relic land',
      body: () => (
        <Prose>
          <ul>
            <li><b>The middle of the land</b> belongs to the shrines. Nobody starts there, only barbarians live there. It reaches {WORLD_SIZE_IDS.map((s) => `${WORLD_SIZES[s].heart} tiles (${WORLD_SIZES[s].name})`).join(', ')} from the centre.</li>
            <li><b>Settle first:</b> only <L to="unit:noble">Nobles</L> from a village within {GUARD_RANGE} tiles can win a shrine from its guardians. Take a barbarian village there as a base.</li>
            <li><b>Low loyalty:</b> shrines and the barbarian villages in their sight never have more than {GUARDED_LOYALTY} loyalty, so two or three Nobles win one.</li>
            <li><b>The guardians' anger:</b> any village of a clan, or yours, within {GUARD_RANGE} tiles of a guarded shrine is attacked {GUARD_EVERY} hours after it was settled, and every {GUARD_EVERY} hours after that.</li>
            <li><b>Losing to them</b> costs the village {GUARD_LOYALTY} loyalty. At 0 its people flee and it goes back to the wild.</li>
            <li><b>It ends</b> when the shrine is taken, or when you leave.</li>
          </ul>
        </Prose>
      ),
    },
    {
      heading: 'The guardians',
      body: () => (
        <>
          <Prose>
            <p>
              <L to="unit:warden">Wardens</L> hold the shrines and <L to="unit:knight">Relic Knights</L> ride out. They grow {((GUARD_GROWTH - 1) * 100).toFixed(1)}% stronger every {GUARD_GROWTH_EVERY} hours, up to {GUARD_GROWTH_MAX} times their first strength.
            </p>
          </Prose>
          <Facts items={[['A shrine', describeUnits(SHRINE_GARRISON)], ['A host', describeUnits(SHRINE_HOST)]]} />
          <InYourGame render={(g) => (hasRelicLand(g) ? `now ${describeUnits(shrineGarrison(g.time))} in a shrine, and ${describeUnits(guardHost(g.time))} in a host.` : 'this land is older than the relic land. Its shrines lie scattered, and their guardians stay at home.')} />
          <Prose>
            <p>One village alone cannot stand them. Let your <L to="topic:alliances">allies</L> <L to="topic:support">support</L> the base, build its Wall, and storm the shrine together.</p>
          </Prose>
        </>
      ),
    },
  ],
};

// ---------------------------------------------------------------- hero

function talentPage(id: TalentId): WikiPage {
  const t = TALENTS[id];
  return {
    id: `talent:${id}`,
    title: t.name,
    icon: t.icon,
    category: 'growth',
    summary: `Hero talent: ${t.description}`,
    keywords: ['talent', 'hero', 'skill'],
    sections: [
      {
        heading: 'Overview',
        body: () => (
          <>
            <Facts items={[['Effect', t.description], ['Learned', `at Hero levels ${TALENT_LEVELS.join(', ')}: pick one talent each time`]]} />
            <Prose>
              <p>Talents that help an army work only when the Hero leads it. See <L to="topic:hero">The Hero</L>.</p>
            </Prose>
            <InYourGame render={(g) => (g.warlord.talents.includes(id) ? `${g.warlord.name} has this talent.` : `${g.warlord.name} has not learned it.`)} />
          </>
        ),
      },
    ],
  };
}

export const HERO_TOPIC: WikiPage = {
  id: 'topic:hero',
  title: 'The Hero',
  icon: 'hero',
  category: 'growth',
  summary: 'A leader who levels up, leads one army and learns talents.',
  keywords: ['hero', 'warlord', 'leader', 'xp', 'experience', 'level', 'stats'],
  sections: [
    {
      heading: 'How it works',
      body: () => (
        <Prose>
          <ul>
            <li>Tick “leads” when sending an army. The Hero rides at {WARLORD_SPEED} tiles an hour but moves with the army. At home the Hero helps defend.</li>
            <li>Experience comes from enemies slain. Each level gives {POINTS_PER_LEVEL} stat points ({START_POINTS} to start).</li>
            <li>Losses wound the Hero. Below {MIN_HEALTH_TO_LEAD} health the Hero can't lead; at home the Hero heals {HEAL_PER_HOUR} an hour. If the army falls, the Hero escapes home.</li>
            <li>
              A new talent at levels {TALENT_LEVELS.join(', ')}:{' '}
              {TALENT_IDS.map((t, i) => <span key={t}>{i > 0 && ', '}<L to={`talent:${t}`}>{TALENTS[t].name}</L></span>)}.
            </li>
          </ul>
        </Prose>
      ),
    },
    {
      heading: 'Stats and levels',
      body: () => (
        <>
          <Facts
            items={STAT_IDS.map((s) => [
              <>
                <Icon name={STATS[s].icon} /> {STATS[s].name}
              </>,
              STATS[s].description,
            ])}
          />
          <Table head={['Level', 'XP to next']} rows={[1, 2, 3, 4, 5, 6, 8, 10, 12, 15].map((l) => [l, xpToNext(l)])} />
        </>
      ),
    },
  ],
};

// ---------------------------------------------------------------- rivals

function naturePage(id: Personality): WikiPage {
  const p = PERSONALITIES[id];
  return {
    id: `nature:${id}`,
    title: p.name,
    icon: p.icon,
    category: 'world',
    summary: `Rival nature: ${p.description}`,
    keywords: ['rival', 'ai', 'nature', 'personality', 'tribe'],
    sections: [
      {
        heading: 'Overview',
        body: () => (
          <>
            <Facts
              items={[
                ['Behaviour', p.description],
                ['Army', `${pct(p.troopShare)} of what it makes goes to troops, more once its fields are grown`],
                ['Villages', `${p.offensePerDefense} that attack for each that defends`],
                ['Strikes at', `${p.strikeOdds}× the strength its Scouts saw`],
                ['Attacks when', `its forecast says ${pct(p.minWin)} or better, with at most ${pct(p.maxLoss)} expected losses`],
                ['Towards you', `starts at ${p.baseAttitude > 0 ? '+' : ''}${p.baseAttitude}; signs a pact at ${p.pactThreshold}+`],
                ['Tribute', `+${p.tributeValue} attitude per 100 resources`],
              ]}
            />
            <Prose>
              <p>Rivals play by your rules: same units, same forecast. See <L to="topic:diplomacy">Diplomacy</L>.</p>
            </Prose>
          </>
        ),
      },
    ],
  };
}

function difficultyPage(id: Difficulty): WikiPage {
  const d = DIFFICULTIES[id];
  return {
    id: `difficulty:${id}`,
    title: `${d.name} difficulty`,
    icon: 'warning',
    category: 'world',
    summary: d.description,
    keywords: ['difficulty', 'easy', 'normal', 'hard', 'settings'],
    sections: [
      {
        heading: 'Overview',
        body: () => (
          <>
            <Facts
              items={[
                ['Rival clans', WORLD_SIZE_IDS.map((s) => `${clansIn(s, id)} (${WORLD_SIZES[s].name})`).join(', ')],
                ['Their production', pct(d.production)],
                ['Peace', `they leave you alone for the first ${d.peaceHours} game hours`],
                ['Rival capitals', `start with fields at level ${d.startFields}`],
                ['Relic campaigns', `rivals march on shrines from game hour ${d.relicStart}`],
                ['Against you', `clans send ${d.commit === 1 ? 'their whole attack army' : `${pct(d.commit)} of their attack army`}, up to ${d.coordinate} villages together`],
              ]}
            />
            <InYourGame render={(g) => (g.difficulty === id ? 'this is your difficulty.' : null)} />
          </>
        ),
      },
    ],
  };
}

export const RIVALS_TOPIC: WikiPage = {
  id: 'topic:rivals',
  title: 'Rival tribes',
  icon: 'banner',
  category: 'world',
  summary: 'Computer-run tribes that build, raid, conquer and race you for relics.',
  keywords: ['ai', 'rival', 'enemy', 'tribe', 'opponent'],
  sections: [
    {
      heading: 'Who they are',
      body: () => (
        <Prose>
          <ul>
            <li>Each rival has a culture and a nature: {PERSONALITY_IDS.map((p, i) => <span key={p}>{i > 0 && ', '}<L to={`nature:${p}`}>{PERSONALITIES[p].name}</L></span>)}.</li>
            <li>They grow their villages, train armies, raid barbarians and each other, capture villages with Nobles, and attack you only when their own forecast says they will win.</li>
            <li>Difficulty sets how many there are and how fast they grow: {DIFFICULTY_IDS.map((d, i) => <span key={d}>{i > 0 && ', '}<L to={`difficulty:${d}`}>{DIFFICULTIES[d].name}</L></span>)}.</li>
            <li>A well-defended village is left alone. See <L to="topic:diplomacy">Diplomacy</L> for pacts and tribute.</li>
          </ul>
        </Prose>
      ),
    },
    {
      heading: 'How clans play',
      body: () => (
        <Prose>
          <ul>
            <li><b>Phases:</b> a clan opens with its fields, then lives off farming, builds up an army, and expands once it can train Nobles.</li>
            <li><b>Farming:</b> small, fast parties raid barbarian camps, each just big enough to win and carry the loot. Camps that cost more than they bring are left alone for a while.</li>
            <li><b>Villages with a job:</b> from its second village on, a clan keeps some for attack and some for defense. Grown villages send resources to young ones.</li>
            <li><b>Scouting:</b> before it strikes another clan, or you, it sends <L to="topic:scouting">Scouts</L>. It doesn't bother with barbarians.</li>
            <li><b>Strikes:</b> it waits until an attack army is nearly full, then sends all of it, or nothing when the target is too strong. When one army is not enough, several villages land theirs minutes apart.</li>
            <li><b>Conquest:</b> an army clears the village, and up to {MAX_NOBLE_WAVES} <L to="unit:noble">Nobles</L> follow right behind.</li>
            <li><b>The relic land:</b> once the campaign begins, the member of an alliance that lives nearest takes a base there. The others send it defenders, and up to {RELIC_ARMIES} armies storm the shrine together. If the base is yours, your allies defend it and clear the way for your Nobles.</li>
            <li><b>Defense:</b> neighbours lend troops to a village under threat, and an attack army that cannot hold leaves before the blow.</li>
          </ul>
        </Prose>
      ),
    },
  ],
};

export const VICTORY_TOPIC: WikiPage = {
  id: 'topic:victory',
  title: 'Victory and defeat',
  icon: 'trophy',
  category: 'world',
  summary: 'Hold 80% of the settled villages or 4 relics with your side for a day. Lose your last village and you start again, except in Ironman.',
  keywords: ['win', 'lose', 'victory', 'defeat', 'dominion', 'end', '80%', 'alliance', 'conditions', 'rules'],
  sections: [
    {
      heading: 'How a game ends',
      body: () => (
        <Prose>
          <ul>
            <li><b>Sides:</b> a side is a whole <L to="topic:alliances">alliance</L>, or a clan (or you) standing alone. A side wins together.</li>
            <li><b>Rule the land:</b> one side holds {pct(DOMINION_SHARE)} of all settled villages for {DOMINION_HOLD_HOURS} game hours in a row.</li>
            <li><b>Hold the relics:</b> one side holds {RELICS_TO_WIN} of the {RELIC_IDS.length} <L to="topic:relics">relics</L> for {RELIC_HOLD_HOURS} game hours in a row.</li>
            <li><b>What counts:</b> settled villages are those of the clans and yours, captured shrines included. Barbarian villages, guarded shrines and oases don't count.</li>
            <li><b>The count</b> starts over when a side falls below the mark, even for an hour, and when the clan holding it enters an alliance. If both are due in the same hour, ruling the land counts.</li>
            <li><b>Defeat:</b> another side wins first. In <L to="topic:saves">Ironman</L>, also when you lose your last village.</li>
            <li><b>Starting again:</b> a clan that loses its last village gets a new one somewhere else, and so do you outside Ironman. See the next section.</li>
            <li><b>Where you stand:</b> Tribes, then Victory, shows every condition and every side's share. Observers find it in the Ledger. A countdown shows in the top bar.</li>
            <li>After a victory you can keep playing. In <L to="topic:saves">Ironman</L>, defeat erases the save.</li>
          </ul>
          <Tip>Rival tribes gang up on whoever is about to win, including you. Hold relics in well-walled villages.</Tip>
        </Prose>
      ),
    },
    {
      heading: 'Starting again',
      body: () => (
        <Prose>
          <ul>
            <li><b>Where:</b> a free place anywhere on the map, at least {START_MARGIN} tiles from the relic land and as far from neighbours as the land allows.</li>
            <li><b>Protection:</b> nobody can attack the new village for {SAFE_HOURS} game hours. Attacking a clan yourself ends it.</li>
            <li><b>A head start:</b> the later it is, the further along the new village begins.</li>
            <li><b>What is lost:</b> research, pacts, troops and the place in the alliance. Your Hero comes along, wounded.</li>
          </ul>
        </Prose>
      ),
    },
  ],
};

export const WORLD_PAGES: WikiPage[] = [...RELIC_IDS.map(relicPage), ...PERSONALITY_IDS.map(naturePage), ...DIFFICULTY_IDS.map(difficultyPage)];
export const CULTURE_PAGES: WikiPage[] = CULTURE_IDS.map(culturePage);
export const TALENT_PAGES: WikiPage[] = TALENT_IDS.map(talentPage);

