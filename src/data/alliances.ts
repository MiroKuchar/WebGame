/** Rules of alliances and of ruling the land. Every number the wiki and the Victory view show comes from here. */

/** Share of all settled villages one side must hold to win. */
export const DOMINION_SHARE = 0.8;
/** Game hours the share must be held without a break: one full game day. */
export const DOMINION_HOLD_HOURS = 24;

/** Alliances can be founded from the very start. Each clan of the computer looks for allies from an hour of its own, spread over this many. */
export const ALLIANCE_SETTLES = 48;
/** Share of the land's clans that may join one alliance freely once these hours are over; on the way there the limit climbs from the least. */
export const ALLIANCE_SHARE = 0.15;
/** The land grows together: every this many game hours the share rises by this much, up to the most. */
export const ALLIANCE_GROWS_EVERY = 120;
export const ALLIANCE_GROWTH = 0.05;
export const ALLIANCE_SHARE_MAX = 0.5;
export const ALLIANCE_MIN_LIMIT = 4;
/** An ally's or founder's home must be this near one of the alliance's villages. */
export const ALLIANCE_RANGE = 60;
/** Attitude a clan needs towards the player, on top of what a pact takes, to enter an alliance together. */
export const ALLIANCE_TRUST = 10;
/** A member of another alliance (never its leader) comes over to the player's when it trusts them by this much more. */
export const ALLIANCE_SWAY = 20;
/** What that costs with every clan it leaves behind. */
export const SWAY_COST = 10;
/** A refused invitation or request is not heard again for this many game hours. */
export const ALLIANCE_COOLDOWN = 12;
/** A clan looks at its place in the world every this many game hours. */
export const ALLIANCE_EVERY = 6;
/** An alliance picks whom to fight every this many game hours. */
export const TARGET_EVERY = 24;

/** A clan submits when the side that attacked it has this many times the people of its own whole side... */
export const SUBMIT_RATIO = 1.8;
/** The longer the wars last, the sooner clans give in: from this game hour the times needed fall by this much every so many hours, down to the least: in the end any side that is ahead wins clans over, so two even alliances never deadlock. */
export const SUBMIT_EASE_START = 480;
export const SUBMIT_EASE_EVERY = 48;
export const SUBMIT_EASE = 0.1;
export const SUBMIT_RATIO_MIN = 1;
/** ...and it was attacked by that side within this many game hours. */
export const SUBMIT_MEMORY = 72;
/** No clan submits before this game hour. */
export const SUBMIT_START = 120;

export const ALLIANCE_COLORS = ['#b23a2e', '#2f6fb0', '#3f8f4a', '#8a4fb0', '#c98a1e', '#1f9a94', '#b84f86', '#6b7d2a', '#5a5fc4', '#a0592c', '#3c86a8', '#8c2f55'];
export const ALLIANCE_NAMES = ['League', 'Iron Pact', 'Brotherhood', 'Banner', 'Oath', 'Concord', 'Shield Ring', 'Covenant', 'Host', 'Union'];
