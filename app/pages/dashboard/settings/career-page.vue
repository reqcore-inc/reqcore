<script setup lang="ts">
import {
  Loader2, Check, Copy, ExternalLink, Monitor, Tablet, Smartphone, Rocket, Undo2, CloudOff,
  LayoutList, PencilLine, Palette, Settings2, AlertTriangle, ArrowLeft, Eye, EyeOff,
} from 'lucide-vue-next'
import {
  buildTemplate, normalizeSections, careerContentSignature,
  type CareerSiteContent, type CareerTemplateId, type CareerSection, type CareerLogoStyle,
  type CareerLogoBackdropStyle,
} from '~~/shared/career-site'
import type { CareerPageImportResult } from '~/composables/useCareerPage'
import type { ContentLanguage } from '~~/shared/content-language'

definePageMeta({
  fullbleed: true,
  focused: true,
})

const { t } = useI18n()

useSeoMeta({
  title: () => t('dashboard.settings.careerPage.builderTitle'),
  description: 'Build your organization\'s public career page',
})

const { track } = useTrack()
const toast = useToast()
const { allowed: canManage, isLoading: permissionLoading } = usePermission({ organization: ['update'] })
const { activeOrg } = useCurrentOrg()
const { hasFeature, poweredByBadge } = usePlanFeature()
const canUse = computed(() => hasFeature('careerPage'))

const {
  config,
  enabled,
  status: fetchStatus,
  careerPagePath,
  publishedContent,
  hasPublishedContent,
  draft,
  logoUrl,
  logoStyle,
  logoScale,
  logoBackdrop,
  logoBackdropStyle,
  bannerUrl,
  bannerPosition,
  library,
  libraryMap,
  contentLanguage,
  updateCareerPage,
  uploadAsset,
  removeAsset,
  uploadLibraryImage,
  deleteLibraryImage,
  setLibraryImageAlt,
  saveDraft,
  publish,
  discardDraft,
  refresh,
} = useCareerPage()

const orgName = computed(() => activeOrg.value?.name ?? '')

// ─────────────────────────────────────────────
// Working copy — the draft if there is one, otherwise the live page.
// ─────────────────────────────────────────────
function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T
}

const content = ref<CareerSiteContent | null>(null)
const selectedId = ref<string | null>(null)
const hydrated = ref(false)
const showTemplates = ref(false)

function hydrateWorkingCopy() {
  if (!config.value || hydrated.value) return
  hydrated.value = true
  const source = draft.value ?? publishedContent.value
  content.value = { theme: clone(source.theme), sections: normalizeSections(clone(source.sections)) }
  selectedId.value = content.value.sections[0]?.id ?? null
  // First run: nothing published from the builder, no draft yet → offer a
  // template. Dismissing keeps the hero + roles page derived from the old settings.
  if (!hasPublishedContent.value && !draft.value) showTemplates.value = true
}

// The builder is client-only: the server always renders the loading state, and
// the working copy is created after mount. Building it during hydration made
// the server and client trees disagree, which left the loading markup's
// classes on the builder root.
onMounted(hydrateWorkingCopy)
watch(config, () => { if (import.meta.client) hydrateWorkingCopy() })

const selectedSection = computed<CareerSection | null>(() =>
  content.value?.sections.find((s) => s.id === selectedId.value) ?? null)

// Normalized on both sides so backfilled fields (see normalizeSections) don't
// read as unpublished changes the moment the builder opens. Compared through
// careerContentSignature rather than JSON.stringify because the published copy
// comes back from a jsonb column with its keys re-ordered.
const publishedJson = computed(() => careerContentSignature({
  theme: publishedContent.value.theme,
  sections: normalizeSections(clone(publishedContent.value.sections)),
}))
const workingJson = computed(() => (content.value ? careerContentSignature(content.value) : ''))
const hasUnpublished = computed(() => !!content.value && workingJson.value !== publishedJson.value)

// ─────────────────────────────────────────────
// Autosave (draft) — debounced, never blocks editing.
// ─────────────────────────────────────────────
type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error'
const saveState = ref<SaveState>('idle')
const saveError = ref('')
let saveTimer: ReturnType<typeof setTimeout> | null = null
let inflight: Promise<void> | null = null

