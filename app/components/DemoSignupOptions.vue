<script setup lang="ts">
/**
 * The two ways out of the read-only demo into a real workspace: start free
 * (self-serve, one role, no card) or book a demo (how every paid plan starts).
 * No plan list and no price — paid plans are set up on the call.
 */
import { ArrowRight, CalendarCheck, Check, Cloud } from 'lucide-vue-next'

const props = withDefaults(defineProps<{
  compact?: boolean
  liftOnHover?: boolean
  onDark?: boolean
}>(), {
  compact: false,
  liftOnHover: true,
  onDark: false,
})

const emit = defineEmits<{
  (e: 'select'): void
}>()

const localePath = useLocalePath()
const { url: bookDemoUrl, trackClick: trackBookDemo } = useBookDemo()

const startFreeTo = computed(() => localePath({ path: '/auth/sign-up', query: { plan: 'free' } }))

const cardClass = computed(() => [
  'group relative flex items-start gap-3 rounded-lg border p-3 text-left no-underline transition-all duration-200 hover:shadow-lg',
  props.liftOnHover ? 'hover:-translate-y-px' : '',
  props.onDark ? 'bg-white/[0.04]' : 'bg-white dark:bg-surface-950',
])
const plainBorder = computed(() => props.onDark
  ? 'border-white/[0.08] hover:border-white/[0.16] hover:bg-white/[0.06]'
  : 'border-surface-200 hover:border-surface-300 dark:border-surface-800 dark:hover:border-surface-700')
const featuredBorder = computed(() => props.onDark
  ? 'border-brand-400/40 ring-1 ring-brand-400/20 hover:border-brand-300/60'
  : 'border-brand-300 shadow-brand-500/10 ring-1 ring-brand-100 hover:border-brand-400 dark:border-brand-700 dark:ring-brand-900/70')

const titleClass = computed(() => props.onDark ? 'text-white' : 'text-surface-950 dark:text-white')
const subClass = computed(() => props.onDark ? 'text-white/50' : 'text-surface-500 dark:text-surface-400')
const chipClass = computed(() => props.onDark ? 'bg-white/[0.06] text-white/65' : 'bg-surface-50 text-surface-600 dark:bg-surface-900 dark:text-surface-300')
const arrowClass = computed(() => props.onDark ? 'text-white/25' : 'text-surface-300')

function onBookDemo() {
  trackBookDemo('demo-workspace')
  emit('select')
}
</script>

<template>
  <div class="space-y-2">
    <!-- Start free -->
    <NuxtLink
      :to="startFreeTo"
      :class="[cardClass, plainBorder]"
      @click="emit('select')"
    >
      <div
        class="flex size-9 shrink-0 items-center justify-center rounded-lg"
        :class="props.onDark ? 'bg-white/[0.08] text-white/75' : 'bg-surface-100 text-surface-600 dark:bg-surface-900 dark:text-surface-300'"
      >
        <Cloud class="size-4" />
      </div>
      <div class="min-w-0 flex-1">
        <div class="flex min-w-0 items-center gap-2">
          <p class="truncate text-sm font-semibold" :class="titleClass">{{ $t('dashboard.demoBanner.startFree') }}</p>
          <span class="shrink-0 rounded-full px-1.5 py-0.5 text-3xs font-semibold" :class="props.onDark ? 'bg-white/[0.08] text-white/45' : 'bg-surface-100 text-surface-500 dark:bg-surface-900 dark:text-surface-400'">
            {{ $t('dashboard.demoBanner.noCard') }}
          </span>
        </div>
        <p class="mt-0.5 text-xs leading-5" :class="subClass">{{ $t('dashboard.demoBanner.startFreeSub') }}</p>
        <div v-if="!props.compact" class="mt-2 flex flex-wrap gap-1.5">
          <span class="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-2xs font-medium" :class="chipClass">
            <Check class="size-3 text-brand-500" />
            {{ $t('dashboard.demoBanner.chipOneRole') }}
          </span>
          <span class="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-2xs font-medium" :class="chipClass">
            <Check class="size-3 text-brand-500" />
            {{ $t('dashboard.demoBanner.chipUnlimitedApplicants') }}
          </span>
        </div>
      </div>
      <ArrowRight class="size-3.5 shrink-0 self-center transition-all group-hover:translate-x-0.5 group-hover:text-brand-500" :class="arrowClass" />
    </NuxtLink>

    <!-- Book a demo -->
    <a
      :href="bookDemoUrl('demo-workspace')"
      target="_blank"
      rel="noopener"
      :class="[cardClass, featuredBorder]"
      @click="onBookDemo"
    >
      <div class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-brand-500 to-violet-600 text-white shadow-sm shadow-brand-500/25">
        <CalendarCheck class="size-4" />
      </div>
      <div class="min-w-0 flex-1">
        <div class="flex min-w-0 items-center gap-2">
          <p class="truncate text-sm font-semibold" :class="titleClass">{{ $t('dashboard.demoBanner.bookDemo') }}</p>
          <span class="shrink-0 rounded-full px-1.5 py-0.5 text-3xs font-semibold" :class="props.onDark ? 'bg-brand-400/15 text-brand-200' : 'bg-brand-500/15 text-brand-700 dark:text-brand-300'">
            {{ $t('dashboard.demoBanner.forTeams') }}
          </span>
        </div>
        <p class="mt-0.5 text-xs leading-5" :class="subClass">{{ $t('dashboard.demoBanner.bookDemoSub') }}</p>
        <div v-if="!props.compact" class="mt-2 flex flex-wrap gap-1.5">
          <span class="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-2xs font-medium" :class="chipClass">
            <Check class="size-3 text-brand-500" />
            {{ $t('dashboard.demoBanner.chipMoreRoles') }}
          </span>
          <span class="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-2xs font-medium" :class="chipClass">
            <Check class="size-3 text-brand-500" />
            {{ $t('dashboard.demoBanner.chipUnlimitedAi') }}
          </span>
        </div>
      </div>
      <ArrowRight class="size-3.5 shrink-0 self-center transition-all group-hover:translate-x-0.5 group-hover:text-brand-500" :class="arrowClass" />
    </a>
  </div>
</template>
