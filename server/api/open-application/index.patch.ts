import { and, eq } from 'drizzle-orm'
import { job, orgSettings } from '../../database/schema'
import { parseOpenApplicationUpdate } from '../../utils/schemas/openApplication'
import {
  ackFieldOrDefault,
  getConfiguredAreas,
  getOpenApplicationJob,
  getOpenApplicationSettings,
  syncOpenApplicationAreas,
} from '../../utils/open-application'
import { orgContentLanguage } from '../../utils/emails/org-language'
import { openApplicationCopy } from '../../../shared/open-application'
import { ensureOpenApplicationSectionOnCareerPage } from '../../utils/careerPage'

/**
 * PATCH /api/open-application
 *
 * The settings page's save. Splits across two tables — the job carries whether
 * it is taking applications, `org_settings` carries the policy around it — so
 * both writes happen here rather than making the page know that.
 *
 * All of it in one transaction. The page saves every section at once, and the
 * areas sync is the part that can still refuse the request on business grounds
 * after the other writes would already have landed; splitting them left a
 * half-saved settings page behind an error message.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { job: ['update'] })
  const orgId = session.session.activeOrganizationId

  // `readBody` + parse, not `readValidatedBody`: the latter swallows a thrown
  // `createError` and re-wraps it as a bare 400 "Validation Error", which is
  // exactly the unhelpful message this parser exists to replace.
  const body = parseOpenApplicationUpdate(await readBody(event))

  const openJob = await getOpenApplicationJob(orgId)
  if (!openJob) {
    throw createError({
      statusCode: 404,
      statusMessage: 'This organization has no open application yet.',
    })
  }

  const language = await orgContentLanguage(orgId)
  const copy = openApplicationCopy(language)

  const settingsPatch: Record<string, unknown> = {}
  if (body.ackEnabled !== undefined) settingsPatch.openApplicationAckEnabled = body.ackEnabled
  if (body.alertsEnabled !== undefined) settingsPatch.openApplicationAlertsEnabled = body.alertsEnabled
  if (body.responseDays !== undefined) settingsPatch.openApplicationResponseDays = body.responseDays
  // Empty — or unchanged from the product default — means "use the default",
  // which is a real choice and has to round-trip as NULL rather than as a
  // frozen copy. Compared here rather than on the client because the default
  // depends on the org's content language, which the page does not know.
  if (body.ackSubject !== undefined) {
    settingsPatch.openApplicationAckSubject = ackFieldOrDefault(body.ackSubject, copy.ack.subject)
  }
  if (body.ackBody !== undefined) {
    settingsPatch.openApplicationAckBody = ackFieldOrDefault(body.ackBody, copy.ack.body)
  }

  // Pausing closes the job rather than deleting anything: the pipeline, the
  // applications already in it and the consents behind them all survive, and
  // turning it back on restores the career-page button unchanged.
  const status = body.enabled === undefined
    ? null
    : body.enabled ? 'open' as const : 'closed' as const
  const statusChanged = status !== null && status !== openJob.status

  await db.transaction(async (tx) => {
    // Areas first: the one write that can still throw a 422 of its own.
    if (body.areas) {
      await syncOpenApplicationAreas({
        organizationId: orgId,
        actorId: session.user.id,
        areas: body.areas,
        language,
        tx,
      })
    }

    if (statusChanged) {
      await tx.update(job)
        .set({ status, updatedAt: new Date() })
        .where(and(eq(job.id, openJob.id), eq(job.organizationId, orgId)))
    }

    if (Object.keys(settingsPatch).length > 0) {
      await tx.insert(orgSettings)
        .values({ organizationId: orgId, ...settingsPatch })
        .onConflictDoUpdate({
          target: orgSettings.organizationId,
          set: { ...settingsPatch, updatedAt: new Date() },
        })
    }
  })

  if (statusChanged) {
    await recordActivity({
      organizationId: orgId,
      actorId: session.user.id,
      action: 'updated',
      resourceType: 'job',
      resourceId: openJob.id,
      metadata: { openApplication: status },
    })

    // Switching back on puts the career-page block back if it was taken off
    // in between. Only on the transition: a recruiter who deleted the block
    // on purpose and then saves this page with nothing changed must not
    // find it re-added.
    if (status === 'open') await ensureOpenApplicationSectionOnCareerPage(orgId)
  }

  const [areas, settings, updated] = await Promise.all([
    getConfiguredAreas(orgId),
    getOpenApplicationSettings(orgId, language),
    getOpenApplicationJob(orgId),
  ])

  return { job: updated, areas, settings }
})
