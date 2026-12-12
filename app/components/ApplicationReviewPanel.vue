<script setup lang="ts">
/**
 * Grant review of one application: the panel scores the application itself
 * against the programme's rubric. There is no meeting and nothing is sent to
 * the applicant.
 *
 * Four states, as a reviewer meets them:
 *   1. Not out for review — staff choose a rubric and reviewers.
 *   2. Your review is open — one score and a note per criterion, and an
 *      overall comment. Nothing about colleagues is shown, because the server
 *      sent nothing about them.
 *   3. Yours is in, the panel is not — who is still outstanding.
 *   4. Revealed — every reviewer's scores side by side.
 */
import { AlertTriangle, Check, ClipboardCheck, Eye, EyeOff, Loader2, Lock, Plus, Trash2, UserMinus, Users, X } from 'lucide-vue-next'
import { scorecardScaleLabels } from '~~/shared/scorecards'
import type { Scorecard } from '~/composables/useScorecards'

const props = defineProps<{
  applicationId: string
  jobId?: string
}>()
const emit = defineEmits<{ changed: [] }>()

const { t } = useI18n()
const toast = useToast()

interface ReviewView {
  id: string
  userId: string
  user: { userId: string, name: string, email: string, image: string | null } | null
  status: 'pending' | 'submitted'
  recommendation: null
  summary: string | null
  submittedAt: string | null
  updatedAt: string
  ratings: { criterionKey: string, score: number | null, comment: string | null }[]
  hidden: boolean
}
interface ReviewPayload {
  applicationId: string
  panelId: string
  templateId: string | null
  criteria: { key: string, title: string, description: string | null }[]
  scaleMax: number
  scaleLabels: string[] | null
  revealedAt: string | null
  visibility: 'revealed' | 'submitted_own' | 'not_on_panel' | 'blind'
  own: ReviewView | null
  others: ReviewView[]
  comparison: import('~~/shared/scorecards').ScorecardComparison | null
}

const { data, status, refresh } = useFetch<{ review: ReviewPayload | null }>(
  () => `/api/applications/${props.applicationId}/reviews`,
  { key: computed(() => `application-reviews-${props.applicationId}`), headers: useRequestHeaders(['cookie']) },
)
const review = computed(() => data.value?.review ?? null)

const { templates, status: templatesStatus } = useScorecardTemplates({ jobId: () => props.jobId })
// Setting up a panel is a staff decision; a reviewer only fills in their own review.
const { allowed: canManage } = usePermission({ interview: ['update'], application: ['update'] })
const { allowed: canReveal } = usePermission({ interview: ['delete'] })
const { data: membersData } = useFetch('/api/members', {
  key: 'org-members',
  default: () => ({ members: [] as { userId: string, name: string | null, email: string, image: string | null, role: string }[] }),
})

function errMessage(err: unknown) {
  const e = err as { data?: { statusMessage?: string }, message?: string }
  return e?.data?.statusMessage ?? e?.message
}

// ─── Setting up the panel ─────────────────────────────────────────

const selectedTemplateId = ref('')
const selectedReviewers = ref<string[]>([])
const editingPanel = ref(false)

watchEffect(() => {
  if (selectedTemplateId.value) return
  const preferred = templates.value.find(tpl => tpl.jobId === props.jobId) ?? templates.value.find(tpl => tpl.isDefault)
  selectedTemplateId.value = review.value?.templateId ?? preferred?.id ?? templates.value[0]?.id ?? ''
})

const panelUserIds = computed(() => review.value
  ? [...(review.value.own ? [review.value.own.userId] : []), ...review.value.others.map(o => o.userId)]
  : [])

function startEditingPanel() {
  selectedReviewers.value = [...panelUserIds.value]
  editingPanel.value = true
}

function memberName(userId: string) {
  const m = membersData.value?.members.find(x => x.userId === userId)
  return m?.name || m?.email || userId
}

