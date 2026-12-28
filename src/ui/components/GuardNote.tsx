import { GUARD_EVERY, GUARD_RANGE } from '../../data/relics';
import { totalUnits } from '../../engine/army';
import { guardedBy, guardHost } from '../../engine/guardians';
import type { GameState, Village } from '../../engine/types';
import { Icon } from '../icons/Icon';
import { Eta } from './Eta';
import { Help } from './Help';

/** What the guardians of a shrine mean for this village: they ride out at whoever settles near it. */
export function GuardNote({ game, v }: { game: GameState; v: Village }) {
  const shrine = v.oasis ? undefined : guardedBy(game, v);
  if (!shrine) return null;
  const host = totalUnits(guardHost(game.time)).toLocaleString('en');
  return (
    <p className="small guard-note">
      <Icon name="knight" />{' '}
      {v.relic ? (
        <>Only Nobles from a village within {GUARD_RANGE} tiles can win it. </>
      ) : v.owner === 'barbarian' ? (
        <>In sight of {shrine.name}. Whoever settles here is attacked every {GUARD_EVERY} hours by {host} of its guardians. </>
      ) : v.wrathAt !== undefined ? (
        <>
          {host} guardians of {shrine.name} ride out at this village in <Eta at={v.wrathAt} />.{' '}
        </>
      ) : (
        <>In sight of {shrine.name}: its guardians will ride out at this village. </>
      )}
      <Help to="topic:relics" />
    </p>
  );
}