function scheduleSave() {
  if (!canManage.value || !content.value) return
  saveState.value = 'dirty'
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(flushSave, 700)
}

async function flushSave() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null }
  if (!content.value || !canManage.value) return
  if (inflight) await inflight
  saveState.value = 'saving'
  saveError.value = ''
  const snapshot = clone(content.value)
  inflight = (async () => {
    try {
      await saveDraft(snapshot)
      saveState.value = 'saved'
    } catch (err: unknown) {
      const fetchErr = err as { data?: { statusMessage?: string; message?: string }; message?: string }
      saveError.value = fetchErr.data?.statusMessage ?? fetchErr.data?.message ?? fetchErr.message ?? t('dashboard.settings.careerPage.autosaveFailed')
      saveState.value = 'error'
    } finally {
      inflight = null
    }
  })()
  await inflight
}

// Deep-watch the working copy; every edit path goes through it.
watch(content, () => {
  if (!hydrated.value) return
  scheduleSave()
}, { deep: true })

onBeforeUnmount(() => {
  if (saveTimer) { clearTimeout(saveTimer); flushSave() }
})

// ─────────────────────────────────────────────
// Publish / discard / templates
// ─────────────────────────────────────────────
const publishing = ref(false)
async function handlePublish() {
  if (!content.value || !canManage.value || publishing.value) return
  publishing.value = true
  try {
    if (saveTimer) clearTimeout(saveTimer)
    if (inflight) await inflight
    const wasLive = enabled.value
    const result = await publish(clone(content.value))
    saveState.value = 'idle'
    track('career_page_published', {
      sections: content.value.sections.length,
      preset: content.value.theme.preset,
    })
    toast.add({
      type: 'success',
      title: t('dashboard.settings.careerPage.toastPublished'),
      // The first publish is also the go-live, so say so rather than "your
      // changes are live" — the page was not reachable at all until now.
      message: !wasLive && result.enabled
        ? t('dashboard.settings.careerPage.toastPublishedLiveBody')
        : t('dashboard.settings.careerPage.toastPublishedBody'),
    })
  } catch (err: unknown) {
    const fetchErr = err as { data?: { statusMessage?: string; message?: string }; message?: string }
    toast.add({ type: 'error', title: t('dashboard.settings.careerPage.errPublish'), message: fetchErr.data?.statusMessage ?? fetchErr.data?.message ?? fetchErr.message })
  } finally {
    publishing.value = false
  }
}

const discarding = ref(false)
async function handleDiscard() {
  if (!canManage.value || discarding.value) return
  if (import.meta.client && !window.confirm(t('dashboard.settings.careerPage.confirmDiscard'))) return
  discarding.value = true
  try {
    if (saveTimer) clearTimeout(saveTimer)
    if (inflight) await inflight
    await discardDraft()
    content.value = { theme: clone(publishedContent.value.theme), sections: normalizeSections(clone(publishedContent.value.sections)) }
    selectedId.value = content.value.sections[0]?.id ?? null
    await nextTick()
    saveState.value = 'idle'
  } catch (err: unknown) {
    const fetchErr = err as { data?: { statusMessage?: string }; message?: string }
    toast.add({ type: 'error', title: t('dashboard.settings.careerPage.errDiscard'), message: fetchErr.data?.statusMessage ?? fetchErr.message })
  } finally {
    discarding.value = false
  }
}

function applyTemplate(template: CareerTemplateId) {
  if (!content.value) return
  const built = buildTemplate(template, orgName.value, {
    // Keep an accent the org already chose.
    accentColor: content.value.theme.accentColor,
  })
  content.value = built
  selectedId.value = built.sections[0]?.id ?? null
  showTemplates.value = false
  track('career_page_template_applied', { template })
}

/**
 * Take the page the AI drafted from a FINN ad.
 *
 * Same shape as applying a template — the content becomes the working copy and
 * autosave writes it as a draft — so "Discard" undoes an import, and the live
 * page is untouched until Publish. The org's accent is kept for the same
 * reason a template keeps it: it is a brand decision, not page content.
 */
