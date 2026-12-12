<script setup lang="ts">
/**
 * Development-only plan switcher.
 *
 * Puts the active org on any billing tier so plan gates, caps and upsells can be
 * exercised without Stripe. The server decides whether this is allowed
 * (server/utils/billing/plan-switcher.ts): localhost and Railway PR previews
 * yes, production never — so this card simply renders nothing when the endpoint
 * says the switcher is off.
 *
 * Deliberately untranslated: it never reaches a user, and adding keys for it
 * would ship dev tooling strings to translators.
 */
import { FlaskConical, Loader2 } from 'lucide-vue-next'
import { tierDisplayName, activeRoleLimitForTier, type BillingTier } from '~~/shared/billing'

interface DevPlanState {
  enabled: boolean
  tier: BillingTier | null
  tiers: BillingTier[]
  stripeManaged: boolean
}

const { data: state } = await useFetch<DevPlanState>('/api/dev/plan', {
  key: 'dev-plan-switcher',
  headers: useRequestHeaders(['cookie']),
})

const pendingTier = ref<BillingTier | null>(null)
const errorMsg = ref('')

async function switchTo(tier: BillingTier) {
  if (pendingTier.value || tier === state.value?.tier) return
  pendingTier.value = tier
  errorMsg.value = ''

  try {
    await $fetch('/api/dev/plan', { method: 'POST', body: { tier } })
    // Entitlements are read server-side on nearly every route, so a hard reload
    // is the only way to be sure what's on screen reflects the new tier.
    window.location.reload()
  }
  catch (error) {
    errorMsg.value = error instanceof Error ? error.message : 'Could not switch plan'
    pendingTier.value = null
  }
}

function roleCapLabel(tier: BillingTier): string {
  const limit = activeRoleLimitForTier(tier)
  return Number.isFinite(limit) ? `${limit} open role${limit === 1 ? '' : 's'}` : 'unlimited roles'
}
</script>

<template>
  <section
    v-if="state?.enabled"
    class="rounded-xl border border-dashed border-amber-300 dark:border-amber-800/70 bg-amber-50/60 dark:bg-amber-950/20 px-4 sm:px-6 py-5"
  >
    <div class="flex items-center gap-2.5">
      <div class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400">
        <FlaskConical class="size-4.5" />
      </div>
      <div class="min-w-0">
        <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">Plan switcher (dev)</h2>
        <p class="text-xs text-surface-500 dark:text-surface-400">
          Only exists on localhost and PR previews. Writes a fake subscription row — no Stripe involved.
        </p>
      </div>
    </div>

    <div class="mt-4 flex flex-wrap gap-2">
      <button
        v-for="tier in state.tiers"
        :key="tier"
        type="button"
        :disabled="!!pendingTier"
        class="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-60"
        :class="tier === state.tier
          ? 'border-amber-400 dark:border-amber-600 bg-amber-500 text-white'
          : 'border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 text-surface-700 dark:text-surface-200 hover:border-amber-400 dark:hover:border-amber-600'"
        :title="`${tierDisplayName(tier)} — ${roleCapLabel(tier)}`"
        @click="switchTo(tier)"
      >
        <Loader2 v-if="pendingTier === tier" class="size-3.5 animate-spin" />
        {{ tierDisplayName(tier) }}
      </button>
    </div>

    <p v-if="state.stripeManaged" class="mt-3 text-xs text-amber-700 dark:text-amber-400">
      This org also has a Stripe-managed subscription, which the switcher leaves alone and which may
      keep winning the tier resolution. Cancel it in Stripe if the switch doesn't take.
    </p>

    <p v-if="errorMsg" class="mt-3 text-xs text-danger-600 dark:text-danger-400">{{ errorMsg }}</p>
  </section>
</template>
