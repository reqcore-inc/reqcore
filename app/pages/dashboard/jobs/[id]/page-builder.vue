<script setup lang="ts">
import {
  Loader2, Check, Copy, ExternalLink, Monitor, Tablet, Smartphone, Undo2,
  LayoutList, PencilLine, ArrowLeft, AlertTriangle, Save, Eye,
} from 'lucide-vue-next'
import { normalizeJobPageSections, resolveJobPageSections } from '~~/shared/job-page-content'
import { JOB_HERO_TITLE_WIDTH, clampHeroTitleWidth } from '~~/shared/job-page-design'
import type { CareerSection } from '~~/shared/career-site'

/**
 * Premium job page builder.
 *
 * The career-page builder's twin, for one role: an outline on the left, the
 * real page in the middle and the field editor on the right. It edits the
 * ordered section list below the hero (shared/job-page-content.ts) — the
 * description, the application form, and any company story, photos, text,
 * video or numbers the recruiter puts between them.
 *
 * Two things differ from the career-page builder, both on purpose:
 *
 *  - There is no draft/publish pair. A job page is already gated by the role's
 *    own status, so saving here is the same commitment as editing the
 *    description — explicit, through the sticky save bar, and immediately live
 *    on an open role.
 *  - The theme, logo and media library belong to the career page. This builder
 *    reads them and links to where they are changed rather than forking them,
 *    so every job stays part of one site.
 */
definePageMeta({
  layout: 'dashboard',
  middleware: ['auth', 'require-org'],
  fullbleed: true,
  focused: true,
})

const route = useRoute()
const localePath = useLocalePath()
const jobId = route.params.id as string
const toast = useToast()
const { track } = useTrack()

const { allowed: canManage } = usePermission({ job: ['update'] })
const { activeOrg } = useCurrentOrg()
const { hasFeature, poweredByBadge } = usePlanFeature()
const canUse = computed(() => hasFeature('careerPage'))

const { job, status: fetchStatus, error, refresh: refreshJob } = useJob(jobId)
const { questions: jobQuestions } = useJobQuestions(jobId)
const {
  publishedContent, publicSlug, careerPagePath,
  logoUrl, logoStyle, logoScale, logoBackdrop, logoBackdropStyle,
  bannerUrl, bannerPosition,
  library, libraryMap, uploadLibraryImage, deleteLibraryImage, setLibraryImageAlt,
} = useCareerPage()

const orgName = computed(() => activeOrg.value?.name ?? '')

const { t } = useI18n()
// The preview words the page the way applicants will see it: a grants
// workspace's programme reads "Apply for this grant".
const { mode: workspaceMode } = useAwardTerms()

useSeoMeta({
  title: computed(() => (job.value
    ? `${t('dashboard.jobs.pageBuilder.title')} — ${job.value.title}`
    : t('dashboard.jobs.pageBuilder.title'))),
})

// Declared before the working copy: the immediate watch below reads them while
// it seeds the draft.
const isSaving = ref(false)
const saveError = ref<string | null>(null)

// ─────────────────────────────────────────────
// Working copy
// ─────────────────────────────────────────────
function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T
}

/** What the server currently has, normalized the way a save would normalize it. */
const serverSections = computed<CareerSection[] | null>(() =>
  job.value ? resolveJobPageSections(job.value.pageSections as CareerSection[] | null, orgName.value) : null)

const sections = ref<CareerSection[] | null>(null)
/** The hero title's width in rem, edited with the slider under the inspector. */
const serverHeroTitleWidth = computed(() => clampHeroTitleWidth(job.value?.heroTitleWidth))
const heroTitleWidth = ref<number>(JOB_HERO_TITLE_WIDTH.default)
/** rem means nothing to a recruiter: show the share of the widest setting, or "Default". */
const heroTitleWidthLabel = computed(() => heroTitleWidth.value === JOB_HERO_TITLE_WIDTH.default
  ? t('dashboard.jobs.pageBuilder.heroTitleDefault')
  : `${Math.round((heroTitleWidth.value / JOB_HERO_TITLE_WIDTH.max) * 100)} %`)
