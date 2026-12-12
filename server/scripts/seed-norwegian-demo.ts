/**
 * Oppretter en separat, helnorsk demokonto med realistiske kandidatdata.
 *
 * Dette er ikke den engelske demoorganisasjonen. «Reqcore Demo» seedes av
 * server/scripts/seed.ts og har eget innhold på engelsk; de to skal aldri dele
 * stillinger, kandidater eller tekster.
 *
 * I tillegg til stillinger, kandidater, søknader, AI-analyse, inbox og
 * intervjuer dekker seedingen funksjonene som kom med karrieresidebyggeren:
 * en norsk pipeline med egendefinerte steg (og én stilling med egen pipeline),
 * talentbank med samtykker i alle tilstander, selvbetjent intervjubooking,
 * ansattreferanser med bonusstatuser, en intern og en skjult utlysning, og en
 * publisert karriereside med en premium-stillingsside.
 *
 * Bruk: npm run db:seed:norwegian-demo
 * Passord: demo1234 (samme som den engelske demokontoen), eller
 * NORWEGIAN_DEMO_PASSWORD hvis den er satt.
 *
 * Seedingen er idempotent. Den oppdaterer de kjente stillingene og bygger
 * tilhørende spørsmål, vurderingskriterier og kandidat-/søknadshistorikk på
 * nytt. I produksjon må målorganisasjonen bekreftes eksplisitt med
 * NORWEGIAN_DEMO_SEED_CONFIRM=demoorganisasjonen.
 */

import { and, eq, inArray } from 'drizzle-orm'
import { hashPassword } from 'better-auth/crypto'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from '../database/schema'
import { resolveDatabaseUrl } from '../utils/database-url'
import { CANDIDATE_PRIVACY_NOTICE_VERSION } from '../../shared/legal'
import { zonedDateTimeToUtc } from '../../shared/interview-booking'
import { sortStages } from '../../shared/pipeline-stages'
import {
  NORWEGIAN_DEMO_JOBS,
  NORWEGIAN_DEMO_MEMBERS,
  NORWEGIAN_DEMO_ORGANIZATION,
} from './seed-data/norwegian-demo'
import { NORWEGIAN_DEMO_APPLICANTS } from './seed-data/norwegian-demo-applicants'
import {
  NORWEGIAN_DEMO_BOOKING_REQUESTS,
  NORWEGIAN_DEMO_CAREER_PAGE,
  NORWEGIAN_DEMO_JOB_PIPELINES,
  NORWEGIAN_DEMO_ORG_SETTINGS,
  NORWEGIAN_DEMO_PIPELINE_STAGES,
  NORWEGIAN_DEMO_REFERRALS,
  NORWEGIAN_DEMO_REFERRERS,
  NORWEGIAN_DEMO_TALENT_BANK,
} from './seed-data/norwegian-demo-features'
import {
  resolveNorwegianDemoPassword,
  resolveNorwegianDemoSeedTarget,
} from './seed-data/norwegian-demo-safety'

const processWithLoadEnv = process as NodeJS.Process & {
  loadEnvFile?: (path?: string) => void
}

if (!process.env.DATABASE_URL && typeof processWithLoadEnv.loadEnvFile === 'function') {
  try {
    processWithLoadEnv.loadEnvFile('.env')
  }
  catch {
    // Lokale miljøer kan i stedet angi DATABASE_URL direkte.
  }
}

// `--skip-unconfirmed` comes from the Railway pre-deploy hook, which must not
// fail a production deploy over a demo workspace it has no confirmation to touch.
const seedTarget = resolveNorwegianDemoSeedTarget(process.env, NORWEGIAN_DEMO_ORGANIZATION.slug, {
  skipUnconfirmed: process.argv.includes('--skip-unconfirmed'),
})
if (seedTarget.action === 'skip') {
  console.warn(seedTarget.reason)
  process.exit(0)
}

const password = resolveNorwegianDemoPassword(process.env)

const databaseUrl = resolveDatabaseUrl(process.env)
if (!databaseUrl) {
  throw new Error('DATABASE_URL må være satt i .env eller miljøet.')
}

const notificationTypes = [
  'candidate_replied',
  'application_created',
  'interview_response',
] as const

const client = postgres(databaseUrl, { max: 1 })
const db = drizzle(client, { schema })

function id(): string {
  return crypto.randomUUID()
}

function daysAgo(days: number): Date {
  const date = new Date()
  date.setDate(date.getDate() - days)
  return date
}

function daysFromNow(days: number): Date {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date
}

const DEMO_TIMEZONE = 'Europe/Oslo'

/** ISO-dato (YYYY-MM-DD) for et døgn relativt til i dag, i norsk lokaltid. */
function localDateOffset(days: number): string {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: DEMO_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(daysFromNow(days))
  const value = (type: string) => parts.find(part => part.type === type)?.value ?? '01'
  return `${value('year')}-${value('month')}-${value('day')}`
}

/**
 * Tidspunktene en bookingforespørsel tilbyr, som UTC-tidsstempler.
 *
 * Rekrutteren beskriver ledigheten i sin egen tidssone, men kolonnen lagrer
 * absolutte tidspunkt. Å regne om via Europe/Oslo i stedet for å legge på et
 * fast timeantall gjør at demoen viser riktig klokkeslett også over
 * sommertidsskiftet.
 */
function bookingSlots(dayOffsets: number[], hours: number[]): Date[] {
  const slots: Date[] = []
  for (const dayOffset of dayOffsets) {
    for (const hour of hours) {
      const slot = zonedDateTimeToUtc(
        localDateOffset(dayOffset),
        `${String(hour).padStart(2, '0')}:00`,
        DEMO_TIMEZONE,
      )
      if (slot) slots.push(slot)
    }
  }
  return slots.sort((a, b) => a.getTime() - b.getTime())
}

