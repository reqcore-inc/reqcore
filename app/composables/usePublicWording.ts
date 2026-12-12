import { workspaceWordingKey, type WorkspaceMode } from '~~/shared/awards'

/**
 * `t()` for the public job pages, worded for the workspace that published the
 * page: a grants workspace's programme reads "Apply for this grant", not
 * "Apply for this job".
 *
 * The dashboard's `useAwardTerms().tw` reads the signed-in member's org
 * settings; an applicant has none, so the mode comes from the public job
 * payload (`workspaceMode`) instead. Overrides live under the same
 * `awards.terms.grants.ui.*` keys, and recruiting mode always renders the
 * original key.
 */
export function usePublicWording(mode: MaybeRefOrGetter<WorkspaceMode | null | undefined>) {
  const { t, te } = useI18n()
  const isGrants = computed(() => toValue(mode) === 'grants')
  const has = (key: string) => te(key) || te(key, 'en')
  const translate = t as unknown as (key: string, ...args: unknown[]) => string
  /** The key to render, for `<i18n-t :keypath>` where `tw()` can't be used. */
  const wordingKey = (key: string) => workspaceWordingKey(isGrants.value ? 'grants' : 'recruiting', key, has)
  const tw = (key: string, ...args: unknown[]) => translate(wordingKey(key), ...args)
  return { isGrants, tw, wordingKey }
}
