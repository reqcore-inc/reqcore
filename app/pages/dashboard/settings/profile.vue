<script setup lang="ts">
import type { Component } from 'vue'
import {
  UserRound, Camera, Crop, Trash2, Loader2, Save, Check, ExternalLink, Link2, Eye, EyeOff,
  Github, Globe, Instagram, Linkedin, Twitter, AlignLeft, Sparkles, AlertTriangle, Lock,
} from 'lucide-vue-next'
import {
  MEMBER_PROFILE_LIMITS, MEMBER_PROFILE_LINK_META, MEMBER_PROFILE_LINK_TYPES,
  normalizeMemberProfileLink, normalizeMemberProfileLinks, isValidMemberProfileHandle,
  type MemberProfileLinkType, type PublicTeamMember,
} from '~~/shared/member-profile'
import { careerThemeStyle } from '~/utils/careerTheme'
import type { ImageEditorOptions } from '~/composables/useImageEditor'

/**
 * Settings → My profile: the signed-in user's public profile in the active
 * org — see shared/member-profile.ts. Everything here is the person's own;
 * an admin edits the framing of the team block in the career page builder,
 * never the cards.
 */
definePageMeta({})

const { t } = useI18n()
const { track } = useTrack()
const { allowed: canManageCareerPage } = usePermission({ organization: ['update'] })

useSeoMeta({
  title: () => t('dashboard.settings.profile.seoTitle'),
  description: () => t('dashboard.settings.profile.seoDescription'),
})

const requestURL = useRequestURL()

const memberProfile = useMemberProfile()
// Awaited so the server renders the filled-in form and the client hydrates
// the same markup; seeding from a watcher would leave SSR with empty fields.
await memberProfile.ready
const {
  status, profile, user, org, careerPage, theme, publicPath, avatarPreview,
  save, uploadAvatar, removeAvatar,
} = memberProfile

const orgName = computed(() => org.value?.name ?? '')

// ─────────────────────────────────────────────
// Form state — seeded from the payload, compared against it for "dirty".
// ─────────────────────────────────────────────
const form = reactive({
  handle: '',
  title: '',
  about: '',
  links: Object.fromEntries(MEMBER_PROFILE_LINK_TYPES.map((k) => [k, ''])) as Record<MemberProfileLinkType, string>,
  visible: true,
})

function seed() {
  const p = profile.value
  if (!p) return
  form.handle = p.handle
  form.title = p.title ?? ''
  form.about = p.about ?? ''
  for (const type of MEMBER_PROFILE_LINK_TYPES) form.links[type] = ''
  for (const link of p.links) form.links[link.type] = link.url
  form.visible = p.visible
}
watch(profile, seed, { immediate: true })

const linksArray = computed(() =>
  MEMBER_PROFILE_LINK_TYPES.map((type) => ({ type, url: form.links[type].trim() })).filter((l) => l.url))

const baseline = computed(() => JSON.stringify({
  handle: profile.value?.handle ?? '',
  title: profile.value?.title ?? '',
  about: profile.value?.about ?? '',
  links: normalizeMemberProfileLinks(profile.value?.links ?? []),
  visible: profile.value?.visible ?? true,
}))
const current = computed(() => JSON.stringify({
  handle: form.handle.trim().toLowerCase(),
  title: form.title.trim() || '',
  about: form.about.trim() || '',
  links: normalizeMemberProfileLinks(linksArray.value),
  visible: form.visible,
}))
const dirty = computed(() => !!profile.value && (current.value !== baseline.value || !profile.value.exists))

// ── Validation (inline, mirrors the server schema) ──
const handleValue = computed(() => form.handle.trim().toLowerCase())
const handleError = computed(() =>
  handleValue.value && !isValidMemberProfileHandle(handleValue.value) ? t('dashboard.settings.profile.errHandle') : '')
