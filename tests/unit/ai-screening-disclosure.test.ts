import { describe, expect, it } from 'vitest'
import { job } from '../../server/database/schema'
import { createJobSchema } from '../../server/utils/schemas/job'
import { publicApplicationSchema } from '../../server/utils/schemas/publicApplication'

/**
 * Regression cover for C3 in the 2026-08-30 GDPR gap analysis.
 *
 * `autoScoreOnApply` fires from the public apply form, so enabling it means the
 * submission can send application material to a configured model provider
 * before a recruiter opens it. The setting must stay recruiter-controlled,
 * default off, and be disclosed to the applicant under GDPR Article 13.
 *
 * This suite once asserted the opposite of the third case below: an AI-enabled
 * role required the applicant to pick "AI-assisted" or "human-only" before
 * their application was accepted. That gate was removed deliberately, not by
 * accident — consent is not freely given when it stands between someone and a
 * job application, so the basis is Art. 6(1)(f) carried by an Art. 13 notice.
 * The reasoning, and the Art. 22 facts it depends on, are recorded in
 * ~/notes/reqcore-decision-ai-screening-notice-not-consent.md. Read it before
 * changing what these tests assert: if a model output ever starts driving
 * status, stage, or a ranking cutoff, the decision is void and the legal basis
 * has to be revisited.
 */
describe('automated screening is recruiter-configured', () => {
  it('defaults the database column to false', () => {
    expect(job.autoScoreOnApply.default).toBe(false)
  })

  it('defaults to false when a job is created without an opinion', () => {
    const parsed = createJobSchema.parse({
      title: 'Backend Engineer',
      description: 'Build things.',
    })
    expect(parsed.autoScoreOnApply).toBe(false)
  })

  it('still honours an explicit opt-in', () => {
    const parsed = createJobSchema.parse({
      title: 'Backend Engineer',
      description: 'Build things.',
      autoScoreOnApply: true,
      criteria: [{ name: 'Node.js', weight: 1 }],
    })
    expect(parsed.autoScoreOnApply).toBe(true)
  })

  it('does not accept an applicant-controlled screening override', () => {
    const application = {
      firstName: 'Ola',
      lastName: 'Nordmann',
      email: 'ola@example.no',
      privacyAccepted: true,
    }

    expect(publicApplicationSchema.parse({ ...application, aiScreeningChoice: 'human_only' }))
      .not.toHaveProperty('aiScreeningChoice')
    expect(publicApplicationSchema.parse({ ...application, aiScreeningChoice: 'allow' }))
      .not.toHaveProperty('aiScreeningChoice')
  })

  it('snapshots the authoritative job setting when an application is submitted', async () => {
    const source = await import('node:fs/promises')
      .then(fs => fs.readFile('server/api/public/jobs/[slug]/apply.post.ts', 'utf8'))

    expect(source).toContain('const recordedAiScreeningChoice = existingJob.autoScoreOnApply')
    expect(source).not.toContain('fields.aiScreeningChoice')
    expect(source).not.toContain('body.aiScreeningChoice')
  })

  it('fails legacy roles and applications closed in the migration', async () => {
    const fs = await import('node:fs/promises')
    const migration = await fs.readFile('server/database/migrations/0073_ordinary_tusk.sql', 'utf8')

    expect(migration).toMatch(/ai_screening_choice.*DEFAULT 'human_only'.*NOT NULL/s)
    expect(migration).toMatch(/UPDATE "job"[\s\S]*"auto_score_on_apply" = false/)
  })

  it('enforces the captured setting on automatic, manual, and bulk scoring', async () => {
    const fs = await import('node:fs/promises')
    const [automatic, manual, bulk] = await Promise.all([
      fs.readFile('server/utils/ai/autoScore.ts', 'utf8'),
      fs.readFile('server/api/applications/[id]/analyze.post.ts', 'utf8'),
      fs.readFile('server/api/jobs/[id]/analyze-all.post.ts', 'utf8'),
    ])

    expect(automatic).toContain('isApplicationAiScreeningAllowed')
    expect(manual).toContain('requireApplicationAiScreeningAllowed')
    expect(bulk).toContain("eq(applicationPrivacyNotice.aiScreeningChoice, 'allow')")
  })
})

/**
 * The prompt used to tell the model not to use gender or date of birth — an
 * instruction to the model, not a control over the transfer. The fields still
 * left the EU and sat in provider context. get_candidate now selects an explicit
 * column list that omits them.
 */
describe('special-category-adjacent fields never reach the model', () => {
  it('is asserted by the explicit column list in get_candidate', async () => {
    const source = await import('node:fs/promises')
      .then(fs => fs.readFile('server/utils/ai/chatTools.ts', 'utf8'))

    const getCandidate = source.slice(source.indexOf('get_candidate:'))
    const body = getCandidate.slice(0, getCandidate.indexOf('read_resume:'))

    expect(body).not.toMatch(/gender:\s*c\.gender/)
    expect(body).not.toMatch(/dateOfBirth:\s*c\.dateOfBirth/)
    expect(body).not.toMatch(/gender:\s*true/)
    expect(body).not.toMatch(/dateOfBirth:\s*true/)
    // The guard only holds while the query selects an explicit column list —
    // a bare findFirst would return every column again.
    expect(body).toMatch(/columns:\s*\{/)
  })
})
