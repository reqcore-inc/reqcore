/**
 * Surface classes for a note and for the note composer. A private note is
 * tinted amber everywhere it appears, so the colour alone tells a reader
 * that nobody else can see it.
 */
const TEAM_SURFACE = 'border-surface-200/80 bg-white shadow-surface-900/[0.03] dark:border-surface-800/60 dark:bg-surface-900 dark:shadow-none'
const PRIVATE_SURFACE = 'border-warning-200 bg-warning-50/70 shadow-warning-900/[0.04] dark:border-warning-800/50 dark:bg-warning-950/50 dark:shadow-none'

export function noteSurfaceClass(isPrivate: boolean | null | undefined): string {
  return isPrivate ? PRIVATE_SURFACE : TEAM_SURFACE
}
