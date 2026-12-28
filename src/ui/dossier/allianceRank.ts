import { LEADER, MEMBER, POSTS, SWORN } from '../../data/allianceTexts';
import { postOf } from '../../engine/allianceCharter';
import type { Alliance, Owner } from '../../engine/types';

/** What a member is in its alliance: leader, holder of a post, plain member or sworn. */
export function rankOf(a: Alliance, o: Owner): { name: string; icon: string; duty: string } {
  if (a.members[0] === o) return LEADER;
  const post = postOf(a, o);
  return post ? POSTS[post] : a.submitted.includes(o) ? SWORN : MEMBER;
}
