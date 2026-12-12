import { describe, it, expect } from 'vitest'
import { parsePublicApplication } from '../../server/utils/schemas/publicApplication'
import {
  ANSWER_MAX_SELECTIONS,
  ANSWER_TEXT_HARD_LIMIT,
  MAX_RESPONSES_PER_APPLICATION,
  answerMaxLength,
  isAnswerBlank,
  overlongAnswerLength,
} from '../../shared/question-answers'

const VALID = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: 'ada@example.com',
  responses: [],
  privacyAccepted: true,
}

describe('parsePublicApplication — attribution', () => {
  it('clamps over-length UTM values instead of rejecting the application', () => {
    // Ad platforms routinely mint utm_content/utm_term strings longer than the
    // column budget. Losing the application over a tracking param is never right.
    const parsed = parsePublicApplication({
      ...VALID,
      utmContent: 'x'.repeat(500),
      utmTerm: 'y'.repeat(240),
      ref: 'r'.repeat(300),
    })

    expect(parsed.utmContent).toHaveLength(200)
    expect(parsed.utmTerm).toHaveLength(200)
    expect(parsed.ref).toHaveLength(100)
  })

  it('takes the first usable value when a param is repeated', () => {
    // `?ref=a&ref=b` — common when job boards re-append tracking params.
    const parsed = parsePublicApplication({ ...VALID, ref: ['abc', 'def'], utmSource: ['', 'linkedin'] })

    expect(parsed.ref).toBe('abc')
    expect(parsed.utmSource).toBe('linkedin')
  })

  it('drops unusable attribution values', () => {
    const parsed = parsePublicApplication({
      ...VALID,
      ref: '   ',
      utmSource: { nested: true },
      utmMedium: [],
    })

    expect(parsed.ref).toBeUndefined()
    expect(parsed.utmSource).toBeUndefined()
    expect(parsed.utmMedium).toBeUndefined()
  })
})

describe('parsePublicApplication — errors', () => {
  it('throws a 400 naming the offending field, not a 500', () => {
    // The multipart path used to call .parse() directly, so a ZodError escaped as
    // an unhandled error and the candidate saw "Internal Server Error".
    expect.assertions(4)
    try {
      parsePublicApplication({ ...VALID, phone: '+47 '.repeat(30) })
    } catch (err: any) {
      expect(err.statusCode).toBe(400)
      expect(err.statusMessage).toContain('Phone number')
      expect(err.statusMessage).toContain('50 characters')
      expect(err.data.field).toBe('phone')
    }
  })

  it('reports a missing required field with its label', () => {
    expect.assertions(2)
    try {
      parsePublicApplication({ ...VALID, firstName: '' })
    } catch (err: any) {
      expect(err.statusCode).toBe(400)
      expect(err.statusMessage).toBe('First name: First name is required')
    }
  })

  it('rejects a submission that skipped the privacy confirmation', () => {
    // The checkbox gates the button in the browser, but the endpoint is public:
    // a client that never ticked it must not be able to apply anyway.
    expect.assertions(6)
    for (const privacyAccepted of [undefined, false, 'false']) {
      try {
        parsePublicApplication({ ...VALID, privacyAccepted })
      }
      catch (err: any) {
        expect(err.statusCode).toBe(400)
        expect(err.statusMessage).toContain('privacy notice')
      }
    }
  })

  it('accepts the string "true" that multipart submissions send', () => {
    // File uploads go out as FormData, where every field is a string.
    const parsed = parsePublicApplication({ ...VALID, privacyAccepted: 'true' })

    expect(parsed.privacyAccepted).toBe(true)
  })

  it('accepts a valid submission unchanged', () => {
    const parsed = parsePublicApplication({ ...VALID, phone: '+47 900 00 000' })

    expect(parsed.email).toBe('ada@example.com')
    expect(parsed.phone).toBe('+47 900 00 000')
    expect(parsed.responses).toEqual([])
  })
})

