import type { Movement } from '../engine/types';

/** Short label for a movement, e.g. "Raiding". The target name follows it in the UI. */
export function movementLabel(m: Movement): string {
  switch (m.kind) {
    case 'return':
      return m.merchants ? 'Merchants returning from' : 'Returning from';
    case 'scout':
      return 'Scouting';
    case 'raid':
      return 'Raiding';
    case 'assault':
      return 'Assaulting';
    case 'reinforce':
      return 'Reinforcing';
    case 'support':
      return 'Supporting';
    case 'trade':
      return 'Merchants to';
  }
}

/** The icon for a movement. */
export function movementIcon(m: Movement): string {
  if (m.merchants) return 'trade';
  return m.kind === 'return' ? 'back' : m.kind === 'support' ? 'reinforce' : m.kind;
}

/** "Dec 15, 14:02" */
export const when = (t: number) => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
