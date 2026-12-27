import { BUILDINGS } from '../../data/buildings';
import { whenText } from '../../engine/calendar';
import { RESOURCE_INFO, RESOURCE_KEYS } from '../../data/resources';
import { APPROACHES, DOCTRINES, OPENINGS } from '../../data/tactics';
import { TRAITS } from '../../data/traits';
import { UNIT_IDS, UNITS } from '../../data/units';
import { subUnits, totalUnits } from '../../engine/army';
import { waveLabel } from '../../engine/aiIntel';
import { reportClass, type BattleReport, type BattleResult, type GameState, type Owner, type Report, type ScoutReport } from '../../engine/types';
import { useGame, useGameState } from '../../store/gameStore';
import { useState } from 'react';
import { ClanLink, VillageLink } from '../dossier/Links';
import { showOnMap } from '../dossier/store';
import { Pager } from '../components/Pager';
import { UnitTable } from '../components/Units';
import { useFit, usePaged } from '../hooks/useFit';
import { Help } from '../components/Help';
import { Icon } from '../icons/Icon';

const RESULT_TEXT: Record<BattleResult, string> = {
  undefended: 'No one stood in the way.',
  defendersRouted: 'The defenders broke and fled.',
  defendersWiped: 'The defenders were wiped out.',
  attackerRetreated: 'The attackers pulled back as ordered.',
  attackerRouted: 'The attackers broke and ran.',
  stalemate: 'Neither side gave way; the raiders withdrew.',
};

/** Scouts of another clan at one of the player's villages: the report tells the watchman's side. */
const spiedOn = (game: GameState, r: ScoutReport): boolean => !game.observer && r.seen === null && r.foreign === true;

/** Title and win/loss: from the player's side when they fought, else from the attacker's (observer). */
function headline(game: GameState, r: Report): { title: string; good: boolean } {
  if (r.kind === 'scout') {
    if (spiedOn(game, r)) return { title: `Foreign Scouts at ${game.villages[r.targetVillageId]?.name}`, good: r.lost === r.sent };
    return { title: `Scouting ${game.villages[r.targetVillageId]?.name}`, good: r.seen !== null };
  }
  const defender = game.villages[r.defenderVillageId]?.name ?? 'a ruined village';
  if (r.defenderOwner === 'player') {
    return { title: `Defense of ${defender}`, good: !r.attackerWon };
  }
  return { title: `${r.captured ? 'Capture of' : r.mission === 'raid' ? 'Raid on' : 'Assault on'} ${defender}`, good: r.attackerWon };
}

const involvesPlayer = (r: Report) => r.kind === 'scout' || r.attackerOwner === 'player' || r.defenderOwner === 'player';

/** One line under a report's title: what it came to. */
function summary(game: GameState, r: Report): string {
  if (r.kind === 'scout' && spiedOn(game, r)) return `from ${game.villages[r.attackerVillageId]?.name ?? 'a ruined village'} · ${r.lost} of ${r.sent} caught`;
  if (r.kind === 'scout') return r.seen ? `${r.sent - r.lost} of ${r.sent} Scouts back · ${r.seen.tier === 1 ? 'rough count' : 'exact count'}` : `All ${r.sent} Scouts caught`;
  if (!involvesPlayer(r)) {
    const loot = RESOURCE_KEYS.reduce((s, k) => s + r.loot[k], 0);
    const n = (u: BattleReport['attackerTroops']) => totalUnits(u).toLocaleString('en');
    const parts = [`${n(r.attackerTroops)} against ${n(r.defenderTroops)}`, `lost ${n(r.attackerLosses)} / ${n(r.defenderLosses)}`];
    if (loot > 0) parts.push(`loot ${loot.toLocaleString('en')}`);
    return parts.join(' · ');
  }
  const mine = r.defenderOwner === 'player' ? r.defenderLosses : r.attackerLosses;
  const theirs = r.defenderOwner === 'player' ? r.attackerLosses : r.defenderLosses;
  const loot = RESOURCE_KEYS.reduce((s, k) => s + r.loot[k], 0);
  const parts = [`lost ${totalUnits(mine)}`, `slew ${totalUnits(theirs)}`];
  if (r.captured) parts.push('captured');
  else if (loot > 0) parts.push(`${r.defenderOwner === 'player' ? 'plundered' : 'loot'} ${loot.toLocaleString('en')}`);
  return parts.join(' · ');
}