async function applyImported(result: CareerPageImportResult) {
  if (!content.value) return
  content.value = {
    theme: { ...result.content.theme, accentColor: content.value.theme.accentColor ?? result.content.theme.accentColor },
    sections: normalizeSections(clone(result.content.sections)),
  }
  selectedId.value = content.value.sections[0]?.id ?? null
  showTemplates.value = false
  track('career_page_imported_from_finn', { sections: content.value.sections.length })
  // The import may have filled an empty logo slot; the preview reads the logo
  // from the config, not from the content.
  if (result.logoImported) await refresh()
  toast.success(
    t('dashboard.settings.careerPage.toastDrafted'),
    result.logoImported
      ? t('dashboard.settings.careerPage.toastDraftedWithLogo')
      : t('dashboard.settings.careerPage.toastDraftedBody'),
  )
}

function openTemplates() {
  if (!canManage.value) return
  if (content.value && content.value.sections.length > 2 && import.meta.client) {
    if (!window.confirm(t('dashboard.settings.careerPage.confirmTemplate'))) return
  }
  showTemplates.value = true
}
function closeTemplates() {
  showTemplates.value = false
}

// ─────────────────────────────────────────────
// Right rail tabs + preview device
// ─────────────────────────────────────────────
// `preview` and `sections` are phone-only tabs: below lg the canvas and the
// outline have no column of their own, so they take their turn in the rail.
type Tab = 'preview' | 'sections' | 'edit' | 'design' | 'settings'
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
    const el = document.querySelector<HTMLElement>(`[data-section-id="${id}"]`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }
}

type Device = 'desktop' | 'tablet' | 'mobile'
const device = ref<Device>('desktop')
const deviceWidth: Record<Device, string> = { desktop: '100%', tablet: '820px', mobile: '400px' }

// ─────────────────────────────────────────────
// Preview jobs — the org's real open roles, best-effort.
// ─────────────────────────────────────────────
const { data: jobsData } = useFetch('/api/jobs', {
  key: 'career-page-preview-jobs',
  query: { status: 'open', limit: 50 },
})
const previewJobs = computed(() => jobsData.value?.data ?? [])
const previewLogo = computed(() => logoUrl.value ?? activeOrg.value?.logo ?? null)

// Preview team — colleagues with a visible profile, exactly what the public
// page shows. The renderer falls back to stand-ins while there are none.
const { data: teamData } = useFetch('/api/member-profile/team', {
  key: 'career-page-preview-team',
  headers: useRequestHeaders(['cookie']),
})
const previewTeam = computed(() => teamData.value?.members ?? [])

// ─────────────────────────────────────────────
// Public URL
// ─────────────────────────────────────────────
const siteOrigin = computed(() => (import.meta.client ? window.location.origin : 'https://app.reqcore.com'))
// Once the org's own domain is live, that is the address to share.
const connectedDomain = useConnectedCareerDomain()
const careerLocalePath = useLocalePath()
const publicUrl = computed(() => {
  if (connectedDomain.value?.status === 'active') {
    const localeRoot = careerLocalePath('/').replace(/\/$/, '')
    return `${connectedDomain.value.url}${localeRoot}`
  }
  return careerPagePath.value ? `${siteOrigin.value}${careerPagePath.value}` : ''
})
const copiedUrl = ref(false)
async function copyUrl() {
  if (!publicUrl.value) return
  try {
    await navigator.clipboard.writeText(publicUrl.value)
    copiedUrl.value = true
    setTimeout(() => { copiedUrl.value = false }, 2000)
  } catch {
    // non-HTTPS fallback — ignore
  }
}