function addReviewer(member: { userId: string }) {
  if (!selectedReviewers.value.includes(member.userId)) selectedReviewers.value.push(member.userId)
}
function removeReviewer(userId: string) {
  selectedReviewers.value = selectedReviewers.value.filter(id => id !== userId)
}

const isSavingPanel = ref(false)
async function savePanel() {
  if (!selectedReviewers.value.length) return
  isSavingPanel.value = true
  try {
    const res = await $fetch<{ review: ReviewPayload }>(`/api/applications/${props.applicationId}/reviews`, {
      method: 'PUT',
      body: { templateId: selectedTemplateId.value || undefined, userIds: selectedReviewers.value },
    })
    data.value = { review: res.review }
    draftLoadedFor.value = null
    editingPanel.value = false
    toast.success(t('dashboard.reviews.toasts.panelSaved'), t('dashboard.reviews.toasts.panelSavedBody'))
    emit('changed')
  }
  catch (err) {
    toast.error(t('dashboard.reviews.toasts.panelFailed'), { message: errMessage(err) })
  }
  finally {
    isSavingPanel.value = false
  }
}

const showRemoveConfirm = ref(false)
async function removePanel() {
  try {
    await $fetch(`/api/applications/${props.applicationId}/reviews`, { method: 'DELETE' })
    data.value = { review: null }
    showRemoveConfirm.value = false
    toast.success(t('dashboard.reviews.toasts.removed'))
    emit('changed')
  }
  catch (err) {
    toast.error(t('dashboard.reviews.toasts.removeFailed'), { message: errMessage(err) })
  }
}

// ─── Filling in your review ───────────────────────────────────────

const draft = reactive<{ ratings: Record<string, { score: number | null, comment: string }>, summary: string }>({ ratings: {}, summary: '' })
const draftLoadedFor = ref<string | null>(null)

watch(review, (value) => {
  if (!value?.own || draftLoadedFor.value === value.own.id) return
  draftLoadedFor.value = value.own.id
  draft.ratings = Object.fromEntries(value.criteria.map(c => [c.key, {
    score: value.own?.ratings.find(r => r.criterionKey === c.key)?.score ?? null,
    comment: value.own?.ratings.find(r => r.criterionKey === c.key)?.comment ?? '',
  }]))
  draft.summary = value.own.summary ?? ''
}, { immediate: true })

const scaleLabels = computed(() => review.value ? scorecardScaleLabels(review.value.scaleMax, review.value.scaleLabels) : [])
const scalePoints = computed(() => review.value ? Array.from({ length: review.value.scaleMax }, (_, i) => i + 1) : [])
/** Numbered scales (1–10) need no label under every button; named ones do. */
const showPointLabels = computed(() => scaleLabels.value.some((l, i) => l !== String(i + 1)))

const isOwnPending = computed(() => review.value?.own?.status === 'pending')
const isBlind = computed(() => review.value?.visibility === 'blind')
const allScored = computed(() => review.value?.criteria.every(c => typeof draft.ratings[c.key]?.score === 'number') ?? false)

function setScore(key: string, score: number) {
  const entry = draft.ratings[key]
  if (entry) entry.score = entry.score === score ? null : score
}

function payload(submit: boolean) {
  return {
    ratings: Object.entries(draft.ratings).map(([criterionKey, v]) => ({ criterionKey, score: v.score, comment: v.comment.trim() || null })),
    summary: draft.summary.trim() || null,
    submit,
  }
}

const isSaving = ref(false)
const showSubmitConfirm = ref(false)

async function saveReview(submit: boolean) {
  isSaving.value = true
  try {
    const res = await $fetch<{ review: ReviewPayload, panelComplete: boolean }>(`/api/applications/${props.applicationId}/reviews/me`, {
      method: 'PUT',
      body: payload(submit),
    })
    data.value = { review: res.review }
    if (submit) {
      showSubmitConfirm.value = false
      draftLoadedFor.value = null
      toast.success(
        t('dashboard.reviews.toasts.submitted'),
        res.panelComplete ? t('dashboard.reviews.toasts.submittedPanelComplete') : t('dashboard.reviews.toasts.submittedBody'),
      )
      emit('changed')
    }
    else {
      toast.success(t('dashboard.reviews.toasts.draftSaved'), t('dashboard.reviews.toasts.draftSavedBody'))
    }
  }
  catch (err) {
    toast.error(t(submit ? 'dashboard.reviews.toasts.submitFailed' : 'dashboard.reviews.toasts.saveFailed'), { message: errMessage(err) })
  }
  finally {
    isSaving.value = false
  }
}

