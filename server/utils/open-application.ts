/**
 * ─────────────────────────────────────────────
 * Open applications — provisioning, routing, alerts
 * ─────────────────────────────────────────────
 *
 * The order of the exports here is the order the feature has to be built in,
 * and it is not the order it is sold in. Provisioning comes first, and
 * provisioning means: the job, its form, a pipeline stage per area of
 * interest, and an automation rule that files each arrival into its stage —
 * plus the acknowledgement that goes back to the candidate. The career-page
 * button comes last — put on the page automatically once everything behind it
 * exists — because an always-open form pointed at a pipeline nobody triages is
 * not a feature, it is a pile of CVs the customer will resent us for.
 *
 * See shared/open-application.ts for the model and the legal basis.
 */
import { and, desc, eq, gt, inArray, isNull, notInArray } from 'drizzle-orm'
import {
  application,
  applicationRule,
  candidate,
  careerPage,
  job,
  jobQuestion,
  openApplicationAlert,
  organization,
  orgSettings,
  pipelineStage,
  questionResponse,
} from '../database/schema'
import { appBaseUrl } from './appUrl'
import { listAllPipelineStages } from './pipelineStages'
// Deliberately NOT importing server/utils/talent-bank: that module asks this
// one for a candidate's areas of interest when it ranks talent-bank
// suggestions, and a cycle between the two would work only by accident of
// module-evaluation order. The two things this needs from over there — the
// retention settings and the manage-link token — are one query and one helper,
// taken from their own sources instead.
import { generateTalentBankToken } from './talent-bank-token'
import { sendOpenApplicationAckEmail, sendOpenApplicationRoleAlertEmail } from './email'
import { generateJobSlug } from './slugify'
import { ensureOpenApplicationSectionOnCareerPage } from './careerPage'
import { chosenOrgContentLanguage, orgContentLanguage } from './emails/org-language'
import { stageKeysInCategories } from './pipelineStages'
import { uniqueStageKey } from '../../shared/pipeline-stages'
import { TALENT_BANK_MONTHS_DEFAULT } from '../../shared/talent-bank'
import { DEFAULT_CONTENT_LANGUAGE, type ContentLanguage } from '../../shared/content-language'
import type { OpenApplicationCopy } from '../../shared/open-application'
import {
  OPEN_APPLICATION_DEFAULT_RESPONSE_DAYS,
  OPEN_APPLICATION_LIMITS,
  OPEN_APPLICATION_QUESTION_KEYS,
  matchingAreas,
  normalizeAreas,
  openApplicationCopy,
  renderAckTemplate,
} from '../../shared/open-application'

// ─── Reading ─────────────────────────────────────────────────────

const JOB_COLUMNS = {
  id: true,
  title: true,
  slug: true,
  description: true,
  status: true,
  kind: true,
  visibility: true,
  hasCustomPipeline: true,
  resumeRequirement: true,
  createdAt: true,
} as const

export type OpenApplicationJob = {
  id: string
  title: string
  slug: string
  description: string | null
  status: string
  kind: string
  visibility: string
  hasCustomPipeline: boolean
  resumeRequirement: 'hidden' | 'optional' | 'required'
  createdAt: Date
}

/** The org's open-application job, or null when it has never been set up. */
export async function getOpenApplicationJob(organizationId: string): Promise<OpenApplicationJob | null> {
  const row = await db.query.job.findFirst({
    where: and(eq(job.organizationId, organizationId), eq(job.kind, 'open_application')),
    columns: JOB_COLUMNS,
  })
  return (row as OpenApplicationJob | undefined) ?? null
}

export interface OpenApplicationSettings {
  ackEnabled: boolean
  ackSubject: string
  ackBody: string
  responseDays: number
  alertsEnabled: boolean
  /**
   * The talent-bank switch and period, read here rather than through
   * `getTalentBankSettings` — see the import note above. They belong in this
   * shape anyway: on an open application the talent bank is not an adjacent
   * feature, it is the legal basis and the retention clock, and every caller
   * that wants one of these wants the other in the same breath.
   */
  talentBankEnabled: boolean
  retentionMonths: number
  /**
   * True when the subject and body above are the product default rather than
   * something the org wrote. The settings page needs this to know whether an
   * unchanged field should round-trip as NULL — it cannot tell by comparing
   * against a constant, because the default depends on the org's language.
   */
  ackIsDefault: boolean
}