// ─────────────────────────────────────────────
// Brand slots (logo + hero banner) — persist immediately.
// ─────────────────────────────────────────────
const uploadingAsset = ref<'logo' | 'banner' | null>(null)
async function onUploadBanner(file: File) {
  if (!canManage.value) return
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) { toast.add({ type: 'error', title: t('dashboard.settings.careerPage.errImageType') }); return }
  if (file.size > 15 * 1024 * 1024) { toast.add({ type: 'error', title: t('dashboard.settings.careerPage.errImageTooLarge'), message: t('dashboard.settings.careerPage.errImageMax') }); return }
  uploadingAsset.value = 'banner'
  try {
    await uploadAsset('banner', file)
    track('career_page_asset_uploaded', { kind: 'banner' })
  } catch (err: unknown) {
    const fetchErr = err as { data?: { statusMessage?: string }; message?: string }
    toast.add({ type: 'error', title: t('dashboard.settings.careerPage.errUpload'), message: fetchErr.data?.statusMessage ?? fetchErr.message })
  } finally {
    uploadingAsset.value = null
  }
}
async function onRemoveBanner() {
  uploadingAsset.value = 'banner'
  try { await removeAsset('banner') } finally { uploadingAsset.value = null }
}
async function onUploadLogo(file: File) {
  if (!canManage.value) return
  uploadingAsset.value = 'logo'
  try {
    await uploadAsset('logo', file)
    track('career_page_asset_uploaded', { kind: 'logo' })
  } finally {
    uploadingAsset.value = null
  }
}
async function onRemoveLogo() {
  if (!canManage.value) return
  uploadingAsset.value = 'logo'
  try { await removeAsset('logo') } finally { uploadingAsset.value = null }
}

// Logo style is brand identity shared with the job and apply pages, so it
// saves on its own rather than riding the draft. Optimistic: the preview
// switches at once and rolls back if the save fails.
const localLogoStyle = ref<CareerLogoStyle>(logoStyle.value)
watch(logoStyle, (v) => { localLogoStyle.value = v })
const logoStyleSaving = ref(false)
async function setLogoStyle(style: CareerLogoStyle) {
  if (!canManage.value || style === localLogoStyle.value) return
  const previous = localLogoStyle.value
  localLogoStyle.value = style
  logoStyleSaving.value = true
  try {
    await updateCareerPage({ logoStyle: style })
    track('career_page_logo_style_set', { style })
  } catch (err: unknown) {
    localLogoStyle.value = previous
    const fetchErr = err as { data?: { statusMessage?: string }; message?: string }
    toast.add({ type: 'error', title: t('dashboard.settings.careerPage.errLogoStyle'), message: fetchErr.data?.statusMessage ?? fetchErr.message })
  } finally {
    logoStyleSaving.value = false
  }
}

// The content language saves the same way — on its own, immediately. It is not
// draft content: it governs `<html lang>` on the live pages and the language of
// candidate emails that go out regardless of what has been published.
const contentLanguageSaving = ref(false)
async function setContentLanguage(language: ContentLanguage) {
  if (!canManage.value || language === contentLanguage.value) return
  contentLanguageSaving.value = true
  try {
    await updateCareerPage({ contentLanguage: language })
    track('career_page_content_language_set', { language })
  } catch (err: unknown) {
    const fetchErr = err as { data?: { statusMessage?: string }; message?: string }
    toast.add({ type: 'error', title: t('dashboard.settings.careerPage.errContentLanguage'), message: fetchErr.data?.statusMessage ?? fetchErr.message })
  } finally {
    contentLanguageSaving.value = false
  }
}

// Size and backdrop are the same kind of setting: brand identity, saved on
// their own. The slider is debounced (it fires on every drag step); the
// backdrop toggle saves at once. Both roll back if the save fails.
const localLogoScale = ref<number>(logoScale.value)
watch(logoScale, (v) => { localLogoScale.value = v })
let logoScaleTimer: ReturnType<typeof setTimeout> | null = null
function setLogoScale(scale: number) {
  if (!canManage.value) return
  localLogoScale.value = scale
  if (logoScaleTimer) clearTimeout(logoScaleTimer)
  logoScaleTimer = setTimeout(async () => {
    try {
      await updateCareerPage({ logoScale: scale })
      track('career_page_logo_scale_set', { scale })
    } catch (err: unknown) {
      localLogoScale.value = logoScale.value
      const fetchErr = err as { data?: { statusMessage?: string }; message?: string }
      toast.add({ type: 'error', title: t('dashboard.settings.careerPage.errLogoSize'), message: fetchErr.data?.statusMessage ?? fetchErr.message })
    }
  }, 400)
}

