<script setup lang="ts">
/**
 * One interview's scorecard, for whoever is looking at it.
 *
 * Four states, in the order a panellist meets them:
 *   1. No rubric attached — offer to attach one.
 *   2. Yours is open — the form, and nothing else. This is the blind, and the
 *      component renders nothing about colleagues because the server sent
 *      nothing about them.
 *   3. Yours is in, the panel is not — your answers, plus who is outstanding.
 *   4. Revealed — the comparison.
 *
 * The submit button is deliberately a confirmation, not a save: it is the point
 * at which an opinion becomes a record and stops being editable.
 */
import {
  ClipboardCheck, Eye, EyeOff, Loader2, Lock, Plus, Trash2, Users, AlertTriangle, Check, X,
} from 'lucide-vue-next'
import {
  SCORECARD_RECOMMENDATIONS,
  scorecardScaleLabels,
  type ScorecardRecommendation,
} from '~~/shared/scorecards'

/** Grant wording in a grants workspace; recruiting copy otherwise. */
const { tw } = useAwardTerms()

const props = defineProps<{
  interviewId: string
  /** Narrows the template picker to rubrics this job may use. */
  jobId?: string
  /** Collapses the criterion breakdown when embedded in a busier page. */
  compact?: boolean
}>()

const emit = defineEmits<{ changed: [] }>()

const { t } = useI18n()
const toast = useToast()
const { track } = useTrack()

const {
  scorecard, unresolvedInterviewerEmails, status,
  attach, detach, save, reveal,
} = useInterviewScorecards(() => props.interviewId)

const { templates, status: templatesStatus } = useScorecardTemplates({ jobId: () => props.jobId })
const { allowed: canManage } = usePermission({ interview: ['update'] })
const { allowed: canReveal } = usePermission({ interview: ['delete'] })

const isLoading = computed(() => status.value === 'pending')

// ─── Attaching a rubric ────────────────────────────────────────────

const selectedTemplateId = ref<string>('')
const isAttaching = ref(false)

watchEffect(() => {
  if (selectedTemplateId.value) return
  const preferred = templates.value.find(tpl => tpl.jobId === props.jobId) ?? templates.value.find(tpl => tpl.isDefault)
  selectedTemplateId.value = preferred?.id ?? templates.value[0]?.id ?? ''
})

async function handleAttach() {
  if (!selectedTemplateId.value) return
  isAttaching.value = true
  try {
    await attach(selectedTemplateId.value)
    track('scorecard_attached', { interview_id: props.interviewId })
    toast.success(tw('dashboard.scorecards.toasts.attached'), t('dashboard.scorecards.toasts.attachedBody'))
    emit('changed')
  }
  catch (err: any) {
    toast.error(tw('dashboard.scorecards.toasts.attachFailed'), { message: err?.data?.statusMessage ?? err?.message })
  }
  finally {
    isAttaching.value = false
  }
}

const showDetachConfirm = ref(false)
async function handleDetach() {
  try {
    await detach()
    showDetachConfirm.value = false
    toast.success(tw('dashboard.scorecards.toasts.detached'))
    emit('changed')
  }
  catch (err: any) {
    toast.error(tw('dashboard.scorecards.toasts.detachFailed'), { message: err?.data?.statusMessage ?? err?.message })
  }
}

// ─── Filling one in ────────────────────────────────────────────────

const draft = reactive<{
  ratings: Record<string, { score: number | null, comment: string }>
  recommendation: ScorecardRecommendation | null
  summary: string
}>({ ratings: {}, recommendation: null, summary: '' })

const draftLoadedFor = ref<string | null>(null)