function linkError(type: MemberProfileLinkType): string {
  const raw = form.links[type].trim()
  if (!raw) return ''
  return normalizeMemberProfileLink(type, raw) ? '' : t('dashboard.settings.profile.errLink', { label: MEMBER_PROFILE_LINK_META[type].label })
}
// The rich editor has no `maxlength` to lean on, so the cap the server enforces
// has to be checked here or a long story fails on save with a raw Zod message.
const aboutError = computed(() =>
  form.about.length > MEMBER_PROFILE_LIMITS.about
    ? t('dashboard.settings.profile.errAboutLong', { max: MEMBER_PROFILE_LIMITS.about })
    : '')
const hasErrors = computed(() => !!handleError.value || !handleValue.value || !!aboutError.value || MEMBER_PROFILE_LINK_TYPES.some((k) => !!linkError(k)))

const LINK_ICONS: Record<MemberProfileLinkType, Component> = {
  linkedin: Linkedin, github: Github, x: Twitter, instagram: Instagram, website: Globe,
}

// ─────────────────────────────────────────────
// Save
// ─────────────────────────────────────────────
const saving = ref(false)
const savedFlash = ref(false)
const saveError = ref('')

async function onSave() {
  if (saving.value || hasErrors.value) return
  saving.value = true
  saveError.value = ''
  try {
    await save({
      handle: handleValue.value,
      title: form.title.trim() || null,
      about: form.about.trim() || null,
      links: linksArray.value,
      visible: form.visible,
    })
    track('member_profile_saved', { visible: form.visible, has_about: !!form.about.trim(), links: linksArray.value.length })
    savedFlash.value = true
    setTimeout(() => { savedFlash.value = false }, 3000)
  } catch (err: unknown) {
    const fetchErr = err as { data?: { statusMessage?: string; message?: string }; message?: string }
    saveError.value = fetchErr.data?.statusMessage ?? fetchErr.data?.message ?? fetchErr.message ?? t('dashboard.settings.profile.errSave')
  } finally {
    saving.value = false
  }
}

// ─────────────────────────────────────────────
// Portrait — cropped square in the editor, uploaded from inside it.
// ─────────────────────────────────────────────
const fileInput = ref<HTMLInputElement | null>(null)
const avatarBusy = ref(false)
const avatarError = ref('')
const {
  bindings: editorBindings, edit: editImage, editUrl: editImageUrl,
  apply: applyEdit, cancel: cancelEdit, loadingSource,
} = useImageEditor()

function editorOptions(): ImageEditorOptions {
  return {
    title: t('dashboard.settings.profile.cropTitle'),
    description: t('dashboard.settings.profile.cropBody'),
    aspects: [IMAGE_ASPECTS.square],
    outputMaxPx: 1280,
    outputMaxBytes: 6 * 1024 * 1024,
    applyLabel: t('dashboard.settings.profile.cropApply'),
    submit: async (file: File) => {
      await uploadAvatar(file)
      track('member_profile_avatar_uploaded')
    },
  }
}

async function onFileChange(e: Event) {
  const el = e.target as HTMLInputElement
  const file = el.files?.[0]
  el.value = ''
  if (!file) return
  avatarError.value = ''
  if (!EDITABLE_IMAGE_TYPES.includes(file.type)) { avatarError.value = t('dashboard.settings.profile.errImageType'); return }
  if (file.size > MEMBER_PROFILE_LIMITS.avatarUploadMaxBytes) { avatarError.value = t('dashboard.settings.profile.errImageSize'); return }
  await editImage(file, editorOptions())
}

/** Re-crop the portrait already stored (own uploads only — the account image is cross-origin). */
async function recrop() {
  const url = profile.value?.avatarUrl
  if (!url || loadingSource.value) return
  avatarError.value = ''
  try {
    await editImageUrl(url, { ...editorOptions(), fileName: 'portrait' })
  } catch (err: unknown) {
    avatarError.value = err instanceof Error ? err.message : t('dashboard.settings.profile.errUpload')
  }
}

