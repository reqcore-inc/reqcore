<script setup lang="ts">
/**
 * Everything that ever happened to a candidate, across every application:
 * created, moved, scored, interviewed, the privacy notice they confirmed,
 * and their talent-bank choices. This is the record a competitor cannot
 * import — reads from /api/activity-log/candidate-timeline.
 */
import { AlertTriangle, History } from 'lucide-vue-next'

const props = defineProps<{
  candidateId: string
}>()

const { t } = useI18n()
const { tw } = useAwardTerms()
const { stage: pipelineStage } = usePipelineStages()

interface TimelineEntry {
  id: string
  action: string
  resourceType: string
  resourceId: string
  metadata: Record<string, unknown> | null
  createdAt: string
  actorName: string | null
  actorEmail: string | null
  resourceName: string | null
  jobTitle: string | null
  candidateName: string | null
}

const items = ref<TimelineEntry[]>([])
const loading = ref(false)
const loadError = ref<string | null>(null)

const actionLabels = computed<Record<string, string>>(() => ({
  created: t('dashboard.timeline.actions.created'),
  updated: t('dashboard.timeline.actions.updated'),
  deleted: t('dashboard.timeline.actions.deleted'),
  status_changed: t('dashboard.timeline.actions.statusChanged'),
  comment_added: t('dashboard.timeline.actions.commentAdded'),
  scored: t('dashboard.jobs.pipeline.timelineScored'),
  scheduled: t('dashboard.timeline.actions.scheduled'),
  privacy_notice_accepted: t('dashboard.jobs.pipeline.privacyAccepted'),
}))

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function dotColor(item: TimelineEntry): string {
  if (item.metadata?.talentBank) return 'bg-brand-500'
  switch (item.action) {
    case 'created': return 'bg-green-500'
    case 'status_changed': return 'bg-blue-500'
    case 'updated': return 'bg-amber-500'
    case 'deleted': return 'bg-danger-500'
    case 'comment_added': return 'bg-violet-500'
    case 'scored': return 'bg-teal-500'
    case 'scheduled': return 'bg-brand-500'
    case 'privacy_notice_accepted': return 'bg-success-500'
    default: return 'bg-surface-400'
  }
}

const activity = useActivitySentence()

function describe(item: TimelineEntry): string {
  // Grants: one plain sentence that always names who acted.
  if (activity.enabled.value) return activity.sentence(item)
  const actor = item.actorName ?? item.actorEmail ?? t('dashboard.jobs.pipeline.systemActor')
  const action = actionLabels.value[item.action] ?? item.action
  const resource = item.resourceType
  const m = item.metadata ?? {}

  if (typeof m.talentBank === 'string') {
    const who = item.actorName ?? item.actorEmail ?? item.candidateName ?? t('dashboard.jobs.pipeline.systemActor')
    switch (m.talentBank) {
      case 'consented': return tw('dashboard.candidateTimeline.talentBankConsented', { months: m.months ?? '' })
      case 'renewed': return tw('dashboard.candidateTimeline.talentBankRenewed', { months: m.months ?? '' })
      case 'withdrawn': return m.via === 'recruiter'
        ? tw('dashboard.candidateTimeline.talentBankWithdrawnByRecruiter', { actor: who })
        : tw('dashboard.candidateTimeline.talentBankWithdrawn')
    }
  }

  if (item.action === 'status_changed') {
    const from = m.from ?? m.from_status ?? m.fromStatus
    const to = m.to ?? m.to_status ?? m.toStatus
    if (from && to) {
      const fromName = pipelineStage(String(from), typeof m.fromLabel === 'string' ? m.fromLabel : null).name
      const toName = pipelineStage(String(to), typeof m.toLabel === 'string' ? m.toLabel : null).name
      return t('dashboard.candidateSidebar.tlMoved', { actor, resource, from: fromName, to: toName })
    }
  }

  if (item.action === 'scored' && m.score != null) {
    return t('dashboard.jobs.pipeline.tlScored', { actor, resource, score: m.score })
  }

  if (item.action === 'privacy_notice_accepted') {
    const version = m.noticeVersion
    const disclosure = m.aiScreeningDisclosed ? t('dashboard.candidateSidebar.tlDisclosureSuffix') : ''
    return version
      ? t('dashboard.candidateSidebar.tlPrivacyVersioned', { actor, version, disclosure })
      : t('dashboard.candidateSidebar.tlPrivacy', { actor })
  }

  return t('dashboard.jobs.pipeline.tlGeneric', { actor, action: action.toLowerCase(), resource })
}