watch(scorecard, (value) => {
  if (!value?.own || draftLoadedFor.value === value.own.id) return
  draftLoadedFor.value = value.own.id
  draft.ratings = Object.fromEntries(
    value.criteria.map(c => [
      c.key,
      {
        score: value.own?.ratings.find(r => r.criterionKey === c.key)?.score ?? null,
        comment: value.own?.ratings.find(r => r.criterionKey === c.key)?.comment ?? '',
      },
    ]),
  )
  draft.recommendation = value.own.recommendation
  draft.summary = value.own.summary ?? ''
}, { immediate: true })

const scaleLabels = computed(() =>
  scorecard.value ? scorecardScaleLabels(scorecard.value.scaleMax, scorecard.value.scaleLabels) : [],
)

const scalePoints = computed(() =>
  scorecard.value ? Array.from({ length: scorecard.value.scaleMax }, (_, i) => i + 1) : [],
)

const recommendationLabels = computed<Record<ScorecardRecommendation, string>>(() => ({
  strong_no: t('dashboard.scorecards.recommendations.strong_no'),
  no: t('dashboard.scorecards.recommendations.no'),
  yes: t('dashboard.scorecards.recommendations.yes'),
  strong_yes: t('dashboard.scorecards.recommendations.strong_yes'),
}))

const recommendationClasses: Record<ScorecardRecommendation, string> = {
  strong_no: 'border-danger-300 bg-danger-50 text-danger-700 dark:border-danger-800 dark:bg-danger-950/40 dark:text-danger-300',
  no: 'border-danger-200 bg-danger-50/50 text-danger-600 dark:border-danger-900 dark:bg-danger-950/20 dark:text-danger-400',
  yes: 'border-success-200 bg-success-50/50 text-success-600 dark:border-success-900 dark:bg-success-950/20 dark:text-success-400',
  strong_yes: 'border-success-300 bg-success-50 text-success-700 dark:border-success-800 dark:bg-success-950/40 dark:text-success-300',
}

const isOwnPending = computed(() => scorecard.value?.own?.status === 'pending')
const isBlind = computed(() => scorecard.value?.visibility === 'blind')

function setScore(key: string, score: number) {
  const entry = draft.ratings[key]
  if (!entry) return
  // Clicking the selected point clears it — "I did not assess this" has to be
  // reachable, and is not the same as the lowest score.
  entry.score = entry.score === score ? null : score
}

const isSaving = ref(false)
const showSubmitConfirm = ref(false)

function draftPayload(submit: boolean) {
  return {
    ratings: Object.entries(draft.ratings).map(([criterionKey, value]) => ({
      criterionKey,
      score: value.score,
      comment: value.comment.trim() || null,
    })),
    recommendation: draft.recommendation,
    summary: draft.summary.trim() || null,
    submit,
  }
}

async function handleSaveDraft() {
  isSaving.value = true
  try {
    await save(draftPayload(false))
    toast.success(t('dashboard.scorecards.toasts.draftSaved'), t('dashboard.scorecards.toasts.draftSavedBody'))
  }
  catch (err: any) {
    toast.error(tw('dashboard.scorecards.toasts.saveFailed'), { message: err?.data?.statusMessage ?? err?.message })
  }
  finally {
    isSaving.value = false
  }
}

async function handleSubmit() {
  isSaving.value = true
  try {
    const result = await save(draftPayload(true))
    showSubmitConfirm.value = false
    draftLoadedFor.value = null
    track('scorecard_submitted', { interview_id: props.interviewId, recommendation: draft.recommendation })
    toast.success(
      tw('dashboard.scorecards.toasts.submitted'),
      result.panelComplete
        ? t('dashboard.scorecards.toasts.submittedPanelComplete')
        : t('dashboard.scorecards.toasts.submittedBody'),
    )
    emit('changed')
  }
  catch (err: any) {
    toast.error(tw('dashboard.scorecards.toasts.submitFailed'), { message: err?.data?.statusMessage ?? err?.message })
  }
  finally {
    isSaving.value = false
  }
}