/**
 * Org policy around the open application, with the product defaults filled in.
 *
 * `language` decides which default acknowledgement is filled in. Left out, it
 * is read from the organization — every caller that sends the mail or renders
 * the editor wants the org's own language, and none of them has a request
 * locale worth trusting for it.
 */
export async function getOpenApplicationSettings(
  organizationId: string,
  language?: ContentLanguage,
): Promise<OpenApplicationSettings> {
  const [row, resolved] = await Promise.all([
    db.query.orgSettings.findFirst({
      where: eq(orgSettings.organizationId, organizationId),
      columns: {
        openApplicationAckEnabled: true,
        openApplicationAckSubject: true,
        openApplicationAckBody: true,
        openApplicationResponseDays: true,
        openApplicationAlertsEnabled: true,
        talentBankEnabled: true,
        talentBankMonths: true,
      },
    }),
    language ? Promise.resolve(language) : orgContentLanguage(organizationId),
  ])
  const copy = openApplicationCopy(resolved)
  // `||` and not `??`: an empty string is a field the recruiter cleared, and
  // an acknowledgement with no subject is worse than the default one.
  const ackSubject = row?.openApplicationAckSubject?.trim() || copy.ack.subject
  const ackBody = row?.openApplicationAckBody?.trim() || copy.ack.body
  return {
    ackEnabled: row?.openApplicationAckEnabled ?? true,
    ackSubject,
    ackBody,
    responseDays: row?.openApplicationResponseDays ?? OPEN_APPLICATION_DEFAULT_RESPONSE_DAYS,
    alertsEnabled: row?.openApplicationAlertsEnabled ?? true,
    talentBankEnabled: row?.talentBankEnabled ?? false,
    retentionMonths: row?.talentBankMonths ?? TALENT_BANK_MONTHS_DEFAULT,
    ackIsDefault: ackSubject === copy.ack.subject && ackBody === copy.ack.body,
  }
}

/**
 * Store `null` for an acknowledgement field the recruiter left at the product
 * default, so the wording keeps improving with the product — and so an org
 * that later changes its content language gets the default in the new one
 * instead of a frozen copy of the old.
 */
export function ackFieldOrDefault(
  value: string | null | undefined,
  fallback: string,
): string | null {
  const trimmed = value?.trim()
  if (!trimmed || trimmed === fallback) return null
  return trimmed
}

/** The candidate's own withdraw/renew link. Mirrors `talentBankManageUrl`. */
function manageUrl(candidateId: string): string {
  return `${appBaseUrl()}/talent-bank/${encodeURIComponent(generateTalentBankToken(candidateId, env.BETTER_AUTH_SECRET))}`
}

/**
 * The areas question row for an open-application job, or null.
 *
 * Looked up by `key`, never by label — the recruiter is free to rename it into
 * their own language, and everything downstream (routing, alerts, the
 * dashboard) would break the moment they did.
 */
export async function getAreasQuestion(organizationId: string, jobId: string) {
  return db.query.jobQuestion.findFirst({
    where: and(
      eq(jobQuestion.organizationId, organizationId),
      eq(jobQuestion.jobId, jobId),
      eq(jobQuestion.key, OPEN_APPLICATION_QUESTION_KEYS.areas),
    ),
    columns: { id: true, label: true, options: true, required: true },
  })
}

/** The areas an org currently offers on its open application. */
export async function getConfiguredAreas(organizationId: string): Promise<string[]> {
  const openJob = await getOpenApplicationJob(organizationId)
  if (!openJob) return []
  const question = await getAreasQuestion(organizationId, openJob.id)
  return normalizeAreas(question?.options ?? [])
}

// ─── Provisioning ────────────────────────────────────────────────

export interface ProvisionResult {
  job: OpenApplicationJob
  areas: string[]
  /** False when the org already had one and nothing was created. */
  created: boolean
}