const selectedId = ref<string | null>(null)

/**
 * Only a real server change replaces the working copy — a refresh triggered by
 * something else on the page must not discard unsaved edits.
 */
let lastServerFingerprint: string | null = null
function fingerprint(list: CareerSection[]) {
  return JSON.stringify(list)
}

function resetDraft() {
  if (!serverSections.value) return
  sections.value = clone(serverSections.value)
  heroTitleWidth.value = serverHeroTitleWidth.value
  selectedId.value = sections.value[0]?.id ?? null
  saveError.value = null
}

function syncFromServer() {
  const list = serverSections.value
  if (!list || isSaving.value) return
  const next = `${fingerprint(list)}|${serverHeroTitleWidth.value}`
  if (next === lastServerFingerprint) return
  lastServerFingerprint = next
  resetDraft()
}

// Client-only, like the career page builder: the server always renders the
// loading branch, so building the working copy during hydration would leave the
// loading markup's classes on the builder.
onMounted(syncFromServer)
watch([serverSections, serverHeroTitleWidth], () => { if (import.meta.client) syncFromServer() })

const selectedSection = computed<CareerSection | null>(() =>
  sections.value?.find((s) => s.id === selectedId.value) ?? null)

const isDirty = computed(() =>
  !!sections.value && !!serverSections.value
  && (fingerprint(sections.value) !== fingerprint(serverSections.value)
    || heroTitleWidth.value !== serverHeroTitleWidth.value))

// The working copy is deeply reactive and the dirty check reads all of it, so
// edits register on their own. This only clears a stale failure, so the save
// bar reports the next attempt rather than the last one.
function touched() {
  saveError.value = null
}

// ─────────────────────────────────────────────
// Save
// ─────────────────────────────────────────────
async function saveChanges() {
  if (!sections.value || !canManage.value || isSaving.value || !isDirty.value) return
  isSaving.value = true
  saveError.value = null
  try {
    await $fetch(`/api/jobs/${jobId}/page`, {
      method: 'PUT',
      body: {
        sections: normalizeJobPageSections(clone(sections.value), orgName.value),
        heroTitleWidth: heroTitleWidth.value,
      },
    })
    track('job_page_saved', { job_id: jobId, sections: sections.value.length })
    isSaving.value = false
    await refreshJob()
  }
  catch (err: unknown) {
    const fetchErr = err as { data?: { statusMessage?: string }; statusMessage?: string; message?: string }
    saveError.value = fetchErr.data?.statusMessage ?? fetchErr.statusMessage ?? fetchErr.message ?? t('dashboard.jobs.pageBuilder.errSaveBody')
    toast.add({ type: 'error', title: t('dashboard.jobs.pageBuilder.errSave'), message: saveError.value })
  }
  finally {
    isSaving.value = false
  }
}

function discardChanges() {
  resetDraft()
}

onBeforeRouteLeave(() => {
  if (!isDirty.value) return true
  return window.confirm(t('dashboard.jobs.pageBuilder.confirmLeave'))
})

