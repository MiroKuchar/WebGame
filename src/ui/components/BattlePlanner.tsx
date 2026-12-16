import { BUILDING_IDS, BUILDINGS } from '../../data/buildings';
import { APPROACH_IDS, APPROACHES, OPENING_IDS, OPENINGS, RETREAT_OPTIONS, type BattlePlan } from '../../data/tactics';
import { TRAITS, type TraitId } from '../../data/traits';
import type { UnitCounts } from '../../data/units';
import { approachBlocker, openingBlocker, planEffects } from '../../engine/combat/modifiers';
import type { Prediction } from '../../engine/combat/predict';
import { describeQuality, type DefenderEstimate } from '../../engine/intel';
import type { BattleMission, BattleResult } from '../../engine/types';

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
      <h3>Approach</h3>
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
                {APPROACHES[id].icon} {APPROACHES[id].name}
              </span>
              <span className="option-desc">{blocker ?? APPROACHES[id].description}</span>
              <TraitTags tags={tags} />
            </button>
          );
        })}
      </div>

      <h3>Opening</h3>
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
                {OPENINGS[id].icon} {OPENINGS[id].name}
              </span>
              <span className="option-desc">{blocker ?? OPENINGS[id].description}</span>
              <TraitTags tags={tags} />
            </button>
          );
        })}
      </div>

      <div className="planner-row">
        <div>
          <h3>Retreat when lost</h3>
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
            <h3>Catapults aim at</h3>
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
  const win = Math.round(p.winChance * 100);
  const cls = win >= 70 ? 'good' : win >= 40 ? 'mid' : 'bad';
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const results = Object.entries(p.results)
    .filter(([, v]) => (v ?? 0) >= 0.01)
    .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0));

  return (
    <div className="prediction">
      <div className="win-row">
        <span className="win-label">Win chance</span>
        <div className="win-bar">
          <div className={`win-fill ${cls}`} style={{ width: `${win}%` }} />
        </div>
        <span className={`win-value ${cls}`}>{win}%</span>
      </div>
      <div className="pred-grid">
        <span className="muted">Your losses</span>
        <span>
          ~{p.attackerLossUnits.p50} of {totalTroops} ({pct(p.attackerLoss.p50)})
          <span className="muted"> · likely {p.attackerLossUnits.p10}–{p.attackerLossUnits.p90}</span>
        </span>
        <span className="muted">Their losses</span>
        <span>
          ~{pct(p.defenderLoss.p50)}
          <span className="muted"> · {pct(p.defenderLoss.p10)}–{pct(p.defenderLoss.p90)}</span>
        </span>
        <span className="muted">Loot</span>
        <span>
          ~{p.loot.p50}
          <span className="muted"> · {p.loot.p10}–{p.loot.p90}</span>
        </span>
        {nobles > 0 && (
          <>
            <span className="muted">Capture</span>
            <span>
              <strong>{pct(p.captureChance)}</strong>
              <span className="muted">
                {' '}
                · loyalty ~{loyalty} on arrival, {nobles} Noble{nobles > 1 ? 's' : ''} lower it 20–35 each
              </span>
            </span>
          </>
        )}
        {p.morale < 1 && (
          <>
            <span className="muted">Morale</span>
            <span className="bad">Your troops fight at {pct(p.morale)}: the target is much smaller than your realm.</span>
          </>
        )}
        <span className="muted">Outcomes</span>
        <span className="small">{results.map(([k, v]) => `${RESULT_LABEL[k as BattleResult]} ${pct(v ?? 0)}`).join(' · ')}</span>
      </div>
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
        {estimate.traitsHidden && ' ⚠ Unknown traits are not in this forecast.'}
      </p>
    </div>
  );
}
