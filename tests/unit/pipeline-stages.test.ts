import { describe, it, expect } from 'vitest'
import {
  DEFAULT_PIPELINE_STAGES,
  INTERVIEW_STAGE_KEY,
  MAX_STAGES_PER_ORG,
  STAGE_COLORS,
  STAGE_COLOR_CLASSES,
  STAGE_KEY_PATTERN,
  SYSTEM_STAGE_KEYS,
  effectivePipelineStages,
  findInterviewStage,
  humanizeStageKey,
  isInterviewStageKey,
  resolveStage,
  slugifyStageKey,
  sortStages,
  stageActionLabel,
  stageButtonClasses,
  stageCategoryViolation,
  stageCreationViolation,
  stageDeletionViolation,
  sumStageCounts,
  uniqueStageKey,
  zeroFilledStageCounts,
  type PipelineStage,
} from '~~/shared/pipeline-stages'
import { normalizeGeneratedApplicationRules, ruleActionStages } from '~~/server/utils/ai/applicationRules'
import { resetTargetFor } from '~~/server/utils/jobPipeline'

const stage = (overrides: Partial<PipelineStage> & Pick<PipelineStage, 'key'>): PipelineStage => ({
  id: overrides.key,
  name: humanizeStageKey(overrides.key),
  category: 'in_progress',
  color: 'gray',
  displayOrder: 0,
  isSystem: false,
  jobId: null,
  ...overrides,
})

/** The shared pipeline as every organization starts with it. */
const shared = (): PipelineStage[] => DEFAULT_PIPELINE_STAGES.map(s => ({ ...s, id: s.key, jobId: null }))

describe('default stages', () => {
  it('reproduce the six statuses every organization had before stages became configurable', () => {
    expect(DEFAULT_PIPELINE_STAGES.map(s => s.key)).toEqual(['new', 'screening', 'interview', 'offer', 'hired', 'rejected'])
  })

  it('mark exactly the three fixed keys as system stages, with their fixed categories', () => {
    const system = DEFAULT_PIPELINE_STAGES.filter(s => s.isSystem)
    expect(system.map(s => s.key)).toEqual([...SYSTEM_STAGE_KEYS])
    expect(system.map(s => s.category)).toEqual(['new', 'hired', 'rejected'])
  })

  it('only use keys and colours the rest of the system accepts', () => {
    for (const s of DEFAULT_PIPELINE_STAGES) {
      expect(s.key).toMatch(STAGE_KEY_PATTERN)
      expect(STAGE_COLORS).toContain(s.color)
    }
  })
})

describe('colour palette', () => {
  it('has a complete class set for every colour, so no template can hit an undefined class', () => {
    for (const color of STAGE_COLORS) {
      const classes = STAGE_COLOR_CLASSES[color]
      for (const value of Object.values(classes)) {
        expect(typeof value).toBe('string')
        expect(value.length).toBeGreaterThan(0)
      }
    }
  })
})

describe('sortStages', () => {
  it('groups by category (inbox, in progress, hired, rejected) before displayOrder', () => {
    const sorted = sortStages([
      stage({ key: 'rejected', category: 'rejected', displayOrder: 0 }),
      stage({ key: 'b', displayOrder: 5 }),
      stage({ key: 'hired', category: 'hired', displayOrder: 1 }),
      stage({ key: 'a', displayOrder: 2 }),
      stage({ key: 'new', category: 'new', displayOrder: 99 }),
      stage({ key: 'withdrawn', category: 'rejected', displayOrder: 3 }),
    ])
    expect(sorted.map(s => s.key)).toEqual(['new', 'a', 'b', 'hired', 'rejected', 'withdrawn'])
  })

  it('does not mutate its input', () => {
    const input = [stage({ key: 'b', displayOrder: 1 }), stage({ key: 'a', displayOrder: 0 })]
    sortStages(input)
    expect(input.map(s => s.key)).toEqual(['b', 'a'])
  })
})

describe('stage keys', () => {
  it('slugifies names into stable lowercase keys', () => {
    expect(slugifyStageKey('Phone screen')).toBe('phone-screen')
    expect(slugifyStageKey('  Technical   Test!! ')).toBe('technical-test')
    expect(slugifyStageKey('Référence — Check')).toBe('reference-check')
    expect(slugifyStageKey('2nd interview')).toBe('2nd-interview')
  })

  it('falls back to "stage" when nothing usable is left', () => {
    expect(slugifyStageKey('面试')).toBe('stage')
    expect(slugifyStageKey('!!!')).toBe('stage')
  })

  it('never exceeds the key length limit', () => {
    const key = slugifyStageKey('x'.repeat(200))
    expect(key.length).toBeLessThanOrEqual(48)
    expect(key).toMatch(STAGE_KEY_PATTERN)
  })

  it('derives a unique key, treating system keys as always taken', () => {
    expect(uniqueStageKey('Phone screen', [])).toBe('phone-screen')
    expect(uniqueStageKey('Phone screen', ['phone-screen'])).toBe('phone-screen-2')
    expect(uniqueStageKey('Phone screen', ['phone-screen', 'phone-screen-2'])).toBe('phone-screen-3')
    // A custom stage named like the inbox must not collide with it.
    expect(uniqueStageKey('New', [])).toBe('new-2')
    expect(uniqueStageKey('Rejected', ['rejected'])).toBe('rejected-2')
  })

  it('keeps suffixed keys within the length limit', () => {
    const long = 'y'.repeat(60)
    const first = uniqueStageKey(long, [])
    const second = uniqueStageKey(long, [first])
    expect(second.length).toBeLessThanOrEqual(48)
    expect(second.endsWith('-2')).toBe(true)
    expect(second).toMatch(STAGE_KEY_PATTERN)
  })
})