const showRevealConfirm = ref(false)
async function reveal() {
  try {
    const res = await $fetch<{ review: ReviewPayload }>(`/api/applications/${props.applicationId}/reviews/reveal`, { method: 'POST' })
    data.value = { review: res.review }
    showRevealConfirm.value = false
    toast.success(t('dashboard.reviews.toasts.revealed'))
  }
  catch (err) {
    toast.error(t('dashboard.reviews.toasts.revealFailed'), { message: errMessage(err) })
  }
}

const allReviews = computed<ReviewView[]>(() => review.value ? [...(review.value.own ? [review.value.own] : []), ...review.value.others] : [])
const outstanding = computed(() => allReviews.value.filter(r => r.status === 'pending'))
/** Shaped for the shared side-by-side view. */
const comparisonCards = computed(() => allReviews.value as unknown as Scorecard[])
</script>

<template>
  <div>
    <div v-if="status === 'pending' && !data" class="card flex items-center gap-2 px-5 py-6 text-sm text-surface-400">
      <Loader2 class="size-4 animate-spin" />
      {{ $t('dashboard.actions.loading') }}
    </div>

    <!-- 1. Not out for review yet, or staff changing the panel -->
    <div v-else-if="!review || editingPanel" class="card px-6 py-7">
      <div class="flex size-11 items-center justify-center rounded-xl bg-surface-100 dark:bg-surface-800/60">
        <ClipboardCheck class="size-5 text-surface-400 dark:text-surface-500" />
      </div>
      <p class="mt-3 text-sm font-medium text-surface-700 dark:text-surface-200">
        {{ review ? $t('dashboard.reviews.editPanelTitle') : $t('dashboard.reviews.noneTitle') }}
      </p>
      <p class="mt-1 max-w-prose text-xs leading-relaxed text-surface-500 dark:text-surface-400">
        {{ $t('dashboard.reviews.noneBody') }}
      </p>

      <div v-if="!canManage" class="mt-4 flex items-center gap-2 text-xs text-surface-400 dark:text-surface-500">
        <Lock class="size-3.5" />
        {{ $t('dashboard.reviews.readOnlyNote') }}
      </div>
      <template v-else-if="templatesStatus !== 'pending'">
        <div v-if="templates.length" class="mt-5 space-y-4">
          <div class="max-w-md">
            <label for="review-rubric" class="field-label">{{ $t('dashboard.reviews.rubric') }}</label>
            <select id="review-rubric" v-model="selectedTemplateId" class="input" :disabled="!!review && allReviews.some(r => r.status === 'submitted')">
              <option v-for="tpl in templates" :key="tpl.id" :value="tpl.id">
                {{ tpl.name }} · {{ $t('dashboard.reviews.scaleShort', { max: tpl.scaleMax }) }}{{ tpl.jobId ? ` — ${$t('dashboard.reviews.thisProgram')}` : '' }}
              </option>
            </select>
          </div>

          <div class="max-w-md">
            <span class="field-label">{{ $t('dashboard.reviews.reviewers') }}</span>
            <ul v-if="selectedReviewers.length" class="mb-2 flex flex-wrap gap-1.5">
              <li
                v-for="userId in selectedReviewers"
                :key="userId"
                class="inline-flex items-center gap-1 rounded-lg bg-surface-100 py-1 pl-2.5 pr-1 text-xs text-surface-700 dark:bg-surface-800 dark:text-surface-200"
              >
                {{ memberName(userId) }}
                <button
                  type="button"
                  class="rounded p-0.5 text-surface-400 hover:text-danger-600"
                  :aria-label="$t('dashboard.reviews.removeReviewer', { name: memberName(userId) })"
                  :title="$t('dashboard.reviews.removeReviewer', { name: memberName(userId) })"
                  @click="removeReviewer(userId)"
                >
                  <UserMinus class="size-3.5" />
                </button>
              </li>
            </ul>
            <MemberPicker
              :exclude-user-ids="selectedReviewers"
              :allow-invite="false"
              :placeholder="$t('dashboard.reviews.addReviewer')"
              @select="addReviewer"
            />
          </div>

          <p class="flex items-start gap-1.5 text-xs text-surface-500 dark:text-surface-400">
            <EyeOff class="mt-0.5 size-3.5 shrink-0" />
            {{ $t('dashboard.reviews.applicantNotContacted') }}
          </p>

          <div class="flex flex-wrap gap-2">
            <button type="button" class="btn btn-primary" :disabled="isSavingPanel || !selectedTemplateId || !selectedReviewers.length" @click="savePanel">
              <Loader2 v-if="isSavingPanel" class="size-4 animate-spin" />
              <Plus v-else class="size-4" />
              {{ review ? $t('dashboard.reviews.savePanel') : $t('dashboard.reviews.startReview') }}
            </button>
            <button v-if="review" type="button" class="btn btn-secondary" @click="editingPanel = false">
              {{ $t('dashboard.actions.cancel') }}
            </button>
          </div>
        </div>
        <div v-else class="mt-4 rounded-lg border border-dashed border-surface-300 px-4 py-3 text-xs text-surface-500 dark:border-surface-700 dark:text-surface-400">
          <i18n-t keypath="dashboard.reviews.noRubrics" tag="span" scope="global">
            <template #link>
              <NuxtLink :to="$localePath('/dashboard/settings/scorecards')" class="font-medium text-brand-600 hover:underline dark:text-brand-400">
                {{ $t('dashboard.reviews.noRubricsLink') }}
              </NuxtLink>
            </template>
          </i18n-t>
        </div>
      </template>
    </div>

    <template v-else>
      <!-- Panel status -->
      <div class="card mb-4 flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
        <div class="flex items-center gap-2.5 text-sm">
          <Users class="size-4 shrink-0 text-surface-400" />
          <span class="font-medium text-surface-800 dark:text-surface-100">
            {{ $t('dashboard.reviews.progress', { submitted: allReviews.filter(r => r.status === 'submitted').length, total: allReviews.length }) }}
          </span>
          <span v-if="outstanding.length" class="text-surface-400 dark:text-surface-500">
            {{ $t('dashboard.reviews.waitingOn', { names: outstanding.map(r => r.user?.name ?? '—').join(', ') }) }}
          </span>
        </div>
        <div class="flex items-center gap-2">
          <button v-if="canReveal && !review.revealedAt && outstanding.length" type="button" class="btn btn-ghost btn-sm" @click="showRevealConfirm = true">
            <Eye class="size-3.5" />
            {{ $t('dashboard.reviews.revealEarly') }}
          </button>
          <button v-if="canManage" type="button" class="btn btn-ghost btn-sm" @click="startEditingPanel">
            <Users class="size-3.5" />
            {{ $t('dashboard.reviews.editPanel') }}
          </button>
          <button v-if="canManage && allReviews.every(r => r.status === 'pending')" type="button" class="btn btn-ghost btn-sm" @click="showRemoveConfirm = true">
            <Trash2 class="size-3.5" />
            {{ $t('dashboard.reviews.remove') }}
          </button>
        </div>
      </div>

      <!-- 2. Your review is open -->
      <div v-if="isOwnPending" class="card">
        <div class="border-b border-surface-100 px-5 py-4 dark:border-surface-800/60">
          <h3 class="text-sm font-semibold text-surface-800 dark:text-surface-100">{{ $t('dashboard.reviews.yourReview') }}</h3>
          <p class="mt-1 flex items-start gap-1.5 text-xs leading-relaxed text-surface-500 dark:text-surface-400">
            <EyeOff class="mt-0.5 size-3.5 shrink-0" />
            {{ $t('dashboard.reviews.blindNotice') }}
          </p>
        </div>

        <div class="divide-y divide-surface-100 dark:divide-surface-800/60">
          <fieldset v-for="criterion in review.criteria" :key="criterion.key" class="px-5 py-4">
            <legend class="text-sm font-medium text-surface-800 dark:text-surface-100">{{ criterion.title }}</legend>
            <p v-if="criterion.description" class="mt-0.5 text-xs leading-relaxed text-surface-500 dark:text-surface-400">{{ criterion.description }}</p>
            <div class="mt-3 flex flex-wrap gap-1.5" role="radiogroup" :aria-label="criterion.title">
              <button
                v-for="point in scalePoints"
                :key="point"
                type="button"
                role="radio"
                :aria-checked="draft.ratings[criterion.key]?.score === point"
                class="min-w-9 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors"
                :class="draft.ratings[criterion.key]?.score === point
                  ? 'border-brand-500 bg-brand-50 text-brand-700 dark:border-brand-600 dark:bg-brand-950/40 dark:text-brand-300'
                  : 'border-surface-200 text-surface-500 hover:border-surface-300 hover:bg-surface-50 dark:border-surface-700 dark:text-surface-400 dark:hover:bg-surface-800'"
                :title="scaleLabels[point - 1]"
                @click="setScore(criterion.key, point)"
              >
                <span class="tabular-nums">{{ point }}</span>
                <span v-if="showPointLabels" class="ml-1.5 hidden font-normal sm:inline">{{ scaleLabels[point - 1] }}</span>
              </button>
            </div>
            <label v-if="draft.ratings[criterion.key]" class="mt-2.5 block">
              <span class="sr-only">{{ $t('dashboard.reviews.noteFor', { criterion: criterion.title }) }}</span>
              <textarea
                v-model="draft.ratings[criterion.key]!.comment"
                rows="2"
                :placeholder="$t('dashboard.reviews.notePlaceholder')"
                class="input resize-y"
              />
            </label>
          </fieldset>

          <div class="px-5 py-4">
            <label for="review-summary" class="field-label">{{ $t('dashboard.reviews.summaryLabel') }}</label>
            <textarea id="review-summary" v-model="draft.summary" rows="3" :placeholder="$t('dashboard.reviews.summaryPlaceholder')" class="input resize-y" />
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-end gap-2 border-t border-surface-100 px-5 py-3.5 dark:border-surface-800/60">
          <p v-if="!allScored" class="mr-auto text-xs text-surface-400">{{ $t('dashboard.reviews.scoreAllHint') }}</p>
          <button type="button" class="btn btn-secondary" :disabled="isSaving" @click="saveReview(false)">
            {{ $t('dashboard.reviews.saveDraft') }}
          </button>
          <button type="button" class="btn btn-primary" :disabled="isSaving || !allScored" @click="showSubmitConfirm = true">
            <Check class="size-4" />
            {{ $t('dashboard.reviews.submit') }}
          </button>
        </div>
      </div>

      <!-- 3 & 4. Yours is in, or you are staff reading the panel -->
      <template v-else>
        <div v-if="isBlind" class="card flex items-start gap-2.5 px-4 py-3 text-sm text-surface-600 dark:text-surface-300">
          <EyeOff class="mt-0.5 size-4 shrink-0 text-surface-400" />
          <span>{{ $t('dashboard.reviews.stillBlind') }}</span>
        </div>
        <div v-else-if="review.visibility === 'submitted_own' && outstanding.length" class="card mb-4 flex items-start gap-2.5 px-4 py-3 text-sm text-surface-600 dark:text-surface-300">
          <Check class="mt-0.5 size-4 shrink-0 text-success-500" />
          <span>{{ $t('dashboard.reviews.yoursIn') }}</span>
        </div>

        <ScorecardComparison
          v-if="review.comparison && allReviews.some(r => r.status === 'submitted')"
          :comparison="review.comparison"
          :scale-max="review.scaleMax"
          :scale-labels="review.scaleLabels"
          :scorecards="comparisonCards"
          variant="review"
        />
        <p v-else-if="!isBlind" class="card px-4 py-3 text-sm text-surface-500 dark:text-surface-400">
          {{ $t('dashboard.reviews.noneSubmittedYet') }}
        </p>

        <p v-if="review.own?.submittedAt" class="mt-3 text-2xs text-surface-400 dark:text-surface-500">
          {{ $t('dashboard.reviews.yoursSubmittedAt', { date: new Date(review.own.submittedAt).toLocaleString() }) }}
        </p>
      </template>
    </template>

    <Teleport to="body">
      <div v-if="showSubmitConfirm" class="fixed inset-0 z-50 flex items-center justify-center bg-surface-950/40 px-4 backdrop-blur-sm" role="dialog" aria-modal="true">
        <div class="card w-full max-w-md p-6 shadow-xl">
          <h3 class="text-base font-semibold text-surface-900 dark:text-surface-50">{{ $t('dashboard.reviews.confirmSubmitTitle') }}</h3>
          <p class="mt-2 text-sm leading-relaxed text-surface-600 dark:text-surface-300">{{ $t('dashboard.reviews.confirmSubmitBody') }}</p>
          <div class="mt-5 flex justify-end gap-2">
            <button type="button" class="btn btn-secondary" @click="showSubmitConfirm = false">
              <X class="size-4" />
              {{ $t('dashboard.actions.cancel') }}
            </button>
            <button type="button" class="btn btn-primary" :disabled="isSaving" @click="saveReview(true)">
              <Loader2 v-if="isSaving" class="size-4 animate-spin" />
              <Check v-else class="size-4" />
              {{ $t('dashboard.reviews.confirmSubmit') }}
            </button>
          </div>
        </div>
      </div>

      <div v-if="showRevealConfirm" class="fixed inset-0 z-50 flex items-center justify-center bg-surface-950/40 px-4 backdrop-blur-sm" role="dialog" aria-modal="true">
        <div class="card w-full max-w-md p-6 shadow-xl">
          <h3 class="flex items-center gap-2 text-base font-semibold text-surface-900 dark:text-surface-50">
            <AlertTriangle class="size-4 text-warning-500" />
            {{ $t('dashboard.reviews.confirmRevealTitle') }}
          </h3>
          <p class="mt-2 text-sm leading-relaxed text-surface-600 dark:text-surface-300">{{ $t('dashboard.reviews.confirmRevealBody', { count: outstanding.length }) }}</p>
          <div class="mt-5 flex justify-end gap-2">
            <button type="button" class="btn btn-secondary" @click="showRevealConfirm = false">{{ $t('dashboard.actions.cancel') }}</button>
            <button type="button" class="btn btn-primary" @click="reveal">
              <Eye class="size-4" />
              {{ $t('dashboard.reviews.confirmReveal') }}
            </button>
          </div>
        </div>
      </div>

      <div v-if="showRemoveConfirm" class="fixed inset-0 z-50 flex items-center justify-center bg-surface-950/40 px-4 backdrop-blur-sm" role="dialog" aria-modal="true">
        <div class="card w-full max-w-md p-6 shadow-xl">
          <h3 class="text-base font-semibold text-surface-900 dark:text-surface-50">{{ $t('dashboard.reviews.confirmRemoveTitle') }}</h3>
          <p class="mt-2 text-sm leading-relaxed text-surface-600 dark:text-surface-300">{{ $t('dashboard.reviews.confirmRemoveBody') }}</p>
          <div class="mt-5 flex justify-end gap-2">
            <button type="button" class="btn btn-secondary" @click="showRemoveConfirm = false">{{ $t('dashboard.actions.cancel') }}</button>
            <button type="button" class="btn btn-danger" @click="removePanel">
              <Trash2 class="size-4" />
              {{ $t('dashboard.reviews.remove') }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