function warnBeforeUnload(event: BeforeUnloadEvent) {
  if (!isDirty.value) return
  event.preventDefault()
  event.returnValue = ''
}
onMounted(() => window.addEventListener('beforeunload', warnBeforeUnload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', warnBeforeUnload))

// ─────────────────────────────────────────────
// Preview
// ─────────────────────────────────────────────
type Device = 'desktop' | 'tablet' | 'mobile'
const device = ref<Device>('desktop')
const deviceWidth: Record<Device, string> = { desktop: '100%', tablet: '820px', mobile: '400px' }

// `preview` and `sections` are phone-only tabs: below lg the canvas and the
// outline have no column of their own, so they take their turn in the rail.
type Tab = 'preview' | 'sections' | 'edit'
const tab = ref<Tab>('edit')
/** The rail always edits something, even while the phone shows the canvas. */
const railTab = computed<Exclude<Tab, 'preview'>>(() => (tab.value === 'preview' ? 'edit' : tab.value))

// A phone opens on the canvas — you look at the page before you edit it. Set
// after hydration so the server and the client render the same first frame.
onMounted(() => {
  if (window.matchMedia('(max-width: 1023px)').matches) tab.value = 'preview'
})
function selectSection(id: string) {
  selectedId.value = id
  tab.value = 'edit'
  if (import.meta.client) {
    document.querySelector<HTMLElement>(`[data-section-id="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }
}

/** The career page's "about" block — what the `company` section renders. */
const siteAbout = computed(() => {
  const about = publishedContent.value.sections.find((s) => s.type === 'about' && s.visible)
  if (!about || about.type !== 'about' || !about.data.body.trim()) return null
  const image = about.data.imageAssetId ? libraryMap.value[about.data.imageAssetId] : undefined
  return {
    title: about.data.title,
    body: about.data.body,
    image: image ? { url: image.url, alt: image.alt } : null,
  }
})

const heroImage = computed(() => {
  const id = job.value?.heroAssetId
  const asset = id ? libraryMap.value[id] : undefined
  return asset ? { url: asset.url, position: job.value?.heroPosition ?? 50 } : null
})

/**
 * The public payload, assembled from what the dashboard already has, so the
 * preview mounts the very component candidates see rather than a lookalike.
 */
const previewJob = computed(() => {
  const j = job.value
  if (!j) return null
  return {
    ...j,
    validThrough: j.validThrough ? String(j.validThrough) : null,
    startDate: j.startDate ? String(j.startDate) : null,
    createdAt: String(j.createdAt),
    organizationName: orgName.value,
    careerPageSlug: publicSlug.value,
    aiScreeningEnabled: j.autoScoreOnApply ?? false,
    questions: (jobQuestions.value ?? []).map((q: any) => ({
      id: q.id, type: q.type, label: q.label, description: q.description ?? null,
      required: q.required, options: q.options ?? null,
    })),
    heroImage: heroImage.value,
    heroTitleWidth: heroTitleWidth.value,
    pageSections: sections.value,
    pageAssets: libraryMap.value,
    // The preview shows the footer the applicant will see: the badge is a plan
    // entitlement, and the public endpoint resolves the same answer server-side.
    poweredBy: poweredByBadge.value,
    workspaceMode: workspaceMode.value,
    site: {
      name: orgName.value,
      logo: logoUrl.value ?? activeOrg.value?.logo ?? null,
      logoStyle: logoStyle.value,
      logoScale: logoScale.value,
      logoBackdrop: logoBackdrop.value,
      logoBackdropStyle: logoBackdropStyle.value,
      banner: bannerUrl.value ? { url: bannerUrl.value, position: bannerPosition.value } : null,
      theme: publishedContent.value.theme,
      about: siteAbout.value,
    },
  }
})

// ─────────────────────────────────────────────
// Public link
// ─────────────────────────────────────────────
const requestUrl = useRequestURL()
const publicPath = computed(() => localePath(`/jobs/${job.value?.slug ?? ''}`))
const publicUrl = computed(() => `${requestUrl.protocol}//${requestUrl.host}${publicPath.value}`)
const copied = ref(false)
async function copyUrl() {
  try {
    await navigator.clipboard.writeText(publicUrl.value)
    copied.value = true
    setTimeout(() => { copied.value = false }, 2000)
  }
  catch {
    toast.info(publicUrl.value)
  }
}

const applicationFormPath = computed(() => localePath(`/dashboard/jobs/${jobId}/application-form`))
/** The premium layout is the only one this page can build. */
const isPremium = computed(() => job.value?.pageDesign === 'premium')
</script>

<template>
  <!-- Plan gate — the premium layout is rendered in the career page's theme. -->
  <div v-if="!canUse" class="mx-auto max-w-2xl px-4 py-6">
    <NuxtLink
      :to="applicationFormPath"
      class="mb-4 inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-surface-500 no-underline transition-colors hover:bg-surface-100 hover:text-surface-800 dark:text-surface-400 dark:hover:bg-surface-800 dark:hover:text-surface-100"
    >
      <ArrowLeft class="size-3.5" />
      {{ $t('dashboard.jobs.pageBuilder.applicationForm') }}
    </NuxtLink>
    <div class="mb-6">
      <h1 class="text-lg font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobs.pageBuilder.title') }}</h1>
      <p class="mt-1 text-sm text-surface-500 dark:text-surface-400">
        {{ $t('dashboard.jobs.pageBuilder.subtitle') }}
      </p>
    </div>
    <FeatureLockCard feature="careerPage" />
  </div>

  <!-- Loading -->
  <div v-else-if="(fetchStatus === 'pending' && !job) || (!sections && !error)" class="flex items-center justify-center gap-3 py-12">
    <Loader2 class="size-5 animate-spin text-surface-400" />
    <span class="text-sm text-surface-400">{{ $t('dashboard.jobs.pageBuilder.loading') }}</span>
  </div>

  <!-- Error -->
  <div v-else-if="error" class="mx-auto max-w-2xl px-4 py-6">
    <div class="rounded-lg border border-danger-200 bg-danger-50 p-4 text-sm text-danger-700 dark:border-danger-800 dark:bg-danger-950 dark:text-danger-400">
      {{ error.statusCode === 404 ? $t('dashboard.actions.jobNotFound') : $t('dashboard.actions.jobLoadFailed') }}
      <NuxtLink :to="$localePath('/dashboard')" class="ml-1 underline">{{ $t('dashboard.jobs.pageBuilder.back') }}</NuxtLink>
    </div>
  </div>

  <!-- Builder -->
  <div v-else-if="job && sections && previewJob" class="flex h-full min-h-0 flex-col overflow-hidden bg-surface-50 dark:bg-surface-950">
    <!-- ── Toolbar ─────────────────────────────────────────── -->
    <div class="shrink-0 border-b border-surface-200 bg-white px-4 py-2.5 dark:border-surface-800 dark:bg-surface-900 sm:px-5">
      <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
        <NuxtLink
          :to="applicationFormPath"
          class="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-surface-500 no-underline transition-colors hover:bg-surface-100 hover:text-surface-800 dark:text-surface-400 dark:hover:bg-surface-800 dark:hover:text-surface-100"
          :title="$t('dashboard.jobs.pageBuilder.backToForm')"
        >
          <ArrowLeft class="size-3.5" />
          <span class="hidden sm:inline">{{ $t('dashboard.jobs.pageBuilder.applicationForm') }}</span>
        </NuxtLink>
        <div class="min-w-0 flex-1">
          <h1 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobs.pageBuilder.title') }}</h1>
          <p class="truncate text-xs text-surface-500 dark:text-surface-400">{{ job.title }}</p>
        </div>

        <!-- Device toggle -->
        <div class="hidden items-center rounded-lg border border-surface-200 p-0.5 dark:border-surface-700 md:flex">
          <button
            v-for="d in (['desktop', 'tablet', 'mobile'] as const)"
            :key="d"
            type="button"
            class="rounded-md p-1.5 transition-colors"
            :class="device === d ? 'bg-surface-900 text-white dark:bg-white dark:text-surface-900' : 'text-surface-400 hover:text-surface-700 dark:hover:text-surface-200'"
            :title="d"
            @click="device = d"
          >
            <Monitor v-if="d === 'desktop'" class="size-4" />
            <Tablet v-else-if="d === 'tablet'" class="size-4" />
            <Smartphone v-else class="size-4" />
          </button>
        </div>

        <!-- Save state -->
        <span class="inline-flex min-w-[7rem] items-center gap-1.5 text-xs">
          <template v-if="isSaving"><Loader2 class="size-3.5 animate-spin text-surface-400" /><span class="text-surface-400">{{ $t('dashboard.jobs.pageBuilder.saving') }}</span></template>
          <template v-else-if="isDirty"><span class="size-1.5 rounded-full bg-amber-500" /><span class="text-amber-600 dark:text-amber-400">{{ $t('dashboard.jobs.pageBuilder.unsavedChanges') }}</span></template>
          <template v-else-if="job.status === 'open'"><Check class="size-3.5 text-success-500" /><span class="text-surface-500">{{ $t('dashboard.jobs.pageBuilder.live') }}</span></template>
          <template v-else><Check class="size-3.5 text-surface-400" /><span class="text-surface-500">{{ $t('dashboard.jobs.pageBuilder.saved') }}</span></template>
        </span>

        <div class="flex items-center gap-2">
          <button
            v-if="job.status === 'open' && job.visibility !== 'internal'"
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 bg-white px-2.5 py-1.5 text-xs font-medium text-surface-600 transition-colors hover:bg-surface-50 dark:border-surface-700 dark:bg-surface-800 dark:text-surface-300 dark:hover:bg-surface-700"
            :title="$t('dashboard.jobs.pageBuilder.copyPublicLink')"
            @click="copyUrl"
          >
            <Check v-if="copied" class="size-3.5 text-success-500" />
            <Copy v-else class="size-3.5" />
            <span class="hidden sm:inline">{{ copied ? $t('dashboard.actions.copied') : $t('dashboard.actions.copyLink') }}</span>
          </button>
          <NuxtLink
            v-if="job.status === 'open'"
            :to="publicPath"
            target="_blank"
            class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 bg-white px-2.5 py-1.5 text-xs font-medium text-surface-600 no-underline transition-colors hover:bg-surface-50 dark:border-surface-700 dark:bg-surface-800 dark:text-surface-300 dark:hover:bg-surface-700"
            :title="$t('dashboard.jobs.pageBuilder.openLivePage')"
          >
            <ExternalLink class="size-3.5" />
            <span class="hidden sm:inline">{{ $t('dashboard.jobs.pageBuilder.openLive') }}</span>
          </NuxtLink>

          <div class="hidden h-5 w-px bg-surface-200 dark:bg-surface-700 sm:block" />

          <button
            type="button"
            :disabled="!canManage || !isDirty || isSaving"
            class="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-surface-600 transition-colors hover:bg-surface-100 disabled:opacity-40 dark:text-surface-400 dark:hover:bg-surface-800"
            :title="$t('dashboard.jobs.pageBuilder.discardUnsaved')"
            @click="discardChanges"
          >
            <Undo2 class="size-3.5" />
            <span class="hidden sm:inline">{{ $t('dashboard.jobs.pageBuilder.discard') }}</span>
          </button>
          <button
            type="button"
            :disabled="!canManage || !isDirty || isSaving"
            class="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-brand-700 disabled:opacity-50"
            @click="saveChanges"
          >
            <Loader2 v-if="isSaving" class="size-3.5 animate-spin" />
            <Save v-else class="size-3.5" />
            {{ isSaving ? $t('dashboard.actions.saving') : $t('dashboard.actions.save') }}
          </button>
        </div>
      </div>

      <p v-if="!canManage" class="mt-2 flex items-center gap-1.5 text-2xs text-surface-500">
        <AlertTriangle class="size-3.5 text-amber-500" /> {{ $t('dashboard.jobs.pageBuilder.readOnly') }}
      </p>
      <p v-else-if="!isPremium" class="mt-2 flex flex-wrap items-center gap-1.5 text-2xs text-surface-500">
        <AlertTriangle class="size-3.5 text-amber-500" />
        {{ $t('dashboard.jobs.pageBuilder.classicNotice') }}
        <NuxtLink :to="applicationFormPath" class="font-medium text-brand-600 underline dark:text-brand-400">{{ $t('dashboard.jobs.pageBuilder.switchToPremium') }}</NuxtLink>
      </p>
      <p v-else-if="saveError" class="mt-2 text-2xs text-danger-600 dark:text-danger-400">{{ saveError }}</p>
    </div>

    <!-- ── Body: outline · preview · inspector ─────────────── -->
    <div class="flex min-h-0 flex-1 flex-col lg:flex-row">
      <!-- Outline (desktop) -->
      <aside class="hidden w-60 shrink-0 border-r border-surface-200 bg-white dark:border-surface-800 dark:bg-surface-900 lg:flex lg:min-h-0 lg:flex-col">
        <CareerBuilderSectionList
          :sections="sections"
          :selected-id="selectedId"
          :org-name="orgName"
          :disabled="!canManage"
          scope="job"
          pinned-first-type="description"
          pinned-last-type="form"
          insert-before-type="form"
          :show-templates="false"
          @select="selectSection"
          @changed="touched"
        />
      </aside>

      <!-- Preview canvas -->
      <div
        class="min-w-0 flex-col bg-surface-200/60 dark:bg-surface-950 lg:flex lg:min-h-0 lg:flex-1"
        :class="tab === 'preview' ? 'flex min-h-0 flex-1' : 'hidden'"
      >
        <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-5">
          <div
            class="mx-auto overflow-hidden rounded-xl border border-surface-300/70 bg-white shadow-xl transition-[max-width] duration-300 dark:border-surface-800"
            :style="{ maxWidth: deviceWidth[device] }"
          >
            <!-- Browser chrome -->
            <div class="flex items-center gap-2 border-b border-surface-200 bg-surface-50 px-3 py-2 dark:border-surface-800 dark:bg-surface-900">
              <div class="flex items-center gap-1.5">
                <span class="size-2.5 rounded-full bg-rose-300 dark:bg-rose-500/50" />
                <span class="size-2.5 rounded-full bg-amber-300 dark:bg-amber-500/50" />
                <span class="size-2.5 rounded-full bg-emerald-300 dark:bg-emerald-500/50" />
              </div>
              <div class="ml-1 min-w-0 flex-1 truncate rounded-md bg-white px-2.5 py-0.5 text-2xs text-surface-500 dark:bg-surface-800 dark:text-surface-400">
                {{ publicUrl }}
              </div>
            </div>
            <PublicJobPremiumPage
              preview
              :job="previewJob"
              :selected-id="selectedId"
              @select="selectSection"
            />
          </div>
        </div>
      </div>

      <!-- Inspector rail -->
      <aside
        class="flex w-full min-h-0 shrink-0 flex-col border-t border-surface-200 bg-white dark:border-surface-800 dark:bg-surface-900 lg:w-80 lg:flex-none lg:border-l lg:border-t-0"
        :class="tab !== 'preview' && 'flex-1'"
      >
        <div class="flex shrink-0 border-b border-surface-200 dark:border-surface-800">
          <button
            type="button"
            class="flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 border-b-2 px-1 py-1.5 text-3xs font-medium transition-colors sm:flex-row sm:gap-1.5 sm:px-2 sm:py-2.5 sm:text-xs lg:hidden"
            :class="tab === 'preview' ? 'border-brand-600 text-brand-700 dark:text-brand-300' : 'border-transparent text-surface-500 hover:text-surface-800 dark:hover:text-surface-200'"
            @click="tab = 'preview'"
          >
            <Eye class="size-3.5 shrink-0" />
            <span class="max-w-full truncate">{{ $t('dashboard.jobs.pageBuilder.preview') }}</span>
          </button>
          <button
            type="button"
            class="flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 border-b-2 px-1 py-1.5 text-3xs font-medium transition-colors sm:flex-row sm:gap-1.5 sm:px-2 sm:py-2.5 sm:text-xs lg:hidden"
            :class="tab === 'sections' ? 'border-brand-600 text-brand-700 dark:text-brand-300' : 'border-transparent text-surface-500 hover:text-surface-800 dark:hover:text-surface-200'"
            @click="tab = 'sections'"
          >
            <LayoutList class="size-3.5 shrink-0" />
            <span class="max-w-full truncate">{{ $t('dashboard.jobs.pageBuilder.sections') }}</span>
          </button>
          <button
            type="button"
            class="flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 border-b-2 px-1 py-1.5 text-3xs font-medium transition-colors sm:flex-row sm:gap-1.5 sm:px-2 sm:py-2.5 sm:text-xs"
            :class="tab === 'edit' ? 'border-brand-600 text-brand-700 dark:text-brand-300' : 'border-transparent text-surface-500 hover:text-surface-800 dark:hover:text-surface-200'"
            @click="tab = 'edit'"
          >
            <PencilLine class="size-3.5 shrink-0" />
            <span class="max-w-full truncate">{{ $t('dashboard.jobs.pageBuilder.content') }}</span>
          </button>
        </div>
        <!-- Hidden, not unmounted, while a phone shows the canvas. -->
        <div
          class="min-h-0 flex-1 overflow-y-auto overscroll-contain"
          :class="tab === 'preview' && 'hidden lg:block'"
        >
          <CareerBuilderSectionList
            v-if="railTab === 'sections'"
            class="lg:hidden"
            :sections="sections"
            :selected-id="selectedId"
            :org-name="orgName"
            :disabled="!canManage"
            scope="job"
            pinned-first-type="description"
            pinned-last-type="form"
            insert-before-type="form"
            :show-templates="false"
            @select="selectSection"
            @changed="touched"
          />
          <template v-else>
            <CareerBuilderInspector
              :section="selectedSection"
              :library="library"
              :library-map="libraryMap"
              :disabled="!canManage"
              :upload-library-image="uploadLibraryImage"
              :delete-library-image="deleteLibraryImage"
              :set-library-image-alt="setLibraryImageAlt"
              @changed="touched"
            />
            <!-- The hero isn't a section, so its one layout control sits here,
                 under whichever section is being edited. -->
            <div class="border-t border-surface-200 px-4 py-4 dark:border-surface-800">
              <div class="flex items-center justify-between gap-2">
                <label for="pb-hero-title-width" class="field-label mb-0">{{ $t('dashboard.jobs.pageBuilder.heroTitleWidth') }}</label>
                <span class="text-2xs tabular-nums text-surface-500 dark:text-surface-400">{{ heroTitleWidthLabel }}</span>
              </div>
              <input
                id="pb-hero-title-width"
                v-model.number="heroTitleWidth"
                type="range"
                :min="JOB_HERO_TITLE_WIDTH.min"
                :max="JOB_HERO_TITLE_WIDTH.max"
                :step="JOB_HERO_TITLE_WIDTH.step"
                :disabled="!canManage"
                class="mt-2 w-full accent-brand-600"
                @input="touched"
              >
              <div class="mt-1 flex justify-between text-3xs text-surface-400">
                <span>{{ $t('dashboard.jobs.pageBuilder.heroTitleNarrow') }}</span>
                <button
                  v-if="heroTitleWidth !== JOB_HERO_TITLE_WIDTH.default"
                  type="button"
                  class="font-medium text-brand-600 hover:underline dark:text-brand-400"
                  :disabled="!canManage"
                  @click="heroTitleWidth = JOB_HERO_TITLE_WIDTH.default; touched()"
                >
                  {{ $t('dashboard.jobs.pageBuilder.heroTitleReset') }}
                </button>
                <span>{{ $t('dashboard.jobs.pageBuilder.heroTitleWide') }}</span>
              </div>
            </div>
            <!-- Everything the theme, logo and hero photo come from lives
                 elsewhere; point at it rather than duplicating the controls. -->
            <div class="space-y-1.5 border-t border-surface-200 px-4 py-4 text-2xs text-surface-500 dark:border-surface-800 dark:text-surface-400">
              <p>{{ $t('dashboard.jobs.pageBuilder.themeNote') }}</p>
              <NuxtLink v-if="careerPagePath" :to="$localePath('/dashboard/settings/career-page')" class="block font-medium text-brand-600 underline dark:text-brand-400">
                {{ $t('dashboard.jobs.pageBuilder.openCareerBuilder') }}
              </NuxtLink>
              <NuxtLink :to="applicationFormPath" class="block font-medium text-brand-600 underline dark:text-brand-400">
                {{ $t('dashboard.jobs.pageBuilder.heroNote') }}
              </NuxtLink>
            </div>
          </template>
        </div>
      </aside>
    </div>
  </div>
</template>
