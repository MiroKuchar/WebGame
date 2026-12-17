import type { ReactNode } from 'react';
import { UNITS, type UnitId } from '../../data/units';
import { Icon } from '../icons/Icon';

/** A big icon in a round brass-rimmed frame: the "portrait" of a building, unit or person. */
export function Medallion({ icon, size = 'md', tint, title }: { icon: string; size?: 'sm' | 'md' | 'lg'; tint?: string; title?: string }) {
  return (
    <span className={`medallion ${size}`} title={title}>
      <Icon name={icon} tint={tint} />
    </span>
  );
}

/** The wooden title strip at the top of a panel. */
export function PanelHead({ icon, title, children }: { icon?: string; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="panel-head">
      {icon && <Icon name={icon} />}
      <h2>{title}</h2>
      {children}
    </div>
  );
}

/** One number with its icon, e.g. attack 45. */
export function Stat({ icon, value, title, className }: { icon: string; value: ReactNode; title: string; className?: string }) {
  return (
    <span className={className ? `stat ${className}` : 'stat'} title={title}>
      <Icon name={icon} />
      {value}
    </span>
  );
}

/** A unit's fighting numbers as icon chips. */
export function UnitStats({ id, compact }: { id: UnitId; compact?: boolean }) {
  const u = UNITS[id];
  return (
    <span className="stats-row">
      <Stat icon="attack" value={u.attack} title="Attack" className="atk" />
      <Stat icon="defInf" value={u.defInf} title="Defense against infantry" />
      <Stat icon="defCav" value={u.defCav} title="Defense against cavalry" />
      <Stat icon="defArch" value={u.defArch} title="Defense against archers" />
      {!compact && (
        <>
          <Stat icon="speed" value={u.speed} title="Speed: tiles per hour" />
          <Stat icon="carry" value={u.carry} title="Loot each one carries" />
        </>
      )}
      <Stat icon="grain" value={u.upkeep} title="Grain eaten each hour" />
    </span>
  );
}

/** A labelled bar, scaled against a maximum. */
export function StatBar({ icon, label, value, max, tone }: { icon: string; label: string; value: number; max: number; tone?: 'atk' | 'def' }) {
  return (
    <div className="stat-bar" title={`${label}: ${value}`}>
      <Icon name={icon} />
      <span className="stat-bar-label">{label}</span>
      <span className="stat-bar-track">
        <span className={tone === 'atk' ? 'atk' : 'def'} style={{ width: `${Math.min(100, (100 * value) / Math.max(1, max))}%` }} />
      </span>
      <span className="stat-bar-value">{value}</span>
    </div>
  );
}
