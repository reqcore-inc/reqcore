<script setup lang="ts">
/**
 * A person's face, wherever the app names them — the top bar, the account
 * page, the profile editor, the member list.
 *
 * The picture itself is resolved once per session by `useUserAvatar` (portrait
 * first, account image second), so this component only has to draw it. Without
 * one it falls back to initials rather than a generic person icon, the same way
 * [[OrgAvatar]] does for a workspace.
 */
import { memberInitials } from '~~/shared/member-profile'

const props = withDefaults(defineProps<{
  name?: string | null
  src?: string | null
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
  /** Ring utilities, so each surface can match its own background. */
  ring?: string
  /** `gradient` is the top bar's brand chip, `tint` the calmer flat fill. */
  tone?: 'gradient' | 'tint'
}>(), { name: null, src: null, size: 'md', ring: '', tone: 'tint' })

const SIZES = {
  xs: { box: 'size-7', text: 'text-2xs' },
  sm: { box: 'size-9', text: 'text-xs' },
  md: { box: 'size-10', text: 'text-sm' },
  lg: { box: 'size-16', text: 'text-lg' },
  xl: { box: 'size-28', text: 'text-3xl' },
} as const

const size = computed(() => SIZES[props.size])

// A portrait whose fetch fails must not leave an empty circle: fall through to
// the initials.
const failed = ref(false)
watch(() => props.src, () => { failed.value = false })
const src = computed(() => (failed.value ? null : props.src))
</script>

<template>
  <div
    class="flex shrink-0 items-center justify-center overflow-hidden rounded-full"
    :class="[
      size.box,
      ring,
      src
        ? 'bg-surface-100 dark:bg-surface-800'
        : tone === 'gradient'
          ? 'bg-gradient-to-br from-brand-500 to-brand-700 shadow-sm'
          : 'bg-brand-100 dark:bg-brand-900',
    ]"
  >
    <img v-if="src" :src="src" :alt="name ?? ''" class="size-full object-cover" @error="failed = true">
    <span
      v-else
      class="font-bold"
      :class="[size.text, tone === 'gradient' ? 'text-white' : 'text-brand-700 dark:text-brand-300']"
    >
      {{ memberInitials(name ?? '') }}
    </span>
  </div>
</template>
