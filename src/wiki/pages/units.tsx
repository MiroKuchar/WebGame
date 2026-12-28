import { BUILDINGS } from '../../data/buildings';
import { RESOURCE_KEYS } from '../../data/resources';
import { attackKind, FIGHTER_IDS, TRAINABLE_IDS, trainingPointsPerHour, UNIT_IDS, UNITS, type AttackKind, type UnitDef, type UnitId } from '../../data/units';
import { ownedTroops } from '../../engine/army';
import { catapultDamage, ramDamage } from '../../engine/combat/simulate';
import { ENVOY_HIT_MAX, ENVOY_HIT_MIN, LOYALTY_REGEN, UNREST_HOURS } from '../../engine/conquest';
import { DEFENDING_SCOUT_STRENGTH, SCOUT_TIER_SURVIVORS } from '../../engine/intel';
import { OASIS_TIERS } from '../../engine/oasis';
import { playerVillages } from '../../engine/village';
import { plural } from '../format';
import { Facts, InYourGame, L, Prose, Res, Table, Tip } from '../parts';
import type { WikiPage } from '../types';
import { Icon } from '../../ui/icons/Icon';
import { StatBar } from '../../ui/kit/Kit';

/** The highest attack and defense of any unit, so stat bars compare across the whole army. */
const MAX_STAT = Math.max(...UNIT_IDS.flatMap((id) => [UNITS[id].attack, UNITS[id].defInf, UNITS[id].defCav, UNITS[id].defArch]));

function StatBars({ u }: { u: UnitDef }) {
  return (
    <div className="stat-bars">
      <StatBar icon="attack" label={u.attack > 0 ? `Attack (${KIND_NAME[attackKind(u.class)]})` : 'Attack'} value={u.attack} max={MAX_STAT} tone="atk" />
      <StatBar icon="defInf" label="vs infantry" value={u.defInf} max={MAX_STAT} />
      <StatBar icon="defCav" label="vs cavalry" value={u.defCav} max={MAX_STAT} />
      <StatBar icon="defArch" label="vs archers" value={u.defArch} max={MAX_STAT} />
    </div>
  );
}

const KIND_NAME: Record<AttackKind, string> = { inf: 'infantry', cav: 'cavalry', arch: 'archer' };
const defenseAgainst = (u: UnitDef, k: AttackKind) => (k === 'inf' ? u.defInf : k === 'cav' ? u.defCav : u.defArch);
const costTotal = (u: UnitDef) => RESOURCE_KEYS.reduce((s, k) => s + u.cost[k], 0);
const link = (id: UnitId) => <L to={`unit:${id}`}>{UNITS[id].name}</L>;

/** The trained units that defend best against an attack kind, per resource spent. */
function bestDefenders(k: AttackKind): UnitId[] {
  return FIGHTER_IDS.filter((id) => UNITS[id].class !== 'siege')
    .sort((a, b) => defenseAgainst(UNITS[b], k) / costTotal(UNITS[b]) - defenseAgainst(UNITS[a], k) / costTotal(UNITS[a]))
    .slice(0, 2);
}

function Matchups({ id }: { id: UnitId }) {
  const u = UNITS[id];
  const kinds: AttackKind[] = ['inf', 'cav', 'arch'];
  const strongest = kinds.reduce((a, b) => (defenseAgainst(u, b) > defenseAgainst(u, a) ? b : a));
  const weakest = kinds.reduce((a, b) => (defenseAgainst(u, b) < defenseAgainst(u, a) ? b : a));
  const k = attackKind(u.class);
  const answer = bestDefenders(k);
  return (
    <Prose>
      <ul>
        {u.attack > 0 && (
          <li>
            Attacks as <b>{KIND_NAME[k]}</b>. Defenders that hold {KIND_NAME[k]} best for their price: {answer.map((d, i) => <span key={d}>{i > 0 && ' and '}{link(d)}</span>)}.
          </li>
        )}
        <li>
          Defends best against <b>{KIND_NAME[strongest]}</b> ({defenseAgainst(u, strongest)}) and worst against <b>{KIND_NAME[weakest]}</b> ({defenseAgainst(u, weakest)}).
          {' '}How defense is weighted is explained in <L to="topic:combat">Combat explained</L>.
        </li>
        {u.mounted && (
          <li>
            Mounted: counts towards a <L to="approach:flank">Flank</L> and a <L to="opening:charge">Charge</L>
            {u.class === 'ranged' ? <> and a <L to="opening:volley">Volley</L></> : null}. Riders also cut down retreating enemies.
          </li>
        )}
        {u.class === 'ranged' && !u.mounted && (
          <li>
            Counts towards a <L to="opening:volley">Volley</L> opening. <L to="culture:celts">Celtic</L> archers defend 10% better.
          </li>
        )}
        {(id === 'spear' || id === 'sword') && <li>Counts towards a <L to="opening:shield">Shield Advance</L> opening.</li>}
      </ul>
    </Prose>
  );
}

