<script setup lang="ts">
import {
  Briefcase, Users, FileText, Calendar, Plus,
  ArrowRight, TrendingUp, Clock, AlertCircle,
  ExternalLink, MessageSquare, CornerUpLeft, EyeOff, ClipboardCheck,
} from 'lucide-vue-next'
import { isActiveStage, stageClasses, sumStageCounts } from '~~/shared/pipeline-stages'

definePageMeta({
  layout: 'dashboard',
  middleware: ['auth', 'require-org'],
})

const { t, locale } = useI18n()
const { tw, mode: workspaceMode } = useAwardTerms()
/** A grants workspace has no interviews: reviewers see the applications waiting for their review instead. */
const isGrantsWorkspace = computed(() => workspaceMode.value === 'grants')
type MyReview = { applicationId: string, assignedAt: string, name: string, anonymized: boolean, jobTitle: string }
// Only asked for in a grants workspace, so a recruiting dashboard makes the
// same requests as before. Fetched in the browser once the workspace mode is
// known (it is not yet while the server renders the page).
const myReviewsData = ref<{ data: MyReview[] }>({ data: [] })
onMounted(() => {
  watch(isGrantsWorkspace, async (grants) => {
    if (!grants) return
    try { myReviewsData.value = await $fetch<{ data: MyReview[] }>('/api/reviews/mine') }
    catch { /* the card stays empty; nothing else depends on it */ }
  }, { immediate: true })
})
const myReviews = computed(() => isGrantsWorkspace.value ? (myReviewsData.value?.data ?? []) : [])

/** Names the calendar an interview was synced to (Google Calendar or Microsoft 365). */
const calendarProviderName = useCalendarProviderName()

useSeoMeta({
  title: () => t('dashboard.home.seoTitle'),
  description: () => tw('dashboard.home.seoDescription'),
})

const { activeOrg } = useCurrentOrg()
const localePath = useLocalePath()
const { track } = useTrack()
const { formatPersonName } = useOrgSettings()

onMounted(() => track('dashboard_viewed'))

// ─────────────────────────────────────────────
// Fetch dashboard stats
// ─────────────────────────────────────────────

const {
  counts,
  jobsByStatus,
  recentApplications,
  topJobs,
  unansweredReplies,
  fetchStatus,
  error,
  refresh,
} = useDashboard()

// ─────────────────────────────────────────────
// Upcoming interviews (next 7 days)
// ─────────────────────────────────────────────

const now = new Date()
// Truncate to start-of-day so the useFetch key is identical on server & client
// (prevents SSR/hydration mismatch from sub-second timestamp drift)
const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
const weekFromToday = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000)

const { interviews: upcomingInterviews } = useInterviews({
  status: 'scheduled',
  from: today.toISOString(),
  to: weekFromToday.toISOString(),
  order: 'asc',
  limit: 5,
})

// ─────────────────────────────────────────────
// Derived data
// ─────────────────────────────────────────────

// Each top job's tiles and bar follow the stages that job actually uses (its
// own pipeline when it has one, the shared one otherwise); each job carries
// `stageCounts` (stage key → count) from GET /api/dashboard/stats.
const { stagesFor, label: stageLabel, classes: stageColorClasses } = usePipelineStages()

function stageConfigFor(jobId: string) {
  return stagesFor(jobId).map(stage => ({
    key: stage.key,
    label: stage.name,
    category: stage.category,
    color: stageClasses(stage).dot,
    textColor: stageClasses(stage).text,
    bgColor: stageClasses(stage).tile,
  }))
}

function getJobStageCount(job: (typeof topJobs.value)[number], stageKey: string): number {
  return (job as any)?.stageCounts?.[stageKey] ?? 0
}

/** Candidates still in play: inbox and in-progress stages, not hired/rejected. */
function getJobActiveTotal(job: (typeof topJobs.value)[number]): number {
  return sumStageCounts((job as any)?.stageCounts, stagesFor(job.id), isActiveStage)
}

function statusBadgeClass(key: string): string {
  return stageColorClasses(key).badge
}

const interviewTypeLabels = computed<Record<string, string>>(() => ({
  phone: t('dashboard.home.interviewTypes.phone'),
  video: t('dashboard.home.interviewTypes.video'),
  in_person: t('dashboard.home.interviewTypes.in_person'),
  panel: t('dashboard.home.interviewTypes.panel'),
  technical: t('dashboard.home.interviewTypes.technical'),
  take_home: t('dashboard.home.interviewTypes.take_home'),
}))

