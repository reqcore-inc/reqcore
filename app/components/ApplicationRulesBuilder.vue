<script setup lang="ts">
import {
  Plus,
  Trash2,
  ChevronUp,
  ChevronDown,
  Zap,
  AlertTriangle,
  PlayCircle,
  Sparkles,
  Loader2,
  ShieldCheck,
  RotateCcw,
} from 'lucide-vue-next'
import {
  OPERATOR_META,
  OPERATORS_BY_QUESTION_TYPE,
  ruleActionLabel,
  type QuestionType,
  type RuleAction,
  type RuleMatchType,
  type RuleOperator,
  type ApplicationRuleInput,
  type RuleCondition,
} from '~~/shared/application-rules'
import { INITIAL_STAGE_KEY } from '~~/shared/pipeline-stages'
import { ruleProtectedTraitWarnings } from '~~/shared/rule-compliance'
import type { ApplicationRule } from '~/composables/useApplicationRules'

/** Grant wording in a grants workspace; recruiting copy otherwise. */
const { tw } = useAwardTerms()

const { t } = useI18n()

interface FormQuestion {
  id: string
  label: string
  type: QuestionType
  options?: string[] | null
  /** Checked alongside the label for protected traits, as the server does. */
  description?: string | null
}

type AiGenerationState = 'idle' | 'running' | 'done' | 'failed' | 'unavailable'

const props = defineProps<{
  questions: FormQuestion[]
  serverRules: ApplicationRule[]
  saving: boolean
  running: boolean
  aiGenerationState: AiGenerationState
  aiGenerationError: string | null
  aiGeneratedDraft: { id: number, rules: ApplicationRuleInput[] } | null
}>()

const emit = defineEmits<{
  save: [rules: ApplicationRuleInput[]]
  run: []
  generate: []
}>()

// ─────────────────────────────────────────────
// Local editable draft (each rule/condition carries a client key)
// ─────────────────────────────────────────────

interface DraftCondition extends RuleCondition {
  _key: string
}
interface DraftRule {
  _key: string
  name: string
  matchType: RuleMatchType
  action: RuleAction
  enabled: boolean
  conditions: DraftCondition[]
}

const key = () => crypto.randomUUID()

function toDraft(rules: ApplicationRuleInput[]): DraftRule[] {
  return rules.map(r => ({
    _key: key(),
    name: r.name,
    matchType: r.matchType,
    action: r.action,
    enabled: r.enabled,
    conditions: (r.conditions ?? []).map(c => ({ ...c, _key: key() })),
  }))
}

const draft = ref<DraftRule[]>(toDraft(props.serverRules))
const previousDraft = ref<ApplicationRuleInput[] | null>(null)
const aiDraftApplied = ref(false)

function resetDraft(rules: ApplicationRuleInput[] = props.serverRules) {
  draft.value = toDraft(rules)
  previousDraft.value = null
  aiDraftApplied.value = false
}

// Reset the draft whenever the server set changes (after a save/refresh).
watch(() => props.serverRules, rules => resetDraft(rules), { deep: true })

// ─────────────────────────────────────────────
// Dirty tracking — compare draft vs server (ignoring client keys)
// ─────────────────────────────────────────────

function toPayload(rules: DraftRule[]): ApplicationRuleInput[] {
  return rules.map(r => ({
    name: r.name.trim(),
    matchType: r.matchType,
    action: r.action,
    enabled: r.enabled,
    conditions: r.conditions.map(({ _key, ...c }) => c),
  }))
}

watch(() => props.aiGeneratedDraft?.id, (id) => {
  if (!id || !props.aiGeneratedDraft) return
  previousDraft.value = toPayload(draft.value)
  draft.value = toDraft(props.aiGeneratedDraft.rules)
  aiDraftApplied.value = true
})

function undoAiDraft() {
  if (!previousDraft.value) return
  draft.value = toDraft(previousDraft.value)
  previousDraft.value = null
  aiDraftApplied.value = false
}