async function seed(): Promise<void> {
  const hashedPassword = await hashPassword(password)

  await db.transaction(async (tx) => {
    const memberIdsByEmail = new Map<string, string>()

    for (const memberData of NORWEGIAN_DEMO_MEMBERS) {
      const [existingUser] = await tx
        .select({ id: schema.user.id })
        .from(schema.user)
        .where(eq(schema.user.email, memberData.email))
        .limit(1)

      const userId = existingUser?.id ?? id()
      memberIdsByEmail.set(memberData.email, userId)

      if (existingUser) {
        await tx
          .update(schema.user)
          .set({
            name: memberData.name,
            emailVerified: true,
            updatedAt: new Date(),
          })
          .where(eq(schema.user.id, userId))
      }
      else {
        await tx.insert(schema.user).values({
          id: userId,
          name: memberData.name,
          email: memberData.email,
          emailVerified: true,
          createdAt: daysAgo(30),
          updatedAt: daysAgo(30),
        })
      }

      if (memberData.credentialAccount) {
        const [existingAccount] = await tx
          .select({ id: schema.account.id })
          .from(schema.account)
          .where(and(
            eq(schema.account.userId, userId),
            eq(schema.account.providerId, 'credential'),
          ))
          .limit(1)

        // Keep the login in sync with the configured demo password, like the
        // English demo seed does, so a reseed always leaves a known password.
        if (existingAccount) {
          await tx
            .update(schema.account)
            .set({ password: hashedPassword, updatedAt: new Date() })
            .where(eq(schema.account.id, existingAccount.id))
        }
        else {
          await tx.insert(schema.account).values({
            id: id(),
            userId,
            accountId: userId,
            providerId: 'credential',
            password: hashedPassword,
            createdAt: daysAgo(30),
            updatedAt: daysAgo(30),
          })
        }
      }
      else {
        // These identities only provide realistic names/roles in the UI. Drop
        // credentials and active sessions left by older versions of this seed.
        await tx.delete(schema.session).where(eq(schema.session.userId, userId))
        await tx.delete(schema.account).where(and(
          eq(schema.account.userId, userId),
          eq(schema.account.providerId, 'credential'),
        ))
      }
    }

    const [existingOrganization] = await tx
      .select({ id: schema.organization.id })
      .from(schema.organization)
      .where(eq(schema.organization.slug, NORWEGIAN_DEMO_ORGANIZATION.slug))
      .limit(1)

    const organizationId = existingOrganization?.id ?? id()

    if (existingOrganization) {
      await tx
        .update(schema.organization)
        .set({ name: NORWEGIAN_DEMO_ORGANIZATION.name })
        .where(eq(schema.organization.id, organizationId))
    }
    else {
      await tx.insert(schema.organization).values({
        id: organizationId,
        name: NORWEGIAN_DEMO_ORGANIZATION.name,
        slug: NORWEGIAN_DEMO_ORGANIZATION.slug,
        createdAt: daysAgo(30),
      })
    }

    // Pipelinestegene må ligge inne før søknadene: application.status peker på
    // pipeline_stage(organization_id, key) gjennom en sammensatt fremmednøkkel.
    for (const stage of NORWEGIAN_DEMO_PIPELINE_STAGES) {
      await tx
        .insert(schema.pipelineStage)
        .values({
          id: id(),
          organizationId,
          jobId: null,
          key: stage.key,
          name: stage.name,
          category: stage.category,
          color: stage.color,
          displayOrder: stage.displayOrder,
          isSystem: stage.isSystem,
          createdAt: daysAgo(30),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [schema.pipelineStage.organizationId, schema.pipelineStage.key],
          set: {
            name: stage.name,
            category: stage.category,
            color: stage.color,
            displayOrder: stage.displayOrder,
            isSystem: stage.isSystem,
            updatedAt: new Date(),
          },
        })
    }

    await tx
      .insert(schema.orgSettings)
      .values({
        id: id(),
        organizationId,
        ...NORWEGIAN_DEMO_ORG_SETTINGS,
        createdAt: daysAgo(30),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: schema.orgSettings.organizationId,
        set: { ...NORWEGIAN_DEMO_ORG_SETTINGS, updatedAt: new Date() },
      })

    // Publisert karriereside. `draft` settes bevisst til null: utkastet skal
    // være tomt rett etter seeding, slik at byggeren åpner på det som er live.
    const careerPageValues = {
      enabled: NORWEGIAN_DEMO_CAREER_PAGE.enabled,
      slug: NORWEGIAN_DEMO_CAREER_PAGE.slug,
      headline: NORWEGIAN_DEMO_CAREER_PAGE.headline,
      description: NORWEGIAN_DEMO_CAREER_PAGE.description,
      accentColor: NORWEGIAN_DEMO_CAREER_PAGE.accentColor,
      theme: NORWEGIAN_DEMO_CAREER_PAGE.theme,
      sections: [...NORWEGIAN_DEMO_CAREER_PAGE.sections],
      draft: null,
      publishedAt: daysAgo(18),
      updatedAt: new Date(),
    }
    await tx
      .insert(schema.careerPage)
      .values({ id: id(), organizationId, ...careerPageValues, createdAt: daysAgo(25) })
      .onConflictDoUpdate({
        target: schema.careerPage.organizationId,
        set: careerPageValues,
      })

    for (const memberData of NORWEGIAN_DEMO_MEMBERS) {
      const userId = memberIdsByEmail.get(memberData.email)
      if (!userId) throw new Error(`Mangler bruker-ID for ${memberData.email}`)

      const [existingMembership] = await tx
        .select({ id: schema.member.id })
        .from(schema.member)
        .where(and(
          eq(schema.member.userId, userId),
          eq(schema.member.organizationId, organizationId),
        ))
        .limit(1)

      if (existingMembership) {
        await tx
          .update(schema.member)
          .set({ role: memberData.role })
          .where(eq(schema.member.id, existingMembership.id))
      }
      else {
        await tx.insert(schema.member).values({
          id: id(),
          userId,
          organizationId,
          role: memberData.role,
          createdAt: daysAgo(30),
        })
      }

      for (const type of notificationTypes) {
        await tx
          .insert(schema.notificationPreference)
          .values({
            id: id(),
            userId,
            organizationId,
            type,
            channelMode: 'off',
            createdAt: new Date(),
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: [
              schema.notificationPreference.userId,
              schema.notificationPreference.organizationId,
              schema.notificationPreference.type,
            ],
            set: { channelMode: 'off', updatedAt: new Date() },
          })
      }
    }

    const ownerId = memberIdsByEmail.get('demokonto@reqcore.com')
    if (!ownerId) throw new Error('Mangler eier for den norske demokontoen.')

    if (NORWEGIAN_DEMO_APPLICANTS.length !== NORWEGIAN_DEMO_JOBS.length) {
      throw new Error('Hver demostilling må ha en kandidatliste.')
    }

    const seededJobSlugs = NORWEGIAN_DEMO_JOBS.map(job => job.slug)
    const fixtureCandidateEmails = NORWEGIAN_DEMO_APPLICANTS
      .flat()
      .map(fixture => fixture.candidate.email)

    const existingSeedJobs = await tx
      .select({ id: schema.job.id })
      .from(schema.job)
      .where(and(
        eq(schema.job.organizationId, organizationId),
        inArray(schema.job.slug, seededJobSlugs),
      ))
    const existingSeedJobIds = existingSeedJobs.map(job => job.id)

    const existingFixtureCandidates = await tx
      .select({ id: schema.candidate.id })
      .from(schema.candidate)
      .where(and(
        eq(schema.candidate.organizationId, organizationId),
        inArray(schema.candidate.email, fixtureCandidateEmails),
      ))
    const fixtureCandidateIds = existingFixtureCandidates.map(candidate => candidate.id)

    let applicationIdsToDelete: string[] = []
    let interviewIdsToDelete: string[] = []
    let candidateIdsToDelete: string[] = []

    if (existingSeedJobIds.length > 0 && fixtureCandidateIds.length > 0) {
      const seededApplications = await tx
        .select({
          id: schema.application.id,
          candidateId: schema.application.candidateId,
        })
        .from(schema.application)
        .where(and(
          eq(schema.application.organizationId, organizationId),
          inArray(schema.application.jobId, existingSeedJobIds),
          inArray(schema.application.candidateId, fixtureCandidateIds),
        ))

      applicationIdsToDelete = seededApplications.map(application => application.id)

      if (applicationIdsToDelete.length > 0) {
        const existingInterviews = await tx
          .select({ id: schema.interview.id })
          .from(schema.interview)
          .where(inArray(schema.interview.applicationId, applicationIdsToDelete))
        interviewIdsToDelete = existingInterviews.map(interview => interview.id)
      }
    }

    if (fixtureCandidateIds.length > 0) {
      const candidateApplications = await tx
        .select({
          id: schema.application.id,
          candidateId: schema.application.candidateId,
        })
        .from(schema.application)
        .where(inArray(schema.application.candidateId, fixtureCandidateIds))
      const deletedApplicationIds = new Set(applicationIdsToDelete)
      const candidatesWithPreservedApplications = new Set(
        candidateApplications
          .filter(application => !deletedApplicationIds.has(application.id))
          .map(application => application.candidateId),
      )
      candidateIdsToDelete = fixtureCandidateIds.filter(
        candidateId => !candidatesWithPreservedApplications.has(candidateId),
      )

      // Remove only the synthetic "created" entries before recreating them;
      // retain any later activity for fixture candidates used by other jobs.
      await tx.delete(schema.activityLog).where(and(
        eq(schema.activityLog.organizationId, organizationId),
        eq(schema.activityLog.actorId, ownerId),
        eq(schema.activityLog.action, 'created'),
        eq(schema.activityLog.resourceType, 'candidate'),
        inArray(schema.activityLog.resourceId, fixtureCandidateIds),
      ))
    }

    if (applicationIdsToDelete.length > 0) {
      await tx.delete(schema.comment).where(and(
        eq(schema.comment.organizationId, organizationId),
        eq(schema.comment.targetType, 'application'),
        inArray(schema.comment.targetId, applicationIdsToDelete),
      ))
      await tx.delete(schema.activityLog).where(and(
        eq(schema.activityLog.organizationId, organizationId),
        eq(schema.activityLog.resourceType, 'application'),
        inArray(schema.activityLog.resourceId, applicationIdsToDelete),
      ))
    }

    if (interviewIdsToDelete.length > 0) {
      await tx.delete(schema.activityLog).where(and(
        eq(schema.activityLog.organizationId, organizationId),
        eq(schema.activityLog.resourceType, 'interview'),
        inArray(schema.activityLog.resourceId, interviewIdsToDelete),
      ))
    }

    if (candidateIdsToDelete.length > 0) {
      await tx.delete(schema.comment).where(and(
        eq(schema.comment.organizationId, organizationId),
        eq(schema.comment.targetType, 'candidate'),
        inArray(schema.comment.targetId, candidateIdsToDelete),
      ))
      await tx.delete(schema.activityLog).where(and(
        eq(schema.activityLog.organizationId, organizationId),
        eq(schema.activityLog.resourceType, 'candidate'),
        inArray(schema.activityLog.resourceId, candidateIdsToDelete),
      ))
    }

    if (existingSeedJobIds.length > 0) {
      await tx.delete(schema.activityLog).where(and(
        eq(schema.activityLog.organizationId, organizationId),
        eq(schema.activityLog.actorId, ownerId),
        eq(schema.activityLog.action, 'created'),
        eq(schema.activityLog.resourceType, 'job'),
        inArray(schema.activityLog.resourceId, existingSeedJobIds),
      ))
    }

    if (applicationIdsToDelete.length > 0) {
      // Cascades remove responses, inbox threads, interviews and score data for
      // fixture applications only. Applications on any other job are retained.
      await tx.delete(schema.application).where(inArray(schema.application.id, applicationIdsToDelete))
    }
    if (candidateIdsToDelete.length > 0) {
      await tx.delete(schema.candidate).where(inArray(schema.candidate.id, candidateIdsToDelete))
    }

    await tx
      .insert(schema.onboardingSurveyResponse)
      .values({
        id: id(),
        userId: ownerId,
        organizationId,
        companySize: '51-200',
        userRole: 'people_hr',
        discoverySource: 'search',
        currentHiringProcess: 'existing_ats',
        expectedRoles12m: '16-50',
        answeredCount: 5,
        skippedCount: 0,
        completedAt: daysAgo(30),
        createdAt: daysAgo(30),
        updatedAt: daysAgo(30),
      })
      .onConflictDoUpdate({
        target: schema.onboardingSurveyResponse.userId,
        set: {
          organizationId,
          companySize: '51-200',
          userRole: 'people_hr',
          currentHiringProcess: 'existing_ats',
          expectedRoles12m: '16-50',
          answeredCount: 5,
          skippedCount: 0,
          completedAt: daysAgo(30),
          updatedAt: new Date(),
        },
      })

    const jobIdsBySlug = new Map<string, string>()
    const questionIdsByJob = new Map<string, Map<string, string>>()

    for (const [jobIndex, jobData] of NORWEGIAN_DEMO_JOBS.entries()) {
      const [existingJob] = await tx
        .select({
          id: schema.job.id,
          organizationId: schema.job.organizationId,
        })
        .from(schema.job)
        .where(eq(schema.job.slug, jobData.slug))
        .limit(1)

      if (existingJob && existingJob.organizationId !== organizationId) {
        throw new Error(`Stillingsadressen ${jobData.slug} brukes av en annen organisasjon.`)
      }

      const jobId = existingJob?.id ?? id()
      const createdAt = daysAgo(21 - jobIndex * 2)
      const publishedAt = jobData.status === 'open' ? daysAgo(14 - jobIndex * 2) : null
      const validThrough = jobData.validForDays === null
        ? null
        : daysFromNow(jobData.validForDays)
      const values = {
        organizationId,
        title: jobData.title,
        slug: jobData.slug,
        description: jobData.description,
        department: jobData.department,
        location: jobData.location,
        locationCity: jobData.locationCity,
        locationRegion: jobData.locationRegion,
        locationCountry: jobData.locationCountry,
        locationPostalCode: jobData.locationPostalCode,
        remoteStatus: jobData.remoteStatus,
        type: jobData.type,
        status: jobData.status,
        visibility: jobData.visibility,
        openings: jobData.openings,
        positionPercentage: jobData.positionPercentage,
        startDate: jobData.startDate,
        hasCustomPipeline: jobData.hasCustomPipeline,
        pageDesign: jobData.pageDesign,
        pageSections: jobData.pageSections,
        experienceLevel: jobData.experienceLevel,
        salaryMin: jobData.salaryMin,
        salaryMax: jobData.salaryMax,
        salaryCurrency: jobData.salaryCurrency,
        salaryUnit: jobData.salaryUnit,
        salaryNegotiable: false,
        validThrough,
        publishedAt,
        phoneRequirement: jobData.phoneRequirement,
        resumeRequirement: jobData.resumeRequirement,
        requireCoverLetter: jobData.requireCoverLetter,
        autoScoreOnApply: true,
        analysisContext: {
          coverLetter: false,
          screeningAnswers: true,
          recruiterNotes: false,
        },
        // Demostillinger skal aldri sendes til eksterne jobbaggregatorer.
        distributeToBoards: false,
        isTest: false,
        updatedAt: new Date(),
      } as const

      if (existingJob) {
        await tx.update(schema.job).set(values).where(eq(schema.job.id, jobId))
      }
      else {
        await tx.insert(schema.job).values({
          id: jobId,
          ...values,
          createdAt,
        })
      }

      jobIdsBySlug.set(jobData.slug, jobId)

      // Stillingens egen pipeline. Systemstegene deles med organisasjonen, så
      // bare stegene i midten ligger her, med job_id satt til denne stillingen.
      for (const stage of NORWEGIAN_DEMO_JOB_PIPELINES[jobData.slug] ?? []) {
        await tx
          .insert(schema.pipelineStage)
          .values({
            id: id(),
            organizationId,
            jobId,
            key: stage.key,
            name: stage.name,
            category: stage.category,
            color: stage.color,
            displayOrder: stage.displayOrder,
            isSystem: stage.isSystem,
            createdAt,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: [schema.pipelineStage.organizationId, schema.pipelineStage.key],
            set: {
              jobId,
              name: stage.name,
              category: stage.category,
              color: stage.color,
              displayOrder: stage.displayOrder,
              updatedAt: new Date(),
            },
          })
      }

      // Oppdater bare fixture-radene. Egendefinerte spørsmål og kriterier som
      // noen har lagt til på demostillingen skal ikke forsvinne ved reseeding.
      const existingQuestions = await tx
        .select({ id: schema.jobQuestion.id, label: schema.jobQuestion.label })
        .from(schema.jobQuestion)
        .where(eq(schema.jobQuestion.jobId, jobId))
      const existingQuestionIdByLabel = new Map(
        existingQuestions.map(question => [question.label, question.id]),
      )

      const questionIds = new Map<string, string>()
      for (const [questionIndex, question] of jobData.questions.entries()) {
        const questionId = existingQuestionIdByLabel.get(question.label) ?? id()
        questionIds.set(question.label, questionId)
        const questionValues = {
          organizationId,
          jobId,
          type: question.type,
          label: question.label,
          description: question.description ?? null,
          required: question.required,
          options: question.options ?? null,
          displayOrder: questionIndex,
          updatedAt: new Date(),
        } as const

        if (existingQuestionIdByLabel.has(question.label)) {
          await tx
            .update(schema.jobQuestion)
            .set(questionValues)
            .where(eq(schema.jobQuestion.id, questionId))
        }
        else {
          await tx.insert(schema.jobQuestion).values({
            id: questionId,
            ...questionValues,
            createdAt,
          })
        }
      }
      questionIdsByJob.set(jobId, questionIds)

      const existingCriteria = await tx
        .select({ id: schema.scoringCriterion.id, key: schema.scoringCriterion.key })
        .from(schema.scoringCriterion)
        .where(eq(schema.scoringCriterion.jobId, jobId))
      const existingCriterionIdByKey = new Map(
        existingCriteria.map(criterion => [criterion.key, criterion.id]),
      )

      for (const [criterionIndex, criterion] of jobData.criteria.entries()) {
        const criterionId = existingCriterionIdByKey.get(criterion.key) ?? id()
        const criterionValues = {
          organizationId,
          jobId,
          key: criterion.key,
          name: criterion.name,
          description: criterion.description,
          category: criterion.category,
          maxScore: 10,
          weight: criterion.weight,
          displayOrder: criterionIndex,
          updatedAt: new Date(),
        } as const

        if (existingCriterionIdByKey.has(criterion.key)) {
          await tx
            .update(schema.scoringCriterion)
            .set(criterionValues)
            .where(eq(schema.scoringCriterion.id, criterionId))
        }
        else {
          await tx.insert(schema.scoringCriterion).values({
            id: criterionId,
            ...criterionValues,
            createdAt,
          })
        }
      }
    }

    /**
     * Stegene hver stilling faktisk bruker, i visningsrekkefølge. Uten egen
     * pipeline er det organisasjonens steg; med egen pipeline er det
     * organisasjonens systemsteg pluss stillingens egne.
     */
    const stageKeysByJobSlug = new Map<string, string[]>()
    for (const jobData of NORWEGIAN_DEMO_JOBS) {
      const jobStages = NORWEGIAN_DEMO_JOB_PIPELINES[jobData.slug] ?? []
      const stages = jobData.hasCustomPipeline
        ? [...NORWEGIAN_DEMO_PIPELINE_STAGES.filter(stage => stage.isSystem), ...jobStages]
        : NORWEGIAN_DEMO_PIPELINE_STAGES
      stageKeysByJobSlug.set(jobData.slug, sortStages(stages).map(stage => stage.key))
    }

    /**
     * Stegene en søknad må ha vært innom for å stå der den står nå, slik at
     * tidslinjen ser ut som en ekte prosess. En avvist søknad får bare selve
     * avvisningen: vi vet ikke hvor langt den kom, og skal ikke dikte det opp.
     */
    function stagePath(jobSlug: string, status: string): string[] {
      const keys = stageKeysByJobSlug.get(jobSlug) ?? []
      if (status === 'new') return []
      if (status === 'rejected') return ['rejected']
      const target = keys.indexOf(status)
      if (target < 0) return [status]
      return keys.slice(1, target + 1).filter(key => key !== 'rejected')
    }

    for (const [jobIndex, applicants] of NORWEGIAN_DEMO_APPLICANTS.entries()) {
      const jobData = NORWEGIAN_DEMO_JOBS[jobIndex]
      if (!jobData) continue
      const allowed = new Set(stageKeysByJobSlug.get(jobData.slug) ?? [])
      for (const fixture of applicants) {
        if (!allowed.has(fixture.application.status)) {
          throw new Error(
            `${fixture.candidate.email} står i steget «${fixture.application.status}», som ikke finnes i pipelinen til ${jobData.title}.`,
          )
        }
      }
    }

    const candidateIdsByEmail = new Map<string, string>()
    const applicationIdsByCandidate = new Map<string, string>()
    const interviewIdsByApplication = new Map<string, string>()
    const interviewIdsByCandidate = new Map<string, string>()

    for (const [jobIndex, applicants] of NORWEGIAN_DEMO_APPLICANTS.entries()) {
      const jobData = NORWEGIAN_DEMO_JOBS[jobIndex]
      if (!jobData) throw new Error(`Mangler demostilling på indeks ${jobIndex}`)
      const jobId = jobIdsBySlug.get(jobData.slug)
      if (!jobId) throw new Error(`Mangler ID for demostilling ${jobData.title}`)
      const questionIds = questionIdsByJob.get(jobId)
      if (!questionIds) throw new Error(`Mangler spørsmål for demostilling ${jobData.title}`)

      for (const [applicantIndex, fixture] of applicants.entries()) {
        const createdAt = daysAgo(12 + jobIndex * 2 + applicantIndex)
        const [existingCandidate] = await tx
          .select({ id: schema.candidate.id })
          .from(schema.candidate)
          .where(and(
            eq(schema.candidate.organizationId, organizationId),
            eq(schema.candidate.email, fixture.candidate.email),
          ))
          .limit(1)
        const candidateId = existingCandidate?.id ?? id()
        candidateIdsByEmail.set(fixture.candidate.email, candidateId)

        if (!existingCandidate) {
          await tx.insert(schema.candidate).values({
            id: candidateId,
            organizationId,
            firstName: fixture.candidate.firstName,
            lastName: fixture.candidate.lastName,
            email: fixture.candidate.email,
            phone: fixture.candidate.phone,
            gender: fixture.candidate.gender,
            quickNotes: fixture.candidate.quickNotes,
            createdAt,
            updatedAt: createdAt,
          })
        }

        const applicationId = id()
        const applicationCreatedAt = daysAgo(9 + jobIndex * 2 + applicantIndex)
        applicationIdsByCandidate.set(fixture.candidate.email, applicationId)
        await tx.insert(schema.application).values({
          id: applicationId,
          organizationId,
          candidateId,
          jobId,
          status: fixture.application.status,
          score: fixture.application.score,
          notes: fixture.application.notes,
          coverLetterText: fixture.application.coverLetterText,
          createdAt: applicationCreatedAt,
          updatedAt: daysAgo(Math.max(1, 6 + jobIndex + applicantIndex)),
        })

        for (const [label, value] of Object.entries(fixture.application.responses)) {
          const questionId = questionIds.get(label)
          if (!questionId) throw new Error(`Søkerdata refererer til ukjent spørsmål: ${label}`)
          await tx.insert(schema.questionResponse).values({
            id: id(),
            organizationId,
            applicationId,
            questionId,
            value,
            createdAt: applicationCreatedAt,
          })
        }

        if (fixture.application.criterionScores.length !== jobData.criteria.length || fixture.application.evidence.length !== jobData.criteria.length) {
          throw new Error(`AI-scoredata må ha ett bidrag per kriterium for ${jobData.title}`)
        }

        const criteriaSnapshot = jobData.criteria.map((criterion, criterionIndex) => {
          const applicantScore = fixture.application.criterionScores[criterionIndex] ?? 0
          const evidence = fixture.application.evidence[criterionIndex] ?? ''
          return {
            key: criterion.key,
            name: criterion.name,
            description: criterion.description,
            category: criterion.category,
            maxScore: 10,
            weight: criterion.weight,
            applicantScore,
            confidence: Math.min(98, 82 + applicantScore * 2),
            evidence,
            strengths: applicantScore >= 7 ? [evidence] : [],
            gaps: applicantScore < 8 ? [`Bør utdypes i intervju eller arbeidsprøve: ${criterion.name.toLowerCase()}.`] : [],
          }
        })

        await tx.insert(schema.criterionScore).values(criteriaSnapshot.map((score) => ({
          id: id(),
          organizationId,
          applicationId,
          criterionKey: score.key,
          maxScore: score.maxScore,
          applicantScore: score.applicantScore,
          confidence: score.confidence,
          evidence: score.evidence,
          strengths: score.strengths,
          gaps: score.gaps,
          createdAt: daysAgo(5 + jobIndex),
        })))

        await tx.insert(schema.analysisRun).values({
          id: id(),
          organizationId,
          applicationId,
          status: 'completed',
          provider: 'openai',
          model: 'gpt-4o-mini',
          criteriaSnapshot: criteriaSnapshot.map(({ applicantScore: _applicantScore, confidence: _confidence, evidence: _evidence, strengths: _strengths, gaps: _gaps, ...criterion }) => criterion),
          compositeScore: fixture.application.score,
          promptTokens: 1450 + jobIndex * 90,
          completionTokens: 680 + applicantIndex * 45,
          rawResponse: {
            summary: fixture.application.notes,
            evaluations: criteriaSnapshot,
          },
          scoredById: ownerId,
          createdAt: daysAgo(5 + jobIndex),
        })

        const firstMessage = fixture.inbox.messages[0]
        const lastMessage = fixture.inbox.messages.at(-1)
        if (!firstMessage || !lastMessage) throw new Error('Alle demosøkere må ha inbox-meldinger')
        const firstMessageAt = daysAgo(firstMessage.daysAgo)
        const lastMessageAt = daysAgo(lastMessage.daysAgo)
        const conversationId = id()
        await tx.insert(schema.candidateConversation).values({
          id: conversationId,
          organizationId,
          applicationId,
          replyToken: id().replaceAll('-', ''),
          unreadCount: fixture.inbox.unreadCount,
          lastMessageAt,
          createdAt: firstMessageAt,
          updatedAt: lastMessageAt,
        })

        for (const message of fixture.inbox.messages) {
          const messageAt = daysAgo(message.daysAgo)
          const outbound = message.direction === 'outbound'
          await tx.insert(schema.candidateMessage).values({
            id: id(),
            organizationId,
            conversationId,
            direction: message.direction,
            status: 'delivered',
            fromEmail: outbound ? 'demokonto@reqcore.com' : fixture.candidate.email,
            toEmail: outbound ? fixture.candidate.email : 'demokonto@reqcore.com',
            subject: message.subject,
            bodyText: message.bodyText,
            sentById: outbound ? ownerId : null,
            providerStatusAt: messageAt,
            sentAt: messageAt,
            deliveredAt: messageAt,
            createdAt: messageAt,
            updatedAt: messageAt,
          })
        }

        if (fixture.interview) {
          const interviewId = id()
          interviewIdsByApplication.set(applicationId, interviewId)
          interviewIdsByCandidate.set(fixture.candidate.email, interviewId)
          const responded = fixture.interview.candidateResponse !== 'pending'
          await tx.insert(schema.interview).values({
            id: interviewId,
            organizationId,
            applicationId,
            title: fixture.interview.title,
            type: fixture.interview.type,
            status: fixture.interview.status,
            scheduledAt: daysFromNow(fixture.interview.daysFromNow),
            duration: fixture.interview.duration,
            location: fixture.interview.location,
            notes: fixture.interview.notes,
            interviewers: fixture.interview.interviewers,
            createdById: ownerId,
            candidateResponse: fixture.interview.candidateResponse,
            candidateRespondedAt: responded ? daysAgo(2) : null,
            invitationSentAt: responded ? daysAgo(4) : null,
            timezone: 'Europe/Oslo',
            createdAt: daysAgo(6),
            updatedAt: daysAgo(2),
          })
        }

        await tx.insert(schema.comment).values({
          id: id(),
          organizationId,
          authorId: ownerId,
          targetType: 'application',
          targetId: applicationId,
          body: fixture.application.notes,
          createdAt: daysAgo(3 + applicantIndex),
          updatedAt: daysAgo(3 + applicantIndex),
        })
      }
    }

    for (const [jobIndex, applicants] of NORWEGIAN_DEMO_APPLICANTS.entries()) {
      const jobData = NORWEGIAN_DEMO_JOBS[jobIndex]
      if (!jobData) continue
      const jobId = jobIdsBySlug.get(jobData.slug)
      if (!jobId) continue

      await tx.insert(schema.activityLog).values({
        id: id(), organizationId, actorId: ownerId, action: 'created', resourceType: 'job', resourceId: jobId,
        metadata: { title: jobData.title }, createdAt: daysAgo(21 - jobIndex * 2),
      })

      for (const fixture of applicants) {
        const candidateId = candidateIdsByEmail.get(fixture.candidate.email)
        const applicationId = applicationIdsByCandidate.get(fixture.candidate.email)
        if (!candidateId || !applicationId) continue
        const appAge = 9 + jobIndex * 2

        await tx.insert(schema.activityLog).values({
          id: id(), organizationId, actorId: ownerId, action: 'created', resourceType: 'candidate', resourceId: candidateId,
          metadata: { name: `${fixture.candidate.firstName} ${fixture.candidate.lastName}` }, createdAt: daysAgo(appAge + 2),
        })
        await tx.insert(schema.activityLog).values({
          id: id(), organizationId, actorId: ownerId, action: 'created', resourceType: 'application', resourceId: applicationId,
          metadata: { candidateId, jobId }, createdAt: daysAgo(appAge),
        })

        let previousStatus = 'new'
        for (const nextStatus of stagePath(jobData.slug, fixture.application.status)) {
          await tx.insert(schema.activityLog).values({
            id: id(), organizationId, actorId: ownerId, action: 'status_changed', resourceType: 'application', resourceId: applicationId,
            metadata: { from: previousStatus, to: nextStatus }, createdAt: daysAgo(Math.max(0, appAge - 1)),
          })
          previousStatus = nextStatus
        }
        await tx.insert(schema.activityLog).values({
          id: id(), organizationId, actorId: ownerId, action: 'scored', resourceType: 'application', resourceId: applicationId,
          metadata: { compositeScore: fixture.application.score, model: 'gpt-4o-mini', criterionCount: jobData.criteria.length }, createdAt: daysAgo(5 + jobIndex),
        })

        const interviewId = interviewIdsByApplication.get(applicationId)
        if (interviewId) {
          await tx.insert(schema.activityLog).values({
            id: id(), organizationId, actorId: ownerId, action: 'created', resourceType: 'interview', resourceId: interviewId,
            metadata: { applicationId, title: fixture.interview?.title }, createdAt: daysAgo(6),
          })
        }
      }
    }

    // ─────────────────────────────────────────
    // Talentbank
    // ─────────────────────────────────────────
    // Søknadene ble slettet og gjenskapt over, så gamle samtykker peker ikke
    // lenger på noe. Vi fjerner dem for fixture-kandidatene og bygger på nytt.
    const talentBankCandidateIds = [...new Set(
      NORWEGIAN_DEMO_TALENT_BANK
        .map(entry => candidateIdsByEmail.get(entry.candidateEmail))
        .filter((value): value is string => Boolean(value)),
    )]
    if (talentBankCandidateIds.length > 0) {
      await tx.delete(schema.talentBankConsent).where(and(
        eq(schema.talentBankConsent.organizationId, organizationId),
        inArray(schema.talentBankConsent.candidateId, talentBankCandidateIds),
      ))
    }

    /** Siste gyldige lagringsfrist per kandidat — det som denormaliseres. */
    const talentBankExpiryByCandidate = new Map<string, { expiresAt: Date, reminderSentAt: Date | null }>()

    for (const entry of NORWEGIAN_DEMO_TALENT_BANK) {
      const candidateId = candidateIdsByEmail.get(entry.candidateEmail)
      if (!candidateId) {
        throw new Error(`Talentbankfixture peker på ukjent kandidat: ${entry.candidateEmail}`)
      }
      const applicationId = applicationIdsByCandidate.get(entry.candidateEmail) ?? null
      const grantedAt = daysAgo(entry.grantedDaysAgo)
      const expiresAt = daysFromNow(entry.expiresInDays)
      const withdrawnAt = entry.withdrawnDaysAgo === undefined ? null : daysAgo(entry.withdrawnDaysAgo)
      const reminderSentAt = entry.reminderSentDaysAgo === undefined ? null : daysAgo(entry.reminderSentDaysAgo)

      await tx.insert(schema.talentBankConsent).values({
        id: id(),
        organizationId,
        candidateId,
        // En fornyelse gis utenfor en søknad, så den har ingen søknad å peke på.
        applicationId: entry.source === 'renewal' ? null : applicationId,
        source: entry.source,
        months: entry.months,
        noticeVersion: CANDIDATE_PRIVACY_NOTICE_VERSION,
        grantedAt,
        expiresAt,
        withdrawnAt,
        // Demokontoen dokumenterer ingen IP eller nettleser: det er
        // personopplysninger vi ikke har noen ekte kilde til her.
        ipAddress: null,
        userAgent: null,
      })

      if (withdrawnAt) continue
      const current = talentBankExpiryByCandidate.get(candidateId)
      if (!current || current.expiresAt < expiresAt) {
        talentBankExpiryByCandidate.set(candidateId, { expiresAt, reminderSentAt })
      }
    }

    for (const candidateId of talentBankCandidateIds) {
      const state = talentBankExpiryByCandidate.get(candidateId)
      await tx
        .update(schema.candidate)
        .set({
          // Trukket samtykke nuller feltet: kandidaten er ikke i talentbanken.
          talentBankExpiresAt: state?.expiresAt ?? null,
          talentBankReminderSentAt: state?.reminderSentAt ?? null,
          updatedAt: new Date(),
        })
        .where(eq(schema.candidate.id, candidateId))
    }

    // ─────────────────────────────────────────
    // Selvbetjent intervjubooking
    // ─────────────────────────────────────────
    // Bookingforespørsler henger på søknaden med ON DELETE CASCADE, så de gamle
    // forsvant sammen med søknadene over. Ingen egen opprydding er nødvendig.
    for (const request of NORWEGIAN_DEMO_BOOKING_REQUESTS) {
      const applicationId = applicationIdsByCandidate.get(request.candidateEmail)
      if (!applicationId) {
        throw new Error(`Bookingfixture peker på ukjent søknad: ${request.candidateEmail}`)
      }
      const slots = bookingSlots(request.slotDaysFromNow, request.slotHours)
      if (slots.length === 0) throw new Error(`Bookingfixture uten tidspunkt: ${request.candidateEmail}`)

      const bookedSlot = request.bookedSlotIndex === undefined ? null : slots[request.bookedSlotIndex] ?? null
      const bookedAt = request.bookedDaysAgo === undefined ? null : daysAgo(request.bookedDaysAgo)
      const interviewId = request.status === 'booked'
        ? interviewIdsByCandidate.get(request.candidateEmail) ?? null
        : null

      if (request.status === 'booked' && !interviewId) {
        throw new Error(`Booket forespørsel mangler intervju: ${request.candidateEmail}`)
      }

      await tx.insert(schema.interviewBookingRequest).values({
        id: id(),
        organizationId,
        applicationId,
        createdById: ownerId,
        title: request.title,
        type: request.type,
        duration: request.duration,
        location: request.location,
        notes: request.notes,
        personalNote: request.personalNote,
        interviewers: [...request.interviewers],
        timezone: DEMO_TIMEZONE,
        slots: slots.map(slot => slot.toISOString()),
        excludeBusy: false,
        calendarSync: true,
        status: request.status,
        expiresAt: daysFromNow(request.expiresInDays),
        sentAt: daysAgo(request.sentDaysAgo),
        interviewId,
        bookedSlot,
        bookedAt,
        declinedAt: request.declinedDaysAgo === undefined ? null : daysAgo(request.declinedDaysAgo),
        candidateNote: request.candidateNote ?? null,
        cancelledAt: request.cancelledDaysAgo === undefined ? null : daysAgo(request.cancelledDaysAgo),
        createdAt: daysAgo(request.sentDaysAgo),
        updatedAt: bookedAt ?? daysAgo(request.sentDaysAgo),
      })

      // Intervjuet kandidaten booket selv skal vise nettopp det, og ligge på
      // tidspunktet hen valgte — ikke på det rekrutteren opprinnelig foreslo.
      if (interviewId && bookedSlot && bookedAt) {
        await tx
          .update(schema.interview)
          .set({ scheduledAt: bookedSlot, bookedByCandidateAt: bookedAt, timezone: DEMO_TIMEZONE, updatedAt: bookedAt })
          .where(eq(schema.interview.id, interviewId))
      }
    }

    // ─────────────────────────────────────────
    // Ansattreferanser
    // ─────────────────────────────────────────
    const referrerEmails = NORWEGIAN_DEMO_REFERRERS.map(referrer => referrer.email)
    const existingReferrers = await tx
      .select({ id: schema.referrer.id, email: schema.referrer.email })
      .from(schema.referrer)
      .where(and(
        eq(schema.referrer.organizationId, organizationId),
        inArray(schema.referrer.email, referrerEmails),
      ))

    // Anbefalingene bygges på nytt hver gang. Bare fixture-kollegenes rader
    // røres; anbefalinger registrert av noen andre i arbeidsområdet består.
    if (existingReferrers.length > 0) {
      await tx.delete(schema.referral).where(and(
        eq(schema.referral.organizationId, organizationId),
        inArray(schema.referral.referrerId, existingReferrers.map(referrer => referrer.id)),
      ))
    }

    const referrerIdsByEmail = new Map(existingReferrers.map(referrer => [referrer.email, referrer.id]))

    for (const referrerData of NORWEGIAN_DEMO_REFERRERS) {
      const referrerId = referrerIdsByEmail.get(referrerData.email) ?? id()
      referrerIdsByEmail.set(referrerData.email, referrerId)
      const values = {
        organizationId,
        userId: referrerData.memberEmail ? memberIdsByEmail.get(referrerData.memberEmail) ?? null : null,
        name: referrerData.name,
        email: referrerData.email,
        department: referrerData.department,
        isActive: referrerData.isActive,
        invitedAt: daysAgo(referrerData.invitedDaysAgo),
        lastActiveAt: referrerData.lastActiveDaysAgo === null ? null : daysAgo(referrerData.lastActiveDaysAgo),
        createdById: ownerId,
        updatedAt: new Date(),
      }

      await tx
        .insert(schema.referrer)
        .values({ id: referrerId, ...values, createdAt: daysAgo(referrerData.invitedDaysAgo) })
        .onConflictDoUpdate({
          target: [schema.referrer.organizationId, schema.referrer.email],
          set: values,
        })
    }

    for (const referralData of NORWEGIAN_DEMO_REFERRALS) {
      const referrerId = referrerIdsByEmail.get(referralData.referrerEmail)
      if (!referrerId) throw new Error(`Anbefaling peker på ukjent kollega: ${referralData.referrerEmail}`)

      const jobId = referralData.jobSlug ? jobIdsBySlug.get(referralData.jobSlug) ?? null : null
      if (referralData.jobSlug && !jobId) {
        throw new Error(`Anbefaling peker på ukjent stilling: ${referralData.jobSlug}`)
      }

      // Anbefalingen oppretter aldri en kandidat. Den kobles først når den
      // anbefalte har søkt selv — her: når e-posten finnes i søkerfixturene.
      const candidateId = candidateIdsByEmail.get(referralData.candidateEmail) ?? null
      const applicationId = applicationIdsByCandidate.get(referralData.candidateEmail) ?? null

      await tx.insert(schema.referral).values({
        id: id(),
        organizationId,
        referrerId,
        jobId,
        candidateId,
        applicationId,
        candidateFirstName: referralData.candidateFirstName,
        candidateLastName: referralData.candidateLastName,
        candidateEmail: referralData.candidateEmail,
        candidatePhone: referralData.candidatePhone,
        relationship: referralData.relationship,
        note: referralData.note,
        status: referralData.status,
        rewardStatus: referralData.rewardStatus,
        rewardAmount: referralData.rewardAmount ?? null,
        rewardCurrency: referralData.rewardAmount === undefined ? null : NORWEGIAN_DEMO_ORG_SETTINGS.referralRewardCurrency,
        rewardNote: referralData.rewardNote ?? null,
        rewardDueAt: referralData.rewardDueInDays === undefined ? null : daysFromNow(referralData.rewardDueInDays),
        rewardPaidAt: referralData.rewardPaidDaysAgo === undefined ? null : daysAgo(referralData.rewardPaidDaysAgo),
        appliedAt: referralData.appliedDaysAgo === undefined ? null : daysAgo(referralData.appliedDaysAgo),
        hiredAt: referralData.hiredDaysAgo === undefined ? null : daysAgo(referralData.hiredDaysAgo),
        expiresAt: referralData.expiresInDays === undefined ? null : daysFromNow(referralData.expiresInDays),
        createdAt: daysAgo(referralData.createdDaysAgo),
        updatedAt: daysAgo(Math.max(0, referralData.appliedDaysAgo ?? referralData.createdDaysAgo)),
      })
    }
  })

  console.log(`Opprettet eller oppdaterte ${NORWEGIAN_DEMO_ORGANIZATION.name}.`)
  console.log(`Eier: ${NORWEGIAN_DEMO_MEMBERS[0].email}`)
  console.log(`Passord: ${password}`)
  console.log(`Teammedlemmer: ${NORWEGIAN_DEMO_MEMBERS.length}`)
  const open = NORWEGIAN_DEMO_JOBS.filter(job => job.status === 'open')
  console.log(`Stillinger: ${NORWEGIAN_DEMO_JOBS.length} (${open.length} åpne, ${NORWEGIAN_DEMO_JOBS.length - open.length} utkast)`)
  console.log(`  – ${open.filter(job => job.visibility === 'internal').length} intern, ${open.filter(job => job.visibility === 'unlisted').length} skjult, ${NORWEGIAN_DEMO_JOBS.filter(job => job.pageDesign === 'premium').length} med premium-side`)
  console.log(`Kandidater: ${NORWEGIAN_DEMO_APPLICANTS.flat().length}`)
  console.log(`Søknader, AI-score, inbox-tråder og intervjuer: seedet for alle kandidatene`)
  console.log(`Pipelinesteg: ${NORWEGIAN_DEMO_PIPELINE_STAGES.length} felles + ${Object.values(NORWEGIAN_DEMO_JOB_PIPELINES).flat().length} på egne stillinger`)
  console.log(`Talentbanksamtykker: ${NORWEGIAN_DEMO_TALENT_BANK.length}`)
  console.log(`Bookingforespørsler: ${NORWEGIAN_DEMO_BOOKING_REQUESTS.length}`)
  console.log(`Referanser: ${NORWEGIAN_DEMO_REFERRALS.length} fra ${NORWEGIAN_DEMO_REFERRERS.length} kolleger`)
  console.log(`Karriereside: publisert med ${NORWEGIAN_DEMO_CAREER_PAGE.sections.length} seksjoner`)
}

seed()
  .catch((error) => {
    console.error('Kunne ikke opprette den norske demokontoen:', error)
    process.exitCode = 1
  })
  .finally(async () => {
    await client.end()
  })
