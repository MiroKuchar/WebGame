import { BUILDING_IDS, BUILDINGS } from '../../data/buildings';
import { APPROACH_IDS, APPROACHES, OPENING_IDS, OPENINGS, RETREAT_OPTIONS, type BattlePlan } from '../../data/tactics';
import { TRAITS, type TraitId } from '../../data/traits';
import type { UnitCounts } from '../../data/units';
import { approachBlocker, openingBlocker, planEffects } from '../../engine/combat/modifiers';
import type { Prediction } from '../../engine/combat/predict';
import { describeQuality, type DefenderEstimate } from '../../engine/intel';
import type { BattleMission, BattleResult } from '../../engine/types';
import { Help } from './Help';
import { Icon } from '../icons/Icon';

/** Traits (known to the player) that a plan variant triggers, minus those the baseline already triggers. */
function tagsFor(variant: BattlePlan, baseline: BattlePlan, known: TraitId[]) {
  const base = new Set(planEffects(baseline, known).triggered.map((t) => t.trait));
  return planEffects(variant, known).triggered.filter((t) => !base.has(t.trait));
}

function TraitTags({ tags }: { tags: { trait: TraitId; result: 'exploited' | 'punished' }[] }) {
  return (
    <>
      {tags.map((t) => (
        <span key={t.trait} className={`tag ${t.result}`} title={TRAITS[t.trait].effect}>
          {t.result === 'exploited' ? '✓' : '✗'} {TRAITS[t.trait].name}
        </span>
      ))}
    </>
  );
}