/**
 * Set an organization up with an open application, end to end.
 *
 * Everything a recruiter would otherwise have to assemble by hand is created
 * in one transaction: the job, the three questions, a pipeline stage per area
 * and a rule that routes each area into its stage. The triage story has to be
 * true on day one — a customer who switches this on and finds one undifferen-
 * tiated inbox has been handed work, not a tool.
 *
 * Idempotent by the unique index on (organization_id) where kind =
 * 'open_application': a double submit gets the existing job back rather than a
 * second one.
 */
export async function provisionOpenApplication(params: {
  organizationId: string
  actorId: string
  areas?: readonly string[]
  /**
   * Language to seed in when the organization has not chosen a content
   * language of its own — the caller's best guess, normally the locale of the
   * dashboard the admin clicked the button in. An org that HAS chosen one gets
   * that, whatever is passed here.
   */
  language?: ContentLanguage
}): Promise<ProvisionResult> {
  const existing = await getOpenApplicationJob(params.organizationId)
  if (existing) {
    return { job: existing, areas: await getConfiguredAreas(params.organizationId), created: false }
  }

  const chosenLanguage = await chosenOrgContentLanguage(params.organizationId)
  const language = chosenLanguage ?? params.language ?? DEFAULT_CONTENT_LANGUAGE
  const copy = openApplicationCopy(language)
  const areas = normalizeAreas(params.areas ?? copy.areas)
  if (!areas.length) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Add at least one area of interest before opening applications.',
      data: { field: 'areas' },
    })
  }

  const org = await db.query.organization.findFirst({
    where: eq(organization.id, params.organizationId),
    columns: { id: true, name: true, slug: true },
  })
  if (!org) throw createError({ statusCode: 404, statusMessage: 'Organization not found' })

  // Consent is the only lawful basis available here (see the module header in
  // shared/open-application.ts), and the talent bank is where that consent is
  // recorded and expires. Switching it on is therefore part of setting this
  // up, not a prerequisite the admin has to discover — but it is switched on
  // by an explicit act of theirs, on a page that says so.
  const settings = await getOpenApplicationSettings(params.organizationId)
  if (!settings.talentBankEnabled) {
    await db.insert(orgSettings)
      .values({
        organizationId: params.organizationId,
        talentBankEnabled: true,
        talentBankMonths: TALENT_BANK_MONTHS_DEFAULT,
      })
      .onConflictDoUpdate({
        target: orgSettings.organizationId,
        set: { talentBankEnabled: true, updatedAt: new Date() },
      })
  }

  // The id is minted here so the slug can carry its short suffix, the same way
  // the job wizard does it — one open application per org still has to sit in
  // a slug namespace shared with every other org's.
  const jobId = crypto.randomUUID()

  const created = await db.transaction(async (tx) => {
    const [row] = await tx.insert(job).values({
      id: jobId,
      organizationId: params.organizationId,
      kind: 'open_application',
      title: copy.jobTitle,
      // The slug stays English on purpose: it is a permanent public URL the
      // org pastes into signatures and newsletters, and it must not depend on
      // a content language that can be changed afterwards.
      slug: generateJobSlug(`${org.name} open application`, jobId),
      description: copy.jobDescription,
      // Always open, never expires: that is the whole promise of the thing.
      // `validThrough` stays null, which also keeps it out of every feed
      // eligibility check that reads a closing date.
      status: 'open',
      visibility: 'public',
      // Reachable and applicable, but never syndicated. An aggregator that
      // ingested this would list "Open application" as a vacancy in a town.
      distributeToBoards: false,
      // A speculative application with no CV is a name and an email address —
      // nothing a recruiter can act on in six months' time.
      resumeRequirement: 'required',
      requireCoverLetter: false,
      phoneRequirement: 'optional',
      // Its own pipeline, because its stages are role families rather than
      // steps towards one hire, and those must not leak into every real job.
      hasCustomPipeline: true,
      publishedAt: new Date(),
    }).returning()
    if (!row) throw createError({ statusCode: 500, statusMessage: 'Failed to create the open application' })

    await createAreaStagesAndRules(tx, {
      organizationId: params.organizationId,
      jobId: row.id,
      areas,
      copy,
      questionsFirst: true,
    })

    return row
  })

  // Record the language everything above was written in, when the org had not
  // chosen one. It now has candidate-facing content in this language, and the
  // acknowledgement's default is resolved from this column at send time — left
  // unset, a Norwegian form would be answered by an English auto-reply.
  if (!chosenLanguage) {
    await db.insert(careerPage)
      .values({ organizationId: params.organizationId, contentLanguage: language })
      .onConflictDoUpdate({
        target: careerPage.organizationId,
        set: { contentLanguage: language, updatedAt: new Date() },
      })
  }

  // The door. The form is live from this moment, so the career page gets its
  // open-application block now rather than when somebody remembers the
  // builder — see ensureOpenApplicationSectionOnCareerPage for what it touches.
  const careerBlock = await ensureOpenApplicationSectionOnCareerPage(params.organizationId)

  await recordActivity({
    organizationId: params.organizationId,
    actorId: params.actorId,
    action: 'created',
    resourceType: 'job',
    resourceId: created.id,
    metadata: { kind: 'open_application', areas: areas.length },
  })
  logInfo('open_application.provisioned', {
    org_id: params.organizationId,
    job_id: created.id,
    area_count: areas.length,
    career_block_added: careerBlock.addedToPublished || careerBlock.addedToDraft,
  })

  return {
    job: created as unknown as OpenApplicationJob,
    areas,
    created: true,
  }
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/**
 * Create the form questions (first time only), then a stage and a routing rule
 * for every area that does not have one yet.
 *
 * Removing an area from the list deliberately leaves its stage and rule alone.
 * Applications are sitting in that stage; deleting it means moving people
 * somewhere, and that decision — with its audit trail and its rule
 * re-pointing — already has a home in the pipeline editor. Here it would be a
 * silent side effect of editing a text field.
 */
