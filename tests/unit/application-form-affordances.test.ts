/**
 * The candidate-facing application form: what it collects, what it lets through,
 * and what it announces.
 *
 * These are the four ways the same form used to lose an application: a CV that
 * could not be attached unless it was compulsory, a submit button that stayed
 * dead until a box was ticked (and with it the Enter key, which the browser
 * suppresses when the default button is disabled), errors that only existed
 * visually, and a hero "Apply" that moved the page but not the focus. Each one
 * is cheap to reintroduce by touching a single line, hence the guards.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createJobSchema, updateJobSchema } from '../../server/utils/schemas/job'

const root = join(__dirname, '../..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

const formBody = read('app/components/ApplicationFormBody.vue')
const dynamicField = read('app/components/DynamicField.vue')
const premiumPage = read('app/components/PublicJobPremiumPage.vue')
const applyEndpoint = read('server/api/public/jobs/[slug]/apply.post.ts')

describe('CV upload requirement', () => {
  it('has three states, and offers the upload by default', () => {
    // The boolean it replaced made "not required" mean "no field at all", so a
    // role that merely did not insist on a CV collected none.
    expect(createJobSchema.parse({ title: 'Klubbhusvert' }).resumeRequirement).toBe('optional')
    expect(updateJobSchema.parse({ resumeRequirement: 'hidden' }).resumeRequirement).toBe('hidden')
    expect(updateJobSchema.parse({ resumeRequirement: 'required' }).resumeRequirement).toBe('required')
    expect(() => updateJobSchema.parse({ resumeRequirement: 'off' })).toThrow()
  })

  it('renders the upload unless the recruiter chose to hide it', () => {
    expect(formBody).toContain(`v-if="job.resumeRequirement !== 'hidden'"`)
    expect(formBody).toContain(`v-if="job.resumeRequirement === 'required'"`)
    // No `requireResume` anywhere: one source of truth for the three states.
    expect(formBody).not.toContain('requireResume')
  })

  it('demands a CV only when required, and keeps none when hidden', () => {
    expect(applyEndpoint).toContain(`existingJob.resumeRequirement === 'required' && !resumeUpload`)
    expect(applyEndpoint).toContain(`existingJob.resumeRequirement === 'hidden'`)
  })
})

describe('submitting the form', () => {
  it('never disables submit over an unticked box', () => {
    // A disabled default button also disables implicit submission, so Enter in
    // any field did nothing. Validation says what is missing instead.
    expect(formBody).toContain('const canSubmit = computed(() => !props.isSubmitting)')
    // …and the button is still dead while one is in flight, so a double tap
    // cannot send two applications.
    expect(formBody).toContain(':disabled="!canSubmit || isPreview"')
  })

  it('moves focus to whatever is missing, including a tick box', () => {
    const composable = read('app/composables/usePublicApplicationForm.ts')
    expect(composable).toContain(`if (field && field.type !== 'file') {`)
    expect(composable).not.toContain(`field.type !== 'checkbox'`)
  })
})

describe('errors are announced, not just coloured', () => {
  it('marks every invalid field and points it at its message', () => {
    for (const field of [
      'firstName', 'lastName', 'email', 'phone',
      'resume', 'coverLetter', 'privacyAccepted', 'talentBankOptIn',
    ]) {
      expect(formBody, `${field} has no aria-invalid`)
        .toContain(`:aria-invalid="errors.${field} ? 'true' : undefined"`)
      expect(formBody, `${field} has no aria-describedby`)
        .toContain(`:aria-describedby="errors.${field} ? '${field}-error' : undefined"`)
      expect(formBody, `${field}-error is referenced but never rendered`)
        .toContain(`id="${field}-error"`)
    }
  })

  it('does the same for the recruiter’s own screening questions', () => {
    expect(dynamicField).toContain(':aria-describedby="describedBy"')
    expect(dynamicField).toContain(`:aria-invalid="error ? 'true' : undefined"`)
    expect(dynamicField).toContain('`q-${question.id}-error`')
    // Help text is part of the field, not a paragraph that happens to sit near it.
    expect(dynamicField).toContain('`q-${question.id}-help`')
  })
})

describe('the premium job page', () => {
  it('takes focus into the form when "Apply" scrolls to it', () => {
    expect(premiumPage).toContain('el.focus({ preventScroll: true })')
    expect(premiumPage).toContain(`:tabindex="section.type === 'form' ? -1 : undefined"`)
  })

  it('states the location once per region rather than in every line', () => {
    // The eyebrow above the title carries it in the hero; the sticky bar and the
    // line above the form are the two places that stand on their own.
    const subline = premiumPage.match(/const subline = computed\(\(\) => \[[^\]]*\]/)?.[0] ?? ''
    expect(subline).not.toBe('')
    expect(subline).not.toContain('props.job.location')
    expect(premiumPage).toContain('const sublineWithPlace = computed(')
  })
})