const localLogoBackdrop = ref<boolean>(logoBackdrop.value)
watch(logoBackdrop, (v) => { localLogoBackdrop.value = v })
async function setLogoBackdrop(on: boolean) {
  if (!canManage.value || on === localLogoBackdrop.value) return
  const previous = localLogoBackdrop.value
  localLogoBackdrop.value = on
  try {
    await updateCareerPage({ logoBackdrop: on })
    track('career_page_logo_backdrop_set', { on })
  } catch (err: unknown) {
    localLogoBackdrop.value = previous
    const fetchErr = err as { data?: { statusMessage?: string }; message?: string }
    toast.add({ type: 'error', title: t('dashboard.settings.careerPage.errLogoBackdrop'), message: fetchErr.data?.statusMessage ?? fetchErr.message })
  }
}

// Which plate sits behind the logo. A custom colour arrives per keystroke from
// the hex field, so this one is debounced like the size slider.
const localLogoBackdropStyle = ref<CareerLogoBackdropStyle>(logoBackdropStyle.value)
watch(logoBackdropStyle, (v) => { localLogoBackdropStyle.value = v })
let logoBackdropStyleTimer: ReturnType<typeof setTimeout> | null = null
function setLogoBackdropStyle(style: CareerLogoBackdropStyle) {
  if (!canManage.value || style === localLogoBackdropStyle.value) return
  localLogoBackdropStyle.value = style
  if (logoBackdropStyleTimer) clearTimeout(logoBackdropStyleTimer)
  logoBackdropStyleTimer = setTimeout(async () => {
    try {
      await updateCareerPage({ logoBackdropStyle: style })
      track('career_page_logo_backdrop_style_set', { style })
    } catch (err: unknown) {
      localLogoBackdropStyle.value = logoBackdropStyle.value
      const fetchErr = err as { data?: { statusMessage?: string }; message?: string }
      toast.add({ type: 'error', title: t('dashboard.settings.careerPage.errLogoBackdrop'), message: fetchErr.data?.statusMessage ?? fetchErr.message })
    }
  }, 400)
}

