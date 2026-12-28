/** The part of the land a player may ask to start in. The exact place is left to chance. */
export const REGION_IDS = ['nw', 'n', 'ne', 'w', 'any', 'e', 'sw', 's', 'se'] as const;
export type RegionId = (typeof REGION_IDS)[number];

export const REGIONS: Record<RegionId, { name: string; /** Direction from the middle of the land, in degrees (0 = east, 90 = south). */ angle: number | null }> = {
  nw: { name: 'North-west', angle: 225 },
  n: { name: 'North', angle: 270 },
  ne: { name: 'North-east', angle: 315 },
  w: { name: 'West', angle: 180 },
  any: { name: 'Anywhere', angle: null },
  e: { name: 'East', angle: 0 },
  sw: { name: 'South-west', angle: 135 },
  s: { name: 'South', angle: 90 },
  se: { name: 'South-east', angle: 45 },
};
