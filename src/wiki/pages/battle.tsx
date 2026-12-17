import { APPROACH_IDS, APPROACHES, DOCTRINE_IDS, DOCTRINES, OPENING_IDS, OPENINGS, RETREAT_OPTIONS, type ApproachId, type DoctrineId, type OpeningId } from '../../data/tactics';
import { TRAIT_IDS, TRAITS, type TraitId } from '../../data/traits';
import { pct } from '../format';
import { Facts, InYourGame, L, Prose, Tip } from '../parts';
import type { WikiPage, WikiPageId } from '../types';
import { Icon } from '../../ui/icons/Icon';

/** Which plan choices each trait works with (a weakness) or against (a strength). */
const TRAIT_PLAN: Record<TraitId, WikiPageId[]> = {
  rottenPalisade: ['approach:siege'],
  weakFlankGate: ['approach:flank'],
  revellingGarrison: ['approach:night'],
  lowStores: ['approach:siege'],
  exposedArchers: ['opening:charge'],
  rashCommander: ['opening:feint'],
  moat: ['approach:frontal', 'approach:night'],
  veterans: ['opening:feint'],
  watchful: ['approach:flank', 'approach:night'],
  bristlingSpears: ['opening:charge'],
};

const planName = (id: WikiPageId): string => {
  const [kind, key] = id.split(':');
  if (kind === 'approach') return APPROACHES[key as ApproachId].name;
  if (kind === 'opening') return OPENINGS[key as OpeningId].name;
  return id;
};

/** Traits that change what a plan choice does. */
function TraitsFor({ id }: { id: WikiPageId }) {
  const traits = TRAIT_IDS.filter((t) => TRAIT_PLAN[t].includes(id));
  if (!traits.length) return <p className="muted">No hidden trait changes this choice.</p>;
  return (
    <ul>
      {traits.map((t) => (
        <li key={t}>
          <span className={TRAITS[t].kind === 'weakness' ? 'good' : 'bad'}>{TRAITS[t].kind === 'weakness' ? '✓ Exploits' : '✗ Runs into'}</span>{' '}
          <L to={`trait:${t}`}><Icon name={TRAITS[t].icon} /> {TRAITS[t].name}</L>: {TRAITS[t].effect}
        </li>
      ))}
    </ul>
  );
}

const APPROACH_USE: Record<ApproachId, string> = {
  frontal: 'The safe default when you know of no weakness, or when the target has a Watchful garrison.',
  flank: 'Against a high wall when you bring riders. Strong against a Weak Flank Gate, poor against Watchful sentries.',
  night: 'For small raids on a revelling garrison. Avoid a Moat or Watchful sentries.',
  siege: 'Against a high wall, a Rotten Wall or Low Stores. Costs time: the army arrives 1 hour later (at 1× marching).',
};

const OPENING_USE: Record<OpeningId, string> = {
  advance: 'No requirement and no risk.',
  volley: 'When archers make up a big part of the army.',
  charge: 'With plenty of cavalry, especially against Exposed Archers. Never into Bristling Spears.',
  feint: 'Against a Rash Commander: the wall stops counting. Veterans see through it.',
  shield: 'To keep losses down when you expect to win anyway.',
};

function approachPage(id: ApproachId): WikiPage {
  const a = APPROACHES[id];
  return {
    id: `approach:${id}`,
    title: a.name,
    icon: a.icon,
    category: 'battle',
    summary: `Approach: ${a.description}`,
    keywords: ['approach', 'plan', 'tactic'],
    sections: [
      {
        heading: 'Overview',
        body: () => (
          <>
            <Facts items={[['Effect', a.description], ['Needs', a.needs ?? 'nothing'], ['When', APPROACH_USE[id]]]} />
            <Prose>
              <h3>Hidden traits</h3>
              <TraitsFor id={`approach:${id}`} />
              <p className="muted small">The approach is one of three choices in the <L to="topic:plan">battle plan</L>.</p>
            </Prose>
          </>
        ),
      },
    ],
  };
}

function openingPage(id: OpeningId): WikiPage {
  const o = OPENINGS[id];
  return {
    id: `opening:${id}`,
    title: o.name,
    icon: o.icon,
    category: 'battle',
    summary: `Opening: ${o.description}`,
    keywords: ['opening', 'plan', 'tactic', 'first round'],
    sections: [
      {
        heading: 'Overview',
        body: () => (
          <>
            <Facts items={[['Effect', o.description], ['Needs', o.needs ?? 'nothing'], ['When', OPENING_USE[id]]]} />
            <Prose>
              <p>The opening is the battle's first round; the effect applies only there, unless a trait says otherwise.</p>
              <h3>Hidden traits</h3>
              <TraitsFor id={`opening:${id}`} />
            </Prose>
          </>
        ),
      },
    ],
  };
}

