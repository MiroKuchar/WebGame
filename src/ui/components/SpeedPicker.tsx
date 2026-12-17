import { MAX_CUSTOM_SPEED, SPEED_CATEGORIES, SPEED_CATEGORY_NAMES, SPEED_PRESETS, type SpeedCategory, type WorldSpeed } from '../../data/speed';
import { speedExamples } from '../clockInfo';
import { Icon } from '../icons/Icon';

// Sliders move on a log scale: 1×, 2×, 5×, 10×… are evenly spaced.
const STEPS = 100;
const toSlider = (x: number) => Math.round((Math.log(x) / Math.log(MAX_CUSTOM_SPEED)) * STEPS);
const fromSlider = (n: number) => {
  const x = Math.pow(MAX_CUSTOM_SPEED, n / STEPS);
  return x < 10 ? Math.round(x) : x < 100 ? Math.round(x / 5) * 5 : Math.round(x / 25) * 25;
};

/** World speed at New game: four presets and Custom, with what each means in real time. */
export function SpeedPicker({ value, onChange }: { value: WorldSpeed; onChange: (s: WorldSpeed) => void }) {
  const custom = value.preset === 'custom';
  const set = (k: 'world' | SpeedCategory, x: number) => onChange({ ...value, preset: 'custom', [k]: Math.min(MAX_CUSTOM_SPEED, Math.max(1, x)) });
  const note = SPEED_PRESETS.find((p) => p.id === value.preset)?.note ?? 'Each part of the world runs at its own speed.';
  return (
    <div className="speed-picker">
      <div className="row-between">
        <div className="segmented" role="group" aria-label="World speed">
          {SPEED_PRESETS.map((p) => (
            <button key={p.id} className={value.preset === p.id ? 'active' : ''} onClick={() => onChange({ ...p.speed })} title={p.note}>
              {p.name}
            </button>
          ))}
          <button className={custom ? 'active' : ''} onClick={() => onChange({ ...value, preset: 'custom' })} title="Set each speed yourself">
            Custom
          </button>
        </div>
        <span className="muted small speed-note">
          <Icon name="hourglass" /> {note}
        </span>
      </div>
      {custom && (
        <div className="speed-sliders">
          {(['world', ...SPEED_CATEGORIES] as const).map((k) => (
            <label key={k} title={k === 'world' ? 'The world clock: the calendar, rivals, recovery and seasons' : `How fast ${SPEED_CATEGORY_NAMES[k].toLowerCase()} goes`}>
              <span>
                {k === 'world' ? 'World clock' : SPEED_CATEGORY_NAMES[k]} <b>{value[k]}×</b>
              </span>
              <input type="range" min={0} max={STEPS} value={toSlider(value[k])} onChange={(e) => set(k, fromSlider(Number(e.target.value)))} />
            </label>
          ))}
        </div>
      )}
      <p className="muted small speed-examples">{speedExamples(value)}</p>
    </div>
  );
}
