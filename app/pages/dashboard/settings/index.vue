<script setup lang="ts">
import { Building2, Camera, Crop, Save, AlertTriangle, Trash2, Loader2 } from 'lucide-vue-next'
import { IMAGE_ASPECTS, type ImageEditorOptions } from '~/composables/useImageEditor'
import { ORGANIZATION_LOGO_LIMITS } from '~~/shared/organization-logo'

definePageMeta({})

const { t } = useI18n()

useSeoMeta({
  title: () => t('dashboard.settings.general.seoTitle'),
  description: () => t('dashboard.settings.general.seoDescription'),
})

const { activeOrg } = useCurrentOrg()

// The real host this app is served on, so the slug preview is honest on
// localhost and staging too. The public career page hangs under /career/;
// a custom career slug or a connected domain can override it, which is why
// the hint points at the career page settings.
const careerUrlPrefix = computed(() => `${useRequestURL().host}/career/`)
const { allowed: canUpdateOrg, isLoading: permissionLoading } = usePermission({ organization: ['update'] })
const { allowed: canDeleteOrg } = usePermission({ organization: ['delete'] })
const { track } = useTrack()

// ─────────────────────────────────────────────
// Org name/slug editing
// ─────────────────────────────────────────────
const orgName = ref('')
const orgSlug = ref('')
const isSaving = ref(false)
const saveSuccess = ref(false)
const saveError = ref('')

/** Slug must be lowercase alphanumeric + hyphens, 2-48 chars, no leading/trailing hyphen */
const slugPattern = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/

const slugError = computed(() => {
  const s = orgSlug.value.trim()
  if (!s) return ''
  if (!slugPattern.test(s)) return t('dashboard.settings.general.errSlugFormat')
  return ''
})

watch(activeOrg, (org) => {
  if (org) {
    orgName.value = org.name ?? ''
    orgSlug.value = org.slug ?? ''
  }
}, { immediate: true })

async function handleSaveOrg() {
  if (!canUpdateOrg.value) return

  const trimmedName = orgName.value.trim()
  const trimmedSlug = orgSlug.value.trim().toLowerCase()

  // Prevent saving empty or invalid values
  if (!trimmedName) {
    saveError.value = t('dashboard.settings.general.errNameEmpty')
    return
  }
  if (!trimmedSlug || slugError.value) {
    saveError.value = slugError.value || t('dashboard.settings.general.errSlugEmpty')
    return
  }

  isSaving.value = true
  saveError.value = ''
  saveSuccess.value = false

  try {
    const result = await authClient.organization.update({
      data: {
        name: trimmedName,
        slug: trimmedSlug,
      },
    })

    if (result.error) {
      throw new Error(result.error.message || t('dashboard.settings.general.errUpdate'))
    }

    track('org_settings_saved')
    saveSuccess.value = true
    setTimeout(() => { saveSuccess.value = false }, 3000)
  }
  catch (err: unknown) {
    saveError.value = err instanceof Error ? err.message : t('dashboard.settings.general.errUpdate')
  }
  finally {
    isSaving.value = false
  }
}

// ─────────────────────────────────────────────
// Profile picture — cropped in the editor, uploaded from inside it.
//
// The crop shapes are deliberately led by "original": a workspace picture is as
// often a wordmark as a monogram, and forcing everyone into a square would cut
// half the names in this list in two.
// ─────────────────────────────────────────────
const { logoUrl, hasLogo, rejectionReason, upload: uploadLogo, remove: removeLogo } = useOrgLogo()
const logoInput = ref<HTMLInputElement | null>(null)
const logoBusy = ref(false)
const logoError = ref('')
const {
  bindings: editorBindings, edit: editImage, editUrl: editImageUrl,
  apply: applyEdit, cancel: cancelEdit, loadingSource,
} = useImageEditor()

function logoEditorOptions(): ImageEditorOptions {
  return {
    title: t('dashboard.settings.general.cropTitle'),
    description: t('dashboard.settings.general.cropBody'),
    aspects: [IMAGE_ASPECTS.original, IMAGE_ASPECTS.square, IMAGE_ASPECTS.wordmark],
    outputMaxPx: 1024,
    outputMaxBytes: ORGANIZATION_LOGO_LIMITS.uploadMaxBytes,
    applyLabel: t('dashboard.settings.general.cropApply'),
    submit: async (file: File) => {
      await uploadLogo(file)
      track('org_logo_uploaded')
    },
  }
}