describe('resolveStage', () => {
  const stages = [stage({ key: 'new', name: 'Inbox', category: 'new', color: 'blue' })]

  it('returns the real stage when the key exists', () => {
    expect(resolveStage(stages, 'new').name).toBe('Inbox')
  })

  it('falls back to a grey placeholder for a deleted stage, preferring a snapshotted label', () => {
    expect(resolveStage(stages, 'phone-screen')).toEqual({
      key: 'phone-screen',
      name: 'Phone screen',
      category: 'in_progress',
      color: 'gray',
    })
    expect(resolveStage(stages, 'phone-screen', 'Telefonintervju').name).toBe('Telefonintervju')
    expect(resolveStage(stages, 'phone-screen', '   ').name).toBe('Phone screen')
  })
})

describe('action presentation', () => {
  it('labels the inbox move as re-opening and everything else by name', () => {
    expect(stageActionLabel(stage({ key: 'new', name: 'New', category: 'new' }))).toBe('Re-open')
    expect(stageActionLabel(stage({ key: 'offer', name: 'Offer' }))).toBe('Offer')
  })

  it('styles rejected-type stages as destructive regardless of colour', () => {
    expect(stageButtonClasses(stage({ key: 'withdrawn', category: 'rejected', color: 'teal' }))).toContain('danger')
    expect(stageButtonClasses(stage({ key: 'offer', color: 'teal' }))).toContain('teal')
  })
})

describe('counts', () => {
  const stages = [
    stage({ key: 'new', category: 'new' }),
    stage({ key: 'screening' }),
    stage({ key: 'hired', category: 'hired' }),
    stage({ key: 'rejected', category: 'rejected' }),
  ]

  it('zero-fills every stage and keeps unknown keys from the data', () => {
    expect(zeroFilledStageCounts(stages, { screening: 4, ghost: '2' as unknown as number })).toEqual({
      new: 0, screening: 4, hired: 0, rejected: 0, ghost: 2,
    })
  })

  it('sums by predicate and treats missing keys as zero', () => {
    const counts = { new: 3, screening: 2, rejected: 5 }
    expect(sumStageCounts(counts, stages)).toBe(10)
    expect(sumStageCounts(counts, stages, s => s.category !== 'rejected')).toBe(5)
    expect(sumStageCounts(null, stages)).toBe(0)
  })
})

describe('invariants', () => {
  const system = stage({ key: 'hired', name: 'Hired', category: 'hired', isSystem: true })
  const custom = stage({ key: 'offer', name: 'Offer' })

  it('refuse to delete a system stage', () => {
    expect(stageDeletionViolation(system)?.code).toBe('system_stage_delete')
    expect(stageDeletionViolation(custom)).toBeNull()
  })

  it('refuse to re-categorise a system stage or to create a second inbox', () => {
    expect(stageCategoryViolation(system, 'in_progress')?.code).toBe('system_stage_category')
    expect(stageCategoryViolation(system, 'hired')).toBeNull()
    expect(stageCategoryViolation(custom, 'new')?.code).toBe('reserved_category')
    expect(stageCategoryViolation(custom, 'rejected')).toBeNull()
  })

  it('cap the number of stages and forbid duplicate names case-insensitively', () => {
    const many = Array.from({ length: MAX_STAGES_PER_ORG }, (_, i) => stage({ key: `s${i}`, name: `Stage ${i}` }))
    expect(stageCreationViolation(many, 'Another')?.code).toBe('too_many_stages')
    expect(stageCreationViolation([custom], '  OFFER ')?.code).toBe('duplicate_name')
    expect(stageCreationViolation([custom], 'Final offer')).toBeNull()
  })
})

