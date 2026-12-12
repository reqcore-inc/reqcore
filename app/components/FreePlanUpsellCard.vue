<script setup lang="ts">
/**
 * Free-plan usage + upsell card shown on the billing page when an org is on the
 * free tier. Surfaces the count-based caps (roles, AI shortlists, assistant
 * prompts, candidate conversations) as meters that warn as they fill, with the
 * one way past them: booking a demo.
 *
 * Purely presentational — usage comes from /api/billing/status; the booking
 * link comes from useBookDemo so every surface points at the same calendar.
 */
import { ArrowRight, Briefcase, CalendarCheck, MessageCircle, MessageSquare, Sparkles, Zap } from 'lucide-vue-next'
import type { UsageMeter } from '~/composables/useBillingStatus'

const { t } = useI18n()
const { url: bookDemoUrl, trackClick: trackBookDemo } = useBookDemo()

const props = defineProps<{
  activeRoles: UsageMeter
  aiAnalysis: UsageMeter
  aiAssistant: UsageMeter
  candidateConversations: UsageMeter
}>()

// Roles are metered on how many are open at once — the only role cap there is.
const roleMeter = computed(() => ({
  label: t('dashboard.freePlanUpsell.labelActiveRoles'),
  hint: t('dashboard.freePlanUpsell.activeRoleLimit'),
  ...props.activeRoles,
}))
</script>

<template>
  <section class="relative overflow-hidden rounded-xl border border-brand-200 dark:border-brand-900/60 bg-white dark:bg-surface-900">
    <!-- Accent line -->
    <div class="h-[2px] bg-gradient-to-r from-brand-400 via-violet-400 to-brand-500" />
    <!-- Ambient glow -->
    <div class="pointer-events-none absolute -top-24 -right-16 size-48 rounded-full bg-brand-500/10 blur-3xl dark:bg-brand-500/[0.07]" />

    <div class="relative grid gap-6 p-5 sm:p-6 lg:grid-cols-[1.1fr_1fr] lg:gap-8">
      <!-- Left: pitch -->
      <div class="flex flex-col">
        <div class="flex items-center gap-2.5">
          <div class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-brand-500 to-violet-600 text-white shadow-sm shadow-brand-500/25">
            <Sparkles class="size-4.5" />
          </div>
          <div>
            <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">
              {{ $t('dashboard.freePlanUpsell.title') }}
            </h2>
            <p class="text-xs text-surface-500 dark:text-surface-400">
              {{ $t('dashboard.freePlanUpsell.subtitle') }}
            </p>
          </div>
        </div>

        <p class="mt-4 text-sm leading-relaxed text-surface-600 dark:text-surface-300">
          {{ $t('dashboard.freePlanUpsell.upgradeBody') }}
        </p>

        <div class="mt-auto pt-5">
          <a
            :href="bookDemoUrl('billing-free-card')"
            target="_blank"
            rel="noopener"
            class="group inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white no-underline shadow-sm transition-colors hover:bg-brand-700"
            @click="trackBookDemo('billing-free-card')"
          >
            <CalendarCheck class="size-4" />
            <span>{{ $t('dashboard.freePlanUpsell.bookDemoCta') }}</span>
            <ArrowRight class="size-4 transition-transform group-hover:translate-x-0.5" />
          </a>
          <p class="mt-2 text-xs text-surface-400 dark:text-surface-500">
            {{ $t('dashboard.freePlanUpsell.bookDemoNote') }}
          </p>
        </div>
      </div>

      <!-- Right: usage meters -->
      <div class="space-y-4 rounded-lg border border-surface-200 dark:border-surface-800 bg-surface-50/60 dark:bg-surface-950/40 p-4">
        <UsageMeterBar :label="roleMeter.label" :icon="Briefcase" :used="roleMeter.used" :limit="roleMeter.limit">
          <template #default="{ tone }">
            <p v-if="tone === 'full'" class="mt-1.5 text-xs text-danger-600 dark:text-danger-400">
              {{ roleMeter.hint }}
            </p>
          </template>
        </UsageMeterBar>

        <UsageMeterBar :label="$t('dashboard.freePlanUpsell.labelAiRuns')" :icon="Zap" :used="aiAnalysis.used" :limit="aiAnalysis.limit">
          <template #default="{ tone }">
            <p v-if="tone === 'full'" class="mt-1.5 text-xs text-danger-600 dark:text-danger-400">
              {{ $t('dashboard.freePlanUpsell.aiLimit') }}
            </p>
            <p v-else class="mt-1.5 text-xs text-surface-400 dark:text-surface-500">
              {{ $t('dashboard.freePlanUpsell.aiRunsNote', { limit: aiAnalysis.limit }) }}
            </p>
          </template>
        </UsageMeterBar>

        <UsageMeterBar
          :label="$t('dashboard.freePlanUpsell.labelAssistantPrompts')"
          :icon="MessageCircle"
          :used="aiAssistant.used"
          :limit="aiAssistant.limit"
          :value-label="$t('dashboard.freePlanMenu.usedOfLimit', { used: aiAssistant.used, limit: aiAssistant.limit })"
        >
          <template #default="{ tone }">
            <p v-if="tone === 'full'" class="mt-1.5 text-xs text-danger-600 dark:text-danger-400">
              {{ $t('dashboard.freePlanUpsell.assistantLimit') }}
            </p>
            <p v-else class="mt-1.5 text-xs text-surface-400 dark:text-surface-500">
              {{ $t('dashboard.freePlanUpsell.promptCountNote') }}
            </p>
          </template>
        </UsageMeterBar>

        <UsageMeterBar :label="$t('dashboard.freePlanUpsell.labelConversations')" :icon="MessageSquare" :used="candidateConversations.used" :limit="candidateConversations.limit">
          <template #default="{ tone }">
            <p v-if="tone === 'full'" class="mt-1.5 text-xs text-danger-600 dark:text-danger-400">
              {{ $t('dashboard.freePlanUpsell.conversationLimit') }}
            </p>
            <p v-else class="mt-1.5 text-xs text-surface-400 dark:text-surface-500">
              {{ $t('dashboard.freePlanUpsell.conversationsNote', { limit: candidateConversations.limit }) }}
            </p>
          </template>
        </UsageMeterBar>
      </div>
    </div>
  </section>
</template>
