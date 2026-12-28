import { useEffect } from 'react';
import { RESOURCE_INFO, RESOURCE_KEYS, type ResourceKey } from '../../data/resources';
import { hoursText } from '../../engine/calendar';
import type { Village } from '../../engine/types';
import { talentsPending } from '../../engine/warlord';
import { dominionCountdown, relicCountdown } from '../../engine/realm';
import { playerVillages, relicsOf } from '../../engine/world';
import { onSide } from '../../engine/alliance';
import { ownerName } from '../../engine/diplomacy';
import { netProduction, storageCaps } from '../../engine/village';
import { useLiveStock } from '../live';
import { useGame, useGameState, type View } from '../../store/gameStore';
import { useWiki } from '../../wiki/store';
import { ClockControls } from './ClockControls';
import { Icon } from '../icons/Icon';

const TABS: { id: View; label: string; key: string }[] = [
  { id: 'village', label: 'Village', key: '1' },
  { id: 'map', label: 'Map', key: '2' },
  { id: 'reports', label: 'Reports', key: '3' },
  { id: 'tribes', label: 'Tribes', key: '4' },
  { id: 'warlord', label: 'Hero', key: '5' },
  { id: 'chronicle', label: 'Chronicle', key: '6' },
];

function VillageSwitcher({ village }: { village: Village }) {
  const game = useGameState();
  const setActive = useGame((s) => s.setActiveVillage);
  const dispatch = useGame((s) => s.dispatch);
  const mine = playerVillages(game);
  const rename = () => {
    const name = prompt('Rename village', village.name);
    if (name) dispatch({ type: 'renameVillage', villageId: village.id, name });
  };
  return (
    <div className="village-switcher">
      {mine.length > 1 ? (
        <select value={village.id} onChange={(e) => setActive(e.target.value)} title="Switch village">
          {mine.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name} ({v.x}, {v.y})
            </option>
          ))}
        </select>
      ) : (
        <span className="village-name">{village.name}</span>
      )}
      <button className="link" title="Rename village" onClick={rename}>
        ✎
      </button>
      {village.loyalty < 100 && (
        <span className="loyalty" title="Loyalty recovers every game hour. At 0 the village would change hands.">
          <Icon name="loyalty" /> {village.loyalty}
        </span>
      )}
    </div>
  );
}

export function TopBar({ village }: { village: Village }) {
  const dispatch = useGame((s) => s.dispatch);
  const setMenuOpen = useGame((s) => s.setMenuOpen);
  const openWiki = useWiki((s) => s.openWiki);
  const menuOpen = useGame((s) => s.menuOpen);
  const game = useGameState();
  const view = useGame((s) => s.view);
  const setView = useGame((s) => s.setView);
  const unread = game.reports.filter((r) => !r.read).length;
  const warlordTodo = game.warlord.points + talentsPending(game.warlord);
  const threats = game.movements.filter((m) => m.spotted && game.villages[m.toId]?.owner === 'player' && m.kind !== 'return').length;
  const net = netProduction(game, village);
  const caps = storageCaps(village);

  // Shortcuts: 1–5 switch screens, H opens the wiki, Esc opens the menu (ignored while typing in a field).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
      if (useWiki.getState().open) return;
      if (e.key === 'Escape' && !menuOpen && !document.querySelector('.modal-backdrop, .war-room')) return setMenuOpen(true);
      if (menuOpen || document.querySelector('.modal-backdrop')) return;
      if (e.key.toLowerCase() === 'h') openWiki();
      const tab = TABS.find((t) => t.key === e.key);
      if (tab) setView(tab.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dispatch, setView, setMenuOpen, menuOpen, openWiki]);

  return (
    <header className="topbar on-wood">
      <button className="brand" onClick={() => setMenuOpen(true)} title="Menu: save, load, quit (Esc)">
        <Icon name="menu" /> <span>Emberwild</span>
        {game.ironman && (
          <span className="iron-badge" title="Ironman game">
            <Icon name="assault" />
          </span>
        )}
      </button>
      <VillageSwitcher village={village} />
      <nav className="tabs">
        {TABS.map((t) => (
          <button key={t.id} className={view === t.id ? 'tab active' : 'tab'} onClick={() => setView(t.id)} title={`Shortcut: ${t.key}`}>
            {t.label}
            {t.id === 'reports' && unread > 0 && <span className="badge">{unread}</span>}
            {t.id === 'warlord' && warlordTodo > 0 && (
              <span className="badge" title="Stat points or talents to choose">
                {warlordTodo}
              </span>
            )}
          </button>
        ))}
      </nav>
      <div className="resources">
        {RESOURCE_KEYS.map((k) => (
          <LiveResource key={k} village={village} k={k} net={net[k]} cap={caps[k]} />
        ))}
      </div>
      <RelicBadge />
      <button className="ghost wiki-button" onClick={() => openWiki()} title="Wiki: how everything works (H)" aria-label="Open the wiki">
        <Icon name="wiki" size="1.35rem" />
      </button>
      {threats > 0 && (
        <button className="threat" onClick={() => setView('village')} title="Armies marching on your villages">
          <Icon name="warning" /> {threats}
        </button>
      )}
      <ClockControls />
    </header>
  );
}

