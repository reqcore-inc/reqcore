<script setup lang="ts">
/**
 * The payoff view: what the panel actually thought, side by side.
 *
 * Two things get prominence over the average. First, the spread — a 2 and a 4
 * average to a 3, and a 3 is the one number that tells the hiring manager
 * nothing. Second, the individual comments, because the disagreement is only
 * useful if you can read what each person saw.
 */
import { AlertTriangle, CheckCircle2, Minus } from 'lucide-vue-next'
import {
  SCORECARD_RECOMMENDATIONS,
  scorecardScaleLabels,
  type ScorecardComparison,
  type ScorecardRecommendation,
} from '~~/shared/scorecards'
import type { Scorecard } from '~/composables/useScorecards'

/** Grant wording in a grants workspace; recruiting copy otherwise. */
const { tw } = useAwardTerms()

const props = defineProps<{
  comparison: ScorecardComparison
  scaleMax: number
  scaleLabels: string[] | null
  /** Every card on the panel, own included, in panel order. */
  scorecards: Scorecard[]
  /** Hide the per-criterion breakdown and show only the headline. */
  compact?: boolean
  /**
   * `review`: a grant panel scoring an application. No hire verdict, and a
   * table with one column per reviewer so staff compare scores side by side.
   */
  variant?: 'interview' | 'review'
}>()

const isReview = computed(() => props.variant === 'review')

/** Each reviewer's average across the criteria they scored. */
function reviewerAverage(userId: string): number | null {
  const scores = props.comparison.criteria
    .map(c => c.scores.find(s => s.userId === userId)?.score)
    .filter((s): s is number => typeof s === 'number')
  if (!scores.length) return null
  return Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10
}

function scoreFor(userId: string, key: string): number | null {
  return props.comparison.criteria.find(c => c.key === key)?.scores.find(s => s.userId === userId)?.score ?? null
}

const { t } = useI18n()

const labels = computed(() => scorecardScaleLabels(props.scaleMax, props.scaleLabels))

const submittedCards = computed(() => props.scorecards.filter(c => c.status === 'submitted'))

const recommendationLabels = computed<Record<ScorecardRecommendation, string>>(() => ({
  strong_no: t('dashboard.scorecards.recommendations.strong_no'),
  no: t('dashboard.scorecards.recommendations.no'),
  yes: t('dashboard.scorecards.recommendations.yes'),
  strong_yes: t('dashboard.scorecards.recommendations.strong_yes'),
}))

const recommendationClasses: Record<ScorecardRecommendation, string> = {
  strong_no: 'bg-danger-50 text-danger-700 ring-danger-200 dark:bg-danger-950/50 dark:text-danger-300 dark:ring-danger-800',
  no: 'bg-danger-50/60 text-danger-600 ring-danger-100 dark:bg-danger-950/30 dark:text-danger-400 dark:ring-danger-900',
  yes: 'bg-success-50/60 text-success-600 ring-success-100 dark:bg-success-950/30 dark:text-success-400 dark:ring-success-900',
  strong_yes: 'bg-success-50 text-success-700 ring-success-200 dark:bg-success-950/50 dark:text-success-300 dark:ring-success-800',
}

/** Recommendations that anyone actually gave, in order from no to strong yes. */
const givenRecommendations = computed(() =>
  SCORECARD_RECOMMENDATIONS.filter(r => props.comparison.recommendations[r] > 0),
)

function cardFor(userId: string) {
  return submittedCards.value.find(c => c.userId === userId) ?? null
}

function nameFor(userId: string) {
  return cardFor(userId)?.user?.name ?? t(props.variant === 'review' ? 'dashboard.reviews.unknownReviewer' : 'dashboard.scorecards.unknownInterviewer')
}

function commentFor(userId: string, criterionKey: string) {
  return cardFor(userId)?.ratings.find(r => r.criterionKey === criterionKey)?.comment ?? null
}

function scoreLabel(score: number) {
  return labels.value[score - 1] ?? String(score)
}