/**
 * The fields that make two rule sets different. Both sides go through this,
 * so a rule loaded with extra fields (an id, a copied question type — as on a
 * duplicated programme) does not read as an unsaved change nobody made.
 */
function comparable(rules: ApplicationRuleInput[]): string {
  return JSON.stringify(rules.map(r => ({
    name: r.name.trim(),
    matchType: r.matchType,
    action: r.action,
    enabled: r.enabled,
    conditions: (r.conditions ?? []).map(c => ({ questionId: c.questionId, operator: c.operator, value: c.value ?? null })),
  })))
}

const serverPayload = computed(() => comparable(props.serverRules))
const draftPayload = computed(() => comparable(toPayload(draft.value)))
const isDirty = computed(() => draftPayload.value !== serverPayload.value)

// Brief "Changes saved." flash in the save bar: a save that finished with the
// draft back in sync with the server is the only way to get here.
const justSaved = ref(false)
let justSavedTimer: ReturnType<typeof setTimeout> | undefined
watch(() => props.saving, (now, was) => {
  if (!was || now || isDirty.value) return
  justSaved.value = true
  clearTimeout(justSavedTimer)
  justSavedTimer = setTimeout(() => { justSaved.value = false }, 2000)
})

// ─────────────────────────────────────────────
// Question / operator helpers
// ─────────────────────────────────────────────

const questionMap = computed<Record<string, FormQuestion>>(() =>
  Object.fromEntries(props.questions.map(q => [q.id, q])),
)

function operatorsFor(questionId: string): RuleOperator[] {
  const q = questionMap.value[questionId]
  return q ? OPERATORS_BY_QUESTION_TYPE[q.type] : []
}

function valueInputFor(cond: DraftCondition): string {
  return OPERATOR_META[cond.operator]?.valueInput ?? 'none'
}

function optionsFor(questionId: string): string[] {
  return questionMap.value[questionId]?.options ?? []
}

function isMissingQuestion(questionId: string): boolean {
  return !!questionId && !questionMap.value[questionId]
}

// ─────────────────────────────────────────────
// Mutations
// ─────────────────────────────────────────────

const canAdd = computed(() => props.questions.length > 0)

function addRule() {
  if (!canAdd.value) return
  const firstQ = props.questions[0]
  draft.value.push({
    _key: key(),
    name: `Rule ${draft.value.length + 1}`,
    matchType: 'all',
    action: 'rejected',
    enabled: true,
    conditions: firstQ ? [newCondition(firstQ.id)] : [],
  })
}

function newCondition(questionId: string): DraftCondition {
  const ops = questionId ? OPERATORS_BY_QUESTION_TYPE[questionMap.value[questionId]!.type] : []
  return { _key: key(), questionId, operator: ops[0] ?? 'is_answered', value: undefined }
}

function removeRule(idx: number) {
  draft.value.splice(idx, 1)
}

function moveRule(idx: number, dir: -1 | 1) {
  const target = idx + dir
  if (target < 0 || target >= draft.value.length) return
  const [item] = draft.value.splice(idx, 1)
  draft.value.splice(target, 0, item!)
}

function addCondition(rule: DraftRule) {
  const firstQ = props.questions[0]
  rule.conditions.push(newCondition(firstQ?.id ?? ''))
}

function removeCondition(rule: DraftRule, idx: number) {
  rule.conditions.splice(idx, 1)
}

// When the question changes, reset operator + value to valid defaults.
function onQuestionChange(cond: DraftCondition) {
  const ops = operatorsFor(cond.questionId)
  cond.operator = ops[0] ?? 'is_answered'
  cond.value = undefined
}

