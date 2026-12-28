import { REGION_IDS, REGIONS, type RegionId } from '../../data/regions';

/** Where on the map a new game starts: a little compass of nine places. */
export function RegionPicker({ value, onChange }: { value: RegionId; onChange: (r: RegionId) => void }) {
  return (
    <div className="region-picker">
      <div className="region-grid" role="group" aria-label="Where you start">
        {REGION_IDS.map((r) => (
          <button
            key={r}
            className={value === r ? 'active' : ''}
            aria-pressed={value === r}
            onClick={() => onChange(r)}
            title={r === 'any' ? 'Anywhere: chance decides' : `Start in the ${REGIONS[r].name.toLowerCase()}`}
          >
            {r === 'any' ? '?' : r.toUpperCase()}
          </button>
        ))}
      </div>
      <span className="muted small">
        Start: <b>{REGIONS[value].name}</b>
      </span>
    </div>
  );
}