async function createAreaStagesAndRules(tx: Tx, params: {
  organizationId: string
  jobId: string
  areas: string[]
  copy: OpenApplicationCopy
  questionsFirst: boolean
}): Promise<{ areasQuestionId: string }> {
  const { organizationId, jobId, areas, copy } = params

  let areasQuestionId: string
  if (params.questionsFirst) {
    const inserted = await tx.insert(jobQuestion).values([
      {
        organizationId,
        jobId,
        key: OPEN_APPLICATION_QUESTION_KEYS.areas,
        type: 'multi_select',
        label: copy.questions.areas.label,
        description: copy.questions.areas.description,
        required: true,
        options: areas,
        displayOrder: 0,
      },
      {
        organizationId,
        jobId,
        key: OPEN_APPLICATION_QUESTION_KEYS.location,
        type: 'short_text',
        label: copy.questions.location.label,
        description: copy.questions.location.description,
        required: false,
        displayOrder: 1,
      },
      {
        organizationId,
        jobId,
        key: OPEN_APPLICATION_QUESTION_KEYS.startDate,
        type: 'date',
        label: copy.questions.startDate.label,
        description: copy.questions.startDate.description,
        required: false,
        displayOrder: 2,
      },
    ]).returning({ id: jobQuestion.id, key: jobQuestion.key })
    const found = inserted.find(q => q.key === OPEN_APPLICATION_QUESTION_KEYS.areas)
    if (!found) throw createError({ statusCode: 500, statusMessage: 'Failed to create the open application form' })
    areasQuestionId = found.id
  }
  else {
    const question = await tx.query.jobQuestion.findFirst({
      where: and(
        eq(jobQuestion.organizationId, organizationId),
        eq(jobQuestion.jobId, jobId),
        eq(jobQuestion.key, OPEN_APPLICATION_QUESTION_KEYS.areas),
      ),
      columns: { id: true },
    })
    if (!question) throw createError({ statusCode: 409, statusMessage: 'This open application has no areas question' })
    areasQuestionId = question.id
  }

  const allStages = await listAllPipelineStages(organizationId, tx)
  const taken = new Set(allStages.map(s => s.key))
  const ownStages = allStages.filter(s => s.jobId === jobId)
  const byName = new Map(ownStages.map(s => [s.name.trim().toLowerCase(), s]))

  const existingRules = await tx
    .select({ id: applicationRule.id, name: applicationRule.name })
    .from(applicationRule)
    .where(and(eq(applicationRule.organizationId, organizationId), eq(applicationRule.jobId, jobId)))
  const ruleNames = new Set(existingRules.map(r => r.name.trim().toLowerCase()))

  let order = ownStages.length
  for (const area of areas) {
    if (byName.has(area.trim().toLowerCase())) continue

    const key = uniqueStageKey(area, taken)
    taken.add(key)
    await tx.insert(pipelineStage).values({
      organizationId,
      jobId,
      key,
      name: area,
      // A role family is somewhere a candidate waits, not an outcome. `new`
      // and `rejected` are reserved for the system stages, and `hired` would
      // count these people as hires on every dashboard in the product.
      category: 'in_progress',
      color: 'violet',
      displayOrder: order++,
      isSystem: false,
    })

    const ruleName = copy.routeRuleName(area)
    if (ruleNames.has(ruleName.trim().toLowerCase())) continue
    ruleNames.add(ruleName.trim().toLowerCase())
    await tx.insert(applicationRule).values({
      organizationId,
      jobId,
      name: ruleName,
      // `any`, with a single condition: the recruiter can add a second area to
      // the same rule later without first having to understand the difference.
      matchType: 'any',
      action: key,
      enabled: true,
      conditions: [{ questionId: areasQuestionId, operator: 'includes_any', value: [area] }],
      displayOrder: order,
    })
  }

  return { areasQuestionId }
}