describe('parsePublicApplication — answer length', () => {
  /** Collect the thrown H3 error rather than repeating try/catch in every case. */
  function rejectionFor(input: Record<string, unknown>) {
    try {
      parsePublicApplication({ ...VALID, ...input })
    }
    catch (err: any) {
      return err
    }
    throw new Error('expected the validator to reject')
  }

  it('rejects a free-text answer past the hard limit', () => {
    // The field used to be a bare z.string(): a paste of a whole book was a
    // valid application, stored in full and fed to the screening model.
    const err = rejectionFor({
      responses: [{ questionId: 'q1', value: 'x'.repeat(ANSWER_TEXT_HARD_LIMIT + 1) }],
    })

    expect(err.statusCode).toBe(400)
    expect(err.data.code).toBe('answer_too_long')
    expect(err.data.max).toBe(ANSWER_TEXT_HARD_LIMIT)
    expect(err.data.field).toBe('responses')
  })

  it('accepts an answer exactly at the hard limit', () => {
    const parsed = parsePublicApplication({
      ...VALID,
      responses: [{ questionId: 'q1', value: 'x'.repeat(ANSWER_TEXT_HARD_LIMIT) }],
    })

    expect(parsed.responses).toHaveLength(1)
  })

  it('rejects a multi_select answer carrying too many options', () => {
    const err = rejectionFor({
      responses: [{ questionId: 'q1', value: Array.from({ length: ANSWER_MAX_SELECTIONS + 1 }, () => 'a') }],
    })

    expect(err.statusCode).toBe(400)
    expect(err.data.code).toBe('too_many_selections')
    expect(err.data.max).toBe(ANSWER_MAX_SELECTIONS)
  })

  it('rejects a single over-long option inside an otherwise sane selection', () => {
    const err = rejectionFor({
      responses: [{ questionId: 'q1', value: ['fine', 'x'.repeat(ANSWER_TEXT_HARD_LIMIT + 1)] }],
    })

    expect(err.data.code).toBe('answer_too_long')
  })

  it('rejects a submission answering more questions than any form has', () => {
    const err = rejectionFor({
      responses: Array.from({ length: MAX_RESPONSES_PER_APPLICATION + 1 }, (_, i) => ({
        questionId: `q${i}`,
        value: 'a',
      })),
    })

    expect(err.statusCode).toBe(400)
    expect(err.data.code).toBe('too_many_answers')
  })
})

describe('parsePublicApplication — error codes', () => {
  it('names a code the browser can translate alongside the English message', () => {
    // The statusMessage is for logs. The candidate reads the resolved code, so
    // a Norwegian applicant is not handed one English sentence mid-page.
    try {
      parsePublicApplication({ ...VALID, firstName: '' })
    }
    catch (err: any) {
      expect(err.data.code).toBe('field_required')
      expect(err.data.field).toBe('firstName')
    }

    try {
      parsePublicApplication({ ...VALID, phone: '+47 '.repeat(30) })
    }
    catch (err: any) {
      expect(err.data.code).toBe('field_too_long')
      expect(err.data.max).toBe(50)
    }

    try {
      parsePublicApplication({ ...VALID, email: 'not-an-email' })
    }
    catch (err: any) {
      expect(err.data.code).toBe('email_invalid')
    }

    try {
      parsePublicApplication({ ...VALID, privacyAccepted: false })
    }
    catch (err: any) {
      expect(err.data.code).toBe('privacy_not_accepted')
    }
  })
})

describe('answer limits', () => {
  it('caps a short_text answer well below a long_text one', () => {
    // The question type is the recruiter's statement of what they asked for.
    expect(answerMaxLength('short_text')).toBeLessThan(answerMaxLength('long_text'))
    expect(answerMaxLength('long_text')).toBe(ANSWER_TEXT_HARD_LIMIT)
  })

  it('falls back to the hard limit for a type it does not know', () => {
    // A question type added later must be bounded, not unbounded, by default.
    expect(answerMaxLength('signature_pad')).toBe(ANSWER_TEXT_HARD_LIMIT)
    expect(answerMaxLength(undefined)).toBe(ANSWER_TEXT_HARD_LIMIT)
  })

  it('measures a multi_select per option rather than joined', () => {
    // Twenty legitimate options are not one over-long answer.
    const options = Array.from({ length: 20 }, () => 'o'.repeat(60))

    expect(overlongAnswerLength('multi_select', options)).toBeNull()
    expect(overlongAnswerLength('multi_select', [...options, 'o'.repeat(600)])).toBe(600)
  })

  it('reports the offending length so the message can name it', () => {
    expect(overlongAnswerLength('short_text', 'x'.repeat(501))).toBe(501)
    expect(overlongAnswerLength('short_text', 'x'.repeat(500))).toBeNull()
  })

  it('ignores types that carry no text', () => {
    expect(overlongAnswerLength('number', 42)).toBeNull()
    expect(overlongAnswerLength('checkbox', true)).toBeNull()
  })
})

describe('blank answers', () => {
  it('treats whitespace as no answer at all', () => {
    // A single space used to satisfy both the browser check and the server's
    // "was this answered" test, so every required question was skippable.
    expect(isAnswerBlank('   ')).toBe(true)
    expect(isAnswerBlank('\n\t ')).toBe(true)
    expect(isAnswerBlank('')).toBe(true)
    expect(isAnswerBlank(undefined)).toBe(true)
    expect(isAnswerBlank([])).toBe(true)
    expect(isAnswerBlank(['  ', ''])).toBe(true)
  })

  it('keeps a real answer, including a "no"', () => {
    // A required checkbox answered false is an answer; calling it blank would
    // make such a question impossible to answer.
    expect(isAnswerBlank(false)).toBe(false)
    expect(isAnswerBlank(0)).toBe(false)
    expect(isAnswerBlank('n')).toBe(false)
    expect(isAnswerBlank(['a'])).toBe(false)
  })
})
