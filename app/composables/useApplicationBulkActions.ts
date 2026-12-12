import {
  countSkipsByReason,
  type BulkActionResult,
  type BulkSkipReason,
} from '~~/shared/bulk-actions'

/**
 * The bulk actions on the applications table: move a selection into a stage
 * (which "Reject" is a shortcut for) and email a selection.
 *
 * Both endpoints are partial — they apply what they can and report the rest
 * (see shared/bulk-actions.ts). The reporting lives here so every caller says
 * the same thing about a half-applied batch: a result toast for what happened,
 * and a second, longer-lived warning naming what didn't and why. Silently
 * showing "moved 20" when four were skipped is how a recruiter ends up
 * believing candidates were told something they weren't.
 */
export function useApplicationBulkActions() {
  const { t } = useI18n()
  const toast = useToast()
  const { handlePreviewReadOnlyError } = usePreviewReadOnly()

  const isMoving = ref(false)
  const isEmailing = ref(false)

  const SKIP_REASON_KEYS: Record<BulkSkipReason, string> = {
    not_found: 'dashboard.applications.bulk.skipNotFound',
    stage_unavailable: 'dashboard.applications.bulk.skipStageUnavailable',
    unchanged: 'dashboard.applications.bulk.skipUnchanged',
    no_email: 'dashboard.applications.bulk.skipNoEmail',
    plan_limit: 'dashboard.applications.bulk.skipPlanLimit',
    rate_limited: 'dashboard.applications.bulk.skipRateLimited',
    send_failed: 'dashboard.applications.bulk.skipSendFailed',
  }

  function reportSkips(result: BulkActionResult) {
    if (result.skipped.length === 0) return
    const reasons = countSkipsByReason(result.skipped)
      .map(({ reason, count }) => t(SKIP_REASON_KEYS[reason], { n: count }, count))
    toast.add({
      type: 'warning',
      title: t('dashboard.applications.bulk.skippedTitle', { n: result.skipped.length }, result.skipped.length),
      message: reasons.join(' · '),
      duration: 10_000,
    })
  }

  /**
   * Move `applicationIds` into `status`. `stageName` is only used for the
   * toast — the server resolves the stage itself.
   */
  async function moveMany(applicationIds: string[], status: string, stageName: string): Promise<BulkActionResult | null> {
    if (applicationIds.length === 0 || isMoving.value) return null
    isMoving.value = true
    try {
      const result = await $fetch<BulkActionResult>('/api/applications/bulk-status', {
        method: 'POST',
        body: { applicationIds, status },
      })
      if (result.succeeded > 0) {
        toast.add({
          type: 'success',
          title: t('dashboard.applications.bulk.movedToast', { n: result.succeeded, stage: stageName }, result.succeeded),
        })
      }
      reportSkips(result)
      return result
    }
    catch (err: any) {
      if (handlePreviewReadOnlyError(err)) return null
      toast.error(t('dashboard.applications.bulk.errMove'), {
        message: err?.data?.statusMessage,
        statusCode: err?.data?.statusCode,
      })
      return null
    }
    finally {
      isMoving.value = false
    }
  }

  /** Send one message, rendered per recipient, to `applicationIds`. */
  async function emailMany(applicationIds: string[], subject: string, body: string): Promise<BulkActionResult | null> {
    if (applicationIds.length === 0 || isEmailing.value) return null
    isEmailing.value = true
    try {
      const result = await $fetch<BulkActionResult>('/api/candidate-messages/bulk-send', {
        method: 'POST',
        body: { applicationIds, subject, body },
      })
      if (result.succeeded > 0) {
        toast.add({
          type: 'success',
          title: t('dashboard.applications.bulk.emailedToast', { n: result.succeeded }, result.succeeded),
        })
      }
      reportSkips(result)
      return result
    }
    catch (err: any) {
      if (handlePreviewReadOnlyError(err)) return null
      toast.error(t('dashboard.applications.bulk.errEmail'), {
        message: err?.data?.statusMessage,
        statusCode: err?.data?.statusCode,
      })
      return null
    }
    finally {
      isEmailing.value = false
    }
  }

  return { isMoving, isEmailing, moveMany, emailMany }
}
