<script setup lang="ts">
/**
 * Public pricing: two ways in, no prices.
 *
 * Free is the self-serve door — one open role, no card — and exists so the
 * daily inbound signups keep flowing. Everything beyond it is set up on a
 * demo call, where the plan is matched to the company's hiring volume. No
 * number is shown anywhere on purpose: the price is quoted on the call.
 */
import { ArrowRight, Building2, CalendarCheck, Check, Cloud } from 'lucide-vue-next'
import {
  FREE_PLAN_CANDIDATE_CONVERSATION_LIMIT,
  FREE_PLAN_CHATBOT_PROMPT_LIMIT,
} from '~~/shared/billing'

const props = defineProps<{
  headingTag?: 'h1' | 'h2'
  signedIn?: boolean
}>()

const localePath = useLocalePath()
const { track } = useTrack()
const { url: bookDemoUrl, trackClick: trackBookDemo } = useBookDemo()

const headingTag = computed(() => props.headingTag ?? 'h1')

// Threads `plan=free` sign-up → create-org → onboarding survey, where it is
// stored on the user's PostHog account.
const startFreeTo = computed(() => localePath({ path: '/auth/sign-up', query: { plan: 'free' } }))

const primaryCta = computed(() => props.signedIn
  ? { to: localePath('/dashboard'), label: 'Go to dashboard' }
  : { to: startFreeTo.value, label: 'Start free' })

const freeFeatures = [
  'One real role, unlimited applicants',
  'Unlimited team members, no per-seat fees',
  'AI shortlist ranking on your whole pile',
  `${FREE_PLAN_CHATBOT_PROMPT_LIMIT} AI assistant prompts on your own pipeline`,
  'Branded application form and career page',
  'Resume parsing and candidate profiles',
  `${FREE_PLAN_CANDIDATE_CONVERSATION_LIMIT} candidate conversations, unlimited replies`,
  'Source tracking',
  'No card required',
]

const businessFeatures = [
  'As many open roles as you hire for',
  'Unlimited AI shortlists on every role',
  'Deeper analysis on every shortlisted application',
  'AI assistant with a monthly allowance, or bring your own key',
  'Unlimited candidate messaging and interview scheduling',
  'Your own domain, no Reqcore branding',
  'Email and calendar integrations, pipelines, templates',
  'SSO, audit log, DPA and SLA when you need them',
  'Set up together with us, priority support',
]

function onStartFree() {
  track('pricing_plan_selected', { plan: 'free' })
}

function onBookDemo() {
  track('pricing_plan_selected', { plan: 'business' })
  trackBookDemo('pricing')
}
</script>

