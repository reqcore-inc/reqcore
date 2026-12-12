<script setup lang="ts">
import { AlertTriangle, Check, ClipboardCopy, ExternalLink, Inbox, LayoutTemplate, Link2, Loader2, Plus, RotateCcw, Save, Trash2, Users } from 'lucide-vue-next'
import {
  OPEN_APPLICATION_ACK_PLACEHOLDERS,
  OPEN_APPLICATION_DEFAULT_RESPONSE_DAYS,
  OPEN_APPLICATION_LIMITS,
  normalizeAreas,
} from '~~/shared/open-application'

/**
 * The open application's control panel.
 *
 * Ordered the way the feature has to be introduced rather than the way it is
 * sold: what happens to an application first (the areas that route it, the
 * reply that goes back), and only then the numbers. A recruiter who reads this
 * page top to bottom has been told, before they switch anything on, that
 * somebody has to work the inbox.
 */
definePageMeta({})
const { t, locale } = useI18n()
const localePath = useLocalePath()

useSeoMeta({
  title: () => t('dashboard.openApplication.settings.title'),
  description: () => t('dashboard.openApplication.settings.description'),
})

// `isLoading` matters as much as `allowed` here: the role is fetched
// client-side after hydration, so treating "not yet known" as "not allowed"
// renders the whole page disabled with a "you cannot change this" note under
// the save button, for every admin, on every load.
const { allowed: canManage, isLoading: permissionLoading } = usePermission({ job: ['update'] })
const readOnly = computed(() => !permissionLoading.value && !canManage.value)

const { data, refresh } = await useFetch('/api/open-application', {
  key: 'open-application-settings',
  headers: useRequestHeaders(['cookie']),
})

const enabled = ref(false)
const areas = ref<string[]>([])
const ackEnabled = ref(true)
const ackSubject = ref('')
const ackBody = ref('')
const responseDays = ref<number | string>(OPEN_APPLICATION_DEFAULT_RESPONSE_DAYS)
const alertsEnabled = ref(true)

/** What the server last told us, for the dirty check and for Discard. */
function fingerprint() {
  return JSON.stringify([
    enabled.value,
    areas.value,
    ackEnabled.value,
    ackSubject.value,
    ackBody.value,
    String(responseDays.value),
    alertsEnabled.value,
  ])
}
const savedFingerprint = ref('')

function resetForm() {
  const d = data.value
  if (!d) return
  enabled.value = d.job?.status === 'open'
  areas.value = [...d.areas]
  ackEnabled.value = d.settings.ackEnabled
  alertsEnabled.value = d.settings.alertsEnabled
  responseDays.value = d.settings.responseDays
  // The API resolves an unset subject/body to the product default *in the
  // organization's content language*. Showing that in the field rather than a
  // blank one is deliberate: the recruiter edits the mail candidates actually
  // receive, not an empty box that stands for it. Whether it is still the
  // default is decided server-side on save — the page cannot tell, because the
  // default depends on a language it does not own.
  ackSubject.value = d.settings.ackSubject
  ackBody.value = d.settings.ackBody
  savedFingerprint.value = fingerprint()
}

watch(data, resetForm, { immediate: true })

const isDirty = computed(() => Boolean(savedFingerprint.value) && fingerprint() !== savedFingerprint.value)

const isSetUp = computed(() => Boolean(data.value?.job))
const isOpen = computed(() => data.value?.job?.status === 'open')
// `status` flips back to 'pending' on every refresh while `data` still holds
// the previous payload, so gating the empty state on it alone blanks the page
// for a beat right after setup. Once something has loaded, the payload decides.
const hasLoaded = computed(() => data.value !== null && data.value !== undefined)

/**
 * The open application refuses every submission while the talent bank is off —
 * consent is its only lawful basis, so there is nowhere to record one (see
 * apply.post.ts). Setting it up switches the bank on, but nothing stops an
 * admin turning it back off from the talent-bank page afterwards, and the
 * candidate only finds out after filling in the whole form.
 */