async function onRemoveAvatar() {
  if (avatarBusy.value) return
  avatarBusy.value = true
  avatarError.value = ''
  try {
    await removeAvatar()
  } catch (err: unknown) {
    const fetchErr = err as { data?: { statusMessage?: string }; message?: string }
    avatarError.value = fetchErr.data?.statusMessage ?? fetchErr.message ?? t('dashboard.settings.profile.errRemove')
  } finally {
    avatarBusy.value = false
  }
}

// ─────────────────────────────────────────────
// Live preview — the card as the team section will draw it.
// ─────────────────────────────────────────────
const previewMember = computed<PublicTeamMember>(() => ({
  handle: handleValue.value || 'you',
  name: user.value?.name ?? '',
  title: form.title.trim() || null,
  avatar: avatarPreview.value,
  links: normalizeMemberProfileLinks(linksArray.value),
  hasAbout: !!form.about.trim(),
}))
const previewStyle = computed(() => careerThemeStyle(theme.value))

// ─────────────────────────────────────────────
// Where the profile stands right now.
// ─────────────────────────────────────────────
type Standing = 'locked' | 'disabled' | 'unsaved' | 'hidden' | 'noblock' | 'live'
const standing = computed<Standing>(() => {
  const page = careerPage.value
  if (!page) return 'unsaved'
  if (!page.canUse) return 'locked'
  if (!page.enabled) return 'disabled'
  if (!profile.value?.exists) return 'unsaved'
  if (!profile.value.visible) return 'hidden'
  if (!page.teamSectionLive) return 'noblock'
  return 'live'
})
const siteOrigin = computed(() => requestURL.origin)

const btnCls = 'inline-flex items-center gap-1.5 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-3 py-1.5 text-xs font-medium text-surface-700 dark:text-surface-200 hover:bg-surface-50 dark:hover:bg-surface-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
</script>

