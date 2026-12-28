import type { CSSProperties, ReactNode } from 'react';
import { GAME_ICON_SIZE, GAME_ICONS } from './gameIcons';
import { ICON_PATHS, type IconName } from './paths';

const PATHS: Record<string, ReactNode> = ICON_PATHS;

/** Default fill tints: resources in their own colour, everything else in warm parchment. */
const TINTS: Partial<Record<IconName | string, string>> = {
  wood: '#b98252',
  clay: '#c9693f',
  iron: '#9aa4ae',
  grain: '#d8a632',
  spring: '#8cc46a',
  summer: '#f2c14e',
  autumn: '#d9772f',
  morale: '#e8833a',
  assault: '#e8833a',
  relic: '#4fa6c8',
  trophy: '#d29a24',
  chronicle: '#d29a24',
  hero: '#d29a24',
  warning: '#f0b34a',
  wolf: '#8f8a80',
  boar: '#9b7b5c',
  bear: '#8a6243',
  warden: '#b8913d',
  knight: '#8c3b2e',
  fire: '#e8833a',
  moon: '#b9a65c',
  water: '#7fb2d0',
  crown: '#d29a24',
  horn: '#b8864a',
  seal: '#c98a5c',
  loom: '#d29a24',
  throne: '#b98252',
  tree: '#7fa65a',
  sprout: '#8cc46a',
  fox: '#d9772f',
  target: '#e07a5f',
  rage: '#e07a5f',
  globe: '#7fb2d0',
};


/**
 * One icon from the set. Most are game-icons.net silhouettes (see gameIcons.ts), filled with the icon's
 * tint and outlined in the text colour; the small interface glyphs are drawn by hand in paths.tsx.
 */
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
  const game = GAME_ICONS[name];
  const colour = tint ?? TINTS[name];
  // Silhouettes are solid in the text colour; a coloured one gets a thin outline so it holds up on parchment.
  const fill = game ? (colour ?? 'currentColor') : (colour ?? 'var(--icon-tint)');
  return (
    <svg
      className={`icon${game ? (colour ? ' gi tinted' : ' gi') : ''}${className ? ` ${className}` : ''}`}
      viewBox={game ? `0 0 ${GAME_ICON_SIZE} ${GAME_ICON_SIZE}` : '0 0 24 24'}
      width={size}
      height={size}
      style={{ ['--icon-fill' as string]: fill, ...style }}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {title && <title>{title}</title>}
      {game ? <path d={game} /> : (PATHS[name] ?? PATHS.info)}
    </svg>
  );
}