const talentBankOff = computed(() => isSetUp.value && data.value?.settings.talentBankEnabled === false)
const retentionMonths = computed(() => data.value?.settings.retentionMonths ?? 0)

// Where the form is reachable from. The career-page block is added when the
// open application is set up (see ensureOpenApplicationSectionOnCareerPage),
// so this only has to point at the builder that edits it and at the live page.
// The direct link is for everywhere else — a signature, a newsletter, a post.
const { careerPagePath } = useCareerPage()
const requestUrl = useRequestURL()
const shareUrl = computed(() => {
  const slug = data.value?.job?.slug
  if (!slug) return ''
  // Built in the organization's content language, not the recruiter's UI
  // locale: this link is pasted into newsletters and email signatures aimed at
  // that org's candidates. Left unprefixed it resolved to the default locale,
  // so a Norwegian employer was handing out an English form.
  const path = localePath(`/jobs/${slug}`, data.value?.contentLanguage)
  return `${requestUrl.protocol}//${requestUrl.host}${path}`
})
const shareInput = ref<HTMLInputElement | null>(null)
const linkCopied = ref(false)
const copyFailed = ref(false)
let copyTimer: ReturnType<typeof setTimeout> | undefined
async function copyShareLink() {
  if (!shareUrl.value) return
  clearTimeout(copyTimer)
  copyFailed.value = false
  try {
    await navigator.clipboard.writeText(shareUrl.value)
    linkCopied.value = true
    copyTimer = setTimeout(() => { linkCopied.value = false }, 2000)
  }
  catch {
    // No clipboard: a non-HTTPS origin, which a self-hosted install on a bare
    // IP is. Select the field and say so, rather than looking like a dead
    // button.
    shareInput.value?.select()
    copyFailed.value = true
  }
}

const totalWaiting = computed(() => data.value?.waitingTotal ?? 0)

const isSaving = ref(false)
const isCreating = ref(false)
const saveSuccess = ref(false)
const saveError = ref('')
let successTimer: ReturnType<typeof setTimeout> | undefined

const newArea = ref('')
const areaError = ref('')
function addArea() {
  const value = newArea.value.trim()
  areaError.value = ''
  if (!value) return
  // `normalizeAreas` folds case-insensitive duplicates out silently, which
  // reads as a broken Add button. Say what happened instead.
  if (areas.value.some(a => a.toLowerCase() === value.toLowerCase())) {
    areaError.value = t('dashboard.openApplication.settings.areaDuplicate', { area: value })
    return
  }
  areas.value = normalizeAreas([...areas.value, value])
  newArea.value = ''
}
function removeArea(area: string) {
  areaError.value = ''
  areas.value = areas.value.filter(a => a !== area)
}

/**
 * Client-side bounds on the reply promise. `v-model.number` hands back the raw
 * string when the box is emptied, so without this the save posted `''` and the
 * recruiter got a bare validation error for a field they had merely cleared.
 */
const responseDaysError = computed(() => {
  const raw = responseDays.value
  const n = typeof raw === 'number' ? raw : Number(String(raw).trim())
  if (String(raw).trim() === '' || !Number.isInteger(n)) {
    return t('dashboard.openApplication.settings.responseDaysRequired')
  }
  if (n < OPEN_APPLICATION_LIMITS.responseDaysMin || n > OPEN_APPLICATION_LIMITS.responseDaysMax) {
    return t('dashboard.openApplication.settings.responseDaysRange', {
      min: OPEN_APPLICATION_LIMITS.responseDaysMin,
      max: OPEN_APPLICATION_LIMITS.responseDaysMax,
    })
  }
  return ''
})
const areasError = computed(() =>
  areas.value.length ? '' : t('dashboard.openApplication.settings.areasRequired'))
const formError = computed(() => responseDaysError.value || areasError.value)

async function handleSetUp() {
  if (readOnly.value) return
  isCreating.value = true
  saveError.value = ''
  try {
    // The dashboard's language, as a fallback for an org that has never chosen
    // a content language — the server prefers the org's own setting.
    await $fetch('/api/open-application', { method: 'POST', body: { language: locale.value } })
    await refresh()
  }
  catch (err: unknown) {
    saveError.value = errorMessage(err)
  }
  finally {
    isCreating.value = false
  }
}

