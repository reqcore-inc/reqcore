/**
 * One plain sentence per audit-trail entry, saying who did what.
 *
 * The raw log stores an action, a resource type and some metadata
 * (`status_changed` · `award` · `{ area: 'report', to: 'approved' }`). Shown as
 * is, that reads "award moved" and leaves the reader guessing who did it. A
 * grants workspace reads every entry here as a sentence instead — "Didi
 * approved a report", "The applicant withdrew their application",
 * "Automatic: an eligibility rule moved the application to Declined".
 *
 * The actor is always one of three things:
 *   - a staff member, by name;
 *   - the applicant or grantee, when they acted through their own link
 *     (submitting, editing, withdrawing, signing, reporting);
 *   - "Automatic", for rules, reminders and the retention sweep.
 *
 * Recruiting workspaces keep their existing timeline rendering; callers only
 * use this when `enabled` is true.
 */
export interface ActivityEntryLike {
  action: string
  resourceType: string
  metadata?: Record<string, unknown> | null
  actorId?: string | null
  actorName?: string | null
  actorEmail?: string | null
  /** The applicant's display name (already masked by the server when anonymous). */
  candidateName?: string | null
}

export type ActorKind = 'staff' | 'applicant' | 'grantee' | 'automatic'

export function useActivitySentence() {
  const { t } = useI18n()
  const { mode } = useAwardTerms()
  const { stage: pipelineStage } = usePipelineStages()
  const enabled = computed(() => mode.value === 'grants')

  function actorKind(item: ActivityEntryLike): ActorKind {
    const m = item.metadata ?? {}
    if (item.actorId && (item.actorName || item.actorEmail)) return 'staff'
    if (item.actorId) return 'staff'
    if (m.via === 'portal') return 'grantee'
    if (m.source === 'candidate' || m.withdrawnByApplicant || item.action === 'privacy_notice_accepted') return 'applicant'
    if (typeof m.talentBank === 'string' && m.via !== 'recruiter') return 'applicant'
    return 'automatic'
  }

  /** Who did it, as it should be printed. */
  function actorLabel(item: ActivityEntryLike): string {
    const m = item.metadata ?? {}
    switch (actorKind(item)) {
      case 'staff':
        return item.actorName || item.actorEmail || t('activity.actor.formerStaff')
      case 'grantee': {
        const name = typeof m.signerName === 'string' ? m.signerName : typeof m.submittedByName === 'string' ? m.submittedByName : null
        return name ? t('activity.actor.granteeNamed', { name }) : t('activity.actor.grantee')
      }
      case 'applicant':
        return item.candidateName ? t('activity.actor.applicantNamed', { name: item.candidateName }) : t('activity.actor.applicant')
      default:
        return t('activity.actor.automatic')
    }
  }

  function stageName(m: Record<string, unknown>, side: 'from' | 'to'): string | null {
    const key = m[side] ?? m[`${side}Status`] ?? m[`${side}_status`]
    if (key === undefined || key === null || key === '') return null
    const label = m[`${side}Label`]
    return pipelineStage(String(key), typeof label === 'string' ? label : null).name
  }

  function awardSentence(item: ActivityEntryLike, actor: string): string {
    const m = item.metadata ?? {}
    const to = typeof m.to === 'string' ? m.to : null
    const s = (key: string, params: Record<string, unknown> = {}) => t(`activity.award.${key}`, { actor, ...params })
    switch (m.area) {
      case 'agreement':
        if (item.action === 'created') return s(m.kind === 'amendment' ? 'amendmentDrafted' : 'agreementDrafted')
        if (item.action === 'deleted') return s('agreementDeleted')
        if (m.countersigned) return s('agreementCountersigned')
        if (to === 'sent') return s('agreementSent')
        if (to === 'signed') return s('agreementSigned')
        if (to === 'void') return s('agreementVoided')
        return s('agreementUpdated')
      case 'report':
        if (item.action === 'created') return s('reportAdded')
        if (item.action === 'deleted') return s('reportRemoved')
        if (to === 'submitted') return s('reportSubmitted')
        if (to === 'approved') return s('reportApproved')
        if (to === 'changes_requested') return s('reportChangesRequested')
        if (to === 'waived') return s('reportWaived')
        return s('reportUpdated')
      case 'payments':
        return s('paymentsAdded', { count: Number(m.added ?? 0) })
      case 'payment':
        if (m.removed) return s('paymentRemoved')
        if (to === 'approved') return s('paymentApproved')
        if (to === 'paid') return s('paymentPaid')
        if (to === 'cancelled') return s('paymentCancelled')
        if (to === 'scheduled') return s('paymentRescheduled')
        return s('paymentUpdated')
      case 'portal':
        return m.revoked ? s('portalRevoked') : s('portalSent')
    }
    if (item.action === 'created') return s('created')
    if (item.action === 'deleted') return s('deleted')
    if (item.action === 'status_changed') {
      if (to === 'closed') return s('closed')
      if (to === 'active' && m.from === 'closed') return s('reopened')
      if (to === 'active') return s('activated')
      if (to === 'cancelled') return s('cancelled')
      return s('statusChanged', { status: to ?? '' })
    }
    return s('updated')
  }

  /** The whole sentence, actor included. */
  function sentence(item: ActivityEntryLike): string {
    const m = item.metadata ?? {}
    const actor = actorLabel(item)
    const kind = actorKind(item)
    const s = (key: string, params: Record<string, unknown> = {}) => t(`activity.${key}`, { actor, ...params })

    if (item.resourceType === 'award') return awardSentence(item, actor)

    if (item.resourceType === 'applicationReview') {
      if (item.action === 'scored') return s('review.submitted')
      if (item.action === 'deleted') return s('review.removed')
      if (m.revealedEarly) return s('review.revealed')
      return s('review.panelSet')
    }
    if (item.resourceType === 'interviewScorecard') return item.action === 'scored' ? s('review.submitted') : s('review.panelSet')

    if (item.action === 'privacy_notice_accepted') return s('privacyAccepted')

    if (typeof m.talentBank === 'string') {
      if (m.talentBank === 'consented') return s('talentBank.consented', { months: m.months ?? '' })
      if (m.talentBank === 'renewed') return s('talentBank.renewed', { months: m.months ?? '' })
      return s('talentBank.withdrawn')
    }

    if (item.resourceType === 'candidate') {
      if (item.action === 'deleted' && m.erased) return kind === 'automatic' ? s('candidate.erasedAutomatic') : s('candidate.erased')
      if (item.action === 'created') return s('candidate.added')
      if (item.action === 'deleted') return s('candidate.deleted')
      return s('candidate.updated')
    }

    if (item.resourceType === 'application') {
      if (item.action === 'status_changed') {
        if (m.withdrawnByApplicant) return s('application.withdrew')
        const from = stageName(m, 'from')
        const to = stageName(m, 'to')
        if (kind === 'automatic' && to) return s('application.movedAutomatic', { to })
        if (from && to) return s('application.moved', { from, to })
        if (to) return s('application.movedTo', { to })
      }
      if (item.action === 'created') return kind === 'applicant' ? s('application.submitted') : s('application.added')
      if (item.action === 'updated') return kind === 'applicant' ? s('application.editedByApplicant') : s('application.updated')
      if (item.action === 'comment_added') return s('application.noted')
      if (item.action === 'scored') return s('application.scored')
      if (item.action === 'deleted') return s('application.deleted')
    }

    if (item.resourceType === 'job') {
      if (item.action === 'created' && m.duplicatedFrom) return s('program.duplicated')
      if (item.action === 'created') return s('program.created')
      if (item.action === 'deleted') return s('program.deleted')
      if (item.action === 'status_changed') return s('program.statusChanged', { status: String(m.to ?? m.toStatus ?? '') })
      return s('program.updated')
    }

    if (item.resourceType === 'member' || ['member_invited', 'member_removed', 'member_role_changed'].includes(item.action)) {
      if (item.action === 'member_invited') return s('team.invited')
      if (item.action === 'member_removed' || item.action === 'deleted') return s('team.removed')
      if (item.action === 'member_role_changed' || item.action === 'updated') return s('team.roleChanged')
      return kind === 'automatic' ? t('activity.team.joined') : s('team.added')
    }
    if (item.resourceType === 'organization') return s('settings.updated')
    if (item.resourceType === 'applicationRules') return s('settings.rules')
    if (item.resourceType === 'scorecardTemplate') {
      const name = typeof m.name === 'string' ? m.name : ''
      if (item.action === 'created') return s('settings.rubricCreated', { name })
      if (item.action === 'deleted') return s('settings.rubricDeleted', { name })
      return s('settings.rubricUpdated', { name })
    }
    if (item.resourceType === 'pipelineStage') return s('settings.pipeline')

    if (item.action === 'comment_added') return s('application.noted')
    return s('generic', { what: t(`activity.actions.${['created', 'updated', 'deleted', 'status_changed', 'scored'].includes(item.action) ? item.action : 'updated'}`) })
  }

  return { enabled, actorKind, actorLabel, sentence }
}