export function BattlePlanner(props: {
  troops: UnitCounts;
  mission: BattleMission;
  plan: BattlePlan;
  setPlan: (p: BattlePlan) => void;
  estimate: DefenderEstimate;
}) {
  const { troops, mission, plan, setPlan, estimate } = props;
  const known = estimate.knownTraits;
  const baseline: BattlePlan = { approach: 'frontal', opening: 'advance', retreatAt: plan.retreatAt };

  return (
    <div className="planner">
      <h3>
        Approach <Help to="topic:plan" label="About battle plans" />
      </h3>
      <div className="options two">
        {APPROACH_IDS.map((id) => {
          const blocker = approachBlocker(id, troops);
          const tags = tagsFor({ ...baseline, approach: id }, baseline, known);
          return (
            <button
              key={id}
              className={plan.approach === id ? 'option selected' : 'option'}
              disabled={!!blocker}
              title={blocker ?? APPROACHES[id].description}
              onClick={() => setPlan({ ...plan, approach: id })}
            >
              <span className="option-name">
                <Icon name={APPROACHES[id].icon} /> {APPROACHES[id].name}
                <Help to={`approach:${id}`} />
              </span>
              <span className="option-desc">{blocker ?? APPROACHES[id].description}</span>
              <TraitTags tags={tags} />
            </button>
          );
        })}
      </div>

      <h3>
        Opening <Help to="topic:plan" label="About battle plans" />
      </h3>
      <div className="options two">
        {OPENING_IDS.map((id) => {
          const blocker = openingBlocker(id, troops);
          const tags = tagsFor({ ...plan, opening: id }, { ...plan, opening: 'advance' }, known);
          return (
            <button
              key={id}
              className={plan.opening === id ? 'option selected' : 'option'}
              disabled={!!blocker}
              title={blocker ?? OPENINGS[id].description}
              onClick={() => setPlan({ ...plan, opening: id })}
            >
              <span className="option-name">
                <Icon name={OPENINGS[id].icon} /> {OPENINGS[id].name}
                <Help to={`opening:${id}`} />
              </span>
              <span className="option-desc">{blocker ?? OPENINGS[id].description}</span>
              <TraitTags tags={tags} />
            </button>
          );
        })}
      </div>

      <div className="planner-row">
        <div>
          <h3>
            Retreat when lost <Help to="topic:plan" label="About retreating" />
          </h3>
          <div className="segmented">
            {RETREAT_OPTIONS.map((r) => (
              <button key={r} className={plan.retreatAt === r ? 'active' : ''} onClick={() => setPlan({ ...plan, retreatAt: r })}>
                {r === 1 ? 'Never' : `${r * 100}%`}
              </button>
            ))}
          </div>
        </div>
        {troops.catapult > 0 && mission === 'assault' && (
          <div>
            <h3>
              Catapults aim at <Help to="unit:catapult" />
            </h3>
            <select
              value={plan.catapultTarget ?? 'random'}
              onChange={(e) => setPlan({ ...plan, catapultTarget: e.target.value as BattlePlan['catapultTarget'] })}
            >
              <option value="random">Anything (random)</option>
              {BUILDING_IDS.filter((b) => b !== 'wall').map((b) => (
                <option key={b} value={b}>
                  {BUILDINGS[b].name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      {mission === 'raid' && plan.retreatAt === 1 && <p className="muted small">Raiders never retreat: they fight until a side breaks.</p>}
      {troops.catapult > 0 && mission === 'raid' && <p className="muted small">Catapults only fire after a won assault.</p>}
    </div>
  );
}

const RESULT_LABEL: Record<BattleResult, string> = {
  undefended: 'Undefended',
  defendersRouted: 'Defenders flee',
  defendersWiped: 'Defenders wiped out',
  attackerRetreated: 'You retreat',
  attackerRouted: 'You are routed',
  stalemate: 'Stalemate',
};

/** A half-circle gauge for the chance to win, with a word for it so colour is never the only cue. */
function WinDial({ value }: { value: number }) {
  const pct = Math.round(value * 100);
  const cls = pct >= 70 ? 'good' : pct >= 40 ? 'mid' : 'bad';
  const word = pct >= 90 ? 'Near certain' : pct >= 70 ? 'Likely victory' : pct >= 40 ? 'Could go either way' : pct >= 10 ? 'Likely defeat' : 'Hopeless';
  const r = 44;
  const len = Math.PI * r;
  const angle = Math.PI * (1 - value);
  return (
    <div className={`win-dial ${cls}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`Chance to win: ${pct}%, ${word.toLowerCase()}`}>
      <svg viewBox="0 0 108 62" aria-hidden>
        <path d={`M8,56 A${r},${r} 0 0 1 100,56`} className="dial-track" />
        <path d={`M8,56 A${r},${r} 0 0 1 100,56`} className="dial-fill" strokeDasharray={len} strokeDashoffset={len * (1 - value)} />
        <line x1={54} y1={56} x2={54 + Math.cos(angle) * (r - 10)} y2={56 - Math.sin(angle) * (r - 10)} className="dial-needle" />
        <circle cx={54} cy={56} r={4} className="dial-hub" />
      </svg>
      <div className="dial-text">
        <strong>{pct}%</strong>
        <p className="dial-word">
          <Icon name={cls === 'good' ? 'check' : cls === 'mid' ? 'info' : 'warning'} /> {word}
        </p>
      </div>
    </div>
  );
}

function PredTile({ icon, label, main, range }: { icon: string; label: string; main: string; range?: string }) {
  return (
    <div className="pred-tile">
      <span className="pred-label">
        <Icon name={icon} /> {label}
      </span>
      <strong>{main}</strong>
      {range && <span className="pred-range">{range}</span>}
    </div>
  );
}

export function PredictionPanel({
  prediction: p,
  estimate,
  totalTroops,
  nobles = 0,
  loyalty = 100,
}: {
  prediction: Prediction | null;
  estimate: DefenderEstimate;
  totalTroops: number;
  nobles?: number;
  loyalty?: number;
}) {
  if (!p) return <p className="muted">Choose troops to see the forecast.</p>;
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const results = Object.entries(p.results)
    .filter(([, v]) => (v ?? 0) >= 0.01)
    .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0));

  return (
    <div className="prediction">
      <WinDial value={p.winChance} />
      <div className="pred-tiles">
        <PredTile
          icon="spears"
          label="Your losses"
          main={`${p.attackerLossUnits.p50} of ${totalTroops}`}
          range={`likely ${p.attackerLossUnits.p10}–${p.attackerLossUnits.p90} · ${pct(p.attackerLoss.p50)}`}
        />
        <PredTile icon="target" label="Their losses" main={pct(p.defenderLoss.p50)} range={`likely ${pct(p.defenderLoss.p10)}–${pct(p.defenderLoss.p90)}`} />
        <PredTile icon="crate" label="Loot" main={String(p.loot.p50)} range={`likely ${p.loot.p10}–${p.loot.p90}`} />
        {nobles > 0 && (
          <PredTile icon="loyalty" label="Capture" main={pct(p.captureChance)} range={`loyalty ~${loyalty} on arrival; ${nobles} Noble${nobles > 1 ? 's' : ''}, 20–35 each`} />
        )}
      </div>
      {p.winChance >= 0.5 && p.attackerLossUnits.p90 > 0 && (
        <p className="muted small">
          Even a win costs troops: every defender who fights takes some of yours with them
          {p.attackerLossUnits.p10 > 0 ? ` (at least ~${p.attackerLossUnits.p10} here)` : ''}. Only an empty village is free.
        </p>
      )}
      {p.morale < 1 && <p className="bad small">Your troops fight at {pct(p.morale)}: the target is much smaller than your realm.</p>}
      <ul className="outcomes" aria-label="How the simulated battles ended">
        {results.map(([k, v]) => (
          <li key={k}>
            <span>{RESULT_LABEL[k as BattleResult]}</span>
            <span className="outcome-bar">
              <i style={{ width: pct(v ?? 0) }} />
            </span>
            <b>{pct(v ?? 0)}</b>
          </li>
        ))}
      </ul>
      {p.effects.notes.length > 0 && (
        <ul className="effect-notes">
          {p.effects.notes.map((n) => (
            <li key={n} className={n.startsWith('✓') ? 'good' : n.startsWith('✗') ? 'bad' : ''}>
              {n}
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">
        {describeQuality(estimate)} {p.samples} simulated battles.
        {estimate.traitsHidden && ' Unknown traits are not in this forecast.'}
      </p>
    </div>
  );
}