// When the operator changes, drop a value that no longer applies.
function onOperatorChange(cond: DraftCondition) {
  const kind = valueInputFor(cond)
  if (kind === 'none') cond.value = undefined
  else if (kind === 'multiselect' && !Array.isArray(cond.value)) cond.value = []
  else if (kind !== 'multiselect' && Array.isArray(cond.value)) cond.value = undefined
}

function toggleOption(cond: DraftCondition, option: string) {
  const arr = Array.isArray(cond.value) ? [...cond.value] : []
  const i = arr.indexOf(option)
  if (i >= 0) arr.splice(i, 1)
  else arr.push(option)
  cond.value = arr
}

function isOptionSelected(cond: DraftCondition, option: string): boolean {
  return Array.isArray(cond.value) && cond.value.includes(option)
}

// ─────────────────────────────────────────────
// Validation + save
// ─────────────────────────────────────────────

const validationError = computed<string | null>(() => {
  for (const r of draft.value) {
    if (!r.name.trim()) return t('dashboard.rulesBuilder.errRuleName')
    if (r.conditions.length === 0) return `"${r.name}" needs at least one condition.`
    for (const c of r.conditions) {
      if (!c.questionId || isMissingQuestion(c.questionId)) return `"${r.name}" references a deleted question — fix or remove it.`
      const kind = OPERATOR_META[c.operator]?.valueInput
      if (kind === 'text' && !String(c.value ?? '').trim()) return `"${r.name}" is missing a value.`
      if (kind === 'number' && (c.value === undefined || c.value === null || c.value === '')) return `"${r.name}" is missing a number.`
      if (kind === 'date' && !c.value) return `"${r.name}" is missing a date.`
      if (kind === 'multiselect' && (!Array.isArray(c.value) || c.value.length === 0)) return `"${r.name}" needs at least one option selected.`
    }
  }
  return null
})

// A rule can route to any of the job's stages except the inbox, where every
// application already starts. Stages come from usePipelineStages(), scoped to
// the job so a job with its own pipeline offers its own stages.
const route = useRoute()
const { stages: pipelineStages, stage: pipelineStage, classes: stageColorClasses } = usePipelineStages(() => route.params.id as string)

const actionOptions = computed(() => pipelineStages.value
  .filter(stage => stage.key !== INITIAL_STAGE_KEY)
  .map(stage => ({ value: stage.key, label: ruleActionLabel(stage) })))

/**
 * Stage keys the organization treats as a rejection — its own "Not proceeding"
 * counts, not just the built-in one. Drives how loudly the protected-trait
 * warning below is phrased.
 */
const rejectingActions = computed(() => new Set(
  pipelineStages.value.filter(stage => stage.category === 'rejected').map(stage => stage.key),
))

/**
 * Recomputed from the draft rather than fetched, so the warning appears the
 * moment the recruiter picks the question — not after a save that already put
 * the rule live. The server runs the same check on save and records the result.
 */
function protectedTraitWarningsFor(rule: DraftRule) {
  return ruleProtectedTraitWarnings([rule], props.questions, rejectingActions.value)
}

/** True when a saved rule targets a stage that no longer exists. */
function isMissingAction(action: RuleAction): boolean {
  return pipelineStages.value.length > 0 && !pipelineStages.value.some(stage => stage.key === action)
}

function actionBadgeClass(action: RuleAction): string {
  const stage = pipelineStage(action)
  if (stage.category === 'rejected') return 'text-danger-600 dark:text-danger-400'
  return stageColorClasses(action).text
}

function handleSave() {
  if (validationError.value) return
  emit('save', toPayload(draft.value))
}

const selectClass = 'rounded-md border border-surface-300 dark:border-surface-600 bg-white dark:bg-surface-900 px-2.5 py-1.5 text-sm text-surface-800 dark:text-surface-200 focus:outline-none focus:ring-2 focus:ring-brand-500/40'
const inputClass = selectClass + ' min-w-0'

const { aiFeature } = useAiFeatures()
</script>

