import { KEEP_GROUP_INFO, type KeepGroupId } from '../shared/types';

/** Groups that stay chosen: only ones this site has, and orders only while the users are kept. */
export function allowedKeepData(chosen: readonly KeepGroupId[], available: readonly KeepGroupId[], preserveUsers: boolean): KeepGroupId[] {
  return chosen.filter((g) => available.includes(g) && (preserveUsers || !KEEP_GROUP_INFO[g].needsUsers));
}