function formatRelativeDate(dateStr: string) {
  const date = new Date(dateStr)
  const diffMs = date.getTime() - now.getTime()
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24))
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60))

  if (diffDays === 0) {
    if (diffHours <= 0) return t('dashboard.home.relative.now')
    return t('dashboard.home.relative.inHours', { count: diffHours })
  }
  if (diffDays === 1) return t('dashboard.home.relative.tomorrow')
  if (diffDays < 7) return t('dashboard.home.relative.inDays', { count: diffDays })
  return date.toLocaleDateString(locale.value, { month: 'short', day: 'numeric' })
}

function formatTime(dateStr: string) {
  return new Date(dateStr).toLocaleTimeString(locale.value, { hour: '2-digit', minute: '2-digit' })
}

const { formatRelative: formatDate } = useRelativeTime()

// ─────────────────────────────────────────────
// Unanswered replies
// ─────────────────────────────────────────────

/**
 * Straight into the thread, not the application overview: the point of the card
 * is answering the reply, and the Inbox tab is the only place you can. There is
 * no standalone conversation route — `/dashboard/inbox` is referenced by
 * notification emails but no such page exists — so the tab deep link is it.
 */
function replyLink(reply: (typeof unansweredReplies.value)[number]) {
  return localePath({
    path: `/dashboard/applications/${reply.applicationId}`,
    query: { tab: 'inbox' },
  })
}

const replyKindLabels = computed<Record<string, string>>(() => ({
  interview_response: tw('dashboard.home.replyKinds.interviewResponse'),
  interview_booking: tw('dashboard.home.replyKinds.interviewBooking'),
  message: t('dashboard.home.replyKinds.message'),
}))

const isEmpty = computed(() =>
  counts.value.openJobs === 0
  && counts.value.totalCandidates === 0
  && counts.value.totalApplications === 0,
)
</script>

