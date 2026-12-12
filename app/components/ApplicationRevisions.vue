<script setup lang="ts">
/**
 * "Updated by candidate": one quiet line saying the applicant changed their
 * application and what, expandable to the changes themselves.
 *
 * Shows the net result, not every save: each field, answer or CV appears once,
 * from what was originally sent to what is there now. Something changed and
 * then changed back is left out. Renders nothing when nothing changed.
 *
 * While anonymous screening masks the application, the server has already
 * withheld name, phone and CV filenames.
 */
import { ArrowRight, ChevronDown, RefreshCw } from 'lucide-vue-next'
import type { AnswerValue, ApplicationRevisionChange, RevisionField } from '~~/shared/application-revisions'
import { IDENTIFYING_REVISION_FIELDS } from '~~/shared/application-revisions'
import { isRankingType } from '~~/shared/ranking'

/** Grant wording in a grants workspace; recruiting copy otherwise. */
const { tw } = useAwardTerms()

const props = defineProps<{
  /** From the application detail response (`candidateRevisions`), newest first. */
  revisions: { id: string, changes: unknown[], createdAt: string | Date }[]
  masked?: boolean
}>()
const { t, locale } = useI18n()

const open = ref(false)
const expandedRow = ref<string | null>(null)

/** Fold every save into one net change per field, answer or CV. */
const changes = computed(() => {
  const net = new Map<string, ApplicationRevisionChange>()
  for (const rev of [...(props.revisions ?? [])].reverse()) {
    for (const change of rev.changes as ApplicationRevisionChange[]) {
      const key = change.kind === 'field' ? `f:${change.field}` : change.kind === 'answer' ? `a:${change.questionId}` : 'cv'
      const first = net.get(key)
      if (!first) {
        net.set(key, change)
        continue
      }
      if (first.kind === 'resume' && change.kind === 'resume') {
        net.set(key, { ...first, afterDocumentId: change.afterDocumentId, afterFilename: change.afterFilename })
      }
      else if (first.kind !== 'resume' && change.kind === first.kind) {
        net.set(key, { ...first, after: (change as typeof first).after } as ApplicationRevisionChange)
      }
    }
  }
  return [...net.entries()]
    .filter(([, c]) => c.kind === 'resume' || isHidden(c) || JSON.stringify(c.before) !== JSON.stringify(c.after))
    .map(([key, change]) => ({ key, change }))
})

const latest = computed(() => props.revisions?.[0]?.createdAt ?? null)

const FIELD_LABEL_KEYS: Record<RevisionField, string> = {
  firstName: 'jobs.form.firstName',
  lastName: 'jobs.form.lastName',
  phone: 'jobs.form.phone',
  coverLetterText: 'jobs.form.coverLetter',
}

function label(change: ApplicationRevisionChange): string {
  if (change.kind === 'field') return t(FIELD_LABEL_KEYS[change.field])
  if (change.kind === 'answer') return change.label
  return tw('dashboard.revisions.resume')
}

const summary = computed(() => changes.value.map(c => label(c.change)).join(', '))

function isRankingChange(change: ApplicationRevisionChange): boolean {
  return change.kind === 'answer' && isRankingType(change.type)
}

function show(value: AnswerValue | null, ranking = false): string {
  if (value === null || value === '') return t('dashboard.revisions.empty')
  if (ranking && Array.isArray(value)) return value.map((v, i) => `${i + 1}. ${v}`).join(' · ')
  if (Array.isArray(value)) return value.join(', ')
  if (typeof value === 'boolean') return value ? t('jobs.manage.yes') : t('jobs.manage.no')
  return String(value)
}

function isHidden(change: ApplicationRevisionChange): boolean {
  return !!props.masked && change.kind === 'field' && IDENTIFYING_REVISION_FIELDS.includes(change.field)
}

/** Long text gets one truncated line and opens on click. */
function isLong(change: ApplicationRevisionChange): boolean {
  if (change.kind === 'resume') return false
  // A reordered ranking is read as two lists side by side, never one line.
  if (isRankingChange(change)) return true
  const text = `${show(change.before)}${show(change.after)}`
  return text.length > 80 || text.includes('\n')
}

function ago(value: string | Date | null): string {
  if (!value) return ''
  const seconds = (new Date(value).getTime() - Date.now()) / 1000
  const rtf = new Intl.RelativeTimeFormat(locale.value, { numeric: 'auto' })
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [['day', 86400], ['hour', 3600], ['minute', 60]]
  for (const [unit, size] of steps) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit)
  }
  return rtf.format(0, 'minute')
}
</script>

