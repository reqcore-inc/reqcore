/**
 * The living application: applicants update what they sent through a signed
 * link, and every change is kept for the recruiter.
 *
 * Pins the change diff, the anonymous-screening mask, the edit window, the
 * token, and the wiring that keeps the feature private and complete.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  applicationEditBlock,
  diffApplicationSnapshot,
  maskRevisionChanges,
  type ApplicationRevisionChange,
} from '../../shared/application-revisions'
import {
  APPLICATION_MANAGE_LINK_TTL_MS,
  generateApplicationManageToken,
  verifyApplicationManageToken,
} from '../../server/utils/application-manage-token'
import { generateTalentBankToken } from '../../server/utils/talent-bank-token'

const read = (path: string) => readFileSync(resolve(__dirname, '../..', path), 'utf8')
const SECRET = 'test-secret-0123456789abcdef'
const questions = [
  { id: 'q1', label: 'Years of experience', type: 'short_text' },
  { id: 'q2', label: 'Frameworks', type: 'multi_select' },
  { id: 'q3', label: 'Can start immediately', type: 'checkbox' },
]

describe('diffApplicationSnapshot', () => {
  it('records changed fields and answers, in a stable order', () => {
    const changes = diffApplicationSnapshot(
      { fields: { firstName: 'Emma', phone: '123' }, answers: { q1: '3', q3: false } },
      { fields: { firstName: 'Emma', phone: '456' }, answers: { q1: '5', q3: true } },
      questions,
    )
    expect(changes).toEqual([
      { kind: 'field', field: 'phone', before: '123', after: '456' },
      { kind: 'answer', questionId: 'q1', label: 'Years of experience', type: 'short_text', before: '3', after: '5' },
      { kind: 'answer', questionId: 'q3', label: 'Can start immediately', type: 'checkbox', before: false, after: true },
    ])
  })

  it('treats whitespace and blanks as no change', () => {
    const changes = diffApplicationSnapshot(
      { fields: { firstName: 'Emma', coverLetterText: null }, answers: { q1: '' } },
      { fields: { firstName: ' Emma ', coverLetterText: '   ' }, answers: { q1: null } },
      questions,
    )
    expect(changes).toEqual([])
  })

  it('ignores the order of a multi-select', () => {
    const changes = diffApplicationSnapshot(
      { fields: {}, answers: { q2: ['Vue', 'React'] } },
      { fields: {}, answers: { q2: ['React', 'Vue'] } },
      questions,
    )
    expect(changes).toEqual([])
  })

  it('never records a deletion for something the update did not send', () => {
    const changes = diffApplicationSnapshot(
      { fields: { phone: '123', coverLetterText: 'Hi' }, answers: { q1: '3' } },
      { fields: { firstName: 'Emma' }, answers: {} },
      questions,
    )
    expect(changes.filter(c => c.kind === 'field' && c.field !== 'firstName')).toEqual([])
    expect(changes.filter(c => c.kind === 'answer')).toEqual([])
  })

  it('records a cleared answer as removed', () => {
    const changes = diffApplicationSnapshot(
      { fields: {}, answers: { q1: '3' } },
      { fields: {}, answers: { q1: '' } },
      questions,
    )
    expect(changes).toEqual([{ kind: 'answer', questionId: 'q1', label: 'Years of experience', type: 'short_text', before: '3', after: null }])
  })
})

describe('maskRevisionChanges (anonymous screening)', () => {
  const changes: ApplicationRevisionChange[] = [
    { kind: 'field', field: 'firstName', before: 'Emma', after: 'Emily' },
    { kind: 'field', field: 'phone', before: '123', after: '456' },
    { kind: 'field', field: 'coverLetterText', before: 'Old', after: 'New' },
    { kind: 'answer', questionId: 'q1', label: 'Years', type: 'short_text', before: '3', after: '5' },
    { kind: 'resume', beforeDocumentId: 'd1', beforeFilename: 'Emma_Schmidt_CV.pdf', afterDocumentId: 'd2', afterFilename: 'Emma_Schmidt_CV_2.pdf' },
  ]
  const masked = maskRevisionChanges(changes)

  it('hides name and phone values but keeps the row', () => {
    expect(masked[0]).toEqual({ kind: 'field', field: 'firstName', before: null, after: null })
    expect(masked[1]).toEqual({ kind: 'field', field: 'phone', before: null, after: null })
  })

  it('keeps non-identifying changes intact', () => {
    expect(masked[2]).toEqual(changes[2])
    expect(masked[3]).toEqual(changes[3])
  })

  it('drops résumé filenames, which often carry the name', () => {
    const resume = masked[4] as Extract<ApplicationRevisionChange, { kind: 'resume' }>
    expect(resume.beforeFilename).toBeNull()
    expect(resume.afterFilename).toBe('')
    expect(resume.afterDocumentId).toBe('d2')
  })
})

describe('applicationEditBlock', () => {
  it('is editable while the job is open and no decision is made, even after review', () => {
    expect(applicationEditBlock({ jobAcceptsApplications: true, stageCategory: 'new' })).toBeNull()
    expect(applicationEditBlock({ jobAcceptsApplications: true, stageCategory: 'in_progress' })).toBeNull()
  })

  it('locks once the applicant is hired or rejected', () => {
    expect(applicationEditBlock({ jobAcceptsApplications: true, stageCategory: 'hired' })).toBe('decided')
    expect(applicationEditBlock({ jobAcceptsApplications: true, stageCategory: 'rejected' })).toBe('decided')
  })

  it('locks when the job stops taking applications', () => {
    expect(applicationEditBlock({ jobAcceptsApplications: false, stageCategory: 'new' })).toBe('job_closed')
  })
})

describe('application manage token', () => {
  it('round-trips the application id', () => {
    const token = generateApplicationManageToken('app-1', SECRET)
    expect(verifyApplicationManageToken(token, SECRET)).toEqual({ ok: true, applicationId: 'app-1' })
  })

  it('rejects a tampered token or the wrong secret', () => {
    const token = generateApplicationManageToken('app-1', SECRET)
    const [payload] = token.split('.')
    const forged = `${Buffer.from(JSON.stringify({ id: 'app-2', purpose: 'application_manage', exp: Date.now() + 1e6 })).toString('base64url')}.${token.split('.')[1]}`
    expect(verifyApplicationManageToken(forged, SECRET).ok).toBe(false)
    expect(verifyApplicationManageToken(token, 'other-secret').ok).toBe(false)
    expect(verifyApplicationManageToken(payload!, SECRET).ok).toBe(false)
  })

  it('reports an expired link with its application, so a fresh one can be mailed', () => {
    const token = generateApplicationManageToken('app-1', SECRET)
    const later = Date.now() + APPLICATION_MANAGE_LINK_TTL_MS + 1000
    expect(verifyApplicationManageToken(token, SECRET, later)).toEqual({ ok: false, reason: 'expired', applicationId: 'app-1' })
  })

  it('does not accept a talent-bank token signed with the same secret', () => {
    const talentBank = generateTalentBankToken('cand-1', SECRET)
    expect(verifyApplicationManageToken(talentBank, SECRET)).toEqual({ ok: false, reason: 'invalid' })
  })
})

describe('wiring', () => {
  it('applying sends the receipt with the manage link, except for open applications and rule rejections', () => {
    const src = read('server/api/public/jobs/[slug]/apply.post.ts')
    expect(src).toContain('sendApplicationReceipt(')
    expect(src).toContain('if (newApplication && !isOpenApplication && !ruleRejected)')
  })

  it('the update endpoint refuses a locked application, guards the demo and records a revision', () => {
    const src = read('server/api/public/applications/[token].post.ts')
    expect(src).toContain("code: 'not_editable'")
    expect(src).toContain('assertApplicationOrgWritable(')
    expect(src).toContain('tx.insert(applicationRevision)')
    expect(src).toContain('detectAllowedDocumentMime(')
  })

  it('link requests answer the same whether or not the email is known', () => {
    const src = read('server/api/public/applications/[token].post.ts')
    expect(src).toContain('requestManageLinks(')
    expect(src).toMatch(/requestManageLinks\(\{ expiredToken: token \}\)\n    return \{ ok: true \}/)
  })

  it('a resend never takes an address from the request', () => {
    const src = read('server/utils/application-manage.ts')
    const resend = src.slice(src.indexOf('export async function resendManageLinkFromExpiredToken'))
    expect(resend.slice(0, resend.indexOf('\n}\n'))).toContain('to: ctx.candidate.email')
  })

  it('the recruiter history masks identifying changes under anonymous screening', () => {
    const src = read('server/api/applications/[id].get.ts')
    expect(src).toContain('anonymized ? maskRevisionChanges(r.changes) : r.changes')
  })

  it('keeps to one new API path (typed-route headroom)', () => {
    const { readdirSync } = require('node:fs') as typeof import('node:fs')
    expect(readdirSync(resolve(__dirname, '../../server/api/public/applications')).sort())
      .toEqual(['[token].get.ts', '[token].post.ts'])
  })

  it('the GDPR export includes the change history', () => {
    expect(read('server/api/candidates/[id]/export.get.ts')).toContain('applicationRevisions,')
  })

  it('the edit form does not ask for the privacy acknowledgement again and locks the email', () => {
    const src = read('app/components/ApplicationFormBody.vue')
    expect(src).toContain('<div v-if="!isEdit" class="border-t')
    expect(src).toContain(':readonly="isEdit"')
  })

  it('both application views show the candidate changes', () => {
    expect(read('app/components/ApplicationDetail.vue')).toContain('<ApplicationRevisions')
    expect(read('app/pages/dashboard/jobs/[id]/index.vue')).toContain('<ApplicationRevisions')
  })

  it('every new string exists in English and Norwegian', () => {
    const used = new Set<string>()
    for (const file of [
      'app/pages/application/[token].vue',
      'app/pages/application/index.vue',
      'app/components/ApplicationFormBody.vue',
      'app/components/ApplicationRevisions.vue',
    ]) {
      for (const m of read(file).matchAll(/'((?:jobs\.manage|dashboard\.revisions)\.[a-zA-Z]+)'/g)) used.add(m[1]!)
    }
    used.add('jobs.confirmation.manageHint')
    expect(used.size).toBeGreaterThan(20)
    for (const locale of ['en', 'nb']) {
      const strings = JSON.parse(read(`i18n/locales/${locale}.json`))
      for (const key of used) {
        const value = key.split('.').reduce<any>((node, part) => node?.[part], strings)
        expect(value, `${locale}: ${key}`).toBeTruthy()
      }
    }
  })
})

describe('the living-applications setting', () => {
  it('off locks every application, whatever its stage', () => {
    expect(applicationEditBlock({ jobAcceptsApplications: true, stageCategory: 'new', featureEnabled: false })).toBe('disabled')
    expect(applicationEditBlock({ jobAcceptsApplications: true, stageCategory: 'new', featureEnabled: true })).toBeNull()
  })

  it('defaults to on, in the database and when no settings row exists', () => {
    expect(read('server/database/schema/app.ts')).toContain("livingApplicationsEnabled: boolean('living_applications_enabled').notNull().default(true)")
    expect(read('server/utils/application-manage.ts')).toContain('return row?.livingApplicationsEnabled ?? true')
    expect(read('server/api/org-settings/index.get.ts')).toContain('livingApplicationsEnabled: settings?.livingApplicationsEnabled ?? true')
  })

  it('off sends no receipt link, and the manage context reads the setting', () => {
    const src = read('server/utils/application-manage.ts')
    expect(src).toContain('if (!(await livingApplicationsEnabled(params.organizationId))) return')
    expect(src).toContain('featureEnabled,')
  })

  it('the confirmation pages only promise a link when one is sent', () => {
    expect(read('app/pages/jobs/[slug]/confirmation.vue')).toContain('job?.livingApplications !== false && !job?.isOpenApplication')
    expect(read('app/components/PublicJobPremiumConfirmation.vue')).toContain('job.livingApplications !== false && !job.isOpenApplication')
  })

  it('the switch is in settings, and the setting can be saved', () => {
    expect(read('app/pages/dashboard/settings/pipeline.vue')).toContain('<LivingApplicationCard />')
    expect(read('server/utils/schemas/orgSettings.ts')).toContain('livingApplicationsEnabled: z.boolean().optional()')
    expect(read('server/api/org-settings/index.patch.ts')).toContain('livingApplicationsEnabled: body.livingApplicationsEnabled')
  })
})
