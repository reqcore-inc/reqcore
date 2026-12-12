<script setup lang="ts">
/**
 * Composer replacement for workspaces that have exhausted their assistant
 * allowance. Conversation history remains readable either way.
 *
 * Two audiences, two exits:
 *  - Free — book a demo. Paid plans carry a monthly assistant allowance and are
 *    set up on a call; there is no in-app checkout to send anyone to.
 *  - Paid — sell BYOK. Their credits renew next month, but connecting their own
 *    key lifts the limit immediately, which is also the outcome that costs us
 *    nothing to serve.
 *
 * Free's public prompt count can be quoted directly. Paid credit balances stay
 * private and are surfaced only as a percentage (see useChatbotQuota).
 */
import { ArrowRight, Bot, CalendarCheck, Check, KeyRound, Sparkles } from 'lucide-vue-next'

const { t } = useI18n()
const { url: bookDemoUrl, trackClick: trackBookDemo } = useBookDemo()

defineProps<{
  /** Free orgs are offered a demo; paid orgs are offered their own AI key. */
  onFreePlan?: boolean
}>()

const localePath = useLocalePath()
const aiSettingsTarget = computed(() => localePath('/dashboard/settings/ai'))
const billingTarget = computed(() => localePath('/dashboard/settings/billing'))
</script>

<template>
  <section
    aria-labelledby="chatbot-quota-heading"
    class="@container relative overflow-hidden rounded-2xl border border-brand-200 bg-white shadow-lg shadow-brand-950/5 dark:border-brand-900/70 dark:bg-surface-900 dark:shadow-black/20"
  >
    <div class="h-[3px] bg-gradient-to-r from-brand-500 via-violet-500 to-fuchsia-500" />
    <div class="pointer-events-none absolute -right-12 -top-16 size-44 rounded-full bg-brand-500/10 blur-3xl dark:bg-brand-500/[0.08]" />

    <div class="relative grid gap-5 p-5 @2xl:grid-cols-[minmax(0,1fr)_16rem] @2xl:items-center @2xl:p-6">
      <div class="flex min-w-0 items-start gap-3.5">
        <div class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-violet-600 text-white shadow-sm shadow-brand-500/30">
          <Bot class="size-5" />
        </div>

        <div class="min-w-0">
          <div class="mb-1.5 inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2 py-1 text-3xs font-bold uppercase tracking-wider text-brand-700 dark:bg-brand-950/50 dark:text-brand-300">
            <Sparkles class="size-3" />
            {{ onFreePlan ? $t('dashboard.chatbotQuota.freePromptsUsedLabel') : $t('dashboard.chatbotQuota.creditsUsedLabel') }}
          </div>
          <h2 id="chatbot-quota-heading" class="text-lg font-semibold tracking-tight text-surface-950 dark:text-white">
            {{ onFreePlan ? $t('dashboard.chatbotQuota.headingFree') : $t('dashboard.chatbotQuota.headingCredits') }}
          </h2>
          <p v-if="onFreePlan" class="mt-1 max-w-xl text-sm leading-relaxed text-surface-600 dark:text-surface-300">
            {{ $t('dashboard.chatbotQuota.freePromptsUsed') }}
          </p>
          <p v-else class="mt-1 max-w-xl text-sm leading-relaxed text-surface-600 dark:text-surface-300">
            {{ $t('dashboard.chatbotQuota.creditsUsed') }}
          </p>

          <ul class="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs font-medium text-surface-600 dark:text-surface-300">
            <li class="inline-flex items-center gap-1.5">
              <Check class="size-3.5 text-success-500" />
              {{ $t('dashboard.chatbotQuota.keepChatting') }}
            </li>
            <li class="inline-flex items-center gap-1.5">
              <Check class="size-3.5 text-success-500" />
              {{ onFreePlan ? $t('dashboard.chatbotQuota.byok') : $t('dashboard.chatbotQuota.noLimitOwnKey') }}
            </li>
            <li class="inline-flex items-center gap-1.5">
              <Check class="size-3.5 text-success-500" />
              {{ onFreePlan ? $t('dashboard.chatbotQuota.unlimitedShortlists') : $t('dashboard.chatbotQuota.conversationsReadable') }}
            </li>
          </ul>
        </div>
      </div>

      <div class="min-w-0 @2xl:border-l @2xl:border-surface-200 @2xl:pl-5 dark:@2xl:border-surface-800">
        <template v-if="onFreePlan">
          <p class="text-xs leading-relaxed text-surface-500 dark:text-surface-400">
            {{ $t('dashboard.chatbotQuota.paidAllowanceNote') }}
          </p>

          <a
            :href="bookDemoUrl('chatbot-quota')"
            target="_blank"
            rel="noopener"
            class="group mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-brand-600 to-violet-600 px-4 py-2.5 text-sm font-semibold text-white no-underline shadow-sm shadow-brand-500/25 transition-all hover:-translate-y-px hover:shadow-md hover:shadow-brand-500/35 active:translate-y-0"
            @click="trackBookDemo('chatbot-quota')"
          >
            <CalendarCheck class="size-4" />
            <span>{{ $t('dashboard.chatbotQuota.bookDemo') }}</span>
            <ArrowRight class="size-4 transition-transform group-hover:translate-x-0.5" />
          </a>
          <NuxtLink
            :to="billingTarget"
            class="mt-2 block text-center text-2xs font-medium text-surface-500 no-underline hover:text-surface-800 dark:text-surface-400 dark:hover:text-surface-200"
          >
            {{ $t('dashboard.chatbotQuota.viewBilling') }}
          </NuxtLink>
        </template>

        <template v-else>
          <p class="text-xs leading-relaxed text-surface-500 dark:text-surface-400">
            {{ $t('dashboard.chatbotQuota.ownKeyNote') }}
          </p>

          <NuxtLink
            :to="aiSettingsTarget"
            class="group mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-brand-600 to-violet-600 px-4 py-2.5 text-sm font-semibold text-white no-underline shadow-sm shadow-brand-500/25 transition-all hover:-translate-y-px hover:shadow-md hover:shadow-brand-500/35 active:translate-y-0"
          >
            <KeyRound class="size-4" />
            <span>{{ $t('dashboard.chatbotQuota.connectKey') }}</span>
            <ArrowRight class="size-4 transition-transform group-hover:translate-x-0.5" />
          </NuxtLink>
        </template>
      </div>
    </div>
  </section>
</template>