const showRevealConfirm = ref(false)
async function handleReveal() {
  try {
    await reveal()
    showRevealConfirm.value = false
    toast.success(tw('dashboard.scorecards.toasts.revealed'))
    emit('changed')
  }
  catch (err: any) {
    toast.error(tw('dashboard.scorecards.toasts.revealFailed'), { message: err?.data?.statusMessage ?? err?.message })
  }
}

const outstanding = computed(() =>
  (scorecard.value?.others ?? []).filter(c => c.status === 'pending'),
)

const allCards = computed(() => {
  const value = scorecard.value
  if (!value) return []
  return value.own ? [value.own, ...value.others] : value.others
})

const inputClass = 'w-full rounded-lg border border-surface-300 bg-white px-3 py-2 text-sm text-surface-800 placeholder:text-surface-400 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-surface-700 dark:bg-surface-900 dark:text-surface-100'
const primaryButtonClass = 'inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-medium text-white shadow-sm shadow-brand-900/20 transition-colors hover:bg-brand-700 disabled:opacity-50'
const secondaryButtonClass = 'inline-flex items-center gap-1.5 rounded-lg border border-surface-300 px-3.5 py-2 text-sm font-medium text-surface-600 transition-colors hover:bg-surface-50 dark:border-surface-700 dark:text-surface-300 dark:hover:bg-surface-800 disabled:opacity-50'
</script>

