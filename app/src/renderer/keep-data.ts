import { KEEP_GROUP_INFO, type DeployOptions, type KeepGroupId } from '../shared/types';

/** Groups that stay chosen: only ones this site has, and orders only while the users are kept. */
export function allowedKeepData(chosen: readonly KeepGroupId[], available: readonly KeepGroupId[], preserveUsers: boolean): KeepGroupId[] {
  return chosen.filter((g) => available.includes(g) && (preserveUsers || !KEEP_GROUP_INFO[g].needsUsers));
}

/**
 * The switches the publish dialog starts with for a target host: what the last
 * publish there used, or, before the first, users kept and no live data kept.
 */
export function publishChoiceOrDefault(choice: DeployOptions | null | undefined): { preserveUsers: boolean; keepData: KeepGroupId[] } {
  if (!choice) return { preserveUsers: true, keepData: [] };
  return { preserveUsers: choice.preserveUsers, keepData: [...(choice.keepData ?? [])] };
}

/** What to remember of the switches: orders only while the users are kept (a publish refuses the pair otherwise). */
export function rememberedChoice(preserveUsers: boolean, keepData: readonly KeepGroupId[]): DeployOptions {
  const keep = [...new Set(keepData)].filter((g) => preserveUsers || !KEEP_GROUP_INFO[g].needsUsers);
  return { preserveUsers, ...(keep.length ? { keepData: keep } : {}) };
}
