import { isThrowawayHost } from '~~/shared/board-syndication'
import type { SyndicationBlockCode } from '~~/shared/board-syndication'

/**
 * Whether this deployment can send roles to the external job boards.
 *
 * The server is the authority — `checkDeploymentEligibility` refuses on the way
 * into the feed and on the way into the database, and it reads platform
 * variables the browser never sees. This exists so the UI does not offer a
 * choice the server is going to overrule: the syndication checkbox starts
 * unticked and explains itself instead of silently doing nothing.
 *
 * Judged from the address the app was actually served on, which is the one
 * thing the client knows for certain. Build-time config is no help here: the
 * Docker image is built without the Railway environment variables, so a PR
 * preview and production come out of the same build.
 */
export function useBoardSyndication() {
  const { t } = useI18n()
  const requestUrl = useRequestURL()

  const blockedBecause = computed<SyndicationBlockCode | null>(() => {
    // `nuxt dev` is a developer's machine by definition, whatever it is served on.
    if (import.meta.dev) return 'development'
    return isThrowawayHost(requestUrl.host)
  })

  return {
    /** False on localhost and on Railway PR previews. */
    canSyndicateToBoards: computed(() => blockedBecause.value === null),
    /**
     * Why not, translated. The server carries its own English copy of these
     * reasons for the Promote tab, which reports the server's verdict; this one
     * explains a decision the UI is making on its own, so it speaks the
     * recruiter's language.
     */
    syndicationBlockReason: computed(() =>
      blockedBecause.value
        ? t(`dashboard.jobs.new.boardsUnavailable.${blockedBecause.value}`)
        : '',
    ),
  }
}
