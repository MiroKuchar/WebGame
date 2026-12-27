import { isAlliance } from '../../engine/alliance';
import type { Side, VillageId } from '../../engine/types';
import { useGameState } from '../../store/gameStore';
import { openClan, openVillage } from './store';

/** A village's name that opens its details. */
export function VillageLink({ id, fallback = 'a ruined village' }: { id: VillageId; fallback?: string }) {
  const game = useGameState();
  const v = game.villages[id];
  if (!v) return <span>{fallback}</span>;
  return (
    <button
      type="button"
      className="name-link"
      onClick={(e) => {
        e.stopPropagation();
        openVillage(id);
      }}
      title={`Details of ${v.name}`}
    >
      {v.name}
    </button>
  );
}

/** A clan's name (with its colour) that opens its details. Your tribe, alliances and the barbarians are plain words. */
export function ClanLink({ owner, dot = true }: { owner: Side; dot?: boolean }) {
  const game = useGameState();
  if (owner === 'player') return <span>your tribe</span>;
  if (owner === 'barbarian') return <span>barbarians</span>;
  if (isAlliance(owner)) {
    const a = game.alliances[owner];
    return a ? (
      <span className="alliance-name" title={`${a.members.length} clans`}>
        {dot && <i className="swatch-dot" style={{ background: a.color }} />} {a.name}
      </span>
    ) : (
      <span>a broken alliance</span>
    );
  }
  const t = game.tribes[owner];
  if (!t) return <span>a lost tribe</span>;
  return (
    <button
      type="button"
      className="name-link"
      onClick={(e) => {
        e.stopPropagation();
        openClan(owner);
      }}
      title={`Details of ${t.name}`}
    >
      {dot && <i className="swatch-dot" style={{ background: t.color }} />} {t.name}
    </button>
  );
}