async function handleSave() {
  if (readOnly.value || formError.value) return
  isSaving.value = true
  saveError.value = ''
  saveSuccess.value = false
  clearTimeout(successTimer)
  try {
    await $fetch('/api/open-application', {
      method: 'PATCH',
      body: {
        enabled: enabled.value,
        // Sent every time, but the server skips the write — and the activity
        // entry — when the list is unchanged.
        areas: areas.value,
        ackEnabled: ackEnabled.value,
        // Cleared, or left at the product default, round-trips as NULL. The
        // server decides which, because it knows the org's content language.
        ackSubject: ackSubject.value,
        ackBody: ackBody.value,
        responseDays: Number(responseDays.value),
        alertsEnabled: alertsEnabled.value,
      },
    })
    await refresh()
    saveSuccess.value = true
    successTimer = setTimeout(() => { saveSuccess.value = false }, 3000)
  }
  catch (err: unknown) {
    saveError.value = errorMessage(err)
  }
  finally {
    isSaving.value = false
  }
}

function errorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'statusMessage' in err && typeof err.statusMessage === 'string') {
    return err.statusMessage
  }
  if (err && typeof err === 'object' && 'data' in err) {
    const data = (err as { data?: { statusMessage?: string, message?: string } }).data
    if (typeof data?.statusMessage === 'string') return data.statusMessage
    if (typeof data?.message === 'string') return data.message
  }
  return err instanceof Error ? err.message : t('retention.errors.save')
}

// Half-edited auto-reply text is easy to lose here: three of the buttons on
// this page navigate away (the career-page builder, the live page, the
// pipeline).
onBeforeRouteLeave(() => {
  if (!isDirty.value) return true
  return window.confirm(t('dashboard.openApplication.settings.confirmLeave'))
})
function warnBeforeUnload(event: BeforeUnloadEvent) {
  if (!isDirty.value) return
  event.preventDefault()
  event.returnValue = ''
}
onMounted(() => window.addEventListener('beforeunload', warnBeforeUnload))
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', warnBeforeUnload)
  clearTimeout(copyTimer)
  clearTimeout(successTimer)
})

const inputCls = 'w-full rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-3 py-2 text-sm'
const errorInputCls = 'w-full rounded-lg border border-danger-400 dark:border-danger-600 bg-white dark:bg-surface-800 px-3 py-2 text-sm'
</script>