/** One resource, counting up live between engine syncs. The tooltip says when the store is full (or empty). */
export function LiveResource({ village, k, net, cap }: { village: Village; k: ResourceKey; net: number; cap: number }) {
  const amount = useLiveStock(village, k);
  const full = amount >= cap;
  const rate = Math.round(net);
  const hoursTo = net > 0 ? (cap - amount) / net : net < 0 ? amount / -net : Infinity;
  const when = full ? 'The store is full: more is lost' : !Number.isFinite(hoursTo) ? 'Steady' : `${net > 0 ? 'Full' : 'Empty'} in ${hoursText(hoursTo)} of game time`;
  return (
    <div className="res" title={`${RESOURCE_INFO[k].name}: ${amount} of ${cap} stored, ${rate >= 0 ? '+' : ''}${rate} per game hour. ${when}.`}>
      <span className="res-icon">
        <Icon name={RESOURCE_INFO[k].icon} />
      </span>
      <span className="res-text">
        <span className={full ? 'res-amount full' : 'res-amount'}>{amount}</span>
        <span className={rate < 0 ? 'res-net neg' : 'res-net'}>
          {rate >= 0 ? '+' : ''}
          {rate}/h
        </span>
        <span className="res-fill">
          <span style={{ width: `${Math.min(100, (100 * amount) / Math.max(1, cap))}%` }} />
        </span>
      </span>
    </div>
  );
}

/** Relics held, and the countdown when a side is about to win. */
function RelicBadge() {
  const game = useGameState();
  const setView = useGame((s) => s.setView);
  const mine = relicsOf(game, 'player').length;
  const byLand = dominionCountdown(game);
  const byRelics = relicCountdown(game);
  const land = byLand !== null && (byRelics === null || byLand <= byRelics);
  const side = land ? game.dominion?.side : game.relicRace?.side;
  const left = land ? byLand : byRelics;
  if (!side && mine === 0) return null;
  const me = onSide(game, side, 'player');
  const who = side ? ownerName(game, side) : '';
  const what = land ? 'enough villages to rule' : 'enough relics to win';
  return (
    <button
      className={side ? (me ? 'relic-badge good' : 'relic-badge bad') : 'relic-badge'}
      onClick={() => setView('tribes')}
      title={side ? `${me ? 'Your side holds' : `${who} holds`} ${what}: ${hoursText(left ?? 0)} until ${me ? 'your' : 'their'} victory` : `You hold ${mine} relic${mine > 1 ? 's' : ''}`}
    >
      <Icon name={land ? 'crown' : 'relic'} /> {!land && `${mine}/5`}
      {side && <span> {me ? 'Victory' : who} in {Math.ceil(left ?? 0)}h</span>}
    </button>
  );
}