<template>
  <div class="mx-auto max-w-6xl">
    <!-- ─── Loading skeleton ─── -->
    <div v-if="fetchStatus === 'pending'">
      <!-- Header skeleton -->
      <div class="mb-10">
        <div class="h-8 w-56 bg-surface-200 dark:bg-surface-700 rounded-lg animate-pulse mb-2" />
        <div class="h-4 w-40 bg-surface-200 dark:bg-surface-700 rounded animate-pulse" />
      </div>
      <!-- Stats skeleton -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-10">
        <div v-for="i in 4" :key="i" class="rounded-2xl border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 p-6 animate-pulse">
          <div class="h-4 w-20 bg-surface-200 dark:bg-surface-700 rounded mb-4" />
          <div class="h-9 w-14 bg-surface-200 dark:bg-surface-700 rounded" />
        </div>
      </div>
      <!-- Content skeleton -->
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div class="lg:col-span-2 rounded-2xl border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 p-6 animate-pulse">
          <div class="h-5 w-32 bg-surface-200 dark:bg-surface-700 rounded mb-6" />
          <div class="space-y-4">
            <div v-for="i in 3" :key="i" class="h-20 bg-surface-100 dark:bg-surface-800 rounded-xl" />
          </div>
        </div>
        <div class="rounded-2xl border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 p-6 animate-pulse">
          <div class="h-5 w-32 bg-surface-200 dark:bg-surface-700 rounded mb-6" />
          <div class="space-y-3">
            <div v-for="i in 4" :key="i" class="h-14 bg-surface-100 dark:bg-surface-800 rounded-xl" />
          </div>
        </div>
      </div>
    </div>

    <!-- ─── Error ─── -->
    <div
      v-else-if="error"
      class="rounded-2xl border border-danger-200 dark:border-danger-900 bg-danger-50 dark:bg-danger-950/60 p-5 text-sm text-danger-700 dark:text-danger-400 flex items-center gap-3"
    >
      <AlertCircle class="size-5 shrink-0" />
      <span>{{ $t('dashboard.home.loadError') }}</span>
      <button class="underline ml-auto font-medium" @click="refresh()">{{ $t('dashboard.home.retry') }}</button>
    </div>

    <!-- ─── Empty state (brand new org) ─── -->
    <RecruitingEmptyState v-else-if="isEmpty" />

    <!-- ─── Dashboard content ─── -->
    <template v-else>
      <!-- ─── Header ─── -->

      <!-- ─── Stat cards ─── -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6 sm:mb-10">
        <!-- Open Jobs -->
        <NuxtLink
          :to="localePath('/dashboard/jobs')"
          class="group relative rounded-2xl bg-white dark:bg-surface-900 p-5 sm:p-6 no-underline overflow-hidden isolate ring-1 ring-surface-950/[0.04] dark:ring-white/[0.06] hover:ring-brand-500/25 dark:hover:ring-brand-400/25 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-brand-500/[0.08]"
        >
          <div class="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-500 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
          <Briefcase class="absolute -bottom-3 -right-3 size-24 text-brand-500/[0.03] dark:text-brand-400/[0.05] rotate-12 transition-transform duration-700 ease-out group-hover:rotate-3 group-hover:scale-110 pointer-events-none" />
          <div class="relative">
            <div class="flex items-baseline gap-2">
              <span class="text-3xl sm:text-4xl font-black tracking-tight text-surface-900 dark:text-surface-50 tabular-nums leading-none transition-colors duration-300 group-hover:text-brand-600 dark:group-hover:text-brand-400">
                {{ counts.openJobs }}
              </span>
              <span class="size-1.5 rounded-full bg-brand-500 shrink-0 mb-1" />
            </div>
            <span class="block mt-3 text-2xs font-semibold uppercase tracking-[0.1em] text-surface-400 dark:text-surface-500">{{ tw('dashboard.home.openJobs') }}</span>
            <p class="text-2xs text-surface-300 dark:text-surface-600 mt-1">
              {{ $t('dashboard.home.draftCount', jobsByStatus.draft ?? 0) }}
            </p>
          </div>
        </NuxtLink>

        <!-- Total Candidates -->
        <NuxtLink
          :to="localePath('/dashboard/candidates')"
          class="group relative rounded-2xl bg-white dark:bg-surface-900 p-5 sm:p-6 no-underline overflow-hidden isolate ring-1 ring-surface-950/[0.04] dark:ring-white/[0.06] hover:ring-violet-500/25 dark:hover:ring-violet-400/25 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-violet-500/[0.08]"
        >
          <div class="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-violet-500 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
          <Users class="absolute -bottom-3 -right-3 size-24 text-violet-500/[0.03] dark:text-violet-400/[0.05] rotate-12 transition-transform duration-700 ease-out group-hover:rotate-3 group-hover:scale-110 pointer-events-none" />
          <div class="relative">
            <div class="flex items-baseline gap-2">
              <span class="text-3xl sm:text-4xl font-black tracking-tight text-surface-900 dark:text-surface-50 tabular-nums leading-none transition-colors duration-300 group-hover:text-violet-600 dark:group-hover:text-violet-400">
                {{ counts.totalCandidates }}
              </span>
              <span class="size-1.5 rounded-full bg-violet-500 shrink-0 mb-1" />
            </div>
            <span class="block mt-3 text-2xs font-semibold uppercase tracking-[0.1em] text-surface-400 dark:text-surface-500">{{ tw('dashboard.home.candidates') }}</span>
            <p class="text-2xs text-surface-300 dark:text-surface-600 mt-1">{{ $t('dashboard.home.talentPool') }}</p>
          </div>
        </NuxtLink>

        <!-- Total Applications -->
        <NuxtLink
          :to="localePath('/dashboard/applications')"
          class="group relative rounded-2xl bg-white dark:bg-surface-900 p-5 sm:p-6 no-underline overflow-hidden isolate ring-1 ring-surface-950/[0.04] dark:ring-white/[0.06] hover:ring-teal-500/25 dark:hover:ring-teal-400/25 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-teal-500/[0.08]"
        >
          <div class="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-teal-500 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
          <FileText class="absolute -bottom-3 -right-3 size-24 text-teal-500/[0.03] dark:text-teal-400/[0.05] rotate-12 transition-transform duration-700 ease-out group-hover:rotate-3 group-hover:scale-110 pointer-events-none" />
          <div class="relative">
            <div class="flex items-baseline gap-2">
              <span class="text-3xl sm:text-4xl font-black tracking-tight text-surface-900 dark:text-surface-50 tabular-nums leading-none transition-colors duration-300 group-hover:text-teal-600 dark:group-hover:text-teal-400">
                {{ counts.totalApplications }}
              </span>
              <span class="size-1.5 rounded-full bg-teal-500 shrink-0 mb-1" />
            </div>
            <span class="block mt-3 text-2xs font-semibold uppercase tracking-[0.1em] text-surface-400 dark:text-surface-500">{{ $t('dashboard.home.applications') }}</span>
            <p class="text-2xs text-surface-300 dark:text-surface-600 mt-1">{{ $t('dashboard.home.totalReceived') }}</p>
          </div>
        </NuxtLink>

        <!-- To Review — applicants this user has never opened (read receipts,
             see server/utils/applicationViews.ts), matching the "unviewed"
             badges on /jobs. Not the `new` stage: a pile of applications
             everyone has already read through isn't a to-do. -->
        <NuxtLink
          :to="localePath({ path: '/dashboard/applications', query: { viewed: 'unviewed' } })"
          :title="counts.unviewedApplications > 0
            ? $t('dashboard.home.unopenedTitle', counts.unviewedApplications)
            : $t('dashboard.home.allOpenedTitle')"
          class="group relative rounded-2xl bg-white dark:bg-surface-900 p-5 sm:p-6 no-underline overflow-hidden isolate transition-all duration-300 hover:-translate-y-0.5"
          :class="counts.unviewedApplications > 0
            ? 'ring-1 ring-warning-400/30 dark:ring-warning-500/20 hover:ring-warning-500/40 dark:hover:ring-warning-400/30 shadow-sm shadow-warning-500/[0.06] hover:shadow-lg hover:shadow-warning-500/[0.12]'
            : 'ring-1 ring-surface-950/[0.04] dark:ring-white/[0.06] hover:ring-surface-300/50 dark:hover:ring-surface-600/30 hover:shadow-lg hover:shadow-surface-500/[0.04]'"
        >
          <div
            class="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent to-transparent transition-opacity duration-500"
            :class="counts.unviewedApplications > 0
              ? 'via-warning-500 opacity-60 group-hover:opacity-100'
              : 'via-surface-400 opacity-0 group-hover:opacity-40'"
          />
          <AlertCircle class="absolute -bottom-3 -right-3 size-24 rotate-12 transition-transform duration-700 ease-out group-hover:rotate-3 group-hover:scale-110 pointer-events-none" :class="counts.unviewedApplications > 0 ? 'text-warning-500/[0.04] dark:text-warning-400/[0.06]' : 'text-surface-400/[0.03] dark:text-surface-500/[0.05]'" />
          <div class="relative">
            <div class="flex items-baseline gap-2">
              <span
                class="text-3xl sm:text-4xl font-black tracking-tight tabular-nums leading-none transition-colors duration-300"
                :class="counts.unviewedApplications > 0
                  ? 'text-warning-600 dark:text-warning-400 group-hover:text-warning-700 dark:group-hover:text-warning-300'
                  : 'text-surface-900 dark:text-surface-50 group-hover:text-surface-600 dark:group-hover:text-surface-300'"
              >
                {{ counts.unviewedApplications }}
              </span>
              <span class="relative shrink-0 mb-1">
                <span class="size-1.5 rounded-full block" :class="counts.unviewedApplications > 0 ? 'bg-warning-500' : 'bg-surface-300 dark:bg-surface-600'" />
                <span v-if="counts.unviewedApplications > 0" class="absolute inset-0 size-1.5 rounded-full bg-warning-500 animate-ping" />
              </span>
            </div>
            <span class="block mt-3 text-2xs font-semibold uppercase tracking-[0.1em] text-surface-400 dark:text-surface-500">{{ $t('dashboard.home.toReview') }}</span>
            <p class="text-2xs mt-1" :class="counts.unviewedApplications > 0 ? 'text-warning-500 dark:text-warning-500 font-medium' : 'text-surface-300 dark:text-surface-600'">
              {{ counts.unviewedApplications > 0 ? $t('dashboard.home.notViewed') : $t('dashboard.home.allViewed') }}
            </p>
          </div>
        </NuxtLink>
      </div>

      <!-- ─── Main content grid ─── -->
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <!-- ─── Left column (2/3) ─── -->
        <div class="lg:col-span-2 space-y-6">
          <!-- ─── Pipeline overview (per job) ─── -->
          <div class="rounded-2xl border border-surface-200/80 dark:border-surface-800 bg-white dark:bg-surface-900 overflow-hidden shadow-xs dark:shadow-none">
            <div class="flex items-center justify-between px-6 py-4 border-b border-surface-100 dark:border-surface-800">
              <div class="flex items-center gap-2.5">
                <div class="flex items-center justify-center size-7 rounded-lg bg-surface-100 dark:bg-surface-800">
                  <TrendingUp class="size-3.5 text-surface-500 dark:text-surface-400" />
                </div>
                <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ tw('dashboard.home.pipelineTitle') }}</h2>
              </div>
              <NuxtLink
                :to="localePath('/dashboard/jobs')"
                class="text-xs font-medium text-brand-600 dark:text-brand-400 hover:text-brand-700 dark:hover:text-brand-300 no-underline inline-flex items-center gap-1 group/link"
              >
                {{ tw('dashboard.home.allJobs') }}
                <ArrowRight class="size-3 group-hover/link:translate-x-0.5 transition-transform" />
              </NuxtLink>
            </div>

            <div v-if="topJobs.length === 0" class="px-6 py-12 text-center">
              <div class="mx-auto mb-4 flex items-center justify-center size-12 rounded-2xl bg-surface-100 dark:bg-surface-800">
                <Briefcase class="size-5 text-surface-400 dark:text-surface-500" />
              </div>
              <p class="text-sm font-medium text-surface-500 dark:text-surface-400 mb-1">{{ tw('dashboard.home.noOpenJobs') }}</p>
              <p class="text-xs text-surface-400 dark:text-surface-500 mb-4">{{ tw('dashboard.home.noOpenJobsBody') }}</p>
              <NuxtLink
                :to="localePath('/dashboard/jobs/new')"
                class="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 dark:text-brand-400 no-underline hover:text-brand-700 dark:hover:text-brand-300"
              >
                <Plus class="size-3.5" />
                {{ $t('dashboard.home.createOne') }}
              </NuxtLink>
            </div>

            <div v-else class="divide-y divide-surface-100 dark:divide-surface-800">
              <div v-for="j in topJobs" :key="j.id" class="px-6 py-5 group/job">
                <!-- Job title row -->
                <div class="flex items-center justify-between mb-3">
                  <NuxtLink
                    :to="localePath(`/dashboard/jobs/${j.id}`)"
                    class="text-sm font-semibold text-surface-900 dark:text-surface-100 hover:text-brand-600 dark:hover:text-brand-400 transition-colors no-underline truncate"
                  >
                    {{ j.title }}
                  </NuxtLink>
                  <span class="text-xs text-surface-400 dark:text-surface-500 shrink-0 ml-3 tabular-nums font-medium">
                    {{ j.applicationCount }} total
                  </span>
                </div>

                <!-- Pipeline bar for this job -->
                <div v-if="j.applicationCount > 0" class="mb-3.5">
                  <div class="flex h-1.5 rounded-full overflow-hidden bg-surface-100 dark:bg-surface-800">
                    <div
                      v-for="stage in stageConfigFor(j.id).filter(s => getJobStageCount(j, s.key) > 0)"
                      :key="stage.key"
                      class="transition-all duration-500"
                      :class="stage.color"
                      :style="{ width: `${(getJobStageCount(j, stage.key) / j.applicationCount) * 100}%` }"
                    />
                  </div>
                </div>

                <!-- Stage counts for this job -->
                <div class="grid grid-cols-3 gap-1.5 sm:grid-cols-[repeat(auto-fit,minmax(5rem,1fr))]">
                  <NuxtLink
                    v-for="stage in stageConfigFor(j.id)"
                    :key="stage.key"
                    :to="localePath(`/dashboard/jobs/${j.id}?stage=${stage.key}`)"
                    class="rounded-lg px-2 py-1.5 text-center transition-all duration-150 no-underline hover:ring-1 hover:ring-brand-300/50 dark:hover:ring-brand-700/50 hover:shadow-sm"
                    :class="[stage.bgColor, getJobStageCount(j, stage.key) > 0 ? 'cursor-pointer' : 'opacity-50']"
                  >
                    <div class="text-sm font-bold tabular-nums" :class="stage.textColor">
                      {{ getJobStageCount(j, stage.key) }}
                    </div>
                    <div class="text-3xs font-medium text-surface-500 dark:text-surface-400 leading-tight hyphens-auto break-words">
                      {{ stage.label }}
                    </div>
                  </NuxtLink>
                </div>
              </div>
            </div>
          </div>

          <!-- ─── Recent applications ─── -->
          <div class="rounded-2xl border border-surface-200/80 dark:border-surface-800 bg-white dark:bg-surface-900 overflow-hidden shadow-xs dark:shadow-none">
            <div class="flex items-center justify-between px-6 py-4 border-b border-surface-100 dark:border-surface-800">
              <div class="flex items-center gap-2.5">
                <div class="flex items-center justify-center size-7 rounded-lg bg-surface-100 dark:bg-surface-800">
                  <Clock class="size-3.5 text-surface-500 dark:text-surface-400" />
                </div>
                <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.home.recentApplications') }}</h2>
              </div>
              <NuxtLink
                :to="localePath('/dashboard/applications')"
                class="text-xs font-medium text-brand-600 dark:text-brand-400 hover:text-brand-700 dark:hover:text-brand-300 no-underline inline-flex items-center gap-1 group/link"
              >
                {{ $t('dashboard.home.viewAll') }}
                <ArrowRight class="size-3 group-hover/link:translate-x-0.5 transition-transform" />
              </NuxtLink>
            </div>

            <div v-if="recentApplications.length === 0" class="px-6 py-12 text-center">
              <div class="mx-auto mb-4 flex items-center justify-center size-12 rounded-2xl bg-surface-100 dark:bg-surface-800">
                <FileText class="size-5 text-surface-400 dark:text-surface-500" />
              </div>
              <p class="text-sm font-medium text-surface-500 dark:text-surface-400">{{ $t('dashboard.home.noApplications') }}</p>
            </div>

            <div v-else class="divide-y divide-surface-100 dark:divide-surface-800">
              <NuxtLink
                v-for="app in recentApplications"
                :key="app.id"
                :to="localePath(`/dashboard/applications/${app.id}`)"
                class="flex items-center gap-4 px-6 py-3.5 hover:bg-surface-50 dark:hover:bg-surface-800/40 transition-colors no-underline group"
              >
                <!-- Avatar. Initials stand in for a photo, so a candidate being
                     screened blind gets a neutral mark instead. -->
                <div
                  v-if="app.anonymized"
                  class="flex items-center justify-center size-9 rounded-full bg-surface-100 dark:bg-surface-800 shrink-0 ring-1 ring-surface-200/70 dark:ring-surface-700"
                >
                  <EyeOff class="size-4 text-surface-500 dark:text-surface-400" />
                </div>
                <div v-else class="flex items-center justify-center size-9 rounded-full bg-gradient-to-br from-brand-100 to-brand-200 dark:from-brand-900/80 dark:to-brand-800/80 shrink-0 ring-1 ring-brand-200/50 dark:ring-brand-800/50">
                  <span class="text-xs font-bold text-brand-700 dark:text-brand-300">
                    {{ ((app.candidateFirstName?.[0] ?? '') + (app.candidateLastName?.[0] ?? '')).toUpperCase() }}
                  </span>
                </div>

                <!-- Info -->
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-2 mb-0.5">
                    <span class="text-sm font-medium text-surface-900 dark:text-surface-100 truncate group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors">
                      {{ formatPersonName(app.candidateFirstName, app.candidateLastName) }}
                    </span>
                    <span
                      class="inline-flex items-center rounded-full px-2 py-0.5 text-3xs font-semibold capitalize shrink-0 ring-1 ring-inset"
                      :class="statusBadgeClass(app.status)"
                    >
                      {{ stageLabel(app.status) }}
                    </span>
                  </div>
                  <div class="text-xs text-surface-400 dark:text-surface-500 truncate">
                    {{ app.jobTitle }}
                  </div>
                </div>

                <!-- Time -->
                <span class="text-2xs text-surface-400 dark:text-surface-500 shrink-0 tabular-nums font-medium">
                  {{ formatDate(app.createdAt) }}
                </span>
              </NuxtLink>
            </div>
          </div>
        </div>

        <!-- ─── Right column (1/3) ─── -->
        <div class="space-y-6">
          <!-- ─── Upcoming interviews ─── -->
          <div v-if="!isGrantsWorkspace" class="rounded-2xl border border-surface-200/80 dark:border-surface-800 bg-white dark:bg-surface-900 overflow-hidden shadow-xs dark:shadow-none">
            <div class="flex items-center justify-between px-5 py-4 border-b border-surface-100 dark:border-surface-800">
              <div class="flex items-center gap-2.5">
                <div class="flex items-center justify-center size-7 rounded-lg bg-surface-100 dark:bg-surface-800">
                  <Calendar class="size-3.5 text-surface-500 dark:text-surface-400" />
                </div>
                <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ tw('dashboard.home.upcomingInterviews') }}</h2>
              </div>
              <NuxtLink
                :to="localePath('/dashboard/interviews')"
                class="text-xs font-medium text-brand-600 dark:text-brand-400 hover:text-brand-700 dark:hover:text-brand-300 no-underline inline-flex items-center gap-1 group/link"
              >
                {{ $t('dashboard.home.all') }}
                <ArrowRight class="size-3 group-hover/link:translate-x-0.5 transition-transform" />
              </NuxtLink>
            </div>

            <div v-if="upcomingInterviews.length === 0" class="px-5 py-10 text-center">
              <div class="mx-auto mb-4 flex items-center justify-center size-12 rounded-2xl bg-surface-100 dark:bg-surface-800">
                <Calendar class="size-5 text-surface-400 dark:text-surface-500" />
              </div>
              <p class="text-sm font-medium text-surface-500 dark:text-surface-400 mb-0.5">{{ tw('dashboard.home.noUpcomingInterviews') }}</p>
              <p class="text-xs text-surface-400 dark:text-surface-500">{{ $t('dashboard.home.next7Days') }}</p>
            </div>

            <div v-else class="divide-y divide-surface-100 dark:divide-surface-800">
              <NuxtLink
                v-for="interview in upcomingInterviews"
                :key="interview.id"
                :to="localePath(`/dashboard/interviews/${interview.id}`)"
                class="block px-5 py-3.5 hover:bg-surface-50 dark:hover:bg-surface-800/40 transition-colors no-underline group"
              >
                <div class="flex items-center justify-between mb-1.5">
                  <span class="text-sm font-medium text-surface-900 dark:text-surface-100 truncate group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors">
                    {{ formatPersonName(interview.candidateFirstName, interview.candidateLastName) }}
                  </span>
                  <span class="inline-flex items-center rounded-full bg-brand-50 dark:bg-brand-950/40 px-2 py-0.5 text-3xs font-semibold text-brand-700 dark:text-brand-400 shrink-0 ml-2">
                    {{ formatRelativeDate(interview.scheduledAt) }}
                  </span>
                </div>
                <div class="flex items-center gap-2 text-xs text-surface-400 dark:text-surface-500">
                  <span class="font-medium">{{ formatTime(interview.scheduledAt) }}</span>
                  <span class="text-surface-200 dark:text-surface-700">·</span>
                  <span>{{ interviewTypeLabels[interview.type] ?? interview.type }}</span>
                  <span class="text-surface-200 dark:text-surface-700">·</span>
                  <span class="truncate">{{ interview.jobTitle }}</span>
                  <a
                    v-if="interview.googleCalendarEventLink"
                    :href="interview.googleCalendarEventLink"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/30 px-2 py-0.5 text-3xs font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-950/50 transition-colors shrink-0 ml-auto"
                    @click.stop
                  >
                    <Calendar class="size-2.5" />
                    {{ calendarProviderName(interview.calendarProvider) }}
                    <ExternalLink class="size-2" />
                  </a>
                </div>
              </NuxtLink>
            </div>
          </div>
          <!-- ─── Grants: reviews waiting for the signed-in reviewer ─── -->
          <div v-if="isGrantsWorkspace" class="card overflow-hidden">
            <div class="flex items-center gap-2.5 px-5 py-4 border-b border-surface-100 dark:border-surface-800">
              <div class="flex items-center justify-center size-7 rounded-lg bg-surface-100 dark:bg-surface-800">
                <ClipboardCheck class="size-3.5 text-surface-500 dark:text-surface-400" />
              </div>
              <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.reviews.mineTitle') }}</h2>
            </div>
            <p v-if="!myReviews.length" class="px-5 py-8 text-center text-sm text-surface-500 dark:text-surface-400">{{ $t('dashboard.reviews.mineEmpty') }}</p>
            <ul v-else class="divide-y divide-surface-100 dark:divide-surface-800">
              <li v-for="item in myReviews" :key="item.applicationId">
                <NuxtLink
                  :to="localePath(`/dashboard/applications/${item.applicationId}?tab=interviews`)"
                  class="flex items-center justify-between gap-3 px-5 py-3 no-underline hover:bg-surface-50 dark:hover:bg-surface-800/50"
                >
                  <span class="min-w-0">
                    <span class="flex items-center gap-1.5 truncate text-sm font-medium text-surface-800 dark:text-surface-100">
                      {{ item.name }}
                      <AnonymousBadge v-if="item.anonymized" variant="compact" />
                    </span>
                    <span class="block truncate text-xs text-surface-500 dark:text-surface-400">{{ item.jobTitle }} · {{ $t('dashboard.reviews.mineAssigned', { date: new Date(item.assignedAt).toLocaleDateString() }) }}</span>
                  </span>
                  <span class="btn btn-secondary btn-sm shrink-0">{{ $t('dashboard.reviews.mineOpen') }}</span>
                </NuxtLink>
              </li>
            </ul>
          </div>

          <!-- ─── Unanswered replies ───
               Threads where the candidate spoke last. Unlike the counts above
               this is a work queue: every row clears itself as soon as anything
               goes back out on the thread. -->
          <div class="rounded-2xl border border-surface-200/80 dark:border-surface-800 bg-white dark:bg-surface-900 overflow-hidden shadow-xs dark:shadow-none">
            <div class="flex items-center justify-between px-5 py-4 border-b border-surface-100 dark:border-surface-800">
              <div class="flex items-center gap-2.5">
                <div
                  class="flex items-center justify-center size-7 rounded-lg"
                  :class="counts.unansweredReplies > 0 ? 'bg-rose-50 dark:bg-rose-950/40' : 'bg-surface-100 dark:bg-surface-800'"
                >
                  <MessageSquare
                    class="size-3.5"
                    :class="counts.unansweredReplies > 0 ? 'text-rose-500 dark:text-rose-400' : 'text-surface-500 dark:text-surface-400'"
                  />
                </div>
                <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.home.unansweredReplies') }}</h2>
              </div>
              <span
                v-if="counts.unansweredReplies > 0"
                class="inline-flex items-center rounded-full bg-rose-50 dark:bg-rose-950/40 px-2 py-0.5 text-3xs font-semibold text-rose-700 dark:text-rose-400 tabular-nums"
              >
                {{ counts.unansweredReplies }}
              </span>
            </div>

            <div v-if="unansweredReplies.length === 0" class="px-5 py-10 text-center">
              <div class="mx-auto mb-4 flex items-center justify-center size-12 rounded-2xl bg-surface-100 dark:bg-surface-800">
                <MessageSquare class="size-5 text-surface-400 dark:text-surface-500" />
              </div>
              <p class="text-sm font-medium text-surface-500 dark:text-surface-400 mb-0.5">{{ $t('dashboard.home.nothingWaiting') }}</p>
              <p class="text-xs text-surface-400 dark:text-surface-500">{{ tw('dashboard.home.nothingWaitingBody') }}</p>
            </div>

            <template v-else>
              <div class="divide-y divide-surface-100 dark:divide-surface-800">
                <NuxtLink
                  v-for="reply in unansweredReplies"
                  :key="reply.conversationId"
                  :to="replyLink(reply)"
                  class="block px-5 py-3.5 hover:bg-surface-50 dark:hover:bg-surface-800/40 transition-colors no-underline group"
                >
                  <div class="flex items-center justify-between mb-1.5 gap-2">
                    <span class="text-sm font-medium text-surface-900 dark:text-surface-100 truncate group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors">
                      {{ formatPersonName(reply.candidateFirstName, reply.candidateLastName) }}
                    </span>
                    <span class="text-2xs text-surface-400 dark:text-surface-500 shrink-0 tabular-nums font-medium">
                      {{ formatDate(reply.receivedAt) }}
                    </span>
                  </div>
                  <div class="flex items-start gap-1.5 text-xs text-surface-500 dark:text-surface-400 mb-1">
                    <CornerUpLeft class="size-3 shrink-0 mt-0.5 text-surface-300 dark:text-surface-600" />
                    <span class="line-clamp-2">{{ reply.bodyText }}</span>
                  </div>
                  <div class="flex items-center gap-2 text-2xs text-surface-400 dark:text-surface-500 pl-4.5">
                    <span class="truncate">{{ reply.jobTitle }}</span>
                    <span class="text-surface-200 dark:text-surface-700">·</span>
                    <span class="shrink-0">{{ replyKindLabels[reply.kind] ?? $t('dashboard.home.replyKinds.message') }}</span>
                  </div>
                </NuxtLink>
              </div>

              <div
                v-if="counts.unansweredReplies > unansweredReplies.length"
                class="px-5 py-2.5 border-t border-surface-100 dark:border-surface-800 text-2xs text-surface-400 dark:text-surface-500 text-center"
              >
                {{ $t('dashboard.home.moreWaiting', { count: counts.unansweredReplies - unansweredReplies.length }) }}
              </div>
            </template>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>
