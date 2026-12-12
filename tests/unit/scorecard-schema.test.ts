import { describe, expect, it } from 'vitest'
import {
  createScorecardTemplateSchema,
  saveScorecardSchema,
} from '../../server/utils/schemas/scorecard'

const validTemplate = {
  name: 'Engineering interview',
  scaleMax: 4,
  criteria: [{ title: 'Role competence', description: 'Can they do the work.' }],
}

describe('scorecard template schema', () => {
  it('defaults to the four-point scale', () => {
    const result = createScorecardTemplateSchema.parse({
      name: 'General',
      criteria: [{ title: 'Motivation' }],
    })
    expect(result.scaleMax).toBe(4)
    expect(result.isDefault).toBe(false)
  })

  it('rejects a rubric with no criteria — there would be nothing to score', () => {
    expect(createScorecardTemplateSchema.safeParse({ ...validTemplate, criteria: [] }).success).toBe(false)
  })

  it('accepts a fully labelled scale', () => {
    const result = createScorecardTemplateSchema.safeParse({
      ...validTemplate,
      scaleLabels: ['One', 'Two', 'Three', 'Four'],
    })
    expect(result.success).toBe(true)
  })

  it('accepts no labels at all', () => {
    expect(createScorecardTemplateSchema.safeParse({ ...validTemplate, scaleLabels: null }).success).toBe(true)
  })

  it('rejects a half-labelled scale: numbered and named points side by side read as a bug', () => {
    const result = createScorecardTemplateSchema.safeParse({
      ...validTemplate,
      scaleLabels: ['One', 'Two'],
    })
    expect(result.success).toBe(false)
  })

  it('rejects a scale outside the supported range', () => {
    expect(createScorecardTemplateSchema.safeParse({ ...validTemplate, scaleMax: 1 }).success).toBe(false)
    expect(createScorecardTemplateSchema.safeParse({ ...validTemplate, scaleMax: 11 }).success).toBe(false)
  })

  it('trims a title down to nothing and rejects it', () => {
    expect(createScorecardTemplateSchema.safeParse({
      ...validTemplate,
      criteria: [{ title: '   ' }],
    }).success).toBe(false)
  })
})

describe('saving a scorecard', () => {
  it('defaults to a draft, not a submission', () => {
    const result = saveScorecardSchema.parse({})
    expect(result.submit).toBe(false)
    expect(result.ratings).toEqual([])
  })

  it('accepts a null score — "not assessed" is a real answer', () => {
    const result = saveScorecardSchema.parse({
      ratings: [{ criterionKey: 'competence', score: null, comment: 'Did not come up.' }],
    })
    expect(result.ratings[0]!.score).toBeNull()
  })

  it('rejects a score below the bottom of any scale', () => {
    expect(saveScorecardSchema.safeParse({
      ratings: [{ criterionKey: 'competence', score: 0 }],
    }).success).toBe(false)
  })

  it('rejects an unknown recommendation', () => {
    expect(saveScorecardSchema.safeParse({ recommendation: 'maybe' }).success).toBe(false)
  })
})