type ReportKind = 'all' | 'battles' | 'farming' | 'captures' | 'scouting';
const KIND_LABEL: Record<ReportKind, string> = { all: 'All', battles: 'Battles', farming: 'Farming', captures: 'Captures', scouting: 'Scouting' };

const KIND_HELP: Record<ReportKind, string> = {
  all: 'Everything',
  battles: 'Attacks between clans, assaults and defenses',
  farming: 'Everyday raids by and on barbarian villages',
  captures: 'Villages that changed hands',
  scouting: 'Scouting runs',
};

function matches(game: GameState, r: Report, kind: ReportKind, clan: string, text: string): boolean {
  if (kind === 'battles' && reportClass(r) !== 'war') return false;
  if (kind === 'farming' && reportClass(r) !== 'farming') return false;
  if (kind === 'captures' && !(r.kind === 'battle' && r.captured)) return false;
  if (kind === 'scouting' && reportClass(r) !== 'scouting') return false;
  if (clan) {
    const owners = r.kind === 'battle' ? [r.attackerOwner, r.defenderOwner] : [game.villages[r.attackerVillageId]?.owner, game.villages[r.targetVillageId]?.owner];
    if (!owners.includes(clan as Owner)) return false;
  }
  if (text) {
    const ids = r.kind === 'battle' ? [r.attackerVillageId, r.defenderVillageId] : [r.attackerVillageId, r.targetVillageId];
    const q = text.toLowerCase();
    if (!ids.some((id) => game.villages[id]?.name.toLowerCase().includes(q))) return false;
  }
  return true;
}

export function ReportsView() {
  const game = useGameState();
  const openId = useGame((s) => s.openReportId);
  const openReport = useGame((s) => s.openReport);
  const dispatch = useGame((s) => s.dispatch);
  const [kind, setKind] = useState<ReportKind>(game.observer ? 'battles' : 'all');
  const [clan, setClan] = useState('');
  const [text, setText] = useState('');
  const all = [...game.reports].reverse();
  const reports = all.filter((r) => matches(game, r, kind, clan, text.trim()));
  // Nothing chosen: the newest report that passes the filters, so the page is never empty.
  const open = all.find((r) => r.id === openId) ?? reports[0] ?? null;
  const [ref, rows] = useFit<HTMLUListElement>(46, 3);
  const paged = usePaged(reports, rows);
  // Clans that appear in the reports (for the player), or every clan (observer).
  const clans = game.tribeOrder.filter(
    (id) => game.observer || game.reports.some((r) => (r.kind === 'battle' ? r.attackerOwner === id || r.defenderOwner === id : game.villages[r.targetVillageId]?.owner === id || game.villages[r.attackerVillageId]?.owner === id)),
  );
  const filtered = kind !== 'all' || clan !== '' || text.trim() !== '';

  return (
    <main className="reports-view">
      <section className="panel report-list">
        <div className="row-between">
          <h2>{game.observer ? 'Reports of the land' : 'Reports'}</h2>
          {reports.some((r) => !r.read) && (
            <button className="link-btn" onClick={() => dispatch({ type: 'markAllReportsRead' })}>
              mark all read
            </button>
          )}
        </div>
        <div className="report-filters">
          <div className="seg" role="group" aria-label="Kind of report">
            {(Object.keys(KIND_LABEL) as ReportKind[]).map((k) => (
              <button
                key={k}
                title={KIND_HELP[k]}
                className={kind === k ? 'active' : ''}
                onClick={() => {
                  setKind(k);
                  paged.reset();
                }}
              >
                {KIND_LABEL[k]}
              </button>
            ))}
          </div>
          <div className="report-filter-row">
            <select
              value={clan}
              onChange={(e) => {
                setClan(e.target.value);
                paged.reset();
              }}
              aria-label="Clan"
            >
              <option value="">Every clan</option>
              <option value="barbarian">Barbarians</option>
              {clans.map((id) => (
                <option key={id} value={id}>
                  {game.tribes[id].name}
                </option>
              ))}
            </select>
            <input
              type="search"
              placeholder="Village…"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                paged.reset();
              }}
              aria-label="Village name"
            />
          </div>
        </div>
        <ul ref={ref}>
          {reports.length === 0 && (
            <li className="muted small empty">
              {game.observer && kind === 'battles' && !clan && !text ? 'No wars yet. The clans still farm barbarian villages and gather their strength.' : filtered ? 'No reports match.' : game.observer ? 'No battles yet.' : 'No reports yet. Scout or attack a village from the map.'}
            </li>
          )}
          {paged.items.map((r) => {
            const h = headline(game, r);
            return (
              <li
                key={r.id}
                className={['clickable', r.id === open?.id && 'active', !r.read && 'unread'].filter(Boolean).join(' ')}
                onClick={() => openReport(r.id)}
              >
                <span className={h.good ? 'win' : 'loss'}>{r.kind === 'scout' ? <Icon name="scout" /> : h.good ? '▲' : '▼'}</span>
                <span className="report-title">
                  {h.title}
                  {r.kind === 'battle' && r.wave && (
                    <span className="wave-tag" title={waveLabel(r.wave)}>
                      {r.wave.n}/{r.wave.of}
                    </span>
                  )}
                </span>
                <span className="muted small">{whenText(r.at)}</span>
                <span className="report-sub muted small">{summary(game, r)}</span>
              </li>
            );
          })}
        </ul>
        <Pager {...paged} />
      </section>
      {open ? (
        open.kind === 'scout' ? (
          <ScoutDetail game={game} report={open} />
        ) : (
          <BattleDetail game={game} report={open} />
        )
      ) : (
        <section className="panel report-detail empty">
          <p className="muted">{reports.length > 0 ? 'Select a report.' : 'Reports of battles and scouting runs appear here.'}</p>
        </section>
      )}
    </main>
  );
}

