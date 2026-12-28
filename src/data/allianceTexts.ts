import type { Personality } from './tribes';

/** The posts an alliance fills besides its leader. One clan holds each; everyone else is a plain member. */
export const POST_IDS = ['second', 'marshal', 'envoy'] as const;
export type PostId = (typeof POST_IDS)[number];

export const POSTS: Record<PostId, { name: string; icon: string; duty: string }> = {
  second: { name: 'Second', icon: 'loyalty', duty: 'Leads the alliance when the leader falls or leaves.' },
  marshal: { name: 'Marshal', icon: 'assault', duty: 'May choose whom the alliance goes to war with, like the leader.' },
  envoy: { name: 'Envoy', icon: 'report', duty: 'May invite clans, like the leader. Clans join if they trust the leader or the Envoy.' },
};
export const LEADER = { name: 'Leader', icon: 'crown', duty: 'Speaks for the alliance: invites, picks the war, fills the posts and writes its page.' };
export const MEMBER = { name: 'Member', icon: 'tribes', duty: 'Joined freely. May hold a post.' };
export const SWORN = { name: 'Sworn', icon: 'defense', duty: 'Was beaten into the alliance. Holds no post and takes no place.' };

/** Longest texts a leader may write. */
export const NAME_MAX = 28;
export const TAG_MAX = 4;
export const MOTTO_MAX = 60;
export const ABOUT_MAX = 280;

/** What a leader's page is written from. */
export interface CharterFacts {
  chief: string;
  /** "Norse", "Slavs". */
  folk: string;
  seat: string;
}

export const MOTTOS: Record<Personality, string[]> = {
  aggressor: ['Strike first, share the spoils', 'No wall stands for ever', 'Our axes speak for us', 'Fear is a good neighbour'],
  builder: ['Stone by stone, together', 'A strong wall and an open gate', 'We keep what we build', 'Slow to anger, slow to forget'],
  opportunist: ['Eyes open, knives ready', 'The clever eat first', 'Wait, watch, win', 'Every feast has an uninvited guest'],
};

/** How a leader opens the alliance's page, by nature. */
export const OPENINGS: Record<Personality, ((f: CharterFacts) => string)[]> = {
  aggressor: [
    (f) => `${f.chief} blew the horn at ${f.seat}, and the war bands came. When one of us marches, we all march.`,
    (f) => `We are the ${f.folk} of ${f.seat} and everyone brave enough to ride with us. Our borders end where our axes stop.`,
    (f) => `${f.chief} swore to rule this land or burn it. The clans on this list swore the same.`,
  ],
  builder: [
    (f) => `Founded in the hall of ${f.seat} by ${f.chief}, so that no village here stands alone behind its wall.`,
    (f) => `We want full granaries and quiet borders. ${f.chief} of ${f.seat} keeps the peace among us; the rest of the land should keep it too.`,
    (f) => `${f.chief} brought the clans around ${f.seat} to one table. We build first, but we have never left a friend under siege.`,
  ],
  opportunist: [
    (f) => `${f.chief} of ${f.seat} knows who is weak, who is busy and who is asleep. So do our friends.`,
    (f) => `No oaths, no songs. The ${f.folk} of ${f.seat} and their partners take what is badly guarded.`,
    (f) => `We came together at ${f.seat} because shared Scouts see further. What they see, we take.`,
  ],
};

/** What the page tells clans who would like to join. */
export const TERMS: Record<Personality, string[]> = {
  aggressor: ['We take clans with a full army. Farmers need not ask.', 'Want a place? Show us a village you took.', 'Beaten clans may swear to us and live.'],
  builder: ['Good neighbours are welcome. Raiders are not.', 'Ask before you raid near us, and we will do the same.', 'New clans get help with their walls first.'],
  opportunist: ['Useful clans are welcome. Bring news or bring troops.', 'We can be talked into almost anything. Make an offer.', 'Join us, or at least look the other way.'],
};
