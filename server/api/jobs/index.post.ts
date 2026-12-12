import { normalizeFileKinds } from '../../../shared/applicant-file-kinds'
import { eq, and } from 'drizzle-orm'
import { job, jobQuestion, scoringCriterion, careerPageAsset, department, jobMember } from '../../database/schema'
import { formatJobLocation } from '../../../shared/job-location'
import { pruneStaleConditions } from '../../../shared/question-conditions'
import { createJobWizardSchema } from '../../utils/schemas/job'
import { alertOpenApplicantsInBackground } from '../../utils/open-application'

export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { job: ['create'] })
  const orgId = session.session.activeOrganizationId

  const body = await readValidatedBody(event, createJobWizardSchema.parse)

  // Opening a role counts against the plan's active-role limit, and puts it in
  // front of the job boards — so it has to be complete enough for them.
  //
  // Neither applies to a test role. It never reaches a board, so the feed's
  // completeness rules are meaningless for it, and charging it against the
  // active-role cap would mean a free workspace spends its only slot on the
  // walkthrough — turning "try it out" into a paywall.
  //
  // `isTest` is client-controlled, so the exemption is capped at one test role
  // per org — otherwise it is just a way to open unlimited free roles.
  if (body.isTest) {
    await assertTestRoleLimit(orgId)
  }
  else if (body.status === 'open') {
    await assertActiveRoleLimit(orgId)
    // An internal role has no public page, so the board completeness rules
    // do not apply — see the matching branch in [id].patch.ts.
    // Grant calls never go to job boards (see routes/jobs.xml.ts), so the
    // boards' completeness rules are not theirs to meet.
    if (body.visibility !== 'internal' && !(await isGrantsWorkspace(orgId))) assertPublishable(body)
  }

  // The hero photo must come from this org's own media library. The column
  // only carries a foreign key to the asset table, so without this check a
  // guessed id would put another organization's photo on the page.
  if (body.heroAssetId) {
    const asset = await db.query.careerPageAsset.findFirst({
      where: and(eq(careerPageAsset.id, body.heroAssetId), eq(careerPageAsset.organizationId, orgId)),
      columns: { id: true },
    })
    if (!asset) {
      throw createError({ statusCode: 422, statusMessage: 'Hero image not found in your media library', data: { field: 'heroAssetId' } })
    }
  }

  // A department is referenced by id and its name mirrored into the legacy
  // `department` text column, so older clients that only send the text keep
  // working and everything that reads the text agrees with the tree.
  let departmentId: string | null = null
  let departmentName: string | null | undefined = body.department
  if (body.departmentId) {
    const dept = await db.query.department.findFirst({
      where: and(eq(department.id, body.departmentId), eq(department.organizationId, orgId)),
      columns: { id: true, name: true },
    })
    if (!dept) {
      throw createError({ statusCode: 400, statusMessage: 'Unknown department', data: { field: 'departmentId' } })
    }
    departmentId = dept.id
    departmentName = dept.name
  }
  else if (body.departmentId === null) {
    departmentName = null
  }

  // Under assigned-only visibility nothing would grant the creator the job
  // they are about to make; they are put on its hiring team below.
  const ctx = await getAccessContext(event, session)

  // The display string is always derived from the structured parts, so a direct
  // API caller cannot desync the two. Anything they sent as `location` is only
  // kept when there is nothing structured to derive from.
  const location = body.locationCountry
    ? formatJobLocation({ city: body.locationCity, region: body.locationRegion, country: body.locationCountry })
    : body.location

  // Generate a deterministic ID upfront so we can build the slug
  const jobId = crypto.randomUUID()

  const insertJob = (slug: string) => db.transaction(async (tx) => {
    const [createdJob] = await tx.insert(job).values({
      id: jobId,
      organizationId: orgId,
      title: body.title,
      slug,
      description: body.description,
      location,
      type: body.type,
      status: body.status,
      salaryMin: body.salaryMin,
      salaryMax: body.salaryMax,
      salaryCurrency: body.salaryCurrency,
      salaryUnit: body.salaryUnit,
      salaryNegotiable: body.salaryNegotiable,
      remoteStatus: body.remoteStatus,
      validThrough: body.validThrough,
      phoneRequirement: body.phoneRequirement,
      resumeRequirement: body.resumeRequirement,
      requireCoverLetter: body.requireCoverLetter,
      pageDesign: body.pageDesign,
      heroAssetId: body.heroAssetId ?? null,
      heroPosition: body.heroPosition,
      autoScoreOnApply: body.autoScoreOnApply,
      experienceLevel: body.experienceLevel,
      locationCity: body.locationCity,
      locationRegion: body.locationRegion,
      locationCountry: body.locationCountry,
      // Dropped without a country: a bare postal code is unplaceable, and
      // sending one to a board only mis-pins the listing.
      locationPostalCode: body.locationCountry ? body.locationPostalCode : null,
      department: departmentName,
      departmentId,
      // Which open-application area this role belongs to, when the org runs
      // one. Drives who gets told it opened and who tops the talent-bank
      // panel — see shared/open-application.ts.
      areaOfInterest: body.areaOfInterest,
      openings: body.openings,
      positionPercentage: body.positionPercentage,
      startDate: body.startDate,
      visibility: body.visibility,
      // Never stored as true on a deployment that cannot syndicate — see
      // `checkDeploymentEligibility`. Coerced rather than rejected because a
      // board preference must not be able to fail the creation of a job, and
      // because a preview's database is one restore away from being somewhere
      // that does syndicate, carrying an opt-in nobody made.
      distributeToBoards: body.distributeToBoards && checkDeploymentEligibility() === null,
      isTest: body.isTest,
      // Created straight into `open` — this is the moment it goes public.
      publishedAt: body.status === 'open' ? new Date() : null,
    }).returning({
      id: job.id,
      title: job.title,
      slug: job.slug,
      description: job.description,
      location: job.location,
      type: job.type,
      status: job.status,
      salaryMin: job.salaryMin,
      salaryMax: job.salaryMax,
      salaryCurrency: job.salaryCurrency,
      salaryUnit: job.salaryUnit,
      salaryNegotiable: job.salaryNegotiable,
      remoteStatus: job.remoteStatus,
      validThrough: job.validThrough,
      phoneRequirement: job.phoneRequirement,
      resumeRequirement: job.resumeRequirement,
      requireCoverLetter: job.requireCoverLetter,
      pageDesign: job.pageDesign,
      heroAssetId: job.heroAssetId,
      heroPosition: job.heroPosition,
      autoScoreOnApply: job.autoScoreOnApply,
      experienceLevel: job.experienceLevel,
      locationCity: job.locationCity,
      locationRegion: job.locationRegion,
      locationCountry: job.locationCountry,
      locationPostalCode: job.locationPostalCode,
      department: job.department,
      departmentId: job.departmentId,
      areaOfInterest: job.areaOfInterest,
      openings: job.openings,
      positionPercentage: job.positionPercentage,
      startDate: job.startDate,
      visibility: job.visibility,
      distributeToBoards: job.distributeToBoards,
      publishedAt: job.publishedAt,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
    })

    if (!createdJob) {
      throw createError({ statusCode: 500, statusMessage: 'Failed to create job' })
    }

    if (!ctx.orgWide) {
      await tx.insert(jobMember).values({
        organizationId: orgId,
        jobId,
        userId: session.user.id,
        role: 'recruiter',
        createdById: session.user.id,
      }).onConflictDoNothing()
    }

    if (body.questions.length) {
      // Real ids up front so branching rules can point at their trigger, then
      // drop any rule the form cannot honour (see shared/question-conditions).
      const drafts = body.questions.map(question => ({ ...question, id: crypto.randomUUID() }))
      const idByRef = new Map(drafts.flatMap(question => (question.ref ? [[question.ref, question.id] as const] : [])))
      const rows = pruneStaleConditions(drafts.map(question => ({
        id: question.id,
        type: question.type,
        options: question.options ?? null,
        showIf: question.showIf && idByRef.has(question.showIf.questionId)
          ? { questionId: idByRef.get(question.showIf.questionId)!, values: [...new Set(question.showIf.values)] }
          : null,
      })))
      const showIfById = new Map(rows.map(row => [row.id, row.showIf]))
      await tx.insert(jobQuestion).values(drafts.map((question, index) => ({
        id: question.id,
        organizationId: orgId,
        jobId,
        type: question.type,
        label: question.label,
        description: question.description,
        required: question.required,
        options: question.options,
        displayOrder: index,
        showIf: showIfById.get(question.id) ?? null,
        fileKinds: question.type === 'file_upload' ? normalizeFileKinds(question.fileKinds) : null,
      })))
    }

    if (body.criteria.length) {
      await tx.insert(scoringCriterion).values(body.criteria.map((criterion, index) => ({
        organizationId: orgId,
        jobId,
        key: criterion.key,
        name: criterion.name,
        description: criterion.description ?? null,
        category: criterion.category,
        maxScore: criterion.maxScore,
        weight: criterion.weight,
        displayOrder: index,
      })))
    }

    return createdJob
  })

  const created = await insertJob(generateJobSlug(body.title, jobId, body.slug)).catch(async (error) => {
    // `job.slug` is unique across every org and the suffix is only 32 bits of
    // the id, so two orgs reposting the same title can draw the same one. A
    // second attempt with a fresh suffix beats a bare 500 on job creation — the
    // job id itself is untouched, only the slug's random half is redrawn.
    if (isDuplicateJobSlugError(error)) {
      return insertJob(generateJobSlug(body.title, crypto.randomUUID(), body.slug))
    }
    // Lost a race with a concurrent create: the one-test-role-per-org index
    // refused this one. Re-running the check gives the loser the same 409 the
    // first caller's pre-check would have, rather than a 500.
    if (isDuplicateTestRoleError(error)) await assertTestRoleLimit(orgId)
    throw error
  })

  if (!created) {
    throw createError({ statusCode: 500, statusMessage: 'Failed to create job' })
  }

  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'created',
    resourceType: 'job',
    resourceId: created.id,
    metadata: { title: created.title },
  })

  trackEvent(event, session, 'job created', {
    job_id: created.id,
    job_type: created.type,
    has_salary: !!(created.salaryMin || created.salaryMax),
    resume_requirement: created.resumeRequirement,
    auto_score: created.autoScoreOnApply,
  })

  // Ends the "signed up, never opened a role" wait in Resend. `isTest` rides
  // along rather than gating the emit: a test role is a real step forward and
  // should stop the generic nudge, but it is not the same as opening a live
  // role, and which of those two the automation treats as activation is a copy
  // decision — so it belongs in the automation's condition, not in this file.
  emitLifecycleEventInBackground({
    event: LIFECYCLE_EVENTS.jobPosted,
    email: session.user.email,
    organizationId: orgId,
    payload: {
      jobId: created.id,
      jobTitle: created.title,
      isTest: body.isTest,
      status: created.status,
      firstName: session.user.name?.split(' ')[0] ?? null,
    },
  })

  logApiRequest(event, session, 'job.created', {
    job_id: created.id,
    job_type: created.type,
    has_salary: !!(created.salaryMin || created.salaryMax),
    resume_requirement: created.resumeRequirement,
    auto_score: created.autoScoreOnApply,
  })

  // Created straight into 'open': tell the open applicants who asked for
  // this kind of work, before the role reaches a board. See the matching
  // call in [id].patch.ts for a role that is published later.
  if (created.status === 'open') {
    alertOpenApplicantsInBackground(orgId, created.id)
  }

  setResponseStatus(event, 201)
  return created
})