function RamTable() {
  const rows = [1, 3, 5, 8, 10, 15, 20].map((wall) => {
    const need = (levels: number) => Math.ceil(levels * (2 + 0.5 * wall));
    return [wall, need(1), need(Math.min(wall, 3)), need(wall), ramDamage(10, wall).toFixed(1)];
  });
  return <Table head={['Wall', 'Rams: −1 level', 'Rams: −3 levels', 'Rams: whole wall', '10 Rams knock down']} rows={rows} />;
}

function CatapultTable() {
  const rows = [1, 3, 5, 10, 15, 20].map((level) => [level, Math.ceil(3 + 0.5 * level), catapultDamage(20, level), catapultDamage(50, level)]);
  return <Table head={['Building level', 'Catapults for −1', '20 Catapults', '50 Catapults']} rows={rows} />;
}

const SPECIAL: Partial<Record<UnitId, { heading: string; body: () => React.ReactNode }>> = {
  ram: {
    heading: 'Rams and walls',
    body: () => (
      <>
        <Prose>
          <p>
            Before the lines meet, Rams knock down wall levels: <b>Rams ÷ (2 + wall level ÷ 2)</b>, never more than the wall has. The battle is fought behind what is left.
            A <L to="approach:siege">Siege</L> doubles the Rams' work, and a <L to="trait:rottenPalisade">Rotten Wall</L> falls entirely. After a won assault the wall stays damaged.
          </p>
        </Prose>
        <RamTable />
      </>
    ),
  },
  catapult: {
    heading: 'Catapults and buildings',
    body: () => (
      <>
        <Prose>
          <p>
            After a won assault, surviving Catapults hit one building: the one you pick under “Catapults aim at” in the plan, or a random one. It loses <b>⌊Catapults ÷ (3 + level ÷ 2)⌋</b> levels. The Main Building never drops below 1.
          </p>
        </Prose>
        <CatapultTable />
      </>
    ),
  },
  noble: {
    heading: 'Taking villages',
    body: () => (
      <Prose>
        <ul>
          <li>Each Noble who survives a <b>won assault</b> lowers loyalty by {ENVOY_HIT_MIN}–{ENVOY_HIT_MAX}. <L to="culture:franks">Franks</L> and the <L to="relic:antlers">Oak Throne</L> sway more.</li>
          <li>Loyalty recovers {LOYALTY_REGEN} an hour, but not for {UNREST_HOURS} hours after a Noble's visit.</li>
          <li>At 0 the village is yours. Each village needs a free expansion slot from the <L to="building:lodge">Academy</L>.</li>
        </ul>
        <Tip>Send the Nobles with the army that wins the fight, or just behind it. See <L to="topic:conquest">Conquest</L>.</Tip>
      </Prose>
    ),
  },
  scout: {
    heading: 'Scouting',
    body: () => (
      <Prose>
        <ul>
          <li>Send Scouts on their own. They fight the target's Scouts first (defenders count ×{DEFENDING_SCOUT_STRENGTH}).</li>
          <li>
            Survivors decide what you learn: {SCOUT_TIER_SURVIVORS[1]} → rough troop counts, {SCOUT_TIER_SURVIVORS[2]} → exact troops, stores and buildings, {SCOUT_TIER_SURVIVORS[3]} → also the hidden traits.
          </li>
          <li><L to="culture:celts">Celtic</L> Scouts count double.</li>
        </ul>
        <Tip>More in <L to="topic:scouting">Scouting and intel</L>.</Tip>
      </Prose>
    ),
  },
};

