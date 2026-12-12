<script setup lang="ts">
/**
 * MOCK — plan overview on the billing page. Throwaway: strings live inline (nb/en)
 * instead of the locale files, and the tier copy is deliberately number-free so
 * nothing here can contradict what the server actually enforces. Delete this file,
 * its usage in settings/billing.vue and public/pricing/* to remove it.
 */
import { ArrowRight, Check } from 'lucide-vue-next'
import type { BillingTier } from '~~/shared/billing'

const props = defineProps<{ currentTier: BillingTier }>()

const { locale } = useI18n()
const { url: bookDemoUrl, trackClick: trackBookDemo } = useBookDemo()

const nb = locale.value.startsWith('nb')

const copy = {
  heading: nb ? 'Planer' : 'Plans',
  sub: nb
    ? 'Alle planer er per organisasjon — aldri per bruker. Vi setter opp planen sammen med deg.'
    : 'Every plan is org-wide — never per seat. We set the plan up together with you.',
  current: nb ? 'Din plan' : 'Your plan',
  popular: nb ? 'Mest valgt' : 'Most chosen',
  cta: nb ? 'Book en demo' : 'Book a demo',
  footnote: nb
    ? '30 minutter. Vi matcher planen til rekrutteringsvolumet ditt.'
    : '30 minutes. We match the plan to your hiring volume.',
}

/**
 * Which card is marked as the org's current plan. Free orgs match no card, so
 * they see no badge — the free tier is not shown here.
 *
 * `scale` is the retired tier: its subscribers keep SSO and the audit log, which
 * is what Enterprise sells, so that is the card they belong on.
 */
const currentKey = computed(() => {
  if (props.currentTier === 'solo') return 'start'
  if (props.currentTier === 'team') return 'team'
  if (props.currentTier === 'scale' || props.currentTier === 'agency') return 'enterprise'
  return null
})

/**
 * Badges are a one/two/three-person ladder (the files keep their original
 * free/growth/scale names from when the cards were Free, Growth, Scale).
 */
const plans = [
  {
    key: 'start',
    name: 'Start',
    icon: '/pricing/plan-free',
    highlight: false,
    tagline: nb ? 'For deg som rekrutterer alene.' : 'For one person hiring.',
    features: nb
      ? ['Flere åpne oppdrag samtidig', 'Ubegrenset AI-rangering av alle søkere', 'Ubegrenset dialog med kandidater', 'Masseimport og masseutsendelse', 'Kildesporing og referanser med bonus']
      : ['Several open roles at once', 'Unlimited AI ranking on every applicant', 'Unlimited candidate conversations', 'Bulk import and bulk email', 'Source tracking and referrals with bonuses'],
  },
  {
    key: 'team',
    name: 'Team',
    icon: '/pricing/plan-growth',
    highlight: true,
    tagline: nb ? 'For teamet som ansetter sammen.' : 'For a team hiring together.',
    features: nb
      ? ['Alt i Start', 'Karriereside på eget domene, uten Reqcore-merking', 'Kalendersynk med Google og Microsoft 365', 'Avdelinger og ansettelsesteam med roller', 'Anonym screening og AI-oversikt']
      : ['Everything in Start', 'Career page on your own domain, without Reqcore branding', 'Calendar sync with Google and Microsoft 365', 'Departments and hiring teams with roles', 'Anonymous screening and the AI dashboard'],
  },
  {
    key: 'enterprise',
    name: 'Enterprise',
    icon: '/pricing/plan-scale',
    highlight: false,
    tagline: nb ? 'For selskaper der flere enheter ansetter.' : 'For companies where several units hire.',
    features: nb
      ? ['Alt i Team', 'Ubegrenset antall åpne oppdrag', 'Flere organisasjoner på én innlogging', 'SSO og revisjonslogg', 'Prioritert support, onboarding og migrering']
      : ['Everything in Team', 'Unlimited open roles', 'Several organizations on one login', 'SSO and audit log', 'Priority support, onboarding and migration'],
  },
]
</script>

<template>
  <section>
    <div class="mb-4">
      <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ copy.heading }}</h2>
      <p class="mt-0.5 text-sm text-surface-500 dark:text-surface-400">{{ copy.sub }}</p>
    </div>

    <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <div
        v-for="plan in plans"
        :key="plan.key"
        class="relative flex flex-col overflow-hidden rounded-xl border bg-white dark:bg-surface-900 p-5"
        :class="plan.highlight
          ? 'border-brand-300 dark:border-brand-800 ring-1 ring-brand-500/20'
          : 'border-surface-200 dark:border-surface-800'"
      >
        <!-- Plan badge as a watermark: all three are cropped to a shared canvas, so they render at identical scale. -->
        <picture>
          <source :srcset="`${plan.icon}.webp`" type="image/webp">
          <img
            :src="`${plan.icon}.png`"
            alt=""
            aria-hidden="true"
            width="512"
            height="512"
            class="pointer-events-none absolute -right-10 -top-10 size-56 select-none opacity-[0.07] dark:opacity-[0.12]"
            loading="lazy"
          >
        </picture>

        <span
          v-if="currentKey === plan.key"
          class="absolute right-4 top-4 inline-flex items-center rounded-full border border-success-200 dark:border-success-800 bg-success-50 dark:bg-success-950/40 px-2 py-0.5 text-3xs font-medium text-success-700 dark:text-success-400"
        >
          {{ copy.current }}
        </span>
        <span
          v-else-if="plan.highlight"
          class="absolute right-4 top-4 inline-flex items-center rounded-full border border-brand-200 dark:border-brand-800 bg-brand-50 dark:bg-brand-950/40 px-2 py-0.5 text-3xs font-medium text-brand-700 dark:text-brand-300"
        >
          {{ copy.popular }}
        </span>

        <div class="relative flex flex-1 flex-col">
          <h3 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ plan.name }}</h3>
          <p class="mt-1 text-sm text-surface-500 dark:text-surface-400">{{ plan.tagline }}</p>

          <ul class="mt-4 space-y-2">
            <li v-for="feature in plan.features" :key="feature" class="flex items-start gap-2 text-sm text-surface-600 dark:text-surface-300">
              <Check class="mt-0.5 size-4 shrink-0 text-brand-600 dark:text-brand-400" />
              <span>{{ feature }}</span>
            </li>
          </ul>

          <div class="mt-auto pt-5">
            <a
              :href="bookDemoUrl(`billing-plans-${plan.key}`)"
              target="_blank"
              rel="noopener"
              class="group inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold no-underline transition-colors"
              :class="plan.highlight
                ? 'bg-brand-600 text-white hover:bg-brand-700'
                : 'border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 text-surface-700 dark:text-surface-200 hover:bg-surface-50 dark:hover:bg-surface-700'"
              @click="trackBookDemo(`billing-plans-${plan.key}`)"
            >
              {{ copy.cta }}
              <ArrowRight class="size-4 transition-transform group-hover:translate-x-0.5" />
            </a>
          </div>
        </div>
      </div>
    </div>

    <p class="mt-3 text-center text-xs text-surface-400 dark:text-surface-500">{{ copy.footnote }}</p>
  </section>
</template>
