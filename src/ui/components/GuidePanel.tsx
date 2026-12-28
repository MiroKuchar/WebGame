import { CULTURES } from '../../data/cultures';
import { currentQuest, questDone } from '../../engine/quests';
import { QUEST_TEXTS } from '../../data/quests';
import { useGame, useGameState } from '../../store/gameStore';
import { Help } from './Help';
import type { WikiPageId } from '../../wiki/types';
import { Icon } from '../icons/Icon';

const WHERE: Record<string, string> = { village: 'Village', map: 'Map', reports: 'Reports', warlord: 'Hero', tribes: 'Tribes' };

/** The wiki page that explains each goal. */
const PAGE: Record<string, WikiPageId> = {
  firstField: 'topic:start',
  allFields: 'topic:economy',
  hall3: 'building:hall',
  barracks: 'building:barracks',
  warband: 'topic:units',
  firstRaid: 'topic:plan',
  scout: 'topic:scouting',
  exploit: 'trait:weakFlankGate',
  warlord: 'topic:hero',
  oasis: 'topic:oases',
  lodge: 'building:lodge',
  secondVillage: 'topic:conquest',
  relics: 'topic:relics',
};

/** The guide: one goal at a time, as a banner over the village. */
export function GuideBanner() {
  const game = useGameState();
  const dispatch = useGame((s) => s.dispatch);
  const setView = useGame((s) => s.setView);
  const view = useGame((s) => s.view);
  const q = currentQuest(game);
  const step = game.quests.current;
  const toggle = () => dispatch({ type: 'toggleQuests' });

  if (game.quests.hidden) {
    return (
      <div className="guide collapsed">
        <button className="link-btn" onClick={toggle}>
          Show the guide{q ? ` (${step + 1}/${QUEST_TEXTS.length})` : ''}
        </button>
      </div>
    );
  }
  if (!q) {
    return (
      <div className="guide">
        <span className="guide-step">Guide complete</span>
        <span className="guide-text small">
          You know the ways of the {CULTURES[game.culture].name}. Now take the relics, or gather half the land under your banner.
        </span>
        <button className="ghost" title="Hide the guide" onClick={toggle}>
          <Icon name="close" />
        </button>
      </div>
    );
  }
  const done = questDone(game, q);
  return (
    <div className={done ? 'guide ready' : 'guide'}>
      <span className="guide-step" title={`Goal ${step + 1} of ${QUEST_TEXTS.length}`}>
        {step + 1}/{QUEST_TEXTS.length}
      </span>
      <span className="guide-text" title={q.hint}>
        <strong>{q.title}</strong>
        <span className="muted small"> {q.hint}</span>
      </span>
      {PAGE[q.id] && <Help to={PAGE[q.id]} label="Explain this in the wiki" />}
      {done ? (
        <button className="primary" onClick={() => dispatch({ type: 'claimQuest' })}>
          Collect {q.reward} of each
        </button>
      ) : (
        <>
          <span className="muted small nowrap">Reward {q.reward} each</span>
          {view !== q.where && (
            <button className="link-btn" onClick={() => setView(q.where)}>
              Go to {WHERE[q.where]}
            </button>
          )}
        </>
      )}
      <button className="ghost" title="Hide the guide" onClick={toggle}>
        <Icon name="close" />
      </button>
    </div>
  );
}