async function onLogoFileChange(e: Event) {
  const el = e.target as HTMLInputElement
  const file = el.files?.[0]
  el.value = ''
  if (!file) return
  logoError.value = ''
  const rejected = rejectionReason(file)
  if (rejected === 'type') { logoError.value = t('dashboard.settings.general.errImageType'); return }
  if (rejected === 'size') { logoError.value = t('dashboard.settings.general.errImageSize'); return }
  await editImage(file, logoEditorOptions())
}

/** Re-crop the stored picture without asking for the original file again. */
async function recropLogo() {
  if (!logoUrl.value || loadingSource.value) return
  logoError.value = ''
  try {
    await editImageUrl(logoUrl.value, { ...logoEditorOptions(), fileName: 'logo' })
  }
  catch (err: unknown) {
    logoError.value = err instanceof Error ? err.message : t('dashboard.settings.general.errLogoUpload')
  }
}

async function onRemoveLogo() {
  if (logoBusy.value) return
  logoBusy.value = true
  logoError.value = ''
  try {
    await removeLogo()
    track('org_logo_removed')
  }
  catch (err: unknown) {
    const fetchErr = err as { data?: { statusMessage?: string }, message?: string }
    logoError.value = fetchErr.data?.statusMessage ?? fetchErr.message ?? t('dashboard.settings.general.errLogoRemove')
  }
  finally {
    logoBusy.value = false
  }
}

// ─────────────────────────────────────────────
// Delete org
// ─────────────────────────────────────────────
const showDeleteConfirm = ref(false)
const deleteConfirmText = ref('')
const isDeleting = ref(false)
const deleteError = ref('')

const canConfirmDelete = computed(() => {
  const name = activeOrg.value?.name
  return !!name && deleteConfirmText.value === name
})

async function handleDeleteOrg() {
  if (!canDeleteOrg.value || !canConfirmDelete.value) return
  isDeleting.value = true
  deleteError.value = ''

  try {
    const result = await authClient.organization.delete({
      organizationId: activeOrg.value!.id,
    })

    if (result.error) {
      throw new Error(result.error.message || t('dashboard.settings.general.errDelete'))
    }

    track('org_deleted')
    // Use navigateTo for Nuxt-managed navigation, then force reload
    // so all cached org state is cleared.
    const localePath = useLocalePath()
    await navigateTo(localePath('/onboarding/create-org'), { external: true })
  }
  catch (err: unknown) {
    deleteError.value = err instanceof Error ? err.message : t('dashboard.settings.general.errDelete')
  }
  finally {
    isDeleting.value = false
  }
}
</script>

