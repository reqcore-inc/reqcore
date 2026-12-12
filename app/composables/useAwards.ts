/**
 * The workspace's vocabulary: grants wording or recruiting wording. Used across
 * the whole app, so it stays in the AGPL core; the award-management screens
 * (agreements, payments, reports) and their API helpers live in the Enterprise
 * Edition, in ee/app/composables/useAwardDetail.ts.
 */
import { grantsStageLabelKey, workspaceWordingKey, type WorkspaceMode } from '~~/shared/awards'

/** Term keys under `awards.terms.<mode>.*` in the locale files. */
export type AwardTerm =
  | 'award' | 'awards' | 'recipient' | 'agreement' | 'payments' | 'report' | 'reports'
  | 'closeout' | 'program' | 'programs' | 'applicants' | 'decisionStage'

/**
 * Labels that change with the workspace: "award / grantee / report" in a
 * grants workspace, "offer / new hire / check-in" in a recruiting one.
 */
export function useAwardTerms() {
  const { t, te } = useI18n()
  const { settings } = useOrgSettings()
  const mode = computed<WorkspaceMode>(() => settings.value?.workspaceMode ?? 'recruiting')
  // Award management is an Enterprise Edition module: a Community build has no
  // award screens, so it reads as off whatever the stored setting says.
  const { isEnterprise } = useEdition()
  const awardsEnabled = computed(() => isEnterprise && (settings.value?.awardsEnabled ?? false))
  const term = (key: AwardTerm) => t(`awards.terms.${mode.value}.${key}`)

  // Locales other than en/nb have no award copy yet and fall back to English,
  // the same as every other award string.
  const has = (key: string) => te(key) || te(key, 'en')
  const translate = t as unknown as (key: string, ...args: unknown[]) => string

  /**
   * `t()` for a string that reads differently in a grants workspace: "New
   * Job" becomes "New programme", "Search candidates" becomes "Search
   * applicants". Takes the same arguments as `t()`. Recruiting mode always
   * renders the original key, so it looks exactly as before.
   */
  const tw = (key: string, ...args: unknown[]) => translate(workspaceWordingKey(mode.value, key, has), ...args)

  /** A pipeline stage's display name: untouched defaults read Review / Shortlisted / Awarded in grants mode. */
  const stageName = (storedName: string) => {
    const key = grantsStageLabelKey(mode.value, storedName)
    return key && has(key) ? t(key) : storedName
  }

  return { mode, awardsEnabled, term, tw, stageName }
}