function doctrinePage(id: DoctrineId): WikiPage {
  const d = DOCTRINES[id];
  return {
    id: `doctrine:${id}`,
    title: d.name,
    icon: d.icon,
    category: 'battle',
    summary: `Defensive doctrine: ${d.description}`,
    keywords: ['doctrine', 'defense', 'defend', 'village'],
    sections: [
      {
        heading: 'Overview',
        body: () => (
          <>
            <Facts items={[['Effect', d.description], ['Set in', 'Village → Troops tab, for each village']]} />
            <Prose>
              <p>
                A doctrine is how a village meets attackers. It applies to every attack until you change it. Spotting an attack early with the{' '}
                <L to="building:watchtower">Watchtower</L> gives you time to pick the right one.
              </p>
              <ul>
                {DOCTRINE_IDS.filter((o) => o !== id).map((o) => (
                  <li key={o}>
                    <L to={`doctrine:${o}`}><Icon name={DOCTRINES[o].icon} /> {DOCTRINES[o].name}</L>: {DOCTRINES[o].description}
                  </li>
                ))}
              </ul>
            </Prose>
            <InYourGame render={(g) => g.villageOrder.map((vid) => g.villages[vid]).filter((v) => v.owner === 'player' && v.doctrine === id).map((v) => v.name).join(', ') || null} />
          </>
        ),
      },
    ],
  };
}

function traitPage(id: TraitId): WikiPage {
  const t = TRAITS[id];
  const weak = t.kind === 'weakness';
  return {
    id: `trait:${id}`,
    title: t.name,
    icon: t.icon,
    category: 'traits',
    summary: `${weak ? 'Weakness' : 'Strength'}: ${t.description}`,
    keywords: ['trait', t.kind, 'hidden', 'scout', 'intel'],
    sections: [
      {
        heading: 'Overview',
        body: () => (
          <>
            <Facts
              items={[
                ['Kind', <span key="kind" className={weak ? 'good' : 'bad'}>{weak ? 'Weakness: use it' : 'Strength: avoid it'}</span>],
                ['What it is', t.description],
                ['In battle', t.effect],
                [
                  weak ? 'Exploit with' : 'Hurts',
                  TRAIT_PLAN[id].map((p, i) => (
                    <span key={p}>
                      {i > 0 && ', '}
                      <L to={p}>{planName(p)}</L>
                    </span>
                  )),
                ],
              ]}
            />
            <Prose>
              <p>
                Traits are hidden until your <L to="unit:scout">Scouts</L> bring back a full report (see <L to="topic:scouting">Scouting</L>), or until a battle reveals them.
                The <L to="topic:forecast">forecast</L> counts only traits you know.
              </p>
            </Prose>
          </>
        ),
      },
    ],
  };
}

export const PLAN_TOPIC: WikiPage = {
  id: 'topic:plan',
  title: 'Battle plan',
  icon: 'assault',
  category: 'battle',
  summary: 'Approach, opening and retreat point: what you choose before an attack.',
  keywords: ['plan', 'tactics', 'retreat', 'war room', 'advisor'],
  sections: [
    {
      heading: 'The three choices',
      body: () => (
        <Prose>
          <ul>
            <li>
              <b>Approach</b>, how the army reaches the village:{' '}
              {APPROACH_IDS.map((a, i) => <span key={a}>{i > 0 && ', '}<L to={`approach:${a}`}>{APPROACHES[a].name}</L></span>)}.
            </li>
            <li>
              <b>Opening</b>, the first round of the fight:{' '}
              {OPENING_IDS.map((o, i) => <span key={o}>{i > 0 && ', '}<L to={`opening:${o}`}>{OPENINGS[o].name}</L></span>)}.
            </li>
            <li>
              <b>Retreat when lost</b>: {RETREAT_OPTIONS.map((r) => (r === 1 ? 'Never' : pct(r))).join(', ')}. The army pulls back once it has lost that share. Defending riders cut down part of a retreating army.
            </li>
            <li>With Catapults, also pick what they <L to="unit:catapult">aim at</L>.</li>
          </ul>
          <Tip>Choices that need certain troops are greyed out until you add them. “Ask Advisor” picks the best plan from what you know.</Tip>
        </Prose>
      ),
    },
    {
      heading: 'Raid or assault',
      body: () => (
        <Prose>
          <ul>
            <li><b>Raid</b>: grab loot and leave. Lighter rounds, defenders flee early, both sides lose less. A raid never takes a village.</li>
            <li><b>Assault</b>: fight until one side breaks. Defenders who lose are wiped out. Only a won assault lets <L to="unit:ram">Rams</L>, <L to="unit:catapult">Catapults</L> and <L to="unit:noble">Nobles</L> do their work.</li>
            <li><b>Scout</b>: send only Scouts to learn about the target. See <L to="topic:scouting">Scouting</L>.</li>
          </ul>
          <p>
            Defenders choose too: each village has a <L to="doctrine:hold">doctrine</L>. Weaknesses and strengths of the target are its <L to="trait:moat">traits</L>.
          </p>
        </Prose>
      ),
    },
  ],
};

export const BATTLE_PAGES: WikiPage[] = [
  ...APPROACH_IDS.map(approachPage),
  ...OPENING_IDS.map(openingPage),
  ...DOCTRINE_IDS.map(doctrinePage),
];

export const TRAIT_PAGES: WikiPage[] = TRAIT_IDS.map(traitPage);