describe('rule actions follow the pipeline', () => {
  it('offers every stage except the inbox, in pipeline order', () => {
    expect(ruleActionStages().map(s => s.key)).toEqual(['screening', 'interview', 'offer', 'hired', 'rejected'])
  })

  it('drops generated rules that target a stage the organization does not have', () => {
    const questions = [{ id: 'q', label: 'Licence?', type: 'checkbox' as const, required: true, options: null }]
    const rules = normalizeGeneratedApplicationRules([
      { name: 'Known', matchType: 'all', action: 'screening', conditions: [{ questionId: 'q', operator: 'is_true', value: null }] },
      { name: 'Unknown', matchType: 'all', action: 'phone-screen', conditions: [{ questionId: 'q', operator: 'is_true', value: null }] },
    ], questions)
    expect(rules.map(r => r.name)).toEqual(['Known'])
  })

  it('orders rejections first, then later stages before earlier ones, for a custom pipeline', () => {
    const custom: PipelineStage[] = sortStages([
      stage({ key: 'new', category: 'new', displayOrder: 0 }),
      stage({ key: 'phone-screen', displayOrder: 1 }),
      stage({ key: 'onsite', displayOrder: 2 }),
      stage({ key: 'hired', category: 'hired', displayOrder: 3, isSystem: true }),
      stage({ key: 'rejected', category: 'rejected', displayOrder: 4, isSystem: true }),
    ])
    const questions = [{ id: 'q', label: 'Years', type: 'number' as const, required: true, options: null }]
    const rules = normalizeGeneratedApplicationRules([
      { name: 'Early', matchType: 'all', action: 'phone-screen', conditions: [{ questionId: 'q', operator: 'gte', value: 1 }] },
      { name: 'Strong', matchType: 'all', action: 'onsite', conditions: [{ questionId: 'q', operator: 'gte', value: 5 }] },
      { name: 'Out', matchType: 'all', action: 'rejected', conditions: [{ questionId: 'q', operator: 'lt', value: 1 }] },
    ], questions, custom)
    expect(rules.map(r => r.name)).toEqual(['Out', 'Strong', 'Early'])
  })
})

describe('per-job pipelines', () => {
  const jobId = 'job-1'
  const own = [
    stage({ key: 'screening-2', name: 'Screening', color: 'violet', displayOrder: 1, jobId }),
    stage({ key: 'take-home', name: 'Take-home', color: 'cyan', displayOrder: 2, jobId }),
    stage({ key: 'interview-2', name: 'Interview', color: 'amber', displayOrder: 3, jobId }),
  ]
  const otherJobs = [stage({ key: 'ref-check', name: 'Reference check', jobId: 'job-2' })]

  it('uses the shared pipeline as-is for a job without its own', () => {
    const result = effectivePipelineStages(shared(), [...own, ...otherJobs], { id: jobId, hasCustomPipeline: false })
    expect(result.map(s => s.key)).toEqual(['new', 'screening', 'interview', 'offer', 'hired', 'rejected'])
    expect(effectivePipelineStages(shared(), own, null).map(s => s.key)).toEqual(result.map(s => s.key))
  })

  it('combines the shared system stages with only this job\'s own stages for a job with its own', () => {
    const result = effectivePipelineStages(shared(), [...own, ...otherJobs], { id: jobId, hasCustomPipeline: true })
    expect(result.map(s => s.key)).toEqual(['new', 'screening-2', 'take-home', 'interview-2', 'hired', 'rejected'])
    expect(result.filter(s => s.isSystem).every(s => s.jobId === null)).toBe(true)
    expect(result.some(s => s.key === 'screening' || s.key === 'ref-check')).toBe(false)
  })

  it('ignores job-owned rows that leaked into the shared list', () => {
    const result = effectivePipelineStages([...shared(), ...own], own, null)
    expect(result.every(s => s.jobId === null)).toBe(true)
  })

  it('recognises the interview stage by its key or by a copy of it', () => {
    expect(isInterviewStageKey(INTERVIEW_STAGE_KEY)).toBe(true)
    expect(isInterviewStageKey('interview-2')).toBe(true)
    expect(isInterviewStageKey('interview-final')).toBe(false)
    expect(isInterviewStageKey('final-interview')).toBe(false)
  })

  it('finds the interview stage, preferring the exact key over a copy, and null when absent', () => {
    expect(findInterviewStage([stage({ key: 'interview-2' }), stage({ key: 'interview' })])?.key).toBe('interview')
    expect(findInterviewStage(own)?.key).toBe('interview-2')
    expect(findInterviewStage([stage({ key: 'offer' })])).toBeNull()
  })

  describe('going back to the shared pipeline', () => {
    const sharedStages = [
      ...shared(),
      stage({ key: 'withdrawn', name: 'Withdrawn', category: 'rejected', displayOrder: 6 }),
    ]

    it('prefers the shared stage with the same name and type', () => {
      expect(resetTargetFor(own[0]!, sharedStages).key).toBe('screening')
      expect(resetTargetFor(stage({ key: 'x', name: 'withdrawn', category: 'rejected', jobId }), sharedStages).key).toBe('withdrawn')
    })

    it('falls back to a same-name stage of another type before a same-type stage', () => {
      const renamed = stage({ key: 'x', name: 'Offer', category: 'hired', jobId })
      expect(resetTargetFor(renamed, sharedStages).key).toBe('offer')
    })

    it('falls back to the first shared stage of the same type, then the system stage', () => {
      expect(resetTargetFor(own[1]!, sharedStages).key).toBe('screening')
      const noCustom = shared().filter(s => s.isSystem)
      expect(resetTargetFor(own[1]!, noCustom).key).toBe('new')
      expect(resetTargetFor(stage({ key: 'x', name: 'Signed', category: 'hired', jobId }), noCustom).key).toBe('hired')
      expect(resetTargetFor(stage({ key: 'x', name: 'Ghosted', category: 'rejected', jobId }), noCustom).key).toBe('rejected')
    })
  })
})