<template>
  <div class="mx-auto max-w-2xl space-y-6">
    <div class="mb-2">
      <h1 class="text-lg font-semibold text-surface-900 dark:text-surface-50">
        {{ t('dashboard.openApplication.settings.title') }}
      </h1>
      <p class="text-sm text-surface-500 dark:text-surface-400 mt-0.5">
        {{ t('dashboard.openApplication.settings.description') }}
      </p>
    </div>

    <!-- ── Not set up yet ───────────────────────────────────── -->
    <section
      v-if="hasLoaded && !isSetUp"
      class="card px-4 sm:px-6 py-6"
    >
      <div class="flex items-start gap-3">
        <div class="flex items-center justify-center size-10 shrink-0 rounded-lg bg-brand-50 dark:bg-brand-950 text-brand-600 dark:text-brand-400">
          <Inbox class="size-5" />
        </div>
        <div class="min-w-0">
          <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">
            {{ t('dashboard.openApplication.settings.emptyTitle') }}
          </h2>
          <p class="text-sm text-surface-500 dark:text-surface-400 mt-1">
            {{ t('dashboard.openApplication.settings.emptyBody') }}
          </p>
          <ul class="mt-3 space-y-1.5 text-sm text-surface-600 dark:text-surface-300 list-disc pl-5">
            <li>{{ t('dashboard.openApplication.settings.setup1') }}</li>
            <li>{{ t('dashboard.openApplication.settings.setup2') }}</li>
            <li>{{ t('dashboard.openApplication.settings.setup3') }}</li>
            <li>{{ t('dashboard.openApplication.settings.setup4') }}</li>
            <li>{{ t('dashboard.openApplication.settings.setup5') }}</li>
          </ul>
          <button
            :disabled="readOnly || isCreating"
            class="btn btn-primary mt-5"
            @click="handleSetUp"
          >
            <Loader2 v-if="isCreating" class="size-4 animate-spin" />
            <Plus v-else class="size-4" />
            {{ t('dashboard.openApplication.settings.setUp') }}
          </button>
          <p v-if="saveError" class="mt-3 text-sm text-danger-600 dark:text-danger-400">{{ saveError }}</p>
        </div>
      </div>
    </section>

    <template v-if="isSetUp">
      <!-- ── The form is refusing applications ─────────────── -->
      <section
        v-if="talentBankOff"
        class="rounded-xl border border-danger-200 dark:border-danger-800 bg-danger-50 dark:bg-danger-950/50 px-4 sm:px-6 py-5"
      >
        <div class="flex items-start gap-3">
          <AlertTriangle class="size-5 shrink-0 text-danger-600 dark:text-danger-400" />
          <div class="min-w-0">
            <h2 class="text-sm font-semibold text-danger-800 dark:text-danger-300">
              {{ t('dashboard.openApplication.settings.talentBankOffTitle') }}
            </h2>
            <p class="mt-1 text-sm text-danger-700 dark:text-danger-400">
              {{ t('dashboard.openApplication.settings.talentBankOffBody') }}
            </p>
            <NuxtLink
              :to="localePath('/dashboard/settings/talent-bank')"
              class="mt-2 inline-block text-sm font-medium text-danger-800 dark:text-danger-300 underline"
            >
              {{ t('dashboard.openApplication.settings.talentBankOffCta') }}
            </NuxtLink>
          </div>
        </div>
      </section>

      <!-- ── Status + numbers ──────────────────────────────── -->
      <section class="card overflow-hidden">
        <div class="px-4 sm:px-6 py-5 border-b border-surface-200 dark:border-surface-800 flex items-center gap-3">
          <div class="flex items-center justify-center size-10 shrink-0 rounded-lg bg-brand-50 dark:bg-brand-950 text-brand-600 dark:text-brand-400">
            <Users class="size-5" />
          </div>
          <div class="min-w-0">
            <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">
              {{ t('dashboard.openApplication.settings.waitingTitle', { n: totalWaiting }, totalWaiting) }}
            </h2>
            <p class="text-sm text-surface-500 dark:text-surface-400">
              {{ t('dashboard.openApplication.settings.untriaged', { n: data?.untriagedCount ?? 0 }, data?.untriagedCount ?? 0) }}
            </p>
          </div>
        </div>

        <div class="px-4 sm:px-6 py-5 space-y-4">
          <label class="flex items-start gap-3" :class="readOnly ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'">
            <input v-model="enabled" type="checkbox" class="mt-0.5 accent-brand-600" :disabled="readOnly">
            <span>
              <span class="block text-sm font-medium text-surface-800 dark:text-surface-200">
                {{ t('dashboard.openApplication.settings.enable') }}
              </span>
              <span class="block text-xs text-surface-400 mt-0.5">
                {{ t('dashboard.openApplication.settings.enableHelp') }}
              </span>
            </span>
          </label>

          <ul v-if="data?.waitingByArea?.length" class="divide-y divide-surface-100 dark:divide-surface-800 rounded-lg border border-surface-200 dark:border-surface-800">
            <li
              v-for="row in data.waitingByArea"
              :key="row.area"
              class="flex items-center justify-between px-3 py-2 text-sm"
            >
              <span class="text-surface-700 dark:text-surface-300">{{ row.area }}</span>
              <span class="font-medium tabular-nums text-surface-900 dark:text-surface-100">{{ row.waiting }}</span>
            </li>
          </ul>
          <p v-if="data?.waitingByArea?.length" class="text-xs text-surface-400">
            {{ t('dashboard.openApplication.settings.waitingOverlapNote') }}
          </p>

          <NuxtLink
            v-if="data?.job"
            :to="localePath(`/dashboard/jobs/${data.job.id}/pipeline`)"
            class="inline-block text-sm font-medium text-brand-600 hover:underline dark:text-brand-400"
          >
            {{ t('dashboard.openApplication.settings.openInbox') }}
          </NuxtLink>
        </div>
      </section>

      <!-- ── Where it appears ──────────────────────────────── -->
      <section class="card overflow-hidden">
        <div class="px-4 sm:px-6 py-5 border-b border-surface-200 dark:border-surface-800">
          <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">
            {{ t('dashboard.openApplication.settings.careerTitle') }}
          </h2>
          <p class="text-sm text-surface-500 dark:text-surface-400 mt-0.5">
            {{ t('dashboard.openApplication.settings.careerBody') }}
          </p>
        </div>
        <div class="px-4 sm:px-6 py-5 space-y-4">
          <div class="flex flex-wrap gap-2">
            <NuxtLink
              :to="localePath('/dashboard/settings/career-page')"
              class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 dark:border-surface-700 px-3 py-2 text-sm font-medium text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800 no-underline"
            >
              <LayoutTemplate class="size-4" />
              {{ t('dashboard.openApplication.settings.openBuilder') }}
            </NuxtLink>
            <NuxtLink
              v-if="careerPagePath"
              :to="careerPagePath"
              target="_blank"
              class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 dark:border-surface-700 px-3 py-2 text-sm font-medium text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800 no-underline"
            >
              <ExternalLink class="size-4" />
              {{ t('dashboard.openApplication.settings.viewCareerPage') }}
            </NuxtLink>
          </div>

          <div class="rounded-lg border border-brand-100 dark:border-brand-900 bg-brand-50 dark:bg-brand-950/50 px-4 py-3">
            <div class="flex items-center gap-3">
              <Link2 class="size-4 shrink-0 text-brand-500 dark:text-brand-400" />
              <div class="min-w-0 flex-1">
                <p class="mb-0.5 text-3xs font-semibold uppercase tracking-wider text-brand-500 dark:text-brand-400">
                  {{ t('dashboard.openApplication.settings.shareLinkLabel') }}
                </p>
                <input
                  ref="shareInput"
                  type="text"
                  readonly
                  :value="shareUrl"
                  class="w-full select-all bg-transparent font-mono text-xs text-brand-700 dark:text-brand-300 outline-none"
                >
              </div>
              <button
                type="button"
                class="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 transition-colors"
                @click="copyShareLink"
              >
                <ClipboardCopy class="size-3.5" />
                {{ linkCopied ? t('dashboard.actions.copied') : t('dashboard.actions.copyLink') }}
              </button>
            </div>
            <p v-if="copyFailed" class="mt-2 text-xs font-medium text-danger-700 dark:text-danger-400">
              {{ t('dashboard.openApplication.settings.copyFailed') }}
            </p>
            <p class="mt-2 text-xs text-brand-700/80 dark:text-brand-300/80">
              {{ isOpen ? t('dashboard.openApplication.settings.shareLinkHelp') : t('dashboard.openApplication.settings.shareLinkPaused') }}
            </p>
          </div>
        </div>
      </section>

      <!-- ── Areas ─────────────────────────────────────────── -->
      <section class="card overflow-hidden">
        <div class="px-4 sm:px-6 py-5 border-b border-surface-200 dark:border-surface-800">
          <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">
            {{ t('dashboard.openApplication.settings.areasTitle') }}
          </h2>
          <p class="text-sm text-surface-500 dark:text-surface-400 mt-0.5">
            {{ t('dashboard.openApplication.settings.areasHelp') }}
          </p>
        </div>
        <div class="px-4 sm:px-6 py-5 space-y-4">
          <ul v-if="areas.length" class="flex flex-wrap gap-2">
            <li
              v-for="area in areas"
              :key="area"
              class="inline-flex items-center gap-1.5 rounded-full border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-800 pl-3 pr-1.5 py-1 text-sm text-surface-700 dark:text-surface-300"
            >
              {{ area }}
              <button
                type="button"
                :disabled="readOnly"
                class="rounded-full p-1 text-surface-400 hover:text-danger-600 disabled:opacity-40"
                :aria-label="t('dashboard.openApplication.settings.removeArea', { area })"
                @click="removeArea(area)"
              >
                <Trash2 class="size-3.5" />
              </button>
            </li>
          </ul>

          <div class="flex gap-2">
            <input
              v-model="newArea"
              type="text"
              :maxlength="OPEN_APPLICATION_LIMITS.areaLength"
              :disabled="readOnly || areas.length >= OPEN_APPLICATION_LIMITS.maxAreas"
              :placeholder="t('dashboard.openApplication.settings.areaPlaceholder')"
              :class="areaError ? errorInputCls : inputCls"
              @input="areaError = ''"
              @keydown.enter.prevent="addArea"
            >
            <button
              type="button"
              :disabled="readOnly || !newArea.trim() || areas.length >= OPEN_APPLICATION_LIMITS.maxAreas"
              class="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-surface-200 dark:border-surface-700 px-3 py-2 text-sm font-medium text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800 disabled:opacity-50"
              @click="addArea"
            >
              <Plus class="size-4" />
              {{ t('dashboard.openApplication.settings.addArea') }}
            </button>
          </div>
          <p v-if="areaError" class="text-xs text-danger-600 dark:text-danger-400">{{ areaError }}</p>
          <p v-else-if="areasError" class="text-xs text-danger-600 dark:text-danger-400">{{ areasError }}</p>
          <p v-else-if="areas.length >= OPEN_APPLICATION_LIMITS.maxAreas" class="text-xs text-surface-400">
            {{ t('dashboard.openApplication.settings.areasFull', { max: OPEN_APPLICATION_LIMITS.maxAreas }) }}
          </p>

          <p class="rounded-lg bg-surface-50 dark:bg-surface-800/40 px-3 py-2.5 text-xs leading-5 text-surface-600 dark:text-surface-300">
            {{ t('dashboard.openApplication.settings.areasRoutingNote') }}
          </p>
        </div>
      </section>

      <!-- ── Auto-reply ────────────────────────────────────── -->
      <section class="card overflow-hidden">
        <div class="px-4 sm:px-6 py-5 border-b border-surface-200 dark:border-surface-800">
          <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">
            {{ t('dashboard.openApplication.settings.ackTitle') }}
          </h2>
          <p class="text-sm text-surface-500 dark:text-surface-400 mt-0.5">
            {{ t('dashboard.openApplication.settings.ackHelp') }}
          </p>
        </div>
        <div class="px-4 sm:px-6 py-5 space-y-5">
          <label class="flex items-start gap-3" :class="readOnly ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'">
            <input v-model="ackEnabled" type="checkbox" class="mt-0.5 accent-brand-600" :disabled="readOnly">
            <span class="block text-sm font-medium text-surface-800 dark:text-surface-200">
              {{ t('dashboard.openApplication.settings.ackEnable') }}
            </span>
          </label>

          <div class="sm:w-64">
            <label class="field-label">
              {{ t('dashboard.openApplication.settings.responseDays') }}
            </label>
            <input
              v-model="responseDays"
              type="number"
              :min="OPEN_APPLICATION_LIMITS.responseDaysMin"
              :max="OPEN_APPLICATION_LIMITS.responseDaysMax"
              :disabled="readOnly"
              :class="responseDaysError ? errorInputCls : inputCls"
            >
            <p v-if="responseDaysError" class="text-xs text-danger-600 dark:text-danger-400 mt-1">{{ responseDaysError }}</p>
            <p v-else class="text-xs text-surface-400 mt-1">{{ t('dashboard.openApplication.settings.responseDaysHelp') }}</p>
          </div>

          <div :class="{ 'opacity-60': !ackEnabled }">
            <label class="field-label">
              {{ t('dashboard.openApplication.settings.ackSubject') }}
            </label>
            <input
              v-model="ackSubject"
              type="text"
              :maxlength="OPEN_APPLICATION_LIMITS.ackSubject"
              :disabled="readOnly || !ackEnabled"
              :class="inputCls"
            >
          </div>

          <div :class="{ 'opacity-60': !ackEnabled }">
            <label class="field-label">
              {{ t('dashboard.openApplication.settings.ackBody') }}
            </label>
            <textarea
              v-model="ackBody"
              rows="12"
              :maxlength="OPEN_APPLICATION_LIMITS.ackBody"
              :disabled="readOnly || !ackEnabled"
              :class="inputCls"
              class="resize-y font-mono text-xs leading-5"
            />
            <p class="text-xs text-surface-400 mt-1.5">
              {{ t('dashboard.openApplication.settings.ackPlaceholders') }}
              <code
                v-for="name in OPEN_APPLICATION_ACK_PLACEHOLDERS"
                :key="name"
                class="ml-1 rounded bg-surface-100 dark:bg-surface-800 px-1 py-0.5"
                v-text="'{{' + name + '}}'"
              />
            </p>
            <!-- `{{retentionMonths}}` is a promise to the candidate, and it is
                 set on another page. Show what it currently resolves to rather
                 than leaving the recruiter to guess. -->
            <p class="text-xs text-surface-500 dark:text-surface-400 mt-1.5">
              {{ t('dashboard.openApplication.settings.retentionNote', { months: retentionMonths }) }}
              <NuxtLink
                :to="localePath('/dashboard/settings/talent-bank')"
                class="text-brand-600 dark:text-brand-400 hover:underline"
              >
                {{ t('dashboard.openApplication.settings.retentionLink') }}
              </NuxtLink>
            </p>
          </div>
        </div>
      </section>

      <!-- ── Alerts ────────────────────────────────────────── -->
      <section class="card overflow-hidden">
        <div class="px-4 sm:px-6 py-5 border-b border-surface-200 dark:border-surface-800">
          <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">
            {{ t('dashboard.openApplication.settings.alertsTitle') }}
          </h2>
        </div>
        <div class="px-4 sm:px-6 py-5">
          <label class="flex items-start gap-3" :class="readOnly ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'">
            <input v-model="alertsEnabled" type="checkbox" class="mt-0.5 accent-brand-600" :disabled="readOnly">
            <span>
              <span class="block text-sm font-medium text-surface-800 dark:text-surface-200">
                {{ t('dashboard.openApplication.settings.alertsEnable') }}
              </span>
              <span class="block text-xs text-surface-400 mt-0.5">
                {{ t('dashboard.openApplication.settings.alertsHelp') }}
              </span>
            </span>
          </label>
        </div>
      </section>

      <div v-if="saveError" class="rounded-lg border border-danger-200 dark:border-danger-800 bg-danger-50 dark:bg-danger-950 px-4 py-3 text-sm text-danger-700 dark:text-danger-400">
        {{ saveError }}
      </div>
      <div class="flex flex-wrap items-center gap-3">
        <button
          :disabled="readOnly || isSaving || !!formError"
          :title="formError || undefined"
          class="btn btn-primary"
          @click="handleSave"
        >
          <Check v-if="saveSuccess" class="size-4" />
          <Loader2 v-else-if="isSaving" class="size-4 animate-spin" />
          <Save v-else class="size-4" />
          {{ saveSuccess ? t('retention.save.saved') : isSaving ? t('retention.save.saving') : t('retention.save.button') }}
        </button>
        <button
          v-if="isDirty && !readOnly"
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 dark:border-surface-700 px-3 py-2 text-sm font-medium text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800"
          @click="resetForm"
        >
          <RotateCcw class="size-4" />
          {{ t('dashboard.stickySaveBar.discard') }}
        </button>
        <p v-if="isDirty" class="text-xs text-surface-500 dark:text-surface-400">{{ t('dashboard.stickySaveBar.unsaved') }}</p>
        <p v-if="readOnly" class="text-xs text-surface-400">{{ t('retention.save.permission') }}</p>
      </div>
    </template>
  </div>
</template>