function unitPage(id: UnitId): WikiPage {
  const u = UNITS[id];
  if (id === 'warden' || id === 'knight') {
    return {
      id: `unit:${id}`,
      title: u.name,
      icon: u.icon,
      category: 'army',
      summary: u.description,
      keywords: ['guardian', 'shrine', 'relic', u.plural],
      sections: [
        {
          heading: 'Overview',
          body: () => (
            <>
              <StatBars u={u} />
              <Facts items={[['Speed', `${plural(u.speed, 'tile')} an hour`], ['Found at', <L key="r" to="topic:relics">the relic shrines</L>]]} />
              <Prose>
                <p>
                  Nobody can train them. {id === 'warden' ? 'They hold the shrines, and some ride out with the Relic Knights.' : 'They ride out at every village settled in sight of a shrine.'} See{' '}
                  <L to="topic:relics">Relics and shrines</L>.
                </p>
              </Prose>
            </>
          ),
        },
      ],
    };
  }
  if (u.wild) {
    const where = Object.entries(OASIS_TIERS)
      .filter(([, t]) => (t[id] ?? 0) > 0)
      .map(([tier]) => tier);
    return {
      id: `unit:${id}`,
      title: u.name,
      icon: u.icon,
      category: 'army',
      summary: `Wild beast. ${u.description}`,
      keywords: ['beast', 'oasis', 'animal'],
      sections: [
        {
          heading: 'Overview',
          body: () => (
            <>
              <StatBars u={u} />
              <Facts
                items={[
                  ['Bounty', `${u.bounty} resources of hides and meat when slain`],
                  ['Found at', `${where.length ? `oases of strength ${where.join(', ')}` : 'oases'}`],
                ]}
              />
              <Prose>
                <p>
                  Beasts guard the <L to="topic:oases">oases</L>. They never attack and cannot be trained. Slain beasts leave spoils your survivors carry home, and a{' '}
                  <L to="talent:beastmaster">Beastmaster</L> Hero hunts them far better.
                </p>
              </Prose>
            </>
          ),
        },
      ],
    };
  }
  const b = BUILDINGS[u.building];
  const special = SPECIAL[id];
  return {
    id: `unit:${id}`,
    title: u.name,
    icon: u.icon,
    category: 'army',
    summary: u.description,
    keywords: [u.plural, u.class, u.building, KIND_NAME[attackKind(u.class)], ...(u.mounted ? ['mounted', 'horse'] : [])],
    sections: [
      {
        heading: 'Overview',
        body: () => (
          <>
            <StatBars u={u} />
            <Facts
              items={[
                ['Speed', `${plural(u.speed, 'tile')} an hour${u.mounted ? ' (mounted)' : ''}`],
                ['Carries', u.carry > 0 ? `${u.carry} resources` : 'nothing'],
                ['Eats', `${plural(u.upkeep, 'grain')} an hour`],
                ['Cost', <Res key="cost" r={u.cost} />],
                [
                  'Trained at',
                  <>
                    <L to={`building:${u.building}`}>{b.name}</L> level {u.buildingLevel}, {u.trainPoints} training points (a level-1 {b.name} makes {trainingPointsPerHour(1)} an hour)
                  </>,
                ],
              ]}
            />
            <InYourGame
              render={(g) => {
                const n = playerVillages(g).reduce((s, v) => s + ownedTroops(g, v)[id], 0);
                return `you own ${n} ${n === 1 ? u.name : u.plural}.`;
              }}
            />
          </>
        ),
      },
      { heading: 'In battle', body: () => <Matchups id={id} /> },
      ...(special ? [special] : []),
    ],
  };
}

function UnitsTable() {
  const rows = UNIT_IDS.map((id) => {
    const u = UNITS[id];
    return [
      <L key="name" to={`unit:${id}`}><Icon name={u.icon} /> {u.name}</L>,
      u.attack,
      u.attack > 0 ? KIND_NAME[attackKind(u.class)] : '—',
      u.defInf,
      u.defCav,
      u.defArch,
      u.speed,
      u.carry,
      u.upkeep,
      u.wild ? '—' : costTotal(u),
    ];
  });
  return <Table head={['Unit', 'Attack', 'Kind', 'Def inf', 'Def cav', 'Def arch', 'Speed', 'Carry', 'Grain', 'Cost']} rows={rows} />;
}

export const UNITS_TOPIC: WikiPage = {
  id: 'topic:units',
  title: 'Units at a glance',
  icon: 'attack',
  category: 'army',
  summary: 'Every unit side by side.',
  keywords: ['troops', 'army', 'stats', 'roster', 'compare'],
  sections: [
    { heading: 'All units', body: () => <UnitsTable /> },
    {
      heading: 'Roles',
      body: () => (
        <Prose>
          <ul>
            <li><b>Defenders:</b> {link('spear')} against cavalry, {link('sword')} against infantry and archers, {link('archer')} against infantry and riders.</li>
            <li><b>Attackers:</b> {link('axe')} (infantry), {link('lightCav')} (fast raider), {link('mountedArcher')} (archer attack), {link('heavyCav')} (strong everywhere, costly).</li>
            <li><b>Siege:</b> {link('ram')} lowers the wall, {link('catapult')} wrecks buildings.</li>
            <li><b>Specialists:</b> {link('scout')} reveals targets, {link('noble')} takes villages.</li>
          </ul>
          <Tip>Mix attack kinds against a mixed defense: each defender is judged against the share of each kind in your attack.</Tip>
        </Prose>
      ),
    },
  ],
};

export const UNIT_PAGES: WikiPage[] = [...TRAINABLE_IDS, ...UNIT_IDS.filter((id) => UNITS[id].wild)].map(unitPage);