/**
 * Update the areas an open application offers: rewrite the question's options,
 * then add a stage and a routing rule for anything new.
 *
 * A no-op when the list is unchanged, which matters more than it looks. The
 * settings page saves every field at once, so an unguarded sync would write
 * the same options and an "areas updated" activity entry every time somebody
 * ticked the alerts box — and, worse, would recreate a stage the recruiter had
 * just deleted from the pipeline while leaving its area in the list.
 *
 * Returns the normalized list actually stored.
 */
export async function syncOpenApplicationAreas(params: {
  organizationId: string
  actorId: string
  areas: readonly string[]
  language?: ContentLanguage
  /** Join a caller's transaction so a wider save stays all-or-nothing. */
  tx?: Tx
}): Promise<string[]> {
  const openJob = await getOpenApplicationJob(params.organizationId)
  if (!openJob) {
    throw createError({ statusCode: 404, statusMessage: 'This organization has no open application' })
  }

  const areas = normalizeAreas(params.areas)
  if (!areas.length) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Keep at least one area of interest — the form cannot ask an empty question.',
      data: { field: 'areas' },
    })
  }

  const current = await getConfiguredAreas(params.organizationId)
  if (current.length === areas.length && current.every((a, i) => a === areas[i])) return areas

  const copy = openApplicationCopy(params.language ?? await orgContentLanguage(params.organizationId))

  const write = async (tx: Tx) => {
    await tx.update(jobQuestion)
      .set({ options: areas, updatedAt: new Date() })
      .where(and(
        eq(jobQuestion.organizationId, params.organizationId),
        eq(jobQuestion.jobId, openJob.id),
        eq(jobQuestion.key, OPEN_APPLICATION_QUESTION_KEYS.areas),
      ))

    await createAreaStagesAndRules(tx, {
      organizationId: params.organizationId,
      jobId: openJob.id,
      areas,
      copy,
      questionsFirst: false,
    })
  }

  if (params.tx) await write(params.tx)
  else await db.transaction(write)

  await recordActivity({
    organizationId: params.organizationId,
    actorId: params.actorId,
    action: 'updated',
    resourceType: 'job',
    resourceId: openJob.id,
    metadata: { openApplication: 'areas', areas: areas.length },
  })
  return areas
}

// ─── Candidate areas ─────────────────────────────────────────────

/**
 * The areas each of the given candidates asked about on their open
 * application, most recent answer winning.
 *
 * One query for the whole set rather than one per candidate: this feeds the
 * talent-bank suggestion panel, which already loads every banked candidate at
 * once and would otherwise turn into a few hundred round trips.
 */
