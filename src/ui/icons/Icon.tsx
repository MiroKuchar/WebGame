import type { CSSProperties, ReactNode } from 'react';
import { ICON_PATHS, type IconName } from './paths';

const PATHS: Record<string, ReactNode> = ICON_PATHS;

/** Default fill tints: resources in their own colour, everything else in warm parchment. */
const TINTS: Partial<Record<IconName | string, string>> = {
  wood: '#b98252',
  clay: '#c9693f',
  iron: '#9aa4ae',
  grain: '#e0b84e',
  spring: '#8cc46a',
  summer: '#f2c14e',
  autumn: '#d9772f',
  morale: '#e8833a',
  assault: '#e8833a',
  relic: '#9fd3e6',
  trophy: '#e8c25a',
  chronicle: '#e8c25a',
  hero: '#e8c25a',
  warning: '#f0b34a',
  wolf: '#b9b4aa',
  boar: '#9b7b5c',
  bear: '#8a6243',
  fire: '#e8833a',
  moon: '#d8d2a8',
  water: '#7fb2d0',
  crown: '#e8c25a',
  horn: '#d9b27a',
  seal: '#c98a5c',
  loom: '#e8c25a',
  throne: '#b98252',
  tree: '#7fa65a',
  sprout: '#8cc46a',
  fox: '#d9772f',
  target: '#e07a5f',
  rage: '#e07a5f',
  globe: '#7fb2d0',
};


/** One icon from the set. Inherits the text colour for its lines. */
export function Icon({
  name,
  size = '1.15em',
  tint,
  title,
  className,
  style,
}: {
  /** An icon name from the set (data files store them as plain strings). */
  name: IconName | (string & {});
  size?: number | string;
  tint?: string;
  title?: string;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      className={className ? `icon ${className}` : 'icon'}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      style={{ ['--icon-fill' as string]: tint ?? TINTS[name] ?? 'var(--icon-tint)', ...style }}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {title && <title>{title}</title>}
      {PATHS[name] ?? PATHS.info}
    </svg>
  );
}