async function load() {
  loading.value = true
  loadError.value = null
  try {
    const result = await $fetch<{ items: TimelineEntry[] }>('/api/activity-log/candidate-timeline', {
      query: { candidateId: props.candidateId, limit: 200 },
    })
    items.value = result.items
  }
  catch (err: any) {
    loadError.value = err?.data?.statusMessage ?? t('dashboard.candidateSidebar.errTimeline')
  }
  finally {
    loading.value = false
  }
}

watch(() => props.candidateId, () => load(), { immediate: true })

defineExpose({ reload: load })
</script>

<template>
  <div class="space-y-1">
    <div v-if="loading" class="text-center py-12 text-surface-400">
      <div class="size-6 rounded-full border-2 border-brand-200 border-t-brand-600 dark:border-brand-800 dark:border-t-brand-400 animate-spin mx-auto mb-3" />
      {{ $t('dashboard.candidateSidebar.loadingTimeline') }}
    </div>

    <div
      v-else-if="loadError"
      class="rounded-xl border border-danger-200/80 dark:border-danger-800/60 bg-danger-50 dark:bg-danger-950/40 p-5 text-center"
    >
      <AlertTriangle class="size-6 text-danger-400 mx-auto mb-2" />
      <p class="text-sm text-danger-700 dark:text-danger-400">{{ loadError }}</p>
      <button class="mt-3 text-sm text-brand-600 hover:text-brand-700 dark:text-brand-400 font-medium" @click="load">
        {{ $t('dashboard.candidateSidebar.retry') }}
      </button>
    </div>

    <div
      v-else-if="items.length === 0"
      class="rounded-xl border border-surface-200/80 dark:border-surface-800/60 bg-white dark:bg-surface-950 p-8 text-center"
    >
      <div class="flex size-14 items-center justify-center rounded-2xl bg-surface-100 dark:bg-surface-800/60 mx-auto mb-3">
        <History class="size-6 text-surface-400 dark:text-surface-500" />
      </div>
      <p class="text-sm font-medium text-surface-600 dark:text-surface-300">{{ $t('dashboard.candidateSidebar.noActivity') }}</p>
      <p class="text-xs text-surface-400 dark:text-surface-500 mt-1">{{ tw('dashboard.candidateSidebar.noActivityBody') }}</p>
    </div>

    <div v-else>
      <div v-for="(item, index) in items" :key="item.id" class="flex gap-3 py-2">
        <div class="flex flex-col items-center shrink-0 mt-[3px]">
          <div class="size-[9px] rounded-full ring-2 ring-white dark:ring-surface-950 shrink-0" :class="dotColor(item)" />
          <div v-if="index < items.length - 1" class="w-px flex-1 min-h-[14px] bg-surface-200 dark:bg-surface-700 mt-1" />
        </div>
        <div class="min-w-0 flex-1">
          <p class="text-sm text-surface-700 dark:text-surface-200 leading-snug">{{ describe(item) }}</p>
          <div class="flex items-center gap-2 mt-0.5">
            <span class="text-2xs text-surface-400 dark:text-surface-500 tabular-nums">{{ formatDate(item.createdAt) }}</span>
            <span
              v-if="item.jobTitle"
              class="text-3xs text-surface-400 dark:text-surface-500 bg-surface-100 dark:bg-surface-800 rounded px-1.5 py-0.5 truncate max-w-[180px]"
            >
              {{ item.jobTitle }}
            </span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