export async function candidateAreasByCandidate(
  organizationId: string,
  candidateIds: readonly string[],
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>()
  if (!candidateIds.length) return out

  const openJob = await getOpenApplicationJob(organizationId)
  if (!openJob) return out
  const question = await getAreasQuestion(organizationId, openJob.id)
  if (!question) return out

  const rows = await db
    .select({
      candidateId: application.candidateId,
      value: questionResponse.value,
      createdAt: application.createdAt,
    })
    .from(questionResponse)
    .innerJoin(application, eq(application.id, questionResponse.applicationId))
    .where(and(
      eq(questionResponse.organizationId, organizationId),
      eq(questionResponse.questionId, question.id),
      inArray(application.candidateId, [...candidateIds]),
    ))
    .orderBy(desc(application.createdAt))

  for (const row of rows) {
    if (out.has(row.candidateId)) continue // newest wins
    const value = Array.isArray(row.value) ? row.value.map(String) : typeof row.value === 'string' ? [row.value] : []
    out.set(row.candidateId, normalizeAreas(value))
  }
  return out
}

export interface AreaWaitingCount {
  area: string
  /** Candidates on file who chose this area and are not in a rejected stage. */
  waiting: number
}

export interface OpenApplicationWaiting {
  byArea: AreaWaitingCount[]
  /**
   * Distinct people waiting, which is NOT the sum of `byArea`.
   *
   * The areas question is a multi-select and the form asks candidates to
   * choose everything that fits, so one person routinely sits in three or four
   * buckets. Summing the buckets was inflating the headline count several-fold
   * — the one number the whole feature is judged on.
   */
  total: number
}

/**
 * "Candidates waiting by area" — the number the dashboard shows and the number
 * the pitch rests on.
 *
 * Counts distinct candidates, not applications: someone who sent an open
 * application twice is one person waiting. Two exclusions, both so the number
 * means what a recruiter reads it to mean:
 *
 *  - anyone whose consent has run out, because they are no longer legitimately
 *    in the bank and counting them would overstate what the org has;
 *  - anyone already decided on — rejected or hired. "Waiting" is a queue of
 *    people you still owe an answer to, and someone you turned down last
 *    spring is not in it.
 */
export async function openApplicationWaitingByArea(organizationId: string): Promise<OpenApplicationWaiting> {
  const openJob = await getOpenApplicationJob(organizationId)
  if (!openJob) return { byArea: [], total: 0 }
  const question = await getAreasQuestion(organizationId, openJob.id)
  if (!question) return { byArea: [], total: 0 }

  const areas = normalizeAreas(question.options ?? [])
  const now = new Date()

  const rows = await db
    .selectDistinct({
      candidateId: application.candidateId,
      value: questionResponse.value,
    })
    .from(questionResponse)
    .innerJoin(application, eq(application.id, questionResponse.applicationId))
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .where(and(
      eq(questionResponse.organizationId, organizationId),
      eq(questionResponse.questionId, question.id),
      isNull(candidate.quarantinedAt),
      gt(candidate.talentBankExpiresAt, now),
      // Resolved through the stage *category* rather than the literal keys, so
      // an org that renamed or added closing stages still gets a true number.
      notInArray(application.status, stageKeysInCategories(organizationId, ['rejected', 'hired'])),
    ))

  const counts = new Map<string, Set<string>>(areas.map(area => [area.toLowerCase(), new Set<string>()]))
  const everyone = new Set<string>()
  for (const row of rows) {
    const chosen = Array.isArray(row.value) ? row.value.map(String) : []
    for (const area of chosen) {
      const bucket = counts.get(area.trim().toLowerCase())
      // An answer to an area the org has since removed is dropped rather than
      // shown: it is a bucket nobody can act on any more.
      if (!bucket) continue
      bucket.add(row.candidateId)
      everyone.add(row.candidateId)
    }
  }

  return {
    byArea: areas.map(area => ({ area, waiting: counts.get(area.toLowerCase())?.size ?? 0 })),
    total: everyone.size,
  }
}

// ─── Acknowledgement ─────────────────────────────────────────────

/**
 * The reply an open applicant gets immediately. Best-effort: a transport
 * failure is logged, never surfaced to the candidate, and never rolls back an
 * application that was accepted.
 */