<template>
  <div>
    <!-- Intro -->
    <div class="mb-5 flex flex-wrap items-start gap-3">
      <div class="mt-0.5 rounded-lg bg-brand-50 dark:bg-brand-950/50 p-2 ring-1 ring-inset ring-brand-100 dark:ring-brand-900">
        <Zap class="size-4 text-brand-600 dark:text-brand-400" />
      </div>
      <div class="min-w-0 flex-1">
        <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.rulesBuilder.title') }}</h2>
        <p class="mt-0.5 text-sm text-surface-500 dark:text-surface-400 max-w-2xl">
          {{ $t('dashboard.rulesBuilder.subtitle') }}
        </p>
      </div>
      <button
        v-if="aiFeature('applicationRuleGeneration')"
        type="button"
        :disabled="questions.length === 0 || aiGenerationState === 'running'"
        class="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-brand-200 bg-white px-3 py-2 text-sm font-semibold text-brand-700 transition-colors hover:bg-brand-50 disabled:opacity-50 dark:border-brand-800 dark:bg-surface-900 dark:text-brand-300 dark:hover:bg-brand-950/50"
        :title="questions.length === 0 ? $t('dashboard.rulesBuilder.addQuestionsFirst') : undefined"
        @click="emit('generate')"
      >
        <Loader2 v-if="aiGenerationState === 'running'" class="size-4 animate-spin" />
        <Sparkles v-else class="size-4" />
        <template v-if="aiGenerationState === 'running'">{{ $t('dashboard.rulesBuilder.generating') }}</template>
        <template v-else-if="aiGenerationState === 'failed' || aiGenerationState === 'unavailable'">{{ $t('dashboard.rulesBuilder.tryAgain') }}</template>
        <template v-else-if="draft.length > 0">{{ $t('dashboard.rulesBuilder.regenerateWithAi') }}</template>
        <template v-else>{{ $t('dashboard.rulesBuilder.generateWithAi') }}</template>
      </button>
    </div>

    <div
      v-if="aiGenerationState === 'running' || aiDraftApplied || aiGenerationState === 'failed' || aiGenerationState === 'unavailable'"
      class="mb-5 rounded-lg border p-3"
      :class="aiGenerationState === 'failed' || aiGenerationState === 'unavailable'
        ? 'border-danger-200 bg-danger-50 dark:border-danger-900 dark:bg-danger-950/30'
        : 'border-brand-100 bg-brand-50/60 dark:border-brand-900 dark:bg-brand-950/30'"
      aria-live="polite"
    >
      <div class="flex items-start gap-2.5">
        <Loader2
          v-if="aiGenerationState === 'running'"
          class="mt-0.5 size-4 shrink-0 animate-spin text-brand-600 dark:text-brand-400"
        />
        <AlertTriangle
          v-else-if="aiGenerationState === 'failed' || aiGenerationState === 'unavailable'"
          class="mt-0.5 size-4 shrink-0 text-danger-600 dark:text-danger-400"
        />
        <ShieldCheck v-else class="mt-0.5 size-4 shrink-0 text-brand-600 dark:text-brand-400" />

        <div class="min-w-0 flex-1">
          <p class="text-xs font-medium text-surface-700 dark:text-surface-300">
            <template v-if="aiGenerationState === 'running'">{{ tw('dashboard.rulesBuilder.aiMatching') }}</template>
            <template v-else-if="aiGenerationState === 'failed' || aiGenerationState === 'unavailable'">{{ $t('dashboard.rulesBuilder.aiNoRules') }}</template>
            <template v-else>{{ tw('dashboard.rulesBuilder.aiDrafted') }}</template>
          </p>
          <p class="mt-1 text-xs leading-relaxed text-surface-500 dark:text-surface-400">
            <template v-if="aiGenerationError">{{ aiGenerationError }}</template>
            <template v-else-if="aiGenerationState === 'running'">{{ $t('dashboard.rulesBuilder.rulesUnchanged') }}</template>
            <template v-else>{{ $t('dashboard.rulesBuilder.reviewDraft') }}</template>
          </p>
        </div>

        <button
          v-if="aiDraftApplied && previousDraft"
          type="button"
          class="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-brand-700 transition-colors hover:bg-brand-100 dark:text-brand-300 dark:hover:bg-brand-900/60"
          @click="undoAiDraft"
        >
          <RotateCcw class="size-3.5" />
          {{ $t('dashboard.rulesBuilder.undo') }}
        </button>
      </div>
    </div>

    <!-- No questions yet -->
    <div
      v-if="questions.length === 0"
      class="rounded-lg border border-dashed border-surface-300 dark:border-surface-700 p-8 text-center"
    >
      <p class="text-sm text-surface-500 dark:text-surface-400">
        <i18n-t keypath="dashboard.rulesBuilder.needQuestions" tag="span" scope="global">
          <template #link>
            <NuxtLink :to="$localePath(`/dashboard/jobs/${$route.params.id}/application-form`)" class="text-brand-600 dark:text-brand-400 underline">{{ $t('dashboard.rulesBuilder.applicationFormLink') }}</NuxtLink>
          </template>
        </i18n-t>
      </p>
    </div>

    <template v-else>
      <!-- Empty state -->
      <div
        v-if="draft.length === 0"
        class="rounded-lg border border-dashed border-surface-300 dark:border-surface-700 p-8 text-center"
      >
        <p class="text-sm text-surface-500 dark:text-surface-400 mb-4">
          {{ $t('dashboard.rulesBuilder.noRules') }}
        </p>
        <button
          class="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-700 transition-colors"
          @click="addRule"
        >
          <Plus class="size-4" /> {{ $t('dashboard.rulesBuilder.addFirstRule') }}
        </button>
      </div>

      <!-- Rule cards -->
      <div v-else class="space-y-4">
        <div
          v-for="(rule, ri) in draft"
          :key="rule._key"
          class="card"
          :class="{ 'opacity-60': !rule.enabled }"
        >
          <!-- Card header -->
          <div class="flex items-center gap-2 px-4 py-3 border-b border-surface-100 dark:border-surface-800">
            <input
              v-model="rule.name"
              type="text"
              :placeholder="$t('dashboard.rulesBuilder.phRuleName')"
              class="flex-1 min-w-0 bg-transparent text-sm font-semibold text-surface-900 dark:text-surface-100 focus:outline-none placeholder:text-surface-400 placeholder:font-normal"
            />

            <!-- Enable toggle -->
            <button
              type="button"
              role="switch"
              :aria-checked="rule.enabled"
              class="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors"
              :class="rule.enabled ? 'bg-brand-600' : 'bg-surface-300 dark:bg-surface-700'"
              @click="rule.enabled = !rule.enabled"
            >
              <span class="inline-block size-4 transform rounded-full bg-white transition-transform" :class="rule.enabled ? 'translate-x-4' : 'translate-x-0.5'" />
            </button>

            <div class="flex items-center">
              <button
                class="rounded p-1 text-surface-400 hover:text-surface-700 dark:hover:text-surface-200 disabled:opacity-30"
                :disabled="ri === 0"
                :title="$t('dashboard.rulesBuilder.moveUp')"
                @click="moveRule(ri, -1)"
              >
                <ChevronUp class="size-4" />
              </button>
              <button
                class="rounded p-1 text-surface-400 hover:text-surface-700 dark:hover:text-surface-200 disabled:opacity-30"
                :disabled="ri === draft.length - 1"
                :title="$t('dashboard.rulesBuilder.moveDown')"
                @click="moveRule(ri, 1)"
              >
                <ChevronDown class="size-4" />
              </button>
            </div>
            <button
              class="rounded p-1 text-surface-400 hover:text-danger-600 dark:hover:text-danger-400"
              :title="$t('dashboard.rulesBuilder.deleteRule')"
              @click="removeRule(ri)"
            >
              <Trash2 class="size-4" />
            </button>
          </div>

          <!-- Conditions -->
          <div class="px-4 py-3 space-y-2.5">
            <div class="flex flex-wrap items-center gap-2 text-sm text-surface-500 dark:text-surface-400">
              <span>{{ $t('dashboard.rulesBuilder.applyWhen') }}</span>
              <select v-model="rule.matchType" :class="selectClass" class="py-1">
                <option value="all">{{ $t('dashboard.rulesBuilder.everyCondition') }}</option>
                <option value="any">{{ $t('dashboard.rulesBuilder.atLeastOne') }}</option>
              </select>
            </div>

            <div
              v-for="(cond, ci) in rule.conditions"
              :key="cond._key"
              class="flex flex-wrap items-center gap-2 rounded-lg bg-surface-50 dark:bg-surface-800/50 p-2"
            >
              <!-- Question -->
              <select
                :value="cond.questionId"
                :class="selectClass"
                @change="cond.questionId = ($event.target as HTMLSelectElement).value; onQuestionChange(cond)"
              >
                <option v-if="isMissingQuestion(cond.questionId)" :value="cond.questionId">{{ $t('dashboard.rulesBuilder.deletedQuestion') }}</option>
                <option v-for="q in questions" :key="q.id" :value="q.id">{{ q.label }}</option>
              </select>

              <!-- Operator -->
              <select
                v-model="cond.operator"
                :class="selectClass"
                @change="onOperatorChange(cond)"
              >
                <option v-for="op in operatorsFor(cond.questionId)" :key="op" :value="op">
                  {{ OPERATOR_META[op].label }}
                </option>
              </select>

              <!-- Value input -->
              <template v-if="valueInputFor(cond) === 'text'">
                <input v-model="cond.value" type="text" :placeholder="$t('dashboard.rulesBuilder.phValue')" :class="inputClass" class="flex-1" />
              </template>
              <template v-else-if="valueInputFor(cond) === 'number'">
                <input v-model.number="cond.value" type="number" placeholder="0" :class="inputClass" class="w-28" />
              </template>
              <template v-else-if="valueInputFor(cond) === 'date'">
                <input v-model="cond.value" type="date" :class="inputClass" />
              </template>
              <template v-else-if="valueInputFor(cond) === 'multiselect' || valueInputFor(cond) === 'select'">
                <!-- Option chips when the question defines options -->
                <div v-if="optionsFor(cond.questionId).length" class="flex flex-wrap items-center gap-1.5">
                  <button
                    v-for="opt in optionsFor(cond.questionId)"
                    :key="opt"
                    type="button"
                    class="rounded-md px-2 py-1 text-xs font-medium ring-1 ring-inset transition-colors"
                    :class="isOptionSelected(cond, opt)
                      ? 'bg-brand-50 dark:bg-brand-950/50 text-brand-700 dark:text-brand-300 ring-brand-300 dark:ring-brand-700'
                      : 'bg-white dark:bg-surface-900 text-surface-600 dark:text-surface-300 ring-surface-200 dark:ring-surface-700 hover:ring-surface-300'"
                    @click="toggleOption(cond, opt)"
                  >
                    {{ opt }}
                  </button>
                </div>
                <input
                  v-else
                  type="text"
                  :placeholder="$t('dashboard.rulesBuilder.phCommaValues')"
                  :class="inputClass"
                  class="flex-1"
                  :value="Array.isArray(cond.value) ? cond.value.join(', ') : ''"
                  @input="cond.value = ($event.target as HTMLInputElement).value.split(',').map(s => s.trim()).filter(Boolean)"
                />
              </template>

              <button
                class="ml-auto rounded p-1 text-surface-400 hover:text-danger-600 dark:hover:text-danger-400 shrink-0"
                :title="$t('dashboard.rulesBuilder.removeCondition')"
                @click="removeCondition(rule, ci)"
              >
                <Trash2 class="size-3.5" />
              </button>
            </div>

            <button
              class="inline-flex items-center gap-1 text-xs font-medium text-brand-600 dark:text-brand-400 hover:text-brand-700"
              @click="addCondition(rule)"
            >
              <Plus class="size-3.5" /> {{ $t('dashboard.rulesBuilder.addCondition') }}
            </button>

            <!-- Missing-question warning -->
            <div
              v-if="rule.conditions.some(c => isMissingQuestion(c.questionId))"
              class="flex items-center gap-1.5 text-xs text-warning-600 dark:text-warning-400"
            >
              <AlertTriangle class="size-3.5" />
              {{ $t('dashboard.rulesBuilder.deletedQuestionNote') }}
            </div>
          </div>

          <!-- Action -->
          <div class="flex flex-wrap items-center gap-2 px-4 py-3 border-t border-surface-100 dark:border-surface-800 text-sm">
            <span class="text-surface-500 dark:text-surface-400">{{ $t('dashboard.rulesBuilder.thenMoveTo') }}</span>
            <span class="font-semibold" :class="actionBadgeClass(rule.action)">→</span>
            <select v-model="rule.action" :class="selectClass" class="font-semibold">
              <option v-if="isMissingAction(rule.action)" :value="rule.action" disabled>Deleted stage ({{ rule.action }})</option>
              <option v-for="a in actionOptions" :key="a.value" :value="a.value">{{ a.label }}</option>
            </select>
            <span v-if="isMissingAction(rule.action)" class="inline-flex items-center gap-1 text-xs text-warning-600 dark:text-warning-400">
              <AlertTriangle class="size-3.5" />
              {{ $t('dashboard.rulesBuilder.deletedStageNote') }}
            </span>
          </div>

          <!-- Under the action, because the action is what makes it matter:
               the same question is a warning on a move and a hard one on a
               rejection nobody reviews. -->
          <div
            v-if="protectedTraitWarningsFor(rule).length > 0"
            class="px-4 pb-3 space-y-2"
          >
            <ProtectedTraitWarning
              v-for="warning in protectedTraitWarningsFor(rule)"
              :key="warning.questionId"
              :categories="warning.categories"
              :question-label="warning.questionLabel"
              :context="warning.rejects ? 'ruleReject' : 'rule'"
            />
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button
            class="inline-flex items-center gap-1.5 rounded-lg border border-surface-300 dark:border-surface-600 px-3.5 py-2 text-sm font-medium text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800 transition-colors"
            @click="addRule"
          >
            <Plus class="size-4" /> {{ $t('dashboard.rulesBuilder.addRule') }}
          </button>
          <!-- Only for saved rules: running an unsaved draft would be misleading. -->
          <button
            v-if="!isDirty && serverRules.length > 0"
            :disabled="running"
            class="inline-flex items-center gap-1.5 rounded-lg border border-surface-300 dark:border-surface-600 px-3.5 py-2 text-sm font-medium text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800 transition-colors disabled:opacity-50"
            :title="$t('dashboard.rulesBuilder.applyToExisting')"
            @click="emit('run')"
          >
            <PlayCircle class="size-4" />
            {{ running ? $t('dashboard.actions.running') : $t('dashboard.rulesBuilder.runOnExisting') }}
          </button>
        </div>
      </div>

      <!-- Last child of the page, so it sticks to the bottom of the viewport
           for the whole scroll height and only appears once there is a change. -->
      <StickySaveBar
        :dirty="isDirty"
        :saving="saving"
        :saved="justSaved"
        :error="validationError"
        :save-disabled="!!validationError"
        :save-label="$t('dashboard.rulesBuilder.saveRules')"
        class="mt-6 -mx-1"
        @save="handleSave"
        @discard="resetDraft()"
      />
    </template>
  </div>
</template>