<template>
  <div class="mx-auto max-w-2xl">
    <!-- Page title -->
    <div class="mb-6">
      <h1 class="text-lg font-semibold text-surface-900 dark:text-surface-50">
        {{ $t('dashboard.settings.general.title') }}
      </h1>
      <p class="text-sm text-surface-500 dark:text-surface-400 mt-0.5">
        {{ $t('dashboard.settings.general.subtitle') }}
      </p>
    </div>

    <!-- Organization profile -->
    <section class="card overflow-hidden">
      <div class="px-4 sm:px-6 py-5 border-b border-surface-200 dark:border-surface-800">
        <div class="flex items-center gap-3">
          <div class="flex items-center justify-center size-10 shrink-0 rounded-lg bg-brand-50 dark:bg-brand-950 text-brand-600 dark:text-brand-400">
            <Building2 class="size-5" />
          </div>
          <div>
            <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.settings.general.profileTitle') }}</h2>
            <p class="text-sm text-surface-500 dark:text-surface-400">{{ $t('dashboard.settings.general.profileBody') }}</p>
          </div>
        </div>
      </div>

      <div class="px-4 sm:px-6 py-5 space-y-5">
        <!-- Profile picture -->
        <div class="flex flex-col gap-4 sm:flex-row sm:items-center">
          <OrgAvatar :name="activeOrg?.name" :logo="logoUrl" size="lg" />
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium text-surface-700 dark:text-surface-300">
              {{ $t('dashboard.settings.general.logo') }}
            </p>
            <div class="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-3 py-1.5 text-xs font-medium text-surface-700 dark:text-surface-200 hover:bg-surface-50 dark:hover:bg-surface-700 transition-colors disabled:opacity-50"
                :disabled="!canUpdateOrg || logoBusy"
                @click="logoInput?.click()"
              >
                <Camera class="size-3.5" />
                {{ hasLogo ? $t('dashboard.settings.general.logoReplace') : $t('dashboard.settings.general.logoUpload') }}
              </button>
              <input ref="logoInput" type="file" accept="image/png,image/jpeg,image/webp" class="hidden" @change="onLogoFileChange">
              <button
                v-if="hasLogo"
                type="button"
                class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-3 py-1.5 text-xs font-medium text-surface-700 dark:text-surface-200 hover:bg-surface-50 dark:hover:bg-surface-700 transition-colors disabled:opacity-50"
                :disabled="!canUpdateOrg || logoBusy || loadingSource"
                @click="recropLogo"
              >
                <Loader2 v-if="loadingSource" class="size-3.5 animate-spin" />
                <Crop v-else class="size-3.5" />
                {{ $t('dashboard.settings.general.logoCrop') }}
              </button>
              <button
                v-if="hasLogo"
                type="button"
                class="inline-flex items-center gap-1 px-1 text-xs text-surface-400 hover:text-danger-600 transition-colors disabled:opacity-50"
                :disabled="!canUpdateOrg || logoBusy"
                @click="onRemoveLogo"
              >
                <Loader2 v-if="logoBusy" class="size-3 animate-spin" />
                <Trash2 v-else class="size-3" />
                {{ $t('dashboard.settings.general.logoRemove') }}
              </button>
            </div>
            <p class="mt-2 text-xs text-surface-400 dark:text-surface-500">
              {{ $t('dashboard.settings.general.logoHint') }}
            </p>
            <p v-if="logoError" class="mt-2 text-xs text-danger-600 dark:text-danger-400">{{ logoError }}</p>
          </div>
        </div>

        <div>
          <label for="org-name" class="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1.5">
            {{ $t('dashboard.settings.general.orgName') }}
          </label>
          <input
            id="org-name"
            v-model="orgName"
            type="text"
            :disabled="!canUpdateOrg"
            class="w-full rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors disabled:opacity-60"
            :placeholder="$t('dashboard.settings.general.phOrgName')"
          />
        </div>

        <div>
          <label for="org-slug" class="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1.5">
            {{ $t('dashboard.settings.general.slug') }}
          </label>
          <div class="flex items-center rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 overflow-hidden focus-within:ring-2 focus-within:ring-brand-500 focus-within:border-brand-500 transition-colors">
            <span class="px-3 text-sm text-surface-400 dark:text-surface-500 select-none bg-surface-50 dark:bg-surface-800/50 border-r border-surface-200 dark:border-surface-700 py-2">
              {{ careerUrlPrefix }}
            </span>
            <input
              id="org-slug"
              v-model="orgSlug"
              type="text"
              :disabled="!canUpdateOrg"
              class="flex-1 bg-transparent px-3 py-2 text-sm text-surface-900 dark:text-surface-100 placeholder:text-surface-400 focus:outline-none disabled:opacity-60"
              :placeholder="$t('dashboard.settings.general.phSlug')"
            />
          </div>
          <p class="mt-1.5 text-xs text-surface-400 dark:text-surface-500">
            {{ $t('dashboard.settings.general.slugHint') }}
          </p>
          <p v-if="slugError" class="mt-1 text-xs text-danger-500">
            {{ slugError }}
          </p>
        </div>

        <!-- Save button & feedback -->
        <div class="flex items-center gap-3 pt-2">
          <button
            :disabled="!canUpdateOrg || isSaving"
            class="btn btn-primary"
            @click="handleSaveOrg"
          >
            <Loader2 v-if="isSaving" class="size-4 animate-spin" />
            <Save v-else class="size-4" />
            {{ isSaving ? $t('dashboard.actions.saving') : $t('dashboard.actions.saveChanges') }}
          </button>

          <Transition
            enter-active-class="transition-opacity duration-300"
            leave-active-class="transition-opacity duration-300"
            enter-from-class="opacity-0"
            leave-to-class="opacity-0"
          >
            <span v-if="saveSuccess" class="text-sm text-success-600 dark:text-success-400 font-medium">
              {{ $t('dashboard.settings.general.saved') }}
            </span>
          </Transition>
        </div>

        <div v-if="saveError" class="rounded-lg bg-danger-50 dark:bg-danger-950/40 border border-danger-200 dark:border-danger-900 px-4 py-3 text-sm text-danger-700 dark:text-danger-400">
          {{ saveError }}
        </div>
      </div>
    </section>

    <!-- Danger zone -->
    <section v-if="canDeleteOrg" class="mt-8 rounded-xl border border-danger-200 dark:border-danger-900 bg-white dark:bg-surface-900 overflow-hidden">
      <div class="px-4 sm:px-6 py-5 border-b border-danger-200 dark:border-danger-900 bg-danger-50/50 dark:bg-danger-950/20">
        <div class="flex items-center gap-3">
          <div class="flex items-center justify-center size-10 shrink-0 rounded-lg bg-danger-100 dark:bg-danger-950 text-danger-600 dark:text-danger-400">
            <AlertTriangle class="size-5" />
          </div>
          <div>
            <h2 class="text-base font-semibold text-danger-700 dark:text-danger-300">{{ $t('dashboard.settings.general.dangerZone') }}</h2>
            <p class="text-sm text-danger-600/80 dark:text-danger-400/80">{{ $t('dashboard.settings.general.dangerZoneBody') }}</p>
          </div>
        </div>
      </div>

      <div class="px-4 sm:px-6 py-5">
        <div class="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div>
            <h3 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.settings.general.deleteOrg') }}</h3>
            <p class="text-sm text-surface-500 dark:text-surface-400 mt-0.5">
              {{ $t('dashboard.settings.general.deleteOrgBody') }}
            </p>
          </div>
          <button
            class="shrink-0 inline-flex items-center gap-2 rounded-lg border border-danger-300 dark:border-danger-800 bg-white dark:bg-surface-900 px-3.5 py-2 text-sm font-medium text-danger-600 dark:text-danger-400 hover:bg-danger-50 dark:hover:bg-danger-950/40 transition-colors"
            @click="showDeleteConfirm = true"
          >
            <Trash2 class="size-4" />
            {{ $t('dashboard.settings.general.delete') }}
          </button>
        </div>

        <!-- Delete confirmation -->
        <Transition
          enter-active-class="transition-all duration-200"
          leave-active-class="transition-all duration-200"
          enter-from-class="opacity-0 -translate-y-2"
          leave-to-class="opacity-0 -translate-y-2"
        >
          <div v-if="showDeleteConfirm" class="mt-5 rounded-lg border border-danger-200 dark:border-danger-800 bg-danger-50/50 dark:bg-danger-950/30 px-4 py-4 space-y-3">
            <p class="text-sm text-surface-700 dark:text-surface-300">
              <i18n-t keypath="dashboard.settings.general.confirmDeletePrompt" tag="span" scope="global">
                <template #name><strong class="text-surface-900 dark:text-surface-100 font-semibold">{{ activeOrg?.name }}</strong></template>
              </i18n-t>
            </p>
            <input
              v-model="deleteConfirmText"
              type="text"
              class="w-full rounded-lg border border-danger-300 dark:border-danger-700 bg-white dark:bg-surface-800 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-danger-500 focus:border-danger-500 transition-colors"
              :placeholder="activeOrg?.name"
            />
            <div class="flex items-center gap-2">
              <button
                :disabled="!canConfirmDelete || isDeleting"
                class="inline-flex items-center gap-2 rounded-lg bg-danger-600 px-4 py-2 text-sm font-medium text-white hover:bg-danger-700 transition-colors disabled:opacity-50"
                @click="handleDeleteOrg"
              >
                <Loader2 v-if="isDeleting" class="size-4 animate-spin" />
                <Trash2 v-else class="size-4" />
                {{ isDeleting ? $t('dashboard.actions.deleting') : $t('dashboard.settings.general.permanentlyDelete') }}
              </button>
              <button
                class="rounded-lg px-4 py-2 text-sm font-medium text-surface-600 dark:text-surface-400 hover:text-surface-900 dark:hover:text-surface-100 transition-colors"
                @click="showDeleteConfirm = false; deleteConfirmText = ''"
              >
                {{ $t('dashboard.settings.general.cancel') }}
              </button>
            </div>
            <div v-if="deleteError" class="text-sm text-danger-600 dark:text-danger-400">
              {{ deleteError }}
            </div>
          </div>
        </Transition>
      </div>
    </section>

    <!-- Read-only notice for non-admin users -->
    <div v-if="!canUpdateOrg && !permissionLoading" class="mt-6 rounded-lg bg-surface-50 dark:bg-surface-800/50 border border-surface-200 dark:border-surface-800 px-4 py-3 text-sm text-surface-500 dark:text-surface-400">
      {{ $t('dashboard.settings.general.noPermission') }}
    </div>

    <ImageEditor v-bind="editorBindings" @close="cancelEdit" @apply="applyEdit" />
  </div>
</template>