export async function sendOpenApplicationAcknowledgement(params: {
  organizationId: string
  organizationName: string
  candidateFirstName: string
  candidateName: string
  candidateEmail: string
  areas: string[]
}): Promise<boolean> {
  const settings = await getOpenApplicationSettings(params.organizationId)
  if (!settings.ackEnabled) return false

  const values = {
    candidateFirstName: params.candidateFirstName,
    candidateName: params.candidateName,
    organizationName: params.organizationName,
    areas: params.areas.length ? params.areas.join(', ') : 'the areas you selected',
    responseDays: String(settings.responseDays),
    retentionMonths: String(settings.retentionMonths),
  }

  try {
    await sendOpenApplicationAckEmail({
      to: params.candidateEmail,
      subject: renderAckTemplate(settings.ackSubject, values),
      body: renderAckTemplate(settings.ackBody, values),
      organizationName: params.organizationName,
    })
    return true
  }
  catch (err) {
    logWarn('open_application.ack_email_failed', {
      org_id: params.organizationId,
      error_message: err instanceof Error ? err.message : String(err),
    })
    return false
  }
}

// ─── Alerts ──────────────────────────────────────────────────────

export interface AlertResult {
  sent: number
  skipped: number
  failed: number
}

/**
 * Tell open applicants that a role opened in an area they asked about.
 *
 * This is the step that turns the career-page block from a mailbox into a
 * channel — it is the only moment the organization gives something back for
 * the consent it collected. Called after a role goes open, and safe to call
 * again: `open_application_alert` makes each (job, candidate) pair send once.
 *
 * Deliberately narrow about who it mails:
 *  - only candidates whose talent-bank consent is still live, because that
 *    consent is the permission to write to them at all;
 *  - only areas the role actually matches, so the mail stays worth opening;
 *  - never the applicants of the role itself — they already applied.
 */
export async function alertOpenApplicantsOfNewJob(params: {
  organizationId: string
  jobId: string
}): Promise<AlertResult> {
  const empty: AlertResult = { sent: 0, skipped: 0, failed: 0 }

  const settings = await getOpenApplicationSettings(params.organizationId)
  if (!settings.alertsEnabled) return empty

  const openJob = await getOpenApplicationJob(params.organizationId)
  if (!openJob) return empty

  const target = await db.query.job.findFirst({
    where: and(eq(job.id, params.jobId), eq(job.organizationId, params.organizationId)),
    columns: {
      id: true, title: true, slug: true, status: true, kind: true, visibility: true,
      location: true, department: true, areaOfInterest: true, isTest: true,
    },
  })
  // Nothing to announce about a role nobody can reach: a draft, an internal
  // pipeline, a practice run, or the open application announcing itself.
  if (!target || target.status !== 'open' || target.kind !== 'role') return empty
  if (target.isTest || target.visibility === 'internal') return empty

  const question = await getAreasQuestion(params.organizationId, openJob.id)
  if (!question) return empty

  const now = new Date()
  const rows = await db
    .selectDistinct({
      candidateId: candidate.id,
      firstName: candidate.firstName,
      lastName: candidate.lastName,
      email: candidate.email,
      value: questionResponse.value,
    })
    .from(questionResponse)
    .innerJoin(application, eq(application.id, questionResponse.applicationId))
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .where(and(
      eq(questionResponse.organizationId, params.organizationId),
      eq(questionResponse.questionId, question.id),
      isNull(candidate.quarantinedAt),
      gt(candidate.talentBankExpiresAt, now),
    ))
    .limit(OPEN_APPLICATION_LIMITS.maxAlertsPerJob * 4)

  if (!rows.length) return empty

  // Applicants of this very role, so a person who already applied is not told
  // to apply.
  const alreadyApplied = new Set(
    (await db
      .select({ candidateId: application.candidateId })
      .from(application)
      .where(and(eq(application.organizationId, params.organizationId), eq(application.jobId, target.id))))
      .map(r => r.candidateId),
  )

  const org = await db.query.organization.findFirst({
    where: eq(organization.id, params.organizationId),
    columns: { name: true },
  })

  const result: AlertResult = { sent: 0, skipped: 0, failed: 0 }
  const seen = new Set<string>()

  for (const row of rows) {
    if (result.sent >= OPEN_APPLICATION_LIMITS.maxAlertsPerJob) break
    if (seen.has(row.candidateId)) continue
    seen.add(row.candidateId)

    if (alreadyApplied.has(row.candidateId)) { result.skipped++; continue }

    const chosen = Array.isArray(row.value) ? row.value.map(String) : []
    const matched = matchingAreas(target, chosen)
    if (!matched.length) { result.skipped++; continue }

    // Claim the send by inserting. Two publishes racing, or a retry after a
    // half-finished run, both lose here rather than mailing twice.
    const [claim] = await db.insert(openApplicationAlert)
      .values({
        organizationId: params.organizationId,
        jobId: target.id,
        candidateId: row.candidateId,
        matchedAreas: matched,
      })
      .onConflictDoNothing({ target: [openApplicationAlert.jobId, openApplicationAlert.candidateId] })
      .returning({ id: openApplicationAlert.id })
    if (!claim) { result.skipped++; continue }

    try {
      await sendOpenApplicationRoleAlertEmail({
        to: row.email,
        candidateName: `${row.firstName} ${row.lastName}`.trim(),
        organizationName: org?.name ?? 'the employer',
        jobTitle: target.title,
        jobLocation: target.location,
        jobUrl: `${appBaseUrl()}/jobs/${target.slug}`,
        matchedAreas: matched,
        manageUrl: manageUrl(row.candidateId),
      })
      result.sent++
    }
    catch (err) {
      result.failed++
      // Release the claim so a later run can try again — an alert that was
      // never delivered must not be recorded as one that was.
      await db.delete(openApplicationAlert).where(eq(openApplicationAlert.id, claim.id))
      logWarn('open_application.alert_email_failed', {
        org_id: params.organizationId,
        job_id: target.id,
        candidate_id: row.candidateId,
        error_message: err instanceof Error ? err.message : String(err),
      })
    }
  }

  if (result.sent || result.failed) {
    logInfo('open_application.alerts_sent', {
      org_id: params.organizationId,
      job_id: target.id,
      sent: result.sent,
      skipped: result.skipped,
      failed: result.failed,
    })
  }
  return result
}

