<script setup lang="ts">
/**
 * Shown when opening a role would pass the plan's cap on roles open at once —
 * on Free that is one role at a time, closing it frees the slot.
 *
 * Rather than a dead-end error, it explains the cap and offers the one way
 * past it: booking a demo. Plans are not sold in-app, so there is nothing to
 * check out here. "Save as draft" lets the user keep their wizard work without
 * opening the role; it is hidden (`save-draft={false}`) when the role already
 * exists as a draft and there is nothing unsaved to rescue.
 */
import { X, ArrowRight, Loader2, FileEdit, Lock, CalendarCheck, Check } from 'lucide-vue-next'

const { t } = useI18n()
const { url: bookDemoUrl, trackClick: trackBookDemo } = useBookDemo()

const props = withDefaults(defineProps<{
  /** The plan's cap on roles open at once — one on Free. */
  limit: number
  /** Set while the wizard is saving the role as a draft. */
  savingDraft?: boolean
  /** Offer "save as draft" — false where the role is already a stored draft. */
  saveDraft?: boolean
}>(), { saveDraft: true })

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'save-draft'): void
}>()

const body = computed(() => t('dashboard.jobLimitUpsell.bodyConcurrent', props.limit))

const perks = computed(() => [
  t('dashboard.jobLimitUpsell.perkRoles'),
  t('dashboard.jobLimitUpsell.perkShortlists'),
  t('dashboard.jobLimitUpsell.perkMessaging'),
])

function onBookDemo() {
  trackBookDemo('job-limit-concurrent')
}
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div class="absolute inset-0 bg-black/50 backdrop-blur-[2px]" @click="emit('close')" />

      <div class="relative w-full max-w-lg overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-2xl dark:border-surface-800 dark:bg-surface-900">
        <!-- Accent line -->
        <div class="h-[3px] bg-gradient-to-r from-brand-400 via-violet-400 to-brand-500" />

        <!-- Header -->
        <div class="relative px-6 pt-6 pb-5">
          <button
            class="absolute right-4 top-4 rounded-md p-1 text-surface-400 transition-colors hover:bg-surface-100 hover:text-surface-700 dark:hover:bg-surface-800 dark:hover:text-surface-200"
            @click="emit('close')"
          >
            <X class="size-5" />
          </button>

          <div class="flex items-start gap-3.5">
            <div class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-violet-600 text-white shadow-sm shadow-brand-500/25">
              <Lock class="size-5" />
            </div>
            <div class="min-w-0">
              <h3 class="text-lg font-semibold text-surface-900 dark:text-surface-50">
                {{ $t('dashboard.jobLimitUpsell.title') }}
              </h3>
              <p class="mt-1 text-sm leading-relaxed text-surface-500 dark:text-surface-400">
                {{ body }}
              </p>
            </div>
          </div>
        </div>

        <!-- What a plan unlocks -->
        <div class="mx-6 rounded-xl border border-brand-200 bg-brand-50/50 p-4 dark:border-brand-800 dark:bg-brand-950/20">
          <p class="text-xs font-semibold uppercase tracking-wide text-brand-700 dark:text-brand-300">
            {{ $t('dashboard.jobLimitUpsell.withAPlan') }}
          </p>
          <ul class="mt-2 space-y-1.5">
            <li
              v-for="perk in perks"
              :key="perk"
              class="flex items-start gap-1.5 text-sm text-surface-700 dark:text-surface-200"
            >
              <Check class="mt-0.5 size-4 shrink-0 text-success-500" />
              <span>{{ perk }}</span>
            </li>
          </ul>

          <a
            :href="bookDemoUrl('job-limit-concurrent')"
            target="_blank"
            rel="noopener"
            class="group mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white no-underline transition-colors hover:bg-brand-700"
            @click="onBookDemo"
          >
            <CalendarCheck class="size-4" />
            {{ $t('dashboard.jobLimitUpsell.bookDemo') }}
            <ArrowRight class="size-4 transition-transform group-hover:translate-x-0.5" />
          </a>
          <p class="mt-2 text-center text-xs text-surface-500 dark:text-surface-400">
            {{ $t('dashboard.jobLimitUpsell.bookDemoNote') }}
          </p>
        </div>

        <!-- Footer -->
        <div
          class="mt-5 flex flex-col gap-3 border-t border-surface-100 bg-surface-50/60 px-6 py-4 dark:border-surface-800 dark:bg-surface-950/40 sm:flex-row sm:items-center"
          :class="saveDraft ? 'sm:justify-between' : 'sm:justify-end'"
        >
          <button
            v-if="saveDraft"
            type="button"
            :disabled="savingDraft"
            class="inline-flex items-center justify-center gap-1.5 text-sm font-medium text-surface-600 transition-colors hover:text-surface-900 disabled:opacity-60 dark:text-surface-400 dark:hover:text-surface-100"
            @click="emit('save-draft')"
          >
            <Loader2 v-if="savingDraft" class="size-4 animate-spin" />
            <FileEdit v-else class="size-4" />
            {{ $t('dashboard.jobLimitUpsell.saveAsDraft') }}
          </button>

          <NuxtLink
            :to="$localePath('/dashboard/settings/billing')"
            class="inline-flex items-center gap-1 text-xs text-surface-400 transition-colors hover:text-surface-700 dark:text-surface-500 dark:hover:text-surface-300"
            @click="emit('close')"
          >
            {{ $t('dashboard.jobLimitUpsell.viewPlan') }}
            <ArrowRight class="size-3" />
          </NuxtLink>
        </div>
      </div>
    </div>
  </Teleport>
</template>
