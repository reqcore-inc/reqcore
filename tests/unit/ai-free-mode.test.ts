/**
 * AI-Free mode: one org-level switch that turns off every AI feature.
 *
 * Pins the three things the promise rests on: the shared feature registry,
 * the server-side 403 before any provider is resolved, and that every AI
 * route names the feature it serves.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AI_FEATURES,
  AI_FEATURE_KEYS,
  AI_FREE_MODE_ERROR_CODE,
  aiFreeModeBlockedMessage,
  isAiFeatureEnabled,
} from '../../shared/ai-features'

const state = vi.hoisted(() => ({ aiFreeMode: false as boolean | undefined }))

vi.stubGlobal('db', {
  query: {
    orgSettings: {
      findFirst: vi.fn(async () => (state.aiFreeMode === undefined ? undefined : { aiFreeMode: state.aiFreeMode })),
    },
  },
})
vi.stubGlobal('createError', (input: { statusCode: number, statusMessage: string, data?: unknown }) =>
  Object.assign(new Error(input.statusMessage), input))

const { assertAiFeatureEnabled, isAiFreeMode } = await import('../../server/utils/ai/aiFreeMode')

const read = (path: string) => readFileSync(resolve(__dirname, '../..', path), 'utf8')

describe('shared AI feature registry', () => {
  it('turns every feature off in AI-Free mode and on otherwise', () => {
    for (const feature of AI_FEATURE_KEYS) {
      expect(isAiFeatureEnabled({ aiFreeMode: true }, feature)).toBe(false)
      expect(isAiFeatureEnabled({ aiFreeMode: false }, feature)).toBe(true)
    }
  })

  it('gives every feature a label and description for the settings page', () => {
    for (const def of Object.values(AI_FEATURES)) {
      expect(def.label.length).toBeGreaterThan(0)
      expect(def.description.length).toBeGreaterThan(0)
    }
  })

  it('names the feature in the blocked message', () => {
    expect(aiFreeModeBlockedMessage('cvExtraction')).toContain(AI_FEATURES.cvExtraction.label)
    expect(aiFreeModeBlockedMessage(null)).toContain('AI-Free mode')
  })
})

describe('assertAiFeatureEnabled', () => {
  beforeEach(() => {
    state.aiFreeMode = false
  })

  it('allows AI when the org has not turned on AI-Free mode', async () => {
    await expect(assertAiFeatureEnabled('org-1', 'chatbot')).resolves.toBeUndefined()
  })

  it('allows AI for an org with no settings row yet', async () => {
    state.aiFreeMode = undefined
    expect(await isAiFreeMode('org-1')).toBe(false)
    await expect(assertAiFeatureEnabled('org-1', 'chatbot')).resolves.toBeUndefined()
  })

  it('refuses with a 403 and a machine-readable code in AI-Free mode', async () => {
    state.aiFreeMode = true
    await expect(assertAiFeatureEnabled('org-1', 'applicationScoring')).rejects.toMatchObject({
      statusCode: 403,
      data: { code: AI_FREE_MODE_ERROR_CODE, feature: 'applicationScoring' },
    })
  })

  it('still refuses a caller that did not name its feature', async () => {
    state.aiFreeMode = true
    await expect(assertAiFeatureEnabled('org-1', null)).rejects.toMatchObject({ statusCode: 403 })
  })
})

describe('every AI route goes through the AI-Free check', () => {
  const resolverCallers = [
    'server/api/applications/[id]/analyze.post.ts',
    'server/api/candidates/extract-cv.post.ts',
    'server/api/career-page/generate.post.ts',
    'server/api/jobs/[id]/share-copy.post.ts',
    'server/api/jobs/[id]/rules/generate.post.ts',
    'server/api/jobs/[id]/questions/generate.post.ts',
    'server/api/jobs/[id]/questions/import.post.ts',
    'server/api/ai-config/generate-criteria.post.ts',
    'server/api/ai-config/generate-questions.post.ts',
    'server/api/ai-config/import-questions.post.ts',
    'server/utils/ai/autoScore.ts',
  ]

  it.each(resolverCallers)('%s names its feature when resolving a provider', (path) => {
    expect(read(path)).toMatch(/resolveAnalysisProvider\(orgId, \{ feature: '\w+'/)
  })

  it('checks AI-Free mode inside both provider resolvers', () => {
    const resolver = read('server/utils/ai/resolveProvider.ts')
    expect(resolver.match(/await assertAiFeatureEnabled\(/g)?.length).toBe(2)
  })

  it('checks it on the criteria route that reads the AI config directly', () => {
    expect(read('server/api/jobs/[id]/criteria/generate.post.ts'))
      .toMatch(/assertAiFeatureEnabled\(orgId, 'criteriaGeneration'\)/)
  })

  it('does not tell applicants about AI screening, or run it, in AI-Free mode', () => {
    expect(read('server/api/public/jobs/[slug].get.ts'))
      .toMatch(/aiScreeningEnabled: autoScoreOnApply && !settings\?\.aiFreeMode/)
    expect(read('server/api/public/jobs/[slug]/apply.post.ts'))
      .toMatch(/if \(existingJob\.autoScoreOnApply && await isAiFreeMode\(existingJob\.organizationId\)\)/)
  })

  it('is asked during onboarding and saved to org settings', () => {
    const welcome = read('app/pages/onboarding/welcome.vue')
    expect(welcome).toMatch(/isAiStep/)
    expect(welcome).toMatch(/setAiFreeMode\(aiChoice\.value === 'ai_free'\)/)
  })
})