/**
 * Fire the alerts without making the caller wait, and without letting a mail
 * failure fail a publish. Publishing a role must succeed or fail on its own
 * terms; whether an announcement went out is a separate concern with its own
 * ledger and its own log line.
 */
export function alertOpenApplicantsInBackground(organizationId: string, jobId: string): void {
  alertOpenApplicantsOfNewJob({ organizationId, jobId }).catch((err) => {
    logError('open_application.alerts_failed', {
      org_id: organizationId,
      job_id: jobId,
      error_message: err instanceof Error ? err.message : String(err),
    })
  })
}

// ─── Guard ───────────────────────────────────────────────────────

/**
 * Refuse an edit that would turn the open application into something the rest
 * of the product would then treat as a vacancy.
 *
 * The open application is reached through the ordinary job endpoints on
 * purpose — the recruiter edits its description, its questions and its
 * pipeline exactly as they would a role. But a handful of fields are load-
 * bearing: closing it, hiding it or feeding it to the boards each break a
 * promise made on the career page or put a non-vacancy in front of an
 * aggregator.
 */
export function assertOpenApplicationEditable(
  existing: { kind: string },
  patch: {
    kind?: string
    status?: string
    visibility?: string
    distributeToBoards?: boolean
    validThrough?: Date | null
  },
): void {
  if (existing.kind !== 'open_application') {
    if (patch.kind && patch.kind !== existing.kind) {
      throw createError({
        statusCode: 422,
        statusMessage: 'A role cannot be converted into an open application. Set one up from Settings instead.',
        data: { field: 'kind' },
      })
    }
    return
  }

  if (patch.kind && patch.kind !== 'open_application') {
    throw createError({
      statusCode: 422,
      statusMessage: 'An open application cannot be converted into a role.',
      data: { field: 'kind' },
    })
  }
  if (patch.distributeToBoards) {
    throw createError({
      statusCode: 422,
      statusMessage: 'An open application is not a vacancy and cannot be sent to job boards.',
      data: { field: 'distributeToBoards' },
    })
  }
  if (patch.validThrough) {
    throw createError({
      statusCode: 422,
      statusMessage: 'An open application has no closing date.',
      data: { field: 'validThrough' },
    })
  }
  if (patch.status && patch.status !== 'open' && patch.status !== 'closed') {
    throw createError({
      statusCode: 422,
      statusMessage: 'An open application can only be open or closed.',
      data: { field: 'status' },
    })
  }
}