<template>
  <section class="mx-auto max-w-6xl px-4 pb-20 pt-24 sm:px-6 sm:pt-28">
    <div class="max-w-3xl">
      <div class="inline-flex items-center gap-2 rounded-lg border border-surface-200 bg-surface-50 px-3 py-1.5 text-xs font-medium text-surface-600 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-surface-300">
        <img
          src="/reqcore-emoji-128-transparent.png"
          alt=""
          width="18"
          height="18"
          class="size-4.5 object-contain"
        />
        Free on one role. Plans set up with you.
      </div>
      <component
        :is="headingTag"
        class="mt-6 text-4xl font-bold leading-tight text-surface-950 dark:text-white sm:text-5xl lg:text-6xl"
      >
        Unlimited applicants. Priced by the roles you keep open.
      </component>
      <p class="mt-5 max-w-2xl text-base leading-7 text-surface-600 dark:text-surface-300 sm:text-lg">
        Reqcore ranks every applicant — 500 or 50,000 — and hands you a shortlist you can trust. Start free on one open role, no card. When you hire for more, book a short demo and we'll set up a plan for your volume.
      </p>
      <div class="mt-8 flex flex-wrap items-center gap-3">
        <NuxtLink
          :to="primaryCta.to"
          class="inline-flex items-center gap-2 rounded-lg bg-surface-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-surface-800 dark:bg-white dark:text-[#09090b] dark:hover:bg-white/90"
          @click="onStartFree"
        >
          {{ primaryCta.label }}
          <ArrowRight class="size-4" />
        </NuxtLink>
        <a
          :href="bookDemoUrl('pricing-hero')"
          target="_blank"
          rel="noopener"
          class="inline-flex items-center gap-2 rounded-lg border border-surface-200 bg-white px-5 py-3 text-sm font-semibold text-surface-700 transition hover:bg-surface-50 dark:border-white/[0.1] dark:bg-white/[0.03] dark:text-surface-200 dark:hover:bg-white/[0.06]"
          @click="onBookDemo"
        >
          <CalendarCheck class="size-4" />
          Book a demo
        </a>
        <NuxtLink
          :to="localePath('/auth/sign-in?live=1')"
          class="inline-flex items-center gap-2 px-2 py-3 text-sm font-medium text-surface-500 transition hover:text-surface-900 dark:text-surface-400 dark:hover:text-white"
        >
          View live demo
        </NuxtLink>
      </div>
    </div>

    <div class="mt-14 grid gap-4 md:grid-cols-2">
      <!-- Free -->
      <article class="flex flex-col rounded-lg border border-surface-200 bg-white p-6 dark:border-white/[0.08] dark:bg-surface-950">
        <div class="flex items-start gap-3">
          <div class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-100 text-surface-700 dark:bg-white/[0.06] dark:text-surface-200">
            <Cloud class="size-4.5" />
          </div>
          <div class="min-w-0 pt-1">
            <h2 class="text-sm font-semibold text-surface-950 dark:text-white">Free</h2>
            <p class="text-xs text-surface-500 dark:text-surface-400">Rank your whole pile on one open role.</p>
          </div>
        </div>

        <p class="mt-5 text-3xl font-bold text-surface-950 dark:text-white">$0</p>
        <p class="mt-1 text-sm text-surface-500 dark:text-surface-400">Forever, on one role. No card.</p>

        <p class="mt-6 text-xs font-semibold uppercase tracking-wide text-surface-400 dark:text-surface-500">Includes:</p>
        <ul class="mt-3 flex-1 space-y-3">
          <li
            v-for="feature in freeFeatures"
            :key="feature"
            class="flex gap-2 text-sm leading-5 text-surface-600 dark:text-surface-300"
          >
            <Check class="mt-0.5 size-4 shrink-0 text-brand-500" />
            <span>{{ feature }}</span>
          </li>
        </ul>

        <NuxtLink
          :to="startFreeTo"
          class="mt-6 inline-flex items-center justify-center gap-2 rounded-lg border border-surface-200 bg-white px-4 py-2.5 text-sm font-semibold text-surface-800 transition hover:bg-surface-50 dark:border-white/[0.1] dark:bg-white/[0.03] dark:text-surface-100 dark:hover:bg-white/[0.06]"
          @click="onStartFree"
        >
          Start free
          <ArrowRight class="size-4" />
        </NuxtLink>
      </article>

      <!-- Business: set up on a call -->
      <article class="flex flex-col rounded-lg border border-brand-300 bg-white p-6 ring-1 ring-brand-200 dark:border-brand-700 dark:bg-surface-950 dark:ring-brand-800">
        <div class="flex items-start gap-3">
          <div class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300">
            <Building2 class="size-4.5" />
          </div>
          <div class="min-w-0 pt-1">
            <h2 class="text-sm font-semibold text-surface-950 dark:text-white">Business</h2>
            <p class="text-xs text-surface-500 dark:text-surface-400">For companies that hire all the time.</p>
          </div>
        </div>

        <p class="mt-5 text-3xl font-bold text-surface-950 dark:text-white">Set up with you</p>
        <p class="mt-1 text-sm text-surface-500 dark:text-surface-400">Priced by how many roles you keep open at once. Flat for the whole team.</p>

        <p class="mt-6 text-xs font-semibold uppercase tracking-wide text-surface-400 dark:text-surface-500">Everything in Free, plus:</p>
        <ul class="mt-3 flex-1 space-y-3">
          <li
            v-for="feature in businessFeatures"
            :key="feature"
            class="flex gap-2 text-sm leading-5 text-surface-600 dark:text-surface-300"
          >
            <Check class="mt-0.5 size-4 shrink-0 text-brand-500" />
            <span>{{ feature }}</span>
          </li>
        </ul>

        <a
          :href="bookDemoUrl('pricing-business')"
          target="_blank"
          rel="noopener"
          class="mt-6 inline-flex items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-700"
          @click="onBookDemo"
        >
          <CalendarCheck class="size-4" />
          Book a demo
          <ArrowRight class="size-4" />
        </a>
        <p class="mt-3 text-center text-xs text-surface-400 dark:text-surface-500">
          30 minutes. We look at your hiring, you get a plan and a price on the call.
        </p>
      </article>
    </div>

    <div class="mt-14 border-t border-surface-200 pt-8 dark:border-white/[0.08]">
      <div class="grid gap-6 text-sm leading-6 text-surface-600 dark:text-surface-300 md:grid-cols-3">
        <p>
          <strong class="text-surface-950 dark:text-white">No per-seat pricing.</strong>
          Invite the whole hiring team without turning collaboration into a billable event.
        </p>
        <p>
          <strong class="text-surface-950 dark:text-white">Unlimited applicants, always.</strong>
          500 or 50,000, the price is the same — we never charge more when you get more applicants.
        </p>
        <p>
          <strong class="text-surface-950 dark:text-white">Priced by active roles.</strong>
          Your plan is sized by how many roles you keep open at once — we set it up together on the call.
        </p>
      </div>
    </div>
  </section>
</template>