/** Width of the score bar, as a share of the scale. */
function barWidth(score: number) {
  return `${(score / props.scaleMax) * 100}%`
}

const expanded = ref<string | null>(null)
function toggle(key: string) {
  expanded.value = expanded.value === key ? null : key
}
</script>

<template>
  <div class="space-y-4">
    <!-- Headline: how many opinions are in, and whether they agree -->
    <div class="rounded-xl border border-surface-200/80 bg-white px-5 py-4 shadow-sm shadow-surface-900/[0.03] dark:border-surface-800/60 dark:bg-surface-900 dark:shadow-none">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div v-if="isReview">
          <p class="text-2xs font-medium uppercase tracking-wide text-surface-400 dark:text-surface-500">
            {{ $t('dashboard.reviews.panelResult') }}
          </p>
          <p class="mt-1.5 text-sm text-surface-600 dark:text-surface-300">
            {{ $t('dashboard.reviews.reviewsIn', { count: comparison.submitted }) }}
          </p>
        </div>
        <div v-else>
          <p class="text-2xs font-medium uppercase tracking-wide text-surface-400 dark:text-surface-500">
            {{ $t('dashboard.scorecards.panelVerdict') }}
          </p>
          <div class="mt-1.5 flex flex-wrap items-center gap-2">
            <span
              v-for="rec in givenRecommendations"
              :key="rec"
              class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset"
              :class="recommendationClasses[rec]"
            >
              {{ recommendationLabels[rec] }}
              <span class="tabular-nums opacity-70">×{{ comparison.recommendations[rec] }}</span>
            </span>
            <span v-if="!givenRecommendations.length" class="text-sm text-surface-400 dark:text-surface-500">
              {{ $t('dashboard.scorecards.noVerdictYet') }}
            </span>
          </div>
        </div>

        <div v-if="comparison.averageScore !== null" class="text-right">
          <p class="text-2xs font-medium uppercase tracking-wide text-surface-400 dark:text-surface-500">
            {{ $t('dashboard.scorecards.averageScore') }}
          </p>
          <p class="mt-1 text-2xl font-semibold tabular-nums text-surface-900 dark:text-surface-50">
            {{ comparison.averageScore }}<span class="text-base font-normal text-surface-400">/{{ scaleMax }}</span>
          </p>
        </div>
      </div>

      <!-- The line that earns the feature: say plainly whether the panel agrees. -->
      <div
        v-if="comparison.splitCriteria.length"
        class="mt-4 flex items-start gap-2.5 rounded-lg border border-warning-200 bg-warning-50/60 px-3.5 py-2.5 text-sm text-surface-700 dark:border-warning-900 dark:bg-warning-950/20 dark:text-surface-200"
      >
        <AlertTriangle class="mt-0.5 size-4 shrink-0 text-warning-600 dark:text-warning-400" />
        <span>{{ $t('dashboard.scorecards.splitOn', comparison.splitCriteria.length) }}</span>
      </div>
      <div
        v-else-if="comparison.unanimous && comparison.submitted > 1"
        class="mt-4 flex items-start gap-2.5 rounded-lg border border-surface-200 bg-surface-50 px-3.5 py-2.5 text-sm text-surface-600 dark:border-surface-800 dark:bg-surface-900 dark:text-surface-300"
      >
        <CheckCircle2 class="mt-0.5 size-4 shrink-0 text-success-500" />
        <span>{{ tw('dashboard.scorecards.agreed', { count: comparison.submitted }) }}</span>
      </div>

      <p v-if="comparison.pending > 0" class="mt-3 text-xs text-surface-400 dark:text-surface-500">
        {{ tw('dashboard.scorecards.stillOutstanding', comparison.pending) }}
      </p>
    </div>

    <!-- Grant review: every reviewer's score, side by side -->
    <div v-if="isReview && !compact" class="card overflow-x-auto">
      <table class="w-full text-sm">
        <caption class="sr-only">{{ $t('dashboard.reviews.tableCaption') }}</caption>
        <thead>
          <tr class="border-b border-surface-100 text-left text-2xs uppercase tracking-wide text-surface-400 dark:border-surface-800/60">
            <th scope="col" class="px-5 py-2.5 font-medium">{{ $t('dashboard.reviews.criterion') }}</th>
            <th v-for="card in submittedCards" :key="card.id" scope="col" class="px-3 py-2.5 text-right font-medium normal-case">
              {{ card.user?.name ?? $t('dashboard.reviews.unknownReviewer') }}
            </th>
            <th scope="col" class="px-5 py-2.5 text-right font-medium">{{ $t('dashboard.reviews.average') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="criterion in comparison.criteria" :key="criterion.key" class="border-b border-surface-100 last:border-b-0 dark:border-surface-800/60">
            <th scope="row" class="px-5 py-2.5 text-left font-medium text-surface-800 dark:text-surface-100">
              {{ criterion.title }}
              <span v-if="criterion.split" class="ml-1.5 inline-flex items-center gap-1 rounded-full bg-warning-50 px-2 py-0.5 text-3xs font-medium text-warning-700 ring-1 ring-inset ring-warning-200 dark:bg-warning-950/40 dark:text-warning-300 dark:ring-warning-900">
                {{ $t('dashboard.scorecards.split') }}
              </span>
            </th>
            <td v-for="card in submittedCards" :key="card.id" class="px-3 py-2.5 text-right tabular-nums text-surface-700 dark:text-surface-200">
              {{ scoreFor(card.userId, criterion.key) ?? '—' }}
            </td>
            <td class="px-5 py-2.5 text-right font-semibold tabular-nums text-surface-900 dark:text-surface-50">{{ criterion.average ?? '—' }}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr class="border-t border-surface-200 dark:border-surface-700">
            <th scope="row" class="px-5 py-2.5 text-left text-xs font-medium text-surface-500">{{ $t('dashboard.reviews.reviewerAverage') }}</th>
            <td v-for="card in submittedCards" :key="card.id" class="px-3 py-2.5 text-right text-xs font-semibold tabular-nums text-surface-700 dark:text-surface-200">
              {{ reviewerAverage(card.userId) ?? '—' }}
            </td>
            <td class="px-5 py-2.5 text-right text-xs font-semibold tabular-nums text-surface-900 dark:text-surface-50">{{ comparison.averageScore ?? '—' }}</td>
          </tr>
        </tfoot>
      </table>
    </div>

    <!-- Per-criterion breakdown -->
    <div v-if="!compact" class="overflow-hidden rounded-xl border border-surface-200/80 bg-white shadow-sm shadow-surface-900/[0.03] dark:border-surface-800/60 dark:bg-surface-900 dark:shadow-none">
      <div
        v-for="criterion in comparison.criteria"
        :key="criterion.key"
        class="border-b border-surface-100 last:border-b-0 dark:border-surface-800/60"
      >
        <button
          type="button"
          class="flex w-full items-center gap-4 px-5 py-3.5 text-left transition-colors hover:bg-surface-50/70 dark:hover:bg-surface-800/30"
          @click="toggle(criterion.key)"
        >
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2">
              <span class="truncate text-sm font-medium text-surface-800 dark:text-surface-100">{{ criterion.title }}</span>
              <span
                v-if="criterion.split"
                class="inline-flex shrink-0 items-center gap-1 rounded-full bg-warning-50 px-2 py-0.5 text-3xs font-medium text-warning-700 ring-1 ring-inset ring-warning-200 dark:bg-warning-950/40 dark:text-warning-300 dark:ring-warning-900"
              >
                <AlertTriangle class="size-2.5" />
                {{ $t('dashboard.scorecards.split') }}
              </span>
            </div>
            <!-- Each panellist's score, not just the mean. -->
            <div v-if="criterion.scores.length" class="mt-2 space-y-1">
              <div v-for="entry in criterion.scores" :key="entry.userId" class="flex items-center gap-2.5">
                <span class="w-28 shrink-0 truncate text-2xs text-surface-500 dark:text-surface-400">{{ nameFor(entry.userId) }}</span>
                <div class="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-100 dark:bg-surface-800">
                  <div
                    class="h-full rounded-full"
                    :class="criterion.split ? 'bg-warning-400 dark:bg-warning-500' : 'bg-brand-500'"
                    :style="{ width: barWidth(entry.score) }"
                  />
                </div>
                <span class="w-6 shrink-0 text-right text-2xs font-medium tabular-nums text-surface-600 dark:text-surface-300">{{ entry.score }}</span>
              </div>
            </div>
            <p v-else class="mt-1.5 flex items-center gap-1.5 text-2xs text-surface-400 dark:text-surface-500">
              <Minus class="size-3" />
              {{ $t('dashboard.scorecards.notAssessed') }}
            </p>
          </div>

          <div class="shrink-0 text-right">
            <p class="text-lg font-semibold tabular-nums text-surface-900 dark:text-surface-50">
              {{ criterion.average ?? '—' }}
            </p>
            <p v-if="criterion.spread !== null && criterion.spread > 0" class="text-3xs text-surface-400 dark:text-surface-500">
              {{ criterion.low }}–{{ criterion.high }}
            </p>
          </div>
        </button>

        <!-- Comments: the evidence behind the numbers. -->
        <div v-if="expanded === criterion.key" class="border-t border-surface-100 bg-surface-50/50 px-5 py-3.5 dark:border-surface-800/60 dark:bg-surface-800/20">
          <p v-if="criterion.description" class="mb-3 text-xs italic text-surface-500 dark:text-surface-400">
            {{ criterion.description }}
          </p>
          <div class="space-y-3">
            <div v-for="entry in criterion.scores" :key="entry.userId">
              <p class="text-2xs font-medium text-surface-600 dark:text-surface-300">
                {{ nameFor(entry.userId) }}
                <span class="ml-1 font-normal text-surface-400">{{ scoreLabel(entry.score) }}</span>
              </p>
              <p v-if="commentFor(entry.userId, criterion.key)" class="mt-0.5 whitespace-pre-wrap text-[13px] leading-relaxed text-surface-700 dark:text-surface-300">
                {{ commentFor(entry.userId, criterion.key) }}
              </p>
              <p v-else class="mt-0.5 text-[13px] italic text-surface-400 dark:text-surface-500">
                {{ $t('dashboard.scorecards.noComment') }}
              </p>
            </div>
            <p v-if="!criterion.scores.length" class="text-[13px] text-surface-400 dark:text-surface-500">
              {{ $t('dashboard.scorecards.nobodyAssessed') }}
            </p>
          </div>
        </div>
      </div>
    </div>

    <!-- Each interviewer's written conclusion -->
    <div v-if="!compact" class="space-y-3">
      <div
        v-for="card in submittedCards.filter(c => c.summary)"
        :key="card.id"
        class="rounded-xl border border-surface-200/80 bg-white px-5 py-4 shadow-sm shadow-surface-900/[0.03] dark:border-surface-800/60 dark:bg-surface-900 dark:shadow-none"
      >
        <div class="flex items-center justify-between gap-3">
          <p class="text-sm font-medium text-surface-800 dark:text-surface-100">
            {{ card.user?.name ?? $t(isReview ? 'dashboard.reviews.unknownReviewer' : 'dashboard.scorecards.unknownInterviewer') }}
          </p>
          <span
            v-if="card.recommendation"
            class="inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset"
            :class="recommendationClasses[card.recommendation]"
          >
            {{ recommendationLabels[card.recommendation] }}
          </span>
        </div>
        <p class="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-surface-700 dark:text-surface-300">
          {{ card.summary }}
        </p>
      </div>
    </div>
  </div>
</template>
