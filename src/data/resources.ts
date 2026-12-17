export const RESOURCE_KEYS = ['timber', 'clay', 'ore', 'grain'] as const;
export type ResourceKey = (typeof RESOURCE_KEYS)[number];
export type Resources = Record<ResourceKey, number>;

export const RESOURCE_INFO: Record<ResourceKey, { name: string; icon: string }> = {
  timber: { name: 'Wood', icon: 'wood' },
  clay: { name: 'Clay', icon: 'clay' },
  ore: { name: 'Iron', icon: 'iron' },
  grain: { name: 'Grain', icon: 'grain' },
};

export const zeroResources = (): Resources => ({ timber: 0, clay: 0, ore: 0, grain: 0 });

export const mapResources = (r: Resources, fn: (v: number, k: ResourceKey) => number): Resources => ({
  timber: fn(r.timber, 'timber'),
  clay: fn(r.clay, 'clay'),
  ore: fn(r.ore, 'ore'),
  grain: fn(r.grain, 'grain'),
});

export const hasResources = (have: Resources, need: Resources): boolean =>
  RESOURCE_KEYS.every((k) => have[k] >= need[k]);