function ShowOnMap({ x, y }: { x: number; y: number }) {
  return (
    <button className="link-btn" onClick={() => showOnMap(x, y)}>
      Show on map
    </button>
  );
}

function ScoutDetail({ game, report: r }: { game: GameState; report: ScoutReport }) {
  const target = game.villages[r.targetVillageId];
  const s = r.seen;
  const spied = spiedOn(game, r);
  const from = game.villages[r.attackerVillageId];
  return (
    <section className="panel report-detail">
      <div className="row-between">
        <h2>
          {spied ? 'Foreign Scouts at' : 'Scouting'} {target?.name} <span className="muted">{whenText(r.at)}</span>
        </h2>
        {target && <ShowOnMap x={target.x} y={target.y} />}
      </div>
      <p className="report-who small">
        Scouts from <VillageLink id={r.attackerVillageId} />
        {from && from.owner !== 'player' && (
          <>
            {' '}
            (<ClanLink owner={from.owner} />)
          </>
        )}{' '}
        at <VillageLink id={r.targetVillageId} />
        {target && (
          <>
            {' '}
            (<ClanLink owner={target.owner} />)
          </>
        )}
      </p>
      {spied && (
        <>
          <p className={r.lost === r.sent ? 'banner win' : 'banner loss'}>
            {r.lost === r.sent ? `All ${r.sent} of them were caught: they learned nothing.` : `${r.lost} of ${r.sent} were caught. The others got away with what they saw.`}
          </p>
          <p>
            A clan that sends Scouts is weighing an attack. Troops you bring in now are troops it has not seen. Scouts kept at home catch foreign ones; a{' '}
            Watchtower makes them better at it.
          </p>
          {target && <History game={game} villageId={target.id} current={r.id} />}
        </>
      )}
      <p className={s ? 'banner win' : 'banner loss'} hidden={spied}>
        {s ? `${r.sent - r.lost} of ${r.sent} Scouts returned with intel (tier ${s.tier}).` : `All ${r.sent} Scouts were caught.`}
      </p>
      {s && (
        <>
          <div className="report-sides">
            <div className="report-card">
              <h3>Garrison {s.tier === 1 ? '(rough count)' : '(exact)'}</h3>
              {UNIT_IDS.every((u) => s.troopsMax[u] === 0) ? (
                <p className="muted">No troops.</p>
              ) : (
                <table className="unit-table big">
                  <thead>
                    <tr>
                      {UNIT_IDS.filter((u) => s.troopsMax[u] > 0).map((u) => (
                        <th key={u}>
                          <Help to={`unit:${u}`} label={`${UNITS[u].name}: open in the wiki`}>
                            <Icon name={UNITS[u].icon} />
                          </Help>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      {UNIT_IDS.filter((u) => s.troopsMax[u] > 0).map((u) => (
                        <td key={u}>{s.troopsMin[u] === s.troopsMax[u] ? s.troopsMin[u] : `${s.troopsMin[u]}–${s.troopsMax[u]}`}</td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              )}
              <p>
                <Icon name="wall" /> Wall level <strong>{s.wall}</strong>
              </p>
            </div>
            <div className="report-card">
              <h3>Stores</h3>
              {s.resources ? (
                <div className="cost loot big">
                  {RESOURCE_KEYS.map((k) => (
                    <span key={k}>
                      <Icon name={RESOURCE_INFO[k].icon} /> {s.resources![k].toLocaleString('en')}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="muted small">Too few Scouts came back to count the stores.</p>
              )}
            </div>
          </div>
          <div className="report-lower">
            <div className="report-card">
              <h3>Traits</h3>
              {s.traits ? (
                s.traits.length ? (
                  <ul className="trait-list">
                    {s.traits.map((t) => (
                      <li key={t} className={TRAITS[t].kind}>
                        <strong>
                          <Icon name={TRAITS[t].icon} /> {TRAITS[t].name}
                        </strong>
                        <Help to={`trait:${t}`} /> <span className="muted">{TRAITS[t].description}</span> {TRAITS[t].effect}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted small">No weaknesses or strengths: a plain village.</p>
                )
              ) : (
                <p className="muted small">Not enough scouts survived to learn its secrets (6 needed).</p>
              )}
            </div>
            <div className="report-card">{target && <History game={game} villageId={target.id} current={r.id} />}</div>
          </div>
        </>
      )}
    </section>
  );
}

/** Does a report concern this village? */
const about = (r: Report, id: string) => (r.kind === 'scout' ? r.targetVillageId === id || r.attackerVillageId === id : r.defenderVillageId === id || r.attackerVillageId === id);

/** Earlier reports about the same village, newest first, as many as fit. */
function History({ game, villageId, current }: { game: GameState; villageId: string; current: string }) {
  const openReport = useGame((s) => s.openReport);
  const list = game.reports.filter((r) => r.id !== current && about(r, villageId)).reverse();
  const [ref, rows] = useFit<HTMLUListElement>(40, 1);
  const name = game.villages[villageId]?.name;
  return (
    <div className="history">
      <h3>Earlier reports on {name}</h3>
      {list.length === 0 ? (
        <p className="muted small">None yet: this is the first.</p>
      ) : (
        <ul ref={ref} className="history-list">
          {list.slice(0, Math.max(1, rows)).map((r) => {
            const h = headline(game, r);
            return (
              <li key={r.id} className="clickable" onClick={() => openReport(r.id)}>
                <span className={h.good ? 'win' : 'loss'}>{r.kind === 'scout' ? <Icon name="scout" /> : h.good ? '▲' : '▼'}</span>
                <span className="report-title">{h.title}</span>
                <span className="muted small">{whenText(r.at)}</span>
                <span className="report-sub muted small">{summary(game, r)}</span>
              </li>
            );
          })}
          {list.length > rows && rows > 0 && <li className="muted small more">and {list.length - rows} more</li>}
        </ul>
      )}
    </div>
  );
}

/** One side of a battle: who fought, with what, and what it cost them. */
function SideCard(p: {
  game: GameState;
  role: string;
  village: GameState['villages'][string] | undefined;
  owner: BattleReport['attackerOwner'];
  troops: BattleReport['attackerTroops'];
  losses: BattleReport['attackerLosses'];
  won: boolean;
}) {
  const sent = totalUnits(p.troops);
  const lost = totalUnits(p.losses);
  return (
    <div className={`report-card side-card ${p.won ? 'won' : 'lost'}`}>
      <div className="side-head">
        <span className="side-role">{p.role}</span>
        <strong>{p.village ? <VillageLink id={p.village.id} /> : 'A ruined village'}</strong>
        <span className="muted small">
          <ClanLink owner={p.owner} />
        </span>
        <span className={`side-result ${p.won ? 'win' : 'loss'}`}>{p.won ? 'won' : 'lost'}</span>
      </div>
      <UnitTable
        big
        rows={[
          { label: 'Troops', units: p.troops },
          { label: 'Lost', units: p.losses, className: 'loss-row' },
          { label: 'Left', units: subUnits(p.troops, p.losses) },
        ]}
      />
      {sent > 0 && (
        <p className="muted small">
          Lost {lost.toLocaleString('en')} of {sent.toLocaleString('en')} ({Math.round((100 * lost) / sent)}%)
        </p>
      )}
    </div>
  );
}

function BattleDetail({ game, report: r }: { game: GameState; report: BattleReport }) {
  const attacker = game.villages[r.attackerVillageId];
  const defender = game.villages[r.defenderVillageId];
  const h = headline(game, r);
  const lootTotal = RESOURCE_KEYS.reduce((s, k) => s + r.loot[k], 0);
  const luckPct = Math.round(r.luck * 100);
  const playerDefends = r.defenderOwner === 'player';
  const neutral = !involvesPlayer(r);
  const other = playerDefends ? attacker : defender;
  const winner = r.attackerWon ? r.attackerOwner : r.defenderOwner;

  return (
    <section className="panel report-detail">
      <div className="row-between">
        <h2>
          {h.title} <span className="muted">{whenText(r.at)}</span>
        </h2>
        {other && <ShowOnMap x={other.x} y={other.y} />}
      </div>
      <p className="report-who small">
        <ClanLink owner={r.attackerOwner} /> from <VillageLink id={r.attackerVillageId} /> against <ClanLink owner={r.defenderOwner} /> at{' '}
        <VillageLink id={r.defenderVillageId} />
      </p>
      {neutral ? (
        <p className="banner neutral">
          {winner === 'barbarian' ? 'The barbarians held. ' : (
            <>
              <ClanLink owner={winner} /> won.{' '}
            </>
          )}
          {RESULT_TEXT[r.result]}
        </p>
      ) : (
        <p className={h.good ? 'banner win' : 'banner loss'}>
          {h.good ? 'Victory. ' : 'Defeat. '}
          {RESULT_TEXT[r.result]}
        </p>
      )}
      {r.captured && (
        <p className="banner conquest">
          <Icon name="noble" /> {defender?.name}{' '}
          {r.attackerOwner === 'player' ? (
            'has sworn loyalty to your tribe! The surviving army now garrisons it.'
          ) : (
            <>
              now belongs to <ClanLink owner={r.attackerOwner} />. The surviving army garrisons it.
            </>
          )}
        </p>
      )}

      <div className="chips">
        {r.wave && (
          <span className="wave-chip" title="Armies of one clan, timed to land together">
            <Icon name={r.wave.noble ? 'noble' : 'assault'} /> {waveLabel(r.wave)}
          </span>
        )}
        <span title="Approach">
          <Icon name={APPROACHES[r.plan.approach].icon} /> {APPROACHES[r.plan.approach].name}
        </span>
        <span title="Opening">
          <Icon name={OPENINGS[r.plan.opening].icon} /> {OPENINGS[r.plan.opening].name}
        </span>
        <span>↩ retreat {r.plan.retreatAt === 1 ? 'never' : `at ${r.plan.retreatAt * 100}%`}</span>
        {playerDefends && (
          <span title="Your doctrine">
            <Icon name={DOCTRINES[r.doctrine].icon} /> {DOCTRINES[r.doctrine].name}
          </span>
        )}
        <span title="Wall level when the battle began">
          <Icon name="wall" /> Wall {r.wallLevel}
        </span>
        {r.morale < 1 && <span className="bad">Morale {Math.round(r.morale * 100)}%</span>}
      </div>

      <div className="battle-gauges">
        <div className="gauge" title="Attack against defense in the opening round">
          <span className="gauge-label">
            <Icon name="attack" /> {r.attackPower.toLocaleString('en')}
          </span>
          <span className="power-bar" aria-label={`Attack ${r.attackPower} against defense ${r.defensePower}`}>
            <i className="att" style={{ width: `${(100 * r.attackPower) / Math.max(1, r.attackPower + r.defensePower)}%` }} />
            <i className="def" />
          </span>
          <span className="gauge-label">
            {r.defensePower.toLocaleString('en')} <Icon name="defense" />
          </span>
        </div>
        <div className="gauge" title="Luck: a random swing of the attack, between −10% and +10%">
          <span className="gauge-label">Luck</span>
          <span className="luck-bar" aria-label={`Luck ${luckPct >= 0 ? '+' : ''}${luckPct}% for the attacker`}>
            <i className={luckPct >= 0 ? 'up' : 'down'} style={luckPct >= 0 ? { left: '50%', width: `${luckPct * 5}%` } : { right: '50%', width: `${-luckPct * 5}%` }} />
            <b />
          </span>
          <span className="gauge-label">
            <strong>
              {luckPct >= 0 ? '+' : '−'}
              {Math.abs(luckPct)}%
            </strong>{' '}
            {luckPct > 0 ? 'for the attacker' : luckPct < 0 ? 'against the attacker' : 'even'}
          </span>
        </div>
      </div>

      <div className="report-sides">
        <SideCard
          game={game}
          role="Attacker"
          village={attacker}
          owner={r.attackerOwner}
          troops={r.attackerTroops}
          losses={r.attackerLosses}
          won={r.attackerWon}
        />
        <SideCard
          game={game}
          role="Defender"
          village={defender}
          owner={r.defenderOwner}
          troops={r.defenderTroops}
          losses={r.defenderLosses}
          won={!r.attackerWon}
        />
      </div>

      <div className="report-lower">
        <div className="report-card rounds-card">
          <h3>How it went</h3>
          {r.rounds.length > 0 ? (
            <>
              <div className="rounds" aria-label="Troops still fighting, round by round">
                {r.rounds.map((round, i) => (
                  <div key={i} className="round" title={`${round.phase === 'opening' ? 'Opening' : `Round ${i + 1}`}: attack ${round.attackPower} vs defense ${round.defensePower}`}>
                    <div className="round-bars">
                      <div className="att" style={{ height: `${round.attackerAlive * 100}%` }} />
                      <div className="def" style={{ height: `${round.defenderAlive * 100}%` }} />
                    </div>
                    <span className="muted small">{round.phase === 'opening' ? 'Opening' : i + 1}</span>
                  </div>
                ))}
              </div>
              <p className="muted small">
                <span className="swatch att" /> {attacker?.name} · <span className="swatch def" /> {defender?.name} · still fighting
              </p>
            </>
          ) : (
            <p className="muted small">No fight: {RESULT_TEXT[r.result].toLowerCase()}</p>
          )}
        </div>
        <div className="report-card outcome-card">
          {r.triggered.length > 0 && (
            <>
              <h3>Weaknesses and strengths</h3>
              <ul className="trait-list">
                {r.triggered.map((t) => (
                  <li key={t.trait} className={t.result === 'exploited' ? 'weakness' : 'strength'} title={TRAITS[t.trait].effect}>
                    {t.result === 'exploited' ? '✓ Exploited' : '✗ Ran into'}{' '}
                    <strong>
                      <Icon name={TRAITS[t.trait].icon} /> {TRAITS[t.trait].name}
                    </strong>
                    <Help to={`trait:${t.trait}`} />
                    {r.discovered.includes(t.trait) && <span className="tag exploited">new</span>}
                  </li>
                ))}
              </ul>
            </>
          )}
          {r.loyalty && !r.captured && (
            <p className="small">
              <Icon name="noble" /> Nobles spoke to the people: loyalty {r.loyalty.before} → <strong>{r.loyalty.after}</strong>.
            </p>
          )}
          {r.siege?.wall && (
            <p className="small">
              <Icon name="ram" /> Rams broke the wall: level {r.siege.wall.before} → <strong>{r.siege.wall.after}</strong>.
            </p>
          )}
          {r.siege?.building && (
            <p className="small">
              <Icon name="catapult" /> Catapults hit the {BUILDINGS[r.siege.building.id].name}: level {r.siege.building.before} → <strong>{r.siege.building.after}</strong>.
            </p>
          )}
          {r.warlord && (
            <p className="small warlord-note">
              <Icon name="hero" /> {game.warlord.name} {r.warlord.side === 'attacker' ? 'led the attack' : 'stood with the defenders'}: +{r.warlord.xp} XP
              {r.warlord.levelsGained > 0 && <strong> · level up!</strong>}
              {r.warlord.wound > 0 && ` · wounded (−${r.warlord.wound})`}
              {r.warlord.escaped && ' · escaped alone'}
            </p>
          )}
          <h3>{playerDefends ? 'Plundered' : r.captured ? (neutral ? 'Stores taken' : 'Stores (now yours)') : 'Loot'}</h3>
          {lootTotal > 0 ? (
            <>
              <div className="cost loot big">
                {RESOURCE_KEYS.map((k) => (
                  <span key={k}>
                    <Icon name={RESOURCE_INFO[k].icon} /> {r.loot[k].toLocaleString('en')}
                  </span>
                ))}
              </div>
              <p className="muted small">
                {lootTotal.toLocaleString('en')} in all{r.spoils ? `, ${r.spoils} of it from hides and meat of the slain beasts` : ''}.
              </p>
            </>
          ) : (
            <p className="muted small">Nothing was carried off.</p>
          )}
          {other && <History game={game} villageId={other.id} current={r.id} />}
        </div>
      </div>
    </section>
  );
}