<template>
  <section v-if="changes.length" class="overflow-hidden rounded-xl border border-surface-200 dark:border-surface-800" :aria-label="tw('dashboard.revisions.title')">
    <!-- The one line -->
    <button
      type="button"
      class="flex w-full items-center gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-surface-50 dark:hover:bg-surface-800/50"
      :aria-expanded="open"
      @click="open = !open"
    >
      <RefreshCw class="size-3.5 shrink-0 text-info-500" />
      <span class="shrink-0 font-medium text-surface-800 dark:text-surface-100">{{ tw('dashboard.revisions.title') }}</span>
      <span class="shrink-0 text-surface-400">· {{ ago(latest) }}</span>
      <span class="min-w-0 truncate text-surface-500 dark:text-surface-400">{{ summary }}</span>
      <ChevronDown class="ml-auto size-3.5 shrink-0 text-surface-400 transition-transform" :class="open ? 'rotate-180' : ''" />
    </button>

    <!-- The changes, one row each -->
    <ul v-if="open" class="divide-y divide-surface-100 border-t border-surface-100 dark:divide-surface-800 dark:border-surface-800">
      <li v-for="{ key, change } in changes" :key="key" class="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-3 px-3 py-1.5 text-xs">
        <span class="truncate text-surface-500 dark:text-surface-400" :title="label(change)">{{ label(change) }}</span>

        <span v-if="isHidden(change)" class="italic text-surface-400">{{ t('dashboard.revisions.hiddenWhileAnonymous') }}</span>

        <span v-else-if="change.kind === 'resume'" class="flex min-w-0 items-center gap-1.5">
          <a
            v-if="change.beforeDocumentId"
            :href="`/api/documents/${change.beforeDocumentId}/download`"
            target="_blank"
            rel="noopener"
            class="truncate text-surface-400 line-through hover:text-surface-600"
          >{{ change.beforeFilename || tw('dashboard.revisions.previousFile') }}</a>
          <ArrowRight v-if="change.beforeDocumentId" class="size-3 shrink-0 text-surface-300" />
          <a
            :href="`/api/documents/${change.afterDocumentId}/download`"
            target="_blank"
            rel="noopener"
            class="truncate font-medium text-brand-600 hover:underline dark:text-brand-400"
          >{{ change.afterFilename || tw('dashboard.revisions.newFile') }}</a>
        </span>

        <button
          v-else-if="isLong(change)"
          type="button"
          class="min-w-0 text-left"
          :aria-expanded="expandedRow === key"
          @click="expandedRow = expandedRow === key ? null : key"
        >
          <span v-if="expandedRow === key && isRankingChange(change)" class="grid grid-cols-2 gap-3">
            <span class="block">
              <span class="block font-medium text-surface-400">{{ t('dashboard.revisions.before') }}</span>
              <RankingAnswer v-if="Array.isArray(change.before)" :items="change.before" class="text-surface-400" />
              <span v-else class="block text-surface-400">{{ show(change.before) }}</span>
            </span>
            <span class="block">
              <span class="block font-medium text-surface-800 dark:text-surface-100">{{ t('dashboard.revisions.after') }}</span>
              <RankingAnswer v-if="Array.isArray(change.after)" :items="change.after" class="text-surface-800 dark:text-surface-100" />
              <span v-else class="block text-surface-800 dark:text-surface-100">{{ show(change.after) }}</span>
            </span>
          </span>
          <template v-else-if="expandedRow === key">
            <span class="block whitespace-pre-wrap text-surface-400 line-through">{{ show(change.before) }}</span>
            <span class="mt-1 block whitespace-pre-wrap text-surface-800 dark:text-surface-100">{{ show(change.after) }}</span>
          </template>
          <span v-else class="block truncate text-surface-800 dark:text-surface-100">{{ show(change.after, isRankingChange(change)) }}</span>
        </button>

        <span v-else class="flex min-w-0 items-center gap-1.5">
          <span class="truncate text-surface-400 line-through">{{ show(change.before) }}</span>
          <ArrowRight class="size-3 shrink-0 text-surface-300" />
          <span class="truncate text-surface-800 dark:text-surface-100">{{ show(change.after) }}</span>
        </span>
      </li>
    </ul>
  </section>
</template>
