import { RESOURCE_INFO, RESOURCE_KEYS, type Resources } from '../../data/resources';
import { Icon } from '../icons/Icon';

/** A resource cost line. Amounts you can't afford are highlighted. */
export function Cost({ cost, have }: { cost: Resources; have?: Resources }) {
  return (
    <span className="cost">
      {RESOURCE_KEYS.map((k) => (
        <span key={k} className={have && have[k] < cost[k] ? 'cost-item short' : 'cost-item'} title={RESOURCE_INFO[k].name}>
          <Icon name={RESOURCE_INFO[k].icon} /> {cost[k]}
        </span>
      ))}
    </span>
  );
}
