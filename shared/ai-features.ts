/**
 * AI-Free mode — the single list of everything in Reqcore that uses AI.
 *
 * An organization picks one of two things, once, during onboarding (and can
 * change it later under Settings → AI):
 *
 *   - AI on   (`aiFreeMode = false`, the default): AI features are available.
 *   - AI-Free (`aiFreeMode = true`): no candidate, job or company data is ever
 *     sent to an AI model. Every feature below is hidden in the UI and refused
 *     by the server.
 *
 * ── Adding a new AI feature ──
 * 1. Add an entry to `AI_FEATURES` below.
 * 2. Server: pass `{ feature: '<key>' }` to `resolveAnalysisProvider` /
 *    `resolveChatbotProvider` (the type requires it), or call
 *    `assertAiFeatureEnabled(orgId, '<key>')` if the route reaches a model
 *    some other way.
 * 3. UI: wrap the control in `v-if="aiFeature('<key>')"` from `useAiFeatures()`.
 *
 * The settings page lists these entries, so a new feature also shows up there
 * as "turned off by AI-Free mode" with no extra work.
 */

export interface AiFeatureDefinition {
  /** Short name shown in settings and in error messages. */
  label: string
  /** One line on what the feature does with AI. */
  description: string
}

export const AI_FEATURES = {
  chatbot: {
    label: 'AI assistant',
    description: 'The chat assistant that answers questions about your jobs and candidates.',
  },
  applicationScoring: {
    label: 'AI candidate scoring',
    description: 'Scoring applications against your criteria, on demand or automatically when someone applies.',
  },
  criteriaGeneration: {
    label: 'AI scoring criteria',
    description: 'Drafting scoring criteria from a job description.',
  },
  screeningQuestionGeneration: {
    label: 'AI screening questions',
    description: 'Drafting or importing application-form questions with AI.',
  },
  applicationRuleGeneration: {
    label: 'AI application rules',
    description: 'Drafting automatic application rules from plain language.',
  },
  cvExtraction: {
    label: 'AI CV reading',
    description: 'Filling in candidate details automatically from an uploaded CV.',
  },
  shareCopy: {
    label: 'AI social posts',
    description: 'Writing posts for sharing a job on social media.',
  },
  careerPageGeneration: {
    label: 'AI career page',
    description: 'Drafting your career page from your website.',
  },
} as const satisfies Record<string, AiFeatureDefinition>

export type AiFeature = keyof typeof AI_FEATURES

export const AI_FEATURE_KEYS = Object.keys(AI_FEATURES) as AiFeature[]

/** The org-level switch, as stored in `org_settings`. */
export interface AiPolicy {
  aiFreeMode: boolean
}

/**
 * Whether `feature` may run for an org with this policy.
 *
 * Every feature is currently all-or-nothing on AI-Free mode. This is the one
 * place to change if a future mode needs finer rules (for example, AI allowed
 * only on the org's own model), so callers should always go through it rather
 * than reading `aiFreeMode` directly.
 */
export function isAiFeatureEnabled(policy: AiPolicy, _feature: AiFeature): boolean {
  return !policy.aiFreeMode
}

/** Error code on the 403 the server returns when AI-Free mode blocks a call. */
export const AI_FREE_MODE_ERROR_CODE = 'AI_FREE_MODE'

export function aiFreeModeBlockedMessage(feature: AiFeature | null): string {
  const what = feature ? AI_FEATURES[feature].label : 'AI features'
  return `AI-Free mode is on for this organization, so ${what} is turned off. An admin can change this in Settings → AI.`
}
