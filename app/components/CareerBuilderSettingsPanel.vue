<script setup lang="ts">
import { Loader2, Lock, Check, Palette } from 'lucide-vue-next'

const { t } = useI18n()

/**
 * Right rail "Settings" tab: things that live outside the draft and save on
 * their own — the live switch and the public URL. The logo lives under Design.
 *
 * The live switch starts off: a page goes online when the org publishes it, so
 * this is the manual override in both directions — take a live page down, or
 * put one up without publishing.
 */
const props = defineProps<{
  enabled: boolean
  slug: string | null
  orgSlug: string | null
  orgName: string
  canManage: boolean
  saving: boolean
  onSave: (payload: { enabled?: boolean; slug?: string | null }) => Promise<void>
}>()
const emit = defineEmits<{ design: [] }>()

const localePath = useLocalePath()
const inputCls = 'min-w-0 flex-1 bg-transparent py-2 pr-2.5 text-sm font-mono text-surface-900 dark:text-surface-100 placeholder:text-surface-400 focus:outline-none disabled:opacity-60'

const slugDraft = ref(props.slug ?? '')
watch(() => props.slug, (v) => { slugDraft.value = v ?? '' })
const normalizedSlug = computed(() => slugDraft.value.trim().toLowerCase())
const slugValid = computed(() => {
  const v = normalizedSlug.value
  return v === '' || (v.length >= 3 && v.length <= 60 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v))
})
const slugDirty = computed(() => (normalizedSlug.value || null) !== (props.slug ?? null))
const slugError = ref('')
const slugSaved = ref(false)

async function saveSlug() {
  if (!slugValid.value || !slugDirty.value) return
  slugError.value = ''
  try {
    await props.onSave({ slug: normalizedSlug.value || null })
    slugSaved.value = true
    setTimeout(() => { slugSaved.value = false }, 2000)
  } catch (err: unknown) {
    const fetchErr = err as { data?: { statusMessage?: string }; message?: string }
    slugError.value = fetchErr.data?.statusMessage ?? fetchErr.message ?? t('dashboard.careerBuilder.settings.errSave')
  }
}

async function toggleEnabled() {
  await props.onSave({ enabled: !props.enabled })
}

</script>

<template>
  <div class="space-y-5 p-4">
    <!-- Live switch -->
    <section class="rounded-xl border border-surface-200 dark:border-surface-800 px-4 py-3.5">
      <label class="flex cursor-pointer items-center justify-between gap-4">
        <div>
          <p class="text-sm font-medium text-surface-900 dark:text-surface-100">{{ $t('dashboard.careerBuilder.settings.pageLive') }}</p>
          <p class="text-xs text-surface-500 dark:text-surface-400">{{ enabled ? $t('dashboard.careerBuilder.settings.pageLiveHint') : $t('dashboard.careerBuilder.settings.pageLiveOffHint') }}</p>
        </div>
        <button
          type="button"
          role="switch"
          :aria-checked="enabled"
          :disabled="!canManage || saving"
          class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50"
          :class="enabled ? 'bg-brand-600' : 'bg-surface-300 dark:bg-surface-700'"
          @click="toggleEnabled"
        >
          <span class="inline-block size-5 transform rounded-full bg-white shadow transition-transform" :class="enabled ? 'translate-x-5' : 'translate-x-0.5'" />
        </button>
      </label>
    </section>

    <!-- Web address -->
    <section>
      <p class="mb-1.5 text-xs font-medium text-surface-700 dark:text-surface-300">{{ $t('dashboard.careerBuilder.settings.webAddress') }}</p>
      <div
        class="flex items-center overflow-hidden rounded-lg border bg-white dark:bg-surface-800 transition-colors focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500"
        :class="slugValid ? 'border-surface-200 dark:border-surface-700' : 'border-danger-400'"
      >
        <span class="select-none whitespace-nowrap py-2 pl-2.5 pr-0.5 text-sm text-surface-400">/career/</span>
        <input v-model="slugDraft" type="text" maxlength="60" :placeholder="orgSlug ?? 'your-company'" :disabled="!canManage" :class="inputCls" @keydown.enter.prevent="saveSlug">
      </div>
      <p v-if="!slugValid" class="mt-1 text-2xs text-danger-600">{{ $t('dashboard.careerBuilder.settings.slugHint') }}</p>
      <p v-else-if="slugError" class="mt-1 text-2xs text-danger-600">{{ slugError }}</p>
      <p v-else class="mt-1 text-2xs text-surface-400">Leave blank to use <span class="font-mono">{{ orgSlug }}</span>.</p>
      <div class="mt-2 flex items-center gap-2">
        <button
          type="button"
          :disabled="!canManage || saving || !slugValid || !slugDirty"
          class="inline-flex items-center gap-1.5 rounded-lg bg-surface-900 dark:bg-white px-3 py-1.5 text-xs font-medium text-white dark:text-surface-900 hover:opacity-90 disabled:opacity-40 transition"
          @click="saveSlug"
        >
          <Loader2 v-if="saving" class="size-3.5 animate-spin" />
          {{ $t('dashboard.careerBuilder.settings.saveAddress') }}
        </button>
        <span v-if="slugSaved" class="inline-flex items-center gap-1 text-xs text-success-600"><Check class="size-3.5" /> {{ $t('dashboard.careerBuilder.settings.saved') }}</span>
      </div>
    </section>

    <!-- Custom domain (ee) -->
    <EeComponent name="CareerDomainSettings" :can-manage="canManage" :fallback-path="`/career/${slug || orgSlug || ''}`" />

    <!-- Logo pointer -->
    <button
      type="button"
      class="flex w-full items-start gap-2 rounded-lg border border-dashed border-surface-200 dark:border-surface-700 px-3 py-2.5 text-left transition-colors hover:bg-surface-50 dark:hover:bg-surface-800"
      @click="emit('design')"
    >
      <Palette class="mt-0.5 size-3.5 shrink-0 text-surface-400" />
      <span class="text-2xs leading-snug text-surface-500 dark:text-surface-400">
        Looking for your logo? It lives under the <span class="font-medium text-brand-600 dark:text-brand-400">{{ $t('dashboard.careerBuilder.settings.designTab') }}</span> tab, together with colours and typography.
      </span>
    </button>

    <div class="flex items-start gap-2 rounded-lg bg-surface-50 dark:bg-surface-800/50 px-3 py-2.5">
      <Lock class="mt-0.5 size-3.5 shrink-0 text-surface-400" />
      <p class="text-2xs leading-snug text-surface-500 dark:text-surface-400">
        Your company name ({{ orgName }}) comes from your
        <NuxtLink :to="localePath('/dashboard/settings/general')" class="font-medium text-brand-600 dark:text-brand-400 hover:underline no-underline">{{ $t('dashboard.careerBuilder.settings.orgProfile') }}</NuxtLink>.
      </p>
    </div>
  </div>
</template>
