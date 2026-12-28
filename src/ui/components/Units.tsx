import { UNIT_IDS, UNITS, type UnitCounts } from '../../data/units';
import { totalUnits } from '../../engine/army';
import { Help } from './Help';
import { Icon } from '../icons/Icon';

/** Compact inline list of unit icons and counts. Empty groups show a dash. */
export function UnitList({ units }: { units: UnitCounts }) {
  if (totalUnits(units) === 0) return <span className="muted">—</span>;
  return (
    <span className="unit-list">
      {UNIT_IDS.filter((id) => units[id] > 0).map((id) => (
        <span key={id} title={UNITS[id].name}>
          <Icon name={UNITS[id].icon} /> {units[id].toLocaleString('en')}
        </span>
      ))}
    </span>
  );
}

/** Battle table: one column per unit type that took part, rows for troops and losses. */
export function UnitTable({ rows, big }: { rows: { label: string; units: UnitCounts | null; className?: string }[]; big?: boolean }) {
  const ids = UNIT_IDS.filter((id) => rows.some((r) => r.units && r.units[id] > 0));
  if (ids.length === 0) return <p className="muted small">No troops.</p>;
  return (
    <table className={big ? 'unit-table big' : 'unit-table'}>
      <thead>
        <tr>
          <th />
          {ids.map((id) => (
            <th key={id}>
              <Help to={`unit:${id}`} label={`${UNITS[id].name}: open in the wiki`}>
                <Icon name={UNITS[id].icon} />
              </Help>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label} className={r.className}>
            <td>{r.label}</td>
            {ids.map((id) => (
              <td key={id}>{r.units ? r.units[id].toLocaleString('en') : '?'}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