<template>
  <div>
    <div v-if="isLoading" class="flex items-center gap-2 rounded-xl border border-surface-200/80 px-5 py-6 text-sm text-surface-400 dark:border-surface-800/60">
      <Loader2 class="size-4 animate-spin" />
      {{ $t('dashboard.actions.loading') }}
    </div>

    <!-- 1. No rubric attached yet -->
    <div
      v-else-if="!scorecard"
      class="rounded-xl border border-surface-200/80 bg-white px-6 py-7 shadow-sm shadow-surface-900/[0.03] dark:border-surface-800/60 dark:bg-surface-900 dark:shadow-none"
    >
      <div class="flex size-11 items-center justify-center rounded-xl bg-surface-100 dark:bg-surface-800/60">
        <ClipboardCheck class="size-5 text-surface-400 dark:text-surface-500" />
      </div>
      <p class="mt-3 text-sm font-medium text-surface-700 dark:text-surface-200">
        {{ tw('dashboard.scorecards.noneAttached') }}
      </p>
      <p class="mt-1 max-w-prose text-xs leading-relaxed text-surface-500 dark:text-surface-400">
        {{ tw('dashboard.scorecards.noneAttachedBody') }}
      </p>

      <div v-if="!canManage" class="mt-4 flex items-center gap-2 text-xs text-surface-400 dark:text-surface-500">
        <Lock class="size-3.5" />
        {{ tw('dashboard.scorecards.readOnlyNote') }}
      </div>
      <template v-else-if="templatesStatus !== 'pending'">
        <div v-if="templates.length" class="mt-4 flex flex-wrap items-end gap-2">
          <label class="min-w-56 flex-1">
            <span class="mb-1.5 block text-2xs font-medium text-surface-500 dark:text-surface-400">{{ tw('dashboard.scorecards.chooseTemplate') }}</span>
            <select v-model="selectedTemplateId" :class="inputClass">
              <option v-for="tpl in templates" :key="tpl.id" :value="tpl.id">
                {{ tpl.name }}{{ tpl.jobId ? ` — ${$t('dashboard.scorecards.thisRole')}` : '' }}
              </option>
            </select>
          </label>
          <button type="button" :class="primaryButtonClass" :disabled="isAttaching || !selectedTemplateId" @click="handleAttach">
            <Loader2 v-if="isAttaching" class="size-4 animate-spin" />
            <Plus v-else class="size-4" />
            {{ tw('dashboard.scorecards.attach') }}
          </button>
        </div>
        <div v-else class="mt-4 rounded-lg border border-dashed border-surface-300 px-4 py-3 text-xs text-surface-500 dark:border-surface-700 dark:text-surface-400">
          <i18n-t keypath="dashboard.scorecards.noTemplates" tag="span" scope="global">
            <template #link>
              <NuxtLink :to="$localePath('/dashboard/settings/scorecards')" class="font-medium text-brand-600 hover:underline dark:text-brand-400">
                {{ tw('dashboard.scorecards.noTemplatesLink') }}
              </NuxtLink>
            </template>
          </i18n-t>
        </div>
      </template>

      <p v-if="unresolvedInterviewerEmails.length" class="mt-3 text-2xs text-surface-400 dark:text-surface-500">
        {{ $t('dashboard.scorecards.externalInterviewers', { emails: unresolvedInterviewerEmails.join(', ') }) }}
      </p>
    </div>

    <template v-else>
      <!-- Panel status strip -->
      <div class="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-surface-200/80 bg-white px-5 py-3.5 shadow-sm shadow-surface-900/[0.03] dark:border-surface-800/60 dark:bg-surface-900 dark:shadow-none">
        <div class="flex items-center gap-2.5">
          <Users class="size-4 shrink-0 text-surface-400" />
          <div class="text-sm">
            <span class="font-medium text-surface-800 dark:text-surface-100">
              {{ tw('dashboard.scorecards.panelProgress', {
                submitted: allCards.filter(c => c.status === 'submitted').length,
                total: allCards.length,
              }) }}
            </span>
            <span v-if="outstanding.length" class="ml-2 text-surface-400 dark:text-surface-500">
              {{ $t('dashboard.scorecards.waitingOn', { names: outstanding.map(c => c.user?.name ?? '—').join(', ') }) }}
            </span>
          </div>
        </div>
        <div class="flex items-center gap-2">
          <button
            v-if="canReveal && isBlind && !scorecard.revealedAt"
            type="button"
            class="inline-flex items-center gap-1.5 text-xs font-medium text-surface-500 transition-colors hover:text-surface-700 dark:text-surface-400 dark:hover:text-surface-200"
            @click="showRevealConfirm = true"
          >
            <Eye class="size-3.5" />
            {{ $t('dashboard.scorecards.revealEarly') }}
          </button>
          <button
            v-if="canManage && allCards.every(c => c.status === 'pending')"
            type="button"
            class="inline-flex items-center gap-1.5 text-xs font-medium text-surface-400 transition-colors hover:text-danger-600 dark:hover:text-danger-400"
            @click="showDetachConfirm = true"
          >
            <Trash2 class="size-3.5" />
            {{ tw('dashboard.scorecards.remove') }}
          </button>
        </div>
      </div>

      <!-- 2. Your scorecard is open -->
      <div
        v-if="isOwnPending"
        class="rounded-xl border border-surface-200/80 bg-white shadow-sm shadow-surface-900/[0.03] dark:border-surface-800/60 dark:bg-surface-900 dark:shadow-none"
      >
        <div class="border-b border-surface-100 px-5 py-4 dark:border-surface-800/60">
          <h3 class="text-sm font-semibold text-surface-800 dark:text-surface-100">
            {{ tw('dashboard.scorecards.yourScorecard') }}
          </h3>
          <p class="mt-1 flex items-start gap-1.5 text-xs leading-relaxed text-surface-500 dark:text-surface-400">
            <EyeOff class="mt-0.5 size-3.5 shrink-0" />
            {{ $t('dashboard.scorecards.blindNotice') }}
          </p>
        </div>

        <div class="divide-y divide-surface-100 dark:divide-surface-800/60">
          <div v-for="criterion in scorecard.criteria" :key="criterion.key" class="px-5 py-4">
            <p class="text-sm font-medium text-surface-800 dark:text-surface-100">{{ criterion.title }}</p>
            <p v-if="criterion.description" class="mt-0.5 text-xs leading-relaxed text-surface-500 dark:text-surface-400">
              {{ criterion.description }}
            </p>

            <div class="mt-3 flex flex-wrap gap-1.5">
              <button
                v-for="point in scalePoints"
                :key="point"
                type="button"
                class="rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors"
                :class="draft.ratings[criterion.key]?.score === point
                  ? 'border-brand-500 bg-brand-50 text-brand-700 dark:border-brand-600 dark:bg-brand-950/40 dark:text-brand-300'
                  : 'border-surface-200 text-surface-500 hover:border-surface-300 hover:bg-surface-50 dark:border-surface-700 dark:text-surface-400 dark:hover:bg-surface-800'"
                :title="scaleLabels[point - 1]"
                @click="setScore(criterion.key, point)"
              >
                <span class="tabular-nums">{{ point }}</span>
                <span class="ml-1.5 hidden font-normal sm:inline">{{ scaleLabels[point - 1] }}</span>
              </button>
            </div>

            <textarea
              v-if="draft.ratings[criterion.key]"
              v-model="draft.ratings[criterion.key]!.comment"
              rows="2"
              :placeholder="$t('dashboard.scorecards.evidencePlaceholder')"
              :class="[inputClass, 'mt-2.5 resize-y']"
            />
          </div>

          <!-- The conclusion, asked separately from the numbers -->
          <div class="px-5 py-4">
            <p class="text-sm font-medium text-surface-800 dark:text-surface-100">
              {{ tw('dashboard.scorecards.recommendationQuestion') }}
            </p>
            <div class="mt-3 flex flex-wrap gap-2">
              <button
                v-for="rec in SCORECARD_RECOMMENDATIONS"
                :key="rec"
                type="button"
                class="rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors"
                :class="draft.recommendation === rec
                  ? recommendationClasses[rec]
                  : 'border-surface-200 text-surface-500 hover:border-surface-300 hover:bg-surface-50 dark:border-surface-700 dark:text-surface-400 dark:hover:bg-surface-800'"
                @click="draft.recommendation = draft.recommendation === rec ? null : rec"
              >
                {{ recommendationLabels[rec] }}
              </button>
            </div>

            <label class="mt-4 block">
              <span class="mb-1.5 block text-2xs font-medium text-surface-500 dark:text-surface-400">
                {{ $t('dashboard.scorecards.summaryLabel') }}
              </span>
              <textarea
                v-model="draft.summary"
                rows="3"
                :placeholder="tw('dashboard.scorecards.summaryPlaceholder')"
                :class="[inputClass, 'resize-y']"
              />
            </label>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-end gap-2 border-t border-surface-100 px-5 py-3.5 dark:border-surface-800/60">
          <button type="button" :class="secondaryButtonClass" :disabled="isSaving" @click="handleSaveDraft">
            {{ $t('dashboard.scorecards.saveDraft') }}
          </button>
          <button type="button" :class="primaryButtonClass" :disabled="isSaving || !draft.recommendation" @click="showSubmitConfirm = true">
            <Loader2 v-if="isSaving" class="size-4 animate-spin" />
            <Check v-else class="size-4" />
            {{ tw('dashboard.scorecards.submit') }}
          </button>
        </div>
      </div>

      <!-- 3 & 4. Yours is in — show whatever the server was willing to send -->
      <template v-else>
        <div
          v-if="isBlind"
          class="mb-4 flex items-start gap-2.5 rounded-xl border border-surface-200 bg-surface-50 px-4 py-3 text-sm text-surface-600 dark:border-surface-800 dark:bg-surface-900 dark:text-surface-300"
        >
          <EyeOff class="mt-0.5 size-4 shrink-0 text-surface-400" />
          <span>{{ tw('dashboard.scorecards.stillBlind') }}</span>
        </div>

        <ScorecardComparison
          v-else-if="scorecard.comparison"
          :comparison="scorecard.comparison"
          :scale-max="scorecard.scaleMax"
          :scale-labels="scorecard.scaleLabels"
          :scorecards="allCards"
          :compact="compact"
        />

        <p v-if="scorecard.own" class="mt-3 text-2xs text-surface-400 dark:text-surface-500">
          {{ $t('dashboard.scorecards.yoursSubmittedAt', { date: new Date(scorecard.own.submittedAt ?? scorecard.own.updatedAt).toLocaleString() }) }}
        </p>
      </template>
    </template>

    <!-- Submit confirmation: the one-way door -->
    <Teleport to="body">
      <div v-if="showSubmitConfirm" class="fixed inset-0 z-50 flex items-center justify-center bg-surface-950/40 px-4 backdrop-blur-sm">
        <div class="card w-full max-w-md p-6 shadow-xl">
          <h3 class="text-base font-semibold text-surface-900 dark:text-surface-50">{{ tw('dashboard.scorecards.confirmSubmitTitle') }}</h3>
          <p class="mt-2 text-sm leading-relaxed text-surface-600 dark:text-surface-300">{{ $t('dashboard.scorecards.confirmSubmitBody') }}</p>
          <div class="mt-5 flex justify-end gap-2">
            <button type="button" :class="secondaryButtonClass" @click="showSubmitConfirm = false">
              <X class="size-4" />
              {{ $t('dashboard.actions.cancel') }}
            </button>
            <button type="button" :class="primaryButtonClass" :disabled="isSaving" @click="handleSubmit">
              <Loader2 v-if="isSaving" class="size-4 animate-spin" />
              <Check v-else class="size-4" />
              {{ $t('dashboard.scorecards.confirmSubmit') }}
            </button>
          </div>
        </div>
      </div>

      <div v-if="showRevealConfirm" class="fixed inset-0 z-50 flex items-center justify-center bg-surface-950/40 px-4 backdrop-blur-sm">
        <div class="card w-full max-w-md p-6 shadow-xl">
          <h3 class="flex items-center gap-2 text-base font-semibold text-surface-900 dark:text-surface-50">
            <AlertTriangle class="size-4 text-warning-500" />
            {{ $t('dashboard.scorecards.confirmRevealTitle') }}
          </h3>
          <p class="mt-2 text-sm leading-relaxed text-surface-600 dark:text-surface-300">
            {{ tw('dashboard.scorecards.confirmRevealBody', { count: outstanding.length }) }}
          </p>
          <div class="mt-5 flex justify-end gap-2">
            <button type="button" :class="secondaryButtonClass" @click="showRevealConfirm = false">{{ $t('dashboard.actions.cancel') }}</button>
            <button type="button" :class="primaryButtonClass" @click="handleReveal">
              <Eye class="size-4" />
              {{ $t('dashboard.scorecards.confirmReveal') }}
            </button>
          </div>
        </div>
      </div>

      <div v-if="showDetachConfirm" class="fixed inset-0 z-50 flex items-center justify-center bg-surface-950/40 px-4 backdrop-blur-sm">
        <div class="card w-full max-w-md p-6 shadow-xl">
          <h3 class="text-base font-semibold text-surface-900 dark:text-surface-50">{{ tw('dashboard.scorecards.confirmRemoveTitle') }}</h3>
          <p class="mt-2 text-sm leading-relaxed text-surface-600 dark:text-surface-300">{{ tw('dashboard.scorecards.confirmRemoveBody') }}</p>
          <div class="mt-5 flex justify-end gap-2">
            <button type="button" :class="secondaryButtonClass" @click="showDetachConfirm = false">{{ $t('dashboard.actions.cancel') }}</button>
            <button
              type="button"
              class="inline-flex items-center gap-1.5 rounded-lg bg-danger-600 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-danger-700"
              @click="handleDetach"
            >
              <Trash2 class="size-4" />
              {{ tw('dashboard.scorecards.remove') }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