/** Clicking the logo in the preview opens the logo controls. */
function openLogoControls() {
  tab.value = 'design'
  if (import.meta.client) {
    nextTick(() => document.getElementById('career-logo')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
}

// Banner focal point is a column, not draft content — debounce its own save.
const localBannerPosition = ref(50)
watch(bannerPosition, (v) => { localBannerPosition.value = v }, { immediate: true })
let bannerPosTimer: ReturnType<typeof setTimeout> | null = null
function setBannerPosition(v: number) {
  localBannerPosition.value = v
  if (bannerPosTimer) clearTimeout(bannerPosTimer)
  bannerPosTimer = setTimeout(() => { updateCareerPage({ bannerPosition: v }) }, 500)
}

const settingsSaving = ref(false)
async function saveSettings(payload: { enabled?: boolean; slug?: string | null }) {
  settingsSaving.value = true
  try {
    await updateCareerPage(payload)
    track('career_page_updated')
  } finally {
    settingsSaving.value = false
  }
}

const tabs = computed<{ id: Tab; label: string; icon: unknown; mobileOnly?: boolean }[]>(() => [
  { id: 'preview', label: t('dashboard.careerBuilder.tabs.preview'), icon: Eye, mobileOnly: true },
  { id: 'sections', label: t('dashboard.careerBuilder.tabs.sections'), icon: LayoutList, mobileOnly: true },
  { id: 'edit', label: t('dashboard.careerBuilder.tabs.content'), icon: PencilLine },
  { id: 'design', label: t('dashboard.careerBuilder.tabs.design'), icon: Palette },
  { id: 'settings', label: t('dashboard.careerBuilder.tabs.settings'), icon: Settings2 },
])
</script>

<template>
  <!-- Plan gate -->
  <div v-if="!canUse" class="mx-auto max-w-2xl px-4 py-6">
    <NuxtLink
      :to="$localePath('/dashboard/settings')"
      class="mb-4 inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-surface-500 no-underline transition-colors hover:bg-surface-100 hover:text-surface-800 dark:text-surface-400 dark:hover:bg-surface-800 dark:hover:text-surface-100"
    >
      <ArrowLeft class="size-3.5" />
      {{ $t('dashboard.settings.careerPage.settings') }}
    </NuxtLink>
    <div class="mb-6">
      <h1 class="text-lg font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.settings.careerPage.title') }}</h1>
      <p class="mt-1 text-sm text-surface-500 dark:text-surface-400">
        {{ $t('dashboard.settings.careerPage.subtitle') }}
      </p>
    </div>
    <FeatureLockCard feature="careerPage" />
  </div>

  <!-- Loading -->
  <div v-else-if="(fetchStatus === 'pending' && !config) || !content" class="flex items-center justify-center gap-3 py-12">
    <Loader2 class="size-5 animate-spin text-surface-400" />
    <span class="text-sm text-surface-400">{{ $t('dashboard.settings.careerPage.loading') }}</span>
  </div>

  <!-- Builder -->
  <div v-else class="flex h-full min-h-0 flex-col overflow-hidden bg-surface-50 dark:bg-surface-950">
    <!-- ── Toolbar ─────────────────────────────────────────── -->
    <div class="shrink-0 border-b border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 px-4 py-2.5 sm:px-5">
      <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
        <NuxtLink
          :to="$localePath('/dashboard/settings')"
          class="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-surface-500 no-underline transition-colors hover:bg-surface-100 hover:text-surface-800 dark:text-surface-400 dark:hover:bg-surface-800 dark:hover:text-surface-100"
          :title="$t('dashboard.settings.careerPage.backToSettings')"
        >
          <ArrowLeft class="size-3.5" />
          <span class="hidden sm:inline">{{ $t('dashboard.settings.careerPage.settings') }}</span>
        </NuxtLink>
        <div class="min-w-0 flex-1">
          <h1 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.settings.careerPage.builderTitle') }}</h1>
          <p class="truncate text-xs text-surface-500 dark:text-surface-400">{{ publicUrl || $t('dashboard.settings.careerPage.noPublicLink') }}</p>
        </div>

        <!-- Device toggle -->
        <div class="hidden items-center rounded-lg border border-surface-200 dark:border-surface-700 p-0.5 md:flex">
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
          <template v-if="saveState === 'saving'"><Loader2 class="size-3.5 animate-spin text-surface-400" /><span class="text-surface-400">{{ $t('dashboard.settings.careerPage.saving') }}</span></template>
          <template v-else-if="saveState === 'error'"><CloudOff class="size-3.5 text-danger-500" /><span class="text-danger-600 dark:text-danger-400" :title="saveError">{{ $t('dashboard.settings.careerPage.autosaveFailed') }}</span></template>
          <template v-else-if="hasUnpublished"><span class="size-1.5 rounded-full bg-amber-500" /><span class="text-amber-600 dark:text-amber-400">{{ $t('dashboard.settings.careerPage.unpublishedChanges') }}</span></template>
          <template v-else-if="!enabled"><EyeOff class="size-3.5 text-surface-400" /><span class="text-surface-500" :title="$t('dashboard.settings.careerPage.notLiveHint')">{{ $t('dashboard.settings.careerPage.notLive') }}</span></template>
          <template v-else><Check class="size-3.5 text-success-500" /><span class="text-surface-500">{{ $t('dashboard.settings.careerPage.live') }}</span></template>
        </span>

        <div class="flex items-center gap-2">
          <button v-if="publicUrl" type="button" class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-2.5 py-1.5 text-xs font-medium text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-700 transition-colors" :title="$t('dashboard.settings.careerPage.copyPublicLink')" @click="copyUrl">
            <Check v-if="copiedUrl" class="size-3.5 text-success-500" />
            <Copy v-else class="size-3.5" />
            <span class="hidden sm:inline">{{ copiedUrl ? $t('dashboard.actions.copied') : $t('dashboard.actions.copyLink') }}</span>
          </button>
          <NuxtLink v-if="careerPagePath" :to="careerPagePath" target="_blank" class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-2.5 py-1.5 text-xs font-medium text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-700 transition-colors no-underline" :title="$t('dashboard.settings.careerPage.openLivePage')">
            <ExternalLink class="size-3.5" />
            <span class="hidden sm:inline">{{ $t('dashboard.settings.careerPage.openLive') }}</span>
          </NuxtLink>

          <div class="hidden h-5 w-px bg-surface-200 dark:bg-surface-700 sm:block" />

          <button
            type="button"
            :disabled="!canManage || !hasUnpublished || discarding || publishing"
            class="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800 disabled:opacity-40 transition-colors"
            :title="$t('dashboard.settings.careerPage.discardUnpublished')"
            @click="handleDiscard"
          >
            <Loader2 v-if="discarding" class="size-3.5 animate-spin" />
            <Undo2 v-else class="size-3.5" />
            <span class="hidden sm:inline">{{ $t('dashboard.settings.careerPage.discard') }}</span>
          </button>
          <button
            type="button"
            :disabled="!canManage || publishing || (!hasUnpublished && hasPublishedContent)"
            class="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50 transition-colors"
            @click="handlePublish"
          >
            <Loader2 v-if="publishing" class="size-3.5 animate-spin" />
            <Rocket v-else class="size-3.5" />
            {{ publishing ? $t('dashboard.actions.publishing') : $t('dashboard.actions.publish') }}
          </button>
        </div>
      </div>
      <p v-if="!canManage && !permissionLoading" class="mt-2 flex items-center gap-1.5 text-2xs text-surface-500">
        <AlertTriangle class="size-3.5 text-amber-500" /> {{ $t('dashboard.settings.careerPage.readOnly') }}
      </p>
    </div>

    <!-- ── Body: outline · preview · inspector ─────────────── -->
    <div class="flex min-h-0 flex-1 flex-col lg:flex-row">
      <!-- Outline (desktop) -->
      <aside class="hidden w-60 shrink-0 border-r border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 lg:flex lg:min-h-0 lg:flex-col">
        <CareerBuilderSectionList
          :sections="content.sections"
          :selected-id="selectedId"
          :org-name="orgName"
          :disabled="!canManage"
          @select="selectSection"
          @changed="scheduleSave"
          @templates="openTemplates"
        />
      </aside>

      <!-- Preview canvas — a tab of its own below lg, a column from lg up -->
      <div
        class="min-w-0 flex-col bg-surface-200/60 dark:bg-surface-950 lg:flex lg:min-h-0 lg:flex-1"
        :class="tab === 'preview' ? 'flex min-h-0 flex-1' : 'hidden'"
      >
        <div class="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-5">
          <div
            class="mx-auto overflow-hidden rounded-xl border border-surface-300/70 dark:border-surface-800 bg-white shadow-xl transition-[max-width] duration-300"
            :style="{ maxWidth: deviceWidth[device] }"
          >
            <!-- Browser chrome -->
            <div class="flex items-center gap-2 border-b border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-900 px-3 py-2">
              <div class="flex items-center gap-1.5">
                <span class="size-2.5 rounded-full bg-rose-300 dark:bg-rose-500/50" />
                <span class="size-2.5 rounded-full bg-amber-300 dark:bg-amber-500/50" />
                <span class="size-2.5 rounded-full bg-emerald-300 dark:bg-emerald-500/50" />
              </div>
              <div class="ml-1 min-w-0 flex-1 truncate rounded-md bg-white dark:bg-surface-800 px-2.5 py-0.5 text-2xs text-surface-500 dark:text-surface-400">
                {{ publicUrl || '/career/your-company' }}
              </div>
            </div>
            <CareerSiteRenderer
              preview
              :name="orgName"
              :logo="previewLogo"
              :logo-style="localLogoStyle"
              :logo-scale="localLogoScale"
              :logo-backdrop="localLogoBackdrop"
              :logo-backdrop-style="localLogoBackdropStyle"
              :banner="bannerUrl"
              :banner-position="localBannerPosition"
              :theme="content.theme"
              :sections="content.sections"
              :assets="libraryMap"
              :jobs="previewJobs"
              :team="previewTeam"
              :selected-id="selectedId"
              :show-powered-by="poweredByBadge"
              state="ready"
              @select="selectSection"
              @brand="openLogoControls"
            />
          </div>
        </div>
      </div>

      <!-- Inspector rail -->
      <aside
        class="flex w-full min-h-0 shrink-0 flex-col border-t border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 lg:w-80 lg:flex-none lg:border-l lg:border-t-0"
        :class="tab !== 'preview' && 'flex-1'"
      >
        <div class="flex shrink-0 border-b border-surface-200 dark:border-surface-800">
          <button
            v-for="t in tabs"
            :key="t.id"
            type="button"
            class="flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 border-b-2 px-1 py-1.5 text-3xs font-medium transition-colors sm:flex-row sm:gap-1.5 sm:px-2 sm:py-2.5 sm:text-xs"
            :class="[
              t.mobileOnly && 'lg:hidden',
              tab === t.id
                ? 'border-brand-600 text-brand-700 dark:text-brand-300'
                : 'border-transparent text-surface-500 hover:text-surface-800 dark:hover:text-surface-200',
            ]"
            @click="tab = t.id"
          >
            <component :is="t.icon" class="size-3.5 shrink-0" />
            <span class="max-w-full truncate">{{ t.label }}</span>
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
            :sections="content.sections"
            :selected-id="selectedId"
            :org-name="orgName"
            :disabled="!canManage"
            @select="selectSection"
            @changed="scheduleSave"
            @templates="openTemplates"
          />
          <CareerBuilderInspector
            v-else-if="railTab === 'edit'"
            :section="selectedSection"
            :library="library"
            :library-map="libraryMap"
            :banner-url="bannerUrl"
            :banner-position="localBannerPosition"
            :banner-uploading="uploadingAsset === 'banner'"
            :disabled="!canManage"
            :upload-library-image="uploadLibraryImage"
            :delete-library-image="deleteLibraryImage"
            :set-library-image-alt="setLibraryImageAlt"
            @changed="scheduleSave"
            @upload-banner="onUploadBanner"
            @remove-banner="onRemoveBanner"
            @update:banner-position="setBannerPosition"
          />
          <CareerBuilderDesignPanel
            v-else-if="railTab === 'design'"
            :theme="content.theme"
            :disabled="!canManage"
            :org-name="orgName"
            :logo-url="previewLogo"
            :has-own-logo="!!logoUrl"
            :logo-style="localLogoStyle"
            :logo-scale="localLogoScale"
            :logo-backdrop="localLogoBackdrop"
            :logo-backdrop-style="localLogoBackdropStyle"
            :logo-uploading="uploadingAsset === 'logo'"
            :logo-style-saving="logoStyleSaving"
            :on-upload-logo="onUploadLogo"
            :on-remove-logo="onRemoveLogo"
            :on-set-logo-style="setLogoStyle"
            :on-set-logo-scale="setLogoScale"
            :on-set-logo-backdrop="setLogoBackdrop"
            :on-set-logo-backdrop-style="setLogoBackdropStyle"
            :content-language="contentLanguage"
            :on-set-content-language="setContentLanguage"
            :content-language-saving="contentLanguageSaving"
            @changed="scheduleSave"
          />
          <CareerBuilderSettingsPanel
            v-else
            :enabled="enabled"
            :slug="config?.slug ?? null"
            :org-slug="activeOrg?.slug ?? null"
            :org-name="orgName"
            :can-manage="canManage"
            :saving="settingsSaving"
            :on-save="saveSettings"
            @design="openLogoControls"
          />
        </div>
      </aside>
    </div>

    <CareerBuilderTemplatePicker
      :open="showTemplates"
      @close="closeTemplates"
      @choose="applyTemplate"
      @imported="applyImported"
    />
  </div>
</template>
