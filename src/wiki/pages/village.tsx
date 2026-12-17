import { useGame } from '../../store/gameStore';
import { formatEta } from '../../store/clock';
import { DEFAULT_SPEED } from '../../data/speed';
import type { ReactNode } from 'react';
import { BUILDING_IDS, BUILDINGS, type BuildingId } from '../../data/buildings';
import { FIELD_NAMES, FIELD_POP_PER_LEVEL, GRAIN_FIELD_BONUS, MAX_FIELD_LEVEL } from '../../data/fields';
import { RESOURCE_INFO, RESOURCE_KEYS, type ResourceKey } from '../../data/resources';
import { TRAINABLE_IDS, UNITS } from '../../data/units';
import { RESEARCH_SMITHY, RESEARCH_STEP } from '../../data/research';
import { levelCost, levelHours } from '../../engine/construction';
import type { ConstructionTarget } from '../../engine/types';
import { playerVillages } from '../../engine/village';
import { effectAt } from '../../ui/effects';
import { Facts, InYourGame, L, Prose, Res, Table } from '../parts';
import type { WikiPage } from '../types';

const FIELD_ICON: Record<ResourceKey, string> = { timber: 'wood', clay: 'clay', ore: 'iron', grain: 'grain' };
const BUILDING_ICON = (id: BuildingId): string => id;

/** Real time a span of game building hours takes at the open world's speed (25× with no game open). */
function BuildTime({ hours }: { hours: number }) {
  const speed = useGame((s) => s.game?.speed) ?? DEFAULT_SPEED;
  return <>{formatEta((hours * 3_600_000) / speed.build)}</>;
}

/** Cost, time and effect of every level. Time is shown with a level-1 Main Building. */
function LevelTable({ target, max }: { target: ConstructionTarget; max: number }) {
  const rows = Array.from({ length: max }, (_, i) => {
    const level = i + 1;
    return [level, <Res key="cost" r={levelCost(target, level)} />, <BuildTime key="t" hours={levelHours(target, level, 1)} />, effectAt(target, level)];
  });
  return <Table head={['Level', 'Cost', 'Time', 'Effect']} rows={rows} />;
}

const levelsNote = (
  <p className="muted small">
    Times are real time at this world's speed (at 25× with no game open), with a level-1 <L to="building:hall">Main Building</L>; each Main Building
    level makes building 5% faster. <L to="culture:franks">Franks</L> build 10% faster, and{' '}
    <L to="culture:slavs">Slavs</L> pay 20% less for the Wall.
  </p>
);

/** Hand-written notes and links for each building. */
const NOTES: Record<BuildingId, () => ReactNode> = {
  hall: () => (
    <ul>
      <li>Every level makes all construction in the village 5% faster.</li>
      <li>Two builders work at once; a third joins at level 10. The queue holds up to 4 jobs.</li>
      <li>Unlocks <L to="topic:oases">oasis</L> slots at levels 5, 10 and 15, and most other buildings.</li>
    </ul>
  ),
  warehouse: () => (
    <ul>
      <li>Wood, clay and iron above the limit are lost. Loot that doesn't fit stays behind.</li>
      <li>Upgrades and troops cost resources up front, so a full store is wasted production.</li>
    </ul>
  ),
  granary: () => (
    <ul>
      <li>Grain above the limit is lost. When grain runs out, troops desert: see <L to="topic:economy">Economy</L>.</li>
    </ul>
  ),
  market: () => (
    <ul>
      <li>Merchants carry resources between your villages. Traders swap one resource for another at a loss.</li>
      <li>See <L to="topic:trade">Trade</L> for the numbers.</li>
    </ul>
  ),
  barracks: () => (
    <ul>
      <li>Trains {TRAINABLE_IDS.filter((u) => UNITS[u].building === 'barracks').map((u, i) => <span key={u}>{i > 0 && ', '}<L to={`unit:${u}`}>{UNITS[u].name}</L></span>)}.</li>
      <li>Training points per hour grow with the level; each unit needs a set number of points.</li>
    </ul>
  ),
  stable: () => (
    <ul>
      <li>Trains {TRAINABLE_IDS.filter((u) => UNITS[u].building === 'stable').map((u, i) => <span key={u}>{i > 0 && ', '}<L to={`unit:${u}`}>{UNITS[u].name}</L></span>)}.</li>
      <li><L to="culture:magyars">Magyar</L> riders are faster and hit harder.</li>
    </ul>
  ),
  workshop: () => (
    <ul>
      <li>Builds <L to="unit:ram">Rams</L> and, from level 3, <L to="unit:catapult">Catapults</L>.</li>
      <li>Rams make the <L to="approach:siege">Siege</L> approach possible.</li>
    </ul>
  ),
  lodge: () => (
    <ul>
      <li>Trains <L to="unit:noble">Nobles</L>.</li>
      <li>Expansion slots (levels 1, 5, 10, 15, 20) limit how many villages your tribe can hold. See <L to="topic:conquest">Conquest</L>.</li>
    </ul>
  ),
  wall: () => (
    <ul>
      <li>Multiplies the defense of everyone defending the village, and of the village's own base defense.</li>
      <li><L to="unit:ram">Rams</L> knock levels down during a battle; a <L to="approach:flank">Flank</L> halves it; <L to="doctrine:sally">Sally Out</L> fights without it.</li>
      <li><L to="culture:slavs">Slavic</L> walls count 30% higher.</li>
    </ul>
  ),
  smithy: () => (
    <ul>
      <li>Researches one kind of soldier at a time, for your whole tribe: each level adds {RESEARCH_STEP * 100}% attack and defense to that soldier, in every village.</li>
      <li>Research levels 1, 2 and 3 need a Smithy of level {RESEARCH_SMITHY.join(', ')}; your biggest Smithy counts. Higher levels also research faster.</li>
      <li>See <L to="topic:research">Research</L> for costs and times.</li>
    </ul>
  ),
  cellar: () => (
    <ul>
      <li>Raiders cannot take what is hidden: of each resource, the Hiding Place keeps its amount out of reach.</li>
      <li>It works with the <L to="doctrine:evacuate">Evacuate</L> doctrine: what is not hidden can still be carried away.</li>
      <li>Cheap and quick to build: the best answer to raiders before you have an army.</li>
    </ul>
  ),
  watchtower: () => (
    <ul>
      <li>Shows incoming attacks before they land, and estimates the attackers better at higher levels.</li>
      <li>Warning time lets you switch <L to="doctrine:hold">doctrine</L>, pull troops home or send resources away.</li>
    </ul>
  ),
};

