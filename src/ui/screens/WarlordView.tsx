import { MIN_HEALTH_TO_LEAD, STAT_IDS, STATS, TALENT_IDS, TALENT_LEVELS, TALENTS, xpToNext } from '../../data/warlord';
import { CULTURES } from '../../data/cultures';
import { canLead, healPerTurn, talentsPending, totalStats } from '../../engine/warlord';
import { useGame, useGameState } from '../../store/gameStore';
import { Help } from '../components/Help';
import { Icon } from '../icons/Icon';

export function WarlordView() {
  const game = useGameState();
  const dispatch = useGame((s) => s.dispatch);
  const w = game.warlord;
  const stats = totalStats(w);
  const pending = talentsPending(w);
  const home = game.villages[w.homeId];
  const march = w.away ? game.movements.find((m) => m.warlord) : undefined;
  const lead = canLead(game, w.homeId);
  const nextTalent = TALENT_LEVELS.find((l) => l > w.level);

  return (
    <main className="hero-view">
      <section className="panel hero-card">
        <div className="hero-portrait" aria-hidden="true">
          <Icon name="hero" size="2.4rem" />
          <span className="hero-level">{w.level}</span>
        </div>
        <h2>
          {w.name} <span className="muted">Hero of the {CULTURES[game.culture].name}</span>
          <Help to="topic:hero" label="About the Hero" />
        </h2>
        <div className="bar-row" title={`${w.xp} / ${xpToNext(w.level)} experience`}>
          <span>XP</span>
          <div className="meter">
            <div className="meter-fill xp" style={{ width: `${(100 * w.xp) / xpToNext(w.level)}%` }} />
          </div>
          <span className="muted small">
            {w.xp} / {xpToNext(w.level)}
          </span>
        </div>
        <div className="bar-row" title={`Heals ${healPerTurn(w)} a day at home`}>
          <span>Health</span>
          <div className="meter">
            <div className={w.health < MIN_HEALTH_TO_LEAD ? 'meter-fill hurt' : 'meter-fill health'} style={{ width: `${w.health}%` }} />
          </div>
          <span className="muted small">{w.health} / 100</span>
        </div>
        <p>
          {march
            ? `Marching with an army (${march.kind === 'return' ? 'coming home to ' : 'to '}${game.villages[march.toId]?.name}, day ${march.arriveTurn}).`
            : `At ${home?.name}.`}{' '}
          {!w.away && (lead.ok ? <span className="good">Ready to lead an army.</span> : <span className="reason">{lead.reason}.</span>)}
        </p>
        <p className="muted small">
          Tick “Hero leads” when you send troops from {home?.name}. The Hero gains experience from every enemy slain, in attack or defense, and is
          wounded when the army bleeds. If the army falls, the Hero escapes alone.
        </p>

        <h3>Stats {w.points > 0 && <span className="badge-inline">{w.points} to spend</span>}</h3>
        {STAT_IDS.map((s) => (
          <div key={s} className="stat-row">
            <span className="stat-name">
              <Icon name={STATS[s].icon} /> {STATS[s].name}
            </span>
            <strong>{stats[s]}</strong>
            <span className="muted small stat-desc">{STATS[s].description}</span>
            <button className="primary small-btn" disabled={w.points <= 0} onClick={() => dispatch({ type: 'spendPoint', stat: s })} aria-label={`Add a point to ${STATS[s].name}`}>
              +1
            </button>
          </div>
        ))}
      </section>

      <section className="panel talents">
        <h2>
          Talents <Help to="topic:hero" label="About talents" />
        </h2>
        <p className="muted small">
          {pending > 0
            ? `Choose ${pending === 1 ? 'a talent' : `${pending} talents`}.`
            : nextTalent
              ? `Next talent at level ${nextTalent}.`
              : 'Every talent level reached.'}{' '}
          Talents come at levels {TALENT_LEVELS.join(', ')} and always work while the Hero leads.
        </p>
        <div className="talent-grid">
          {TALENT_IDS.map((t) => {
            const def = TALENTS[t];
            const learned = w.talents.includes(t);
            return (
              <button
                key={t}
                className={learned ? 'option selected' : 'option'}
                disabled={learned || pending <= 0}
                onClick={() => dispatch({ type: 'learnTalent', talent: t })}
              >
                <span className="talent-icon"><Icon name={def.icon} /></span>
                <strong>
                  {def.name}
                  <Help to={`talent:${t}`} />
                </strong>
                <span className="muted small">{def.description}</span>
                {learned && <span className="good small">Learned</span>}
              </button>
            );
          })}
        </div>
      </section>
    </main>
  );
}
