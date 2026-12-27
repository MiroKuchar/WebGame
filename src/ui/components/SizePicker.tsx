import type { Difficulty } from '../../data/tribes';
import { clansIn, WORLD_SIZE_IDS, WORLD_SIZES, type WorldSizeId } from '../../data/worldSize';
import { Icon } from '../icons/Icon';

/** How big the land of a new game is. */
export function SizePicker({ value, difficulty, onChange }: { value: WorldSizeId; difficulty: Difficulty; onChange: (s: WorldSizeId) => void }) {
  const s = WORLD_SIZES[value];
  return (
    <div className="row-between size-picker">
      <div className="segmented" role="group" aria-label="World size">
        {WORLD_SIZE_IDS.map((id) => (
          <button key={id} className={value === id ? 'active' : ''} onClick={() => onChange(id)} title={WORLD_SIZES[id].description}>
            {WORLD_SIZES[id].name}
          </button>
        ))}
      </div>
      <span className="muted small speed-note">
        <Icon name="map" /> {s.tiles}×{s.tiles} tiles, {clansIn(value, difficulty)} rival clans. {s.description}
      </span>
    </div>
  );
}
