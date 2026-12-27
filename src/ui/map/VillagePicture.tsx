import type { GameState, Village } from '../../engine/types';
import { TIER_COLOR, villageColor } from './mapDraw';
import { spriteUrl, type SpriteKind } from './villageSprites';
import { villageLevel } from './villageKind';

/** A map sprite as a picture in the interface. */
export function SpritePicture({ kind, level, color, title, width }: { kind: SpriteKind; level: number; color: string; title?: string; width: string }) {
  return <img className="village-picture" src={spriteUrl(kind, level, color)} alt={title ?? ''} title={title} style={{ width }} draggable={false} />;
}

/** A village as it looks on the map. Not for oases and shrines, which have no houses. */
export function VillagePicture({ game, v, width }: { game: GameState; v: Village; width: string }) {
  if (v.oasis || v.relic) return null;
  const camp = v.owner === 'barbarian';
  return <SpritePicture kind={camp ? 'camp' : 'clan'} level={villageLevel(v)} color={camp ? TIER_COLOR[villageLevel(v)] : villageColor(game, v)} width={width} />;
}