<template>
  <div class="mx-auto max-w-5xl">
    <!-- Page title -->
    <div class="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 class="text-lg font-semibold text-surface-900 dark:text-surface-50">
          {{ $t('dashboard.settings.profile.title') }}
        </h1>
        <p class="mt-0.5 text-sm text-surface-500 dark:text-surface-400">
          {{ $t('dashboard.settings.profile.subtitle', { org: orgName }) }}
        </p>
      </div>
      <a
        v-if="standing === 'live' && publicPath"
        :href="publicPath"
        target="_blank"
        rel="noopener"
        class="inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 no-underline hover:underline dark:text-brand-400"
      >
        {{ $t('dashboard.settings.profile.viewPublic') }}
        <ExternalLink class="size-3.5" />
      </a>
    </div>

    <div v-if="status === 'pending' && !profile" class="space-y-4">
      <div v-for="i in 3" :key="i" class="h-40 animate-pulse rounded-xl bg-surface-100 dark:bg-surface-800" />
    </div>

    <div v-else class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
      <!-- ── Editor ──────────────────────────────────────── -->
      <div class="min-w-0 space-y-6">
        <!-- Standing banner -->
        <div
          v-if="standing !== 'live'"
          class="flex items-start gap-3 rounded-xl border px-4 py-3 text-sm"
          :class="standing === 'noblock' || standing === 'disabled' || standing === 'locked'
            ? 'border-warning-200 bg-warning-50 text-warning-800 dark:border-warning-900 dark:bg-warning-950/40 dark:text-warning-300'
            : 'border-surface-200 bg-surface-50 text-surface-600 dark:border-surface-800 dark:bg-surface-900 dark:text-surface-300'"
        >
          <Lock v-if="standing === 'locked'" class="mt-0.5 size-4 shrink-0" />
          <AlertTriangle v-else-if="standing === 'noblock' || standing === 'disabled'" class="mt-0.5 size-4 shrink-0" />
          <EyeOff v-else-if="standing === 'hidden'" class="mt-0.5 size-4 shrink-0" />
          <Sparkles v-else class="mt-0.5 size-4 shrink-0" />
          <div class="min-w-0 flex-1">
            <template v-if="standing === 'locked'">{{ $t('dashboard.settings.profile.careerPageLocked') }}</template>
            <template v-else-if="standing === 'disabled'">{{ $t('dashboard.settings.profile.careerPageDisabled') }}</template>
            <template v-else-if="standing === 'hidden'">{{ $t('dashboard.settings.profile.hiddenNote') }}</template>
            <template v-else-if="standing === 'noblock'">
              {{ $t('dashboard.settings.profile.teamBlockMissing') }}
              <NuxtLink v-if="canManageCareerPage" :to="$localePath('/dashboard/settings/career-page')" class="ml-1 font-medium underline underline-offset-2">
                {{ $t('dashboard.settings.profile.openBuilder') }}
              </NuxtLink>
              <span v-else class="ml-1">{{ $t('dashboard.settings.profile.askAdmin') }}</span>
            </template>
            <template v-else>{{ $t('dashboard.settings.profile.unsavedNote') }}</template>
          </div>
        </div>

        <!-- Portrait -->
        <section class="card overflow-hidden">
          <div class="flex items-center gap-3 border-b border-surface-200 px-4 py-4 dark:border-surface-800 sm:px-6">
            <div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-950 dark:text-brand-400">
              <Camera class="size-5" />
            </div>
            <div>
              <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.settings.profile.portraitTitle') }}</h2>
              <p class="text-sm text-surface-500 dark:text-surface-400">{{ $t('dashboard.settings.profile.portraitBody') }}</p>
            </div>
          </div>
          <div class="flex flex-col gap-5 px-4 py-5 sm:flex-row sm:items-center sm:px-6">
            <UserAvatar
              :src="avatarPreview"
              :name="user?.name"
              size="xl"
              ring="ring-2 ring-surface-200 dark:ring-surface-700"
            />
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <button type="button" :class="btnCls" :disabled="avatarBusy" @click="fileInput?.click()">
                  <Camera class="size-3.5" />
                  {{ profile?.hasAvatar ? $t('dashboard.settings.profile.replace') : $t('dashboard.settings.profile.upload') }}
                </button>
                <input ref="fileInput" type="file" accept="image/png,image/jpeg,image/webp" class="hidden" @change="onFileChange">
                <button v-if="profile?.hasAvatar" type="button" :class="btnCls" :disabled="avatarBusy || loadingSource" @click="recrop">
                  <Loader2 v-if="loadingSource" class="size-3.5 animate-spin" />
                  <Crop v-else class="size-3.5" />
                  {{ $t('dashboard.settings.profile.crop') }}
                </button>
                <button
                  v-if="profile?.hasAvatar"
                  type="button"
                  class="inline-flex items-center gap-1 px-1 text-xs text-surface-400 hover:text-danger-600 disabled:opacity-50"
                  :disabled="avatarBusy"
                  @click="onRemoveAvatar"
                >
                  <Loader2 v-if="avatarBusy" class="size-3 animate-spin" />
                  <Trash2 v-else class="size-3" />
                  {{ $t('dashboard.settings.profile.remove') }}
                </button>
              </div>
              <p class="mt-2 text-xs text-surface-400 dark:text-surface-500">
                {{ profile?.hasAvatar || !avatarPreview ? $t('dashboard.settings.profile.uploadHint') : $t('dashboard.settings.profile.usingAccountImage') }}
              </p>
              <p v-if="avatarError" class="mt-2 text-xs text-danger-600">{{ avatarError }}</p>
            </div>
          </div>
        </section>

        <!-- Name, title, URL -->
        <section class="card overflow-hidden">
          <div class="flex items-center gap-3 border-b border-surface-200 px-4 py-4 dark:border-surface-800 sm:px-6">
            <div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-surface-100 text-surface-600 dark:bg-surface-800 dark:text-surface-400">
              <UserRound class="size-5" />
            </div>
            <div>
              <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.settings.profile.basicsTitle') }}</h2>
              <p class="text-sm text-surface-500 dark:text-surface-400">{{ $t('dashboard.settings.profile.basicsBody') }}</p>
            </div>
          </div>
          <div class="space-y-5 px-4 py-5 sm:px-6">
            <div>
              <label class="mb-1.5 block text-sm font-medium text-surface-700 dark:text-surface-300">{{ $t('dashboard.settings.profile.name') }}</label>
              <div class="flex items-center gap-3">
                <div class="min-w-0 flex-1 rounded-lg border border-surface-200 bg-surface-50 px-3 py-2 text-sm text-surface-700 dark:border-surface-700 dark:bg-surface-800/50 dark:text-surface-300">
                  {{ user?.name }}
                </div>
                <NuxtLink :to="$localePath('/dashboard/settings/account')" class="shrink-0 text-xs font-medium text-brand-600 no-underline hover:underline dark:text-brand-400">
                  {{ $t('dashboard.settings.profile.editName') }}
                </NuxtLink>
              </div>
            </div>

            <div>
              <label for="profile-title" class="mb-1.5 flex items-baseline justify-between text-sm font-medium text-surface-700 dark:text-surface-300">
                <span>{{ $t('dashboard.settings.profile.jobTitle') }}</span>
                <span class="text-3xs font-normal tabular-nums text-surface-400">{{ form.title.length }}/{{ MEMBER_PROFILE_LIMITS.title }}</span>
              </label>
              <input id="profile-title" v-model="form.title" type="text" :maxlength="MEMBER_PROFILE_LIMITS.title" class="input" :placeholder="$t('dashboard.settings.profile.phJobTitle')">
            </div>

            <div>
              <label for="profile-handle" class="mb-1.5 block text-sm font-medium text-surface-700 dark:text-surface-300">{{ $t('dashboard.settings.profile.handle') }}</label>
              <div class="flex rounded-lg border border-surface-200 bg-white focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500 dark:border-surface-700 dark:bg-surface-800" :class="handleError && 'border-danger-400'">
                <span class="hidden max-w-[55%] items-center truncate rounded-l-lg border-r border-surface-200 bg-surface-50 px-3 text-xs text-surface-400 dark:border-surface-700 dark:bg-surface-800/60 sm:flex">
                  {{ siteOrigin }}{{ careerPage?.path }}/team/
                </span>
                <input
                  id="profile-handle"
                  v-model="form.handle"
                  type="text"
                  autocapitalize="none"
                  autocorrect="off"
                  spellcheck="false"
                  :maxlength="MEMBER_PROFILE_LIMITS.handleMax"
                  class="min-w-0 flex-1 bg-transparent px-3 py-2 font-mono text-sm text-surface-900 focus:outline-none dark:text-surface-100"
                  @input="form.handle = form.handle.toLowerCase()"
                >
              </div>
              <p class="mt-1.5 text-xs" :class="handleError ? 'text-danger-600' : 'text-surface-400 dark:text-surface-500'">
                {{ handleError || $t('dashboard.settings.profile.handleHint') }}
              </p>
            </div>
          </div>
        </section>

        <!-- About -->
        <section class="card overflow-hidden">
          <div class="flex items-center gap-3 border-b border-surface-200 px-4 py-4 dark:border-surface-800 sm:px-6">
            <div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-surface-100 text-surface-600 dark:bg-surface-800 dark:text-surface-400">
              <AlignLeft class="size-5" />
            </div>
            <div>
              <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.settings.profile.aboutTitle') }}</h2>
              <p class="text-sm text-surface-500 dark:text-surface-400">{{ $t('dashboard.settings.profile.aboutBody') }}</p>
            </div>
          </div>
          <div class="px-4 py-5 sm:px-6">
            <!-- A `<label for>` cannot name a contenteditable, so the field is
                 pointed at the label text — not the whole row, which would read
                 the character count out as part of the name. -->
            <div class="mb-1.5 flex items-baseline justify-between text-sm font-medium text-surface-700 dark:text-surface-300">
              <span id="profile-about-label">{{ $t('dashboard.settings.profile.aboutLabel') }}</span>
              <span
                class="text-3xs font-normal tabular-nums"
                :class="aboutError ? 'text-danger-600 dark:text-danger-400' : 'text-surface-400'"
              >{{ form.about.length }}/{{ MEMBER_PROFILE_LIMITS.about }}</span>
            </div>
            <MarkdownEditor
              id="profile-about"
              v-model="form.about"
              labelledby="profile-about-label"
              :min-rows="9"
              :status="aboutError ? 'invalid' : null"
              :placeholder="$t('dashboard.settings.profile.phAbout', { org: orgName })"
            />
            <p v-if="aboutError" class="mt-1.5 text-xs font-medium text-danger-600 dark:text-danger-400">{{ aboutError }}</p>
            <p v-else class="mt-1.5 text-xs text-surface-400 dark:text-surface-500">{{ $t('dashboard.settings.profile.aboutHint') }}</p>
          </div>
        </section>

        <!-- Links -->
        <section class="card overflow-hidden">
          <div class="flex items-center gap-3 border-b border-surface-200 px-4 py-4 dark:border-surface-800 sm:px-6">
            <div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-surface-100 text-surface-600 dark:bg-surface-800 dark:text-surface-400">
              <Link2 class="size-5" />
            </div>
            <div>
              <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.settings.profile.linksTitle') }}</h2>
              <p class="text-sm text-surface-500 dark:text-surface-400">{{ $t('dashboard.settings.profile.linksBody') }}</p>
            </div>
          </div>
          <div class="space-y-4 px-4 py-5 sm:space-y-3 sm:px-6">
            <div v-for="type in MEMBER_PROFILE_LINK_TYPES" :key="type">
              <label :for="`profile-link-${type}`" class="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                <!-- `sm:contents` hands the icon and the label back to the row flex box on wider screens. -->
                <span class="flex items-center gap-2 sm:contents">
                  <span class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-surface-200 bg-surface-50 text-surface-500 dark:border-surface-700 dark:bg-surface-800 dark:text-surface-400">
                    <component :is="LINK_ICONS[type]" class="size-4" />
                  </span>
                  <span class="text-sm font-medium text-surface-700 dark:text-surface-300 sm:w-20 sm:shrink-0">{{ MEMBER_PROFILE_LINK_META[type].label }}</span>
                </span>
                <input
                  :id="`profile-link-${type}`"
                  v-model="form.links[type]"
                  type="url"
                  inputmode="url"
                  autocapitalize="none"
                  spellcheck="false"
                  :maxlength="MEMBER_PROFILE_LIMITS.linkUrl"
                  :class="['input', linkError(type) && 'border-danger-400']"
                  class="min-w-0 font-mono text-xs"
                  :placeholder="MEMBER_PROFILE_LINK_META[type].placeholder"
                >
              </label>
              <p v-if="linkError(type)" class="mt-1 text-xs text-danger-600 sm:ml-[6.75rem]">{{ linkError(type) }}</p>
            </div>
          </div>
        </section>

        <!-- Visibility + save -->
        <section class="card overflow-hidden">
          <div class="flex items-center gap-3 border-b border-surface-200 px-4 py-4 dark:border-surface-800 sm:px-6">
            <div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-surface-100 text-surface-600 dark:bg-surface-800 dark:text-surface-400">
              <Eye class="size-5" />
            </div>
            <div>
              <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.settings.profile.visibilityTitle') }}</h2>
              <p class="text-sm text-surface-500 dark:text-surface-400">{{ $t('dashboard.settings.profile.visibilityBody', { org: orgName }) }}</p>
            </div>
          </div>
          <div class="space-y-5 px-4 py-5 sm:px-6">
            <label class="flex cursor-pointer items-center justify-between gap-4">
              <span>
                <span class="block text-sm font-medium text-surface-800 dark:text-surface-200">{{ $t('dashboard.settings.profile.showOnCareerPage') }}</span>
                <span class="block text-xs text-surface-500 dark:text-surface-400">{{ $t('dashboard.settings.profile.showOnCareerPageHint') }}</span>
              </span>
              <button
                type="button"
                role="switch"
                :aria-checked="form.visible"
                class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors"
                :class="form.visible ? 'bg-brand-600' : 'bg-surface-300 dark:bg-surface-700'"
                @click="form.visible = !form.visible"
              >
                <span class="inline-block size-5 transform rounded-full bg-white shadow transition-transform" :class="form.visible ? 'translate-x-5' : 'translate-x-0.5'" />
              </button>
            </label>

            <div class="flex flex-wrap items-center gap-3 border-t border-surface-100 pt-5 dark:border-surface-800">
              <button
                type="button"
                :disabled="saving || !dirty || hasErrors"
                class="btn btn-primary"
                @click="onSave"
              >
                <Loader2 v-if="saving" class="size-4 animate-spin" />
                <Save v-else class="size-4" />
                {{ saving ? $t('dashboard.actions.saving') : $t('dashboard.settings.profile.save') }}
              </button>
              <Transition enter-active-class="transition-opacity duration-300" leave-active-class="transition-opacity duration-300" enter-from-class="opacity-0" leave-to-class="opacity-0">
                <span v-if="savedFlash" class="flex items-center gap-1.5 text-sm font-medium text-success-600 dark:text-success-400">
                  <Check class="size-4" />
                  {{ $t('dashboard.settings.profile.saved') }}
                </span>
                <span v-else-if="dirty" class="text-xs text-surface-400">{{ $t('dashboard.settings.profile.unsavedChanges') }}</span>
              </Transition>
            </div>
            <div v-if="saveError" class="rounded-lg border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700 dark:border-danger-900 dark:bg-danger-950/40 dark:text-danger-400">
              {{ saveError }}
            </div>
          </div>
        </section>
      </div>

      <!-- ── Preview rail ────────────────────────────────── -->
      <aside class="min-w-0 lg:sticky lg:top-6">
        <div class="card p-4">
          <div class="mb-3 flex items-center justify-between">
            <div>
              <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.settings.profile.previewTitle') }}</h2>
              <p class="text-xs text-surface-500 dark:text-surface-400">{{ $t('dashboard.settings.profile.previewBody') }}</p>
            </div>
            <span
              class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-3xs font-semibold uppercase tracking-wide"
              :class="standing === 'live'
                ? 'bg-success-50 text-success-700 dark:bg-success-950/40 dark:text-success-400'
                : 'bg-surface-100 text-surface-500 dark:bg-surface-800 dark:text-surface-400'"
            >
              <span class="size-1.5 rounded-full" :class="standing === 'live' ? 'bg-success-500' : 'bg-surface-400'" />
              {{ standing === 'live' ? $t('dashboard.settings.profile.statusLive')
                : standing === 'unsaved' ? $t('dashboard.settings.profile.statusUnsaved')
                  : standing === 'hidden' ? $t('dashboard.settings.profile.statusHidden')
                    : $t('dashboard.settings.profile.statusNotOnPage') }}
            </span>
          </div>
          <div class="cs rounded-xl bg-[var(--cs-bg-alt)] p-4" :style="[previewStyle, { fontFamily: 'var(--cs-font-body)' }]">
            <CareerSiteTeamMemberCard :member="previewMember" :to="publicPath" inert />
          </div>
          <p v-if="publicPath" class="mt-3 truncate text-2xs text-surface-400" :title="publicPath">
            {{ siteOrigin }}{{ careerPage?.path }}/team/{{ handleValue || '…' }}
          </p>
        </div>
      </aside>
    </div>

    <ImageEditor v-bind="editorBindings" @close="cancelEdit" @apply="applyEdit" />
  </div>
</template>