function buildingPage(id: BuildingId): WikiPage {
  const b = BUILDINGS[id];
  const target: ConstructionTarget = { type: 'building', id };
  const requires = Object.entries(b.requires ?? {}) as [BuildingId, number][];
  const Notes = NOTES[id];
  return {
    id: `building:${id}`,
    title: b.name,
    icon: BUILDING_ICON(id),
    category: 'village',
    summary: b.description,
    keywords: ['building', 'upgrade', 'level'],
    sections: [
      {
        heading: 'Overview',
        body: () => (
          <>
            <Facts
              items={[
                [
                  'Needs',
                  requires.length ? requires.map(([r, l], i) => <span key={r}>{i > 0 && ', '}<L to={`building:${r}`}>{BUILDINGS[r].name}</L> {l}</span>) : 'nothing',
                ],
                ['Max level', b.maxLevel],
                ['People', `+${b.popPerLevel} per level (each eats 1 grain an hour)`],
                ['Level 1 costs', <Res key="cost" r={levelCost(target, 1)} />],
              ]}
            />
            <Prose>
              <Notes />
            </Prose>
            <InYourGame render={(g) => playerVillages(g).map((v) => `${v.name} ${v.buildings[id]}`).join(' · ')} />
          </>
        ),
      },
      {
        heading: 'Levels',
        body: () => (
          <>
            <LevelTable target={target} max={b.maxLevel} />
            {levelsNote}
          </>
        ),
      },
    ],
  };
}

function fieldPage(kind: ResourceKey): WikiPage {
  const target: ConstructionTarget = { type: 'field', kind };
  const res = RESOURCE_INFO[kind].name;
  return {
    id: `field:${kind}`,
    title: FIELD_NAMES[kind],
    icon: FIELD_ICON[kind],
    category: 'village',
    summary: `Produces ${res.toLowerCase()}. One per village, levels 1–${MAX_FIELD_LEVEL}.`,
    keywords: ['field', 'resource', res, 'production'],
    sections: [
      {
        heading: 'Overview',
        body: () => (
          <>
            <Facts
              items={[
                ['Produces', `${effectAt(target, 0)} at level 0, ${effectAt(target, MAX_FIELD_LEVEL)} at level ${MAX_FIELD_LEVEL}`],
                ['People', `+${FIELD_POP_PER_LEVEL} per level`],
                ['Level 1 costs', <Res key="cost" r={levelCost(target, 1)} />],
              ]}
            />
            <Prose>
              <ul>
                {kind === 'grain' ? (
                  <li>The Farm yields {Math.round((GRAIN_FIELD_BONUS - 1) * 100)}% more than the other fields, because grain feeds both your people and your troops.</li>
                ) : (
                  <li>Every village has one {FIELD_NAMES[kind]}. You raise its level instead of building more.</li>
                )}
                <li>A claimed <L to="topic:oases">oasis</L> can add 25–50% to this field's output, and the <L to="relic:crown">Iron Crown</L> another 10%.</li>
                <li>Click the field in the village picture to upgrade it.</li>
              </ul>
            </Prose>
            <InYourGame render={(g) => playerVillages(g).map((v) => `${v.name} level ${v.fields[kind]}`).join(' · ')} />
          </>
        ),
      },
      {
        heading: 'Levels',
        body: () => (
          <>
            <LevelTable target={target} max={MAX_FIELD_LEVEL} />
            {levelsNote}
          </>
        ),
      },
    ],
  };
}

export const VILLAGE_PAGES: WikiPage[] = [...RESOURCE_KEYS.map(fieldPage), ...BUILDING_IDS.map(buildingPage)];
