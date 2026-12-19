/**
 * True when a running production site renders a page again in the background
 * (after its revalidate time or a change notification), as opposed to during
 * `next build` or `next dev`. A failed WordPress or GitHub fetch then throws,
 * so Next.js keeps serving the last good page and tries again later, instead
 * of caching a page built from the approved copy alone.
 */
export function rerenderingLivePage(): boolean {
  return process.env.NODE_ENV === "production" && process.env.NEXT_PHASE !== "phase-production-build";
}
