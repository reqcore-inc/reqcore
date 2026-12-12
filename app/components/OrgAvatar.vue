<script setup lang="ts">
/**
 * The organization's face, wherever the app names the workspace.
 *
 * Falls back to the initials of the org name rather than a generic building
 * icon: an org that has not uploaded a picture still gets something of its own,
 * and the switcher rows stay distinguishable at a glance.
 *
 * `object-contain`, never `cover` — the stored picture keeps its aspect ratio
 * (shared/organization-logo.ts), so a wordmark must be fitted, not cropped.
 */
import { memberInitials } from '~~/shared/member-profile'

const props = withDefaults(defineProps<{
  name?: string | null
  logo?: string | null
  size?: 'sm' | 'md' | 'lg'
}>(), { name: null, logo: null, size: 'md' })

const SIZES = {
  sm: { box: 'size-6 rounded-md', text: 'text-3xs' },
  md: { box: 'size-10 rounded-lg', text: 'text-sm' },
  lg: { box: 'size-24 rounded-2xl', text: 'text-2xl' },
} as const

const size = computed(() => SIZES[props.size])

// A broken URL must not leave an empty box: fall through to the initials.
const failed = ref(false)
watch(() => props.logo, () => { failed.value = false })
const src = computed(() => (failed.value ? null : props.logo))
</script>

<template>
  <div
    class="flex shrink-0 items-center justify-center overflow-hidden border border-surface-200 bg-white dark:border-surface-700 dark:bg-surface-800"
    :class="size.box"
  >
    <img v-if="src" :src="src" :alt="name ?? ''" class="size-full object-contain" @error="failed = true">
    <span v-else class="font-semibold text-surface-500 dark:text-surface-400" :class="size.text">
      {{ memberInitials(name ?? '') }}
    </span>
  </div>
</template>
