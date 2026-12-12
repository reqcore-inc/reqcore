<script setup lang="ts">
/**
 * Billing & plan.
 *
 * Sales-led: nothing is bought here. Free orgs see their usage against the Free
 * caps and the one way past them (book a demo). Subscribers see their plan,
 * renewal, and — for Stripe-managed subscriptions — the Customer Portal for
 * invoices, card and cancellation. Plan changes go through a demo too, so the
 * only Stripe action left in the app is opening that portal.
 */
import { CalendarCheck, CreditCard, Loader2, ExternalLink, ArrowRight } from 'lucide-vue-next'
import { getBillingPlan, tierDisplayName, type BillingTier } from '~~/shared/billing'
import { isDemoAccountEmail } from '~~/shared/demo-accounts'

const { t } = useI18n()

useSeoMeta({
  title: () => t('dashboard.settings.billing.title'),
  description: () => t('dashboard.settings.billing.seoDescription'),
})

// Only owners/admins can open the Stripe portal (server enforces this too via
// authorizeReference). Members see a read-only view.
const { allowed: canManage } = usePermission({ organization: ['update'] })
const { activeOrg } = useCurrentOrg()
const orgId = computed(() => activeOrg.value?.id ?? null)
const { openUpsell } = usePreviewReadOnly()
const { url: bookDemoUrl, trackClick: trackBookDemo } = useBookDemo()

// The read-only demo can't manage a real subscription — the server hard-blocks
// it (authorizeReference). Surface the sign-up upsell instead of a portal call
// that would only fail. We detect the demo by org slug AND by the public demo
// account email, since the slug isn't configured in every env.
const { data: session } = await authClient.useSession(useFetch)
const config = useRuntimeConfig()
const isDemo = computed(() => {
  const slug = config.public.demoOrgSlug
  const isDemoOrg = !!slug && activeOrg.value?.slug === slug
  const isDemoAccount = isDemoAccountEmail(session.value?.user?.email, config.public.liveDemoEmail as string)
  return isDemoOrg || isDemoAccount
})

const { data: status, status: fetchStatus } = await useBillingStatus()

const isProcessing = ref(false)
const errorMsg = ref('')

const current = computed(() => status.value?.subscription ?? null)
const hasActivePlan = computed(() =>
  !!current.value && ['active', 'trialing', 'past_due'].includes(current.value.status),
)
const hasStripeManagedPlan = computed(() =>
  hasActivePlan.value && !!current.value?.stripeSubscriptionId,
)
const isGrandfatheredPlan = computed(() =>
  hasActivePlan.value && current.value?.plan === 'grandfathered',
)

// Usage meters + demo card are only relevant for orgs still on the free tier.
const freeUsage = computed(() => freePlanUsage(status.value))
const currentPlanName = computed(() => {
  if (!hasActivePlan.value || !current.value) return 'Free'
  return getBillingPlan(current.value.plan)?.name ?? tierDisplayName(current.value.plan as BillingTier)
})

// MOCK: drives the plan-overview cards below. Remove with BillingPlanOverview.
const currentTier = computed<BillingTier>(() =>
  hasActivePlan.value && current.value ? current.value.plan as BillingTier : 'free',
)

const statusBadge = computed(() => {
  const s = current.value?.status
  switch (s) {
    case 'active': return { label: 'Active', class: 'bg-success-50 dark:bg-success-950/40 text-success-700 dark:text-success-400 border-success-200 dark:border-success-800' }
    case 'trialing': return { label: 'Trial', class: 'bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 border-brand-200 dark:border-brand-800' }
    case 'past_due': return { label: t('dashboard.settings.billing.pastDue'), class: 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800' }
    case 'canceled': return { label: 'Canceled', class: 'bg-surface-100 dark:bg-surface-800 text-surface-600 dark:text-surface-400 border-surface-200 dark:border-surface-700' }
    default: return null
  }
})

function formatDate(iso: string | null): string {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
}

async function manageBilling() {
  if (isDemo.value) {
    openUpsell()
    return
  }
  if (!canManage.value || !orgId.value) return
  errorMsg.value = ''
  isProcessing.value = true
  try {
    const res = await authClient.subscription.billingPortal({
      referenceId: orgId.value,
      customerType: 'organization',
      returnUrl: '/dashboard/settings/billing',
    })
    if (res?.error) {
      errorMsg.value = res.error.message || t('dashboard.settings.billing.errPortal')
      return
    }
    if (res?.data && 'url' in res.data && res.data.url) {
      window.location.href = res.data.url as string
    }
  }
  catch (err: unknown) {
    errorMsg.value = err instanceof Error ? err.message : t('dashboard.settings.billing.errPortal')
  }
  finally {
    isProcessing.value = false
  }
}
</script>

<template>
  <div class="mx-auto max-w-5xl space-y-6">
    <div class="mb-2">
      <h1 class="text-lg font-semibold text-surface-900 dark:text-surface-50">{{ $t('dashboard.settings.billing.title') }}</h1>
      <p class="text-sm text-surface-500 dark:text-surface-400 mt-0.5">
        {{ $t('dashboard.settings.billing.subtitle') }}
      </p>
    </div>

    <div v-if="errorMsg" class="rounded-lg border border-danger-200 dark:border-danger-800 bg-danger-50 dark:bg-danger-950 px-4 py-3 text-sm text-danger-700 dark:text-danger-400">
      {{ errorMsg }}
    </div>

    <!-- Renders only where the server allows plan switching: dev + PR previews. -->
    <DevPlanSwitcher />

    <!-- Billing not configured on this instance (self-hosted without Stripe keys) -->
    <section
      v-if="status && !status.enabled"
      class="card px-4 sm:px-6 py-8 text-center"
    >
      <div class="mx-auto flex items-center justify-center size-10 rounded-lg bg-surface-100 dark:bg-surface-800 text-surface-400">
        <CreditCard class="size-5" />
      </div>
      <h2 class="mt-4 text-base font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.settings.billing.billingDisabled') }}</h2>
      <p class="mx-auto mt-1 max-w-md text-sm text-surface-500 dark:text-surface-400">
        {{ $t('dashboard.settings.billing.billingDisabledBody') }}
      </p>
    </section>

    <template v-else>
      <!-- Current plan -->
      <section class="card overflow-hidden">
        <div class="px-4 sm:px-6 py-5 flex items-start justify-between gap-4">
          <div class="flex items-center gap-3 min-w-0">
            <div class="flex items-center justify-center size-10 shrink-0 rounded-lg bg-brand-50 dark:bg-brand-950 text-brand-600 dark:text-brand-400">
              <CreditCard class="size-5" />
            </div>
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">Current plan: {{ currentPlanName }}</h2>
                <span v-if="statusBadge" class="shrink-0 inline-flex items-center rounded-full border px-2 py-0.5 text-3xs font-medium" :class="statusBadge.class">
                  {{ statusBadge.label }}
                </span>
              </div>
              <p v-if="fetchStatus === 'pending'" class="text-sm text-surface-400 mt-0.5 flex items-center gap-1.5">
                <Loader2 class="size-3.5 animate-spin" /> {{ $t('dashboard.settings.billing.loading') }}
              </p>
              <p v-else-if="hasActivePlan && current?.cancelAtPeriodEnd" class="text-sm text-amber-600 dark:text-amber-400 mt-0.5">
                Cancels on {{ formatDate(current.periodEnd) }} — access continues until then.
              </p>
              <p v-else-if="hasActivePlan && current?.periodEnd" class="text-sm text-surface-500 dark:text-surface-400 mt-0.5">
                Renews on {{ formatDate(current.periodEnd) }}.
              </p>
              <p v-else-if="isGrandfatheredPlan" class="text-sm text-surface-500 dark:text-surface-400 mt-0.5">
                {{ $t('dashboard.settings.billing.byokNote') }}
              </p>
              <p v-else class="text-sm text-surface-500 dark:text-surface-400 mt-0.5">
                {{ $t('dashboard.settings.billing.freePlanNote') }}
              </p>
            </div>
          </div>

          <button
            v-if="hasStripeManagedPlan && canManage"
            :disabled="isProcessing"
            class="shrink-0 inline-flex items-center gap-2 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-3 py-2 text-sm font-medium text-surface-700 dark:text-surface-200 hover:bg-surface-50 dark:hover:bg-surface-700 disabled:opacity-50 transition-colors"
            @click="manageBilling"
          >
            <Loader2 v-if="isProcessing" class="size-4 animate-spin" />
            <ExternalLink v-else class="size-4" />
            {{ $t('dashboard.settings.billing.manageBilling') }}
          </button>
        </div>
      </section>

      <!-- Free-plan usage + the way past it -->
      <FreePlanUpsellCard
        v-if="freeUsage"
        :active-roles="freeUsage.activeRoles"
        :ai-analysis="freeUsage.aiAnalysis"
        :ai-assistant="freeUsage.aiAssistant"
        :candidate-conversations="freeUsage.candidateConversations"
      />

      <!-- Subscribers: plan changes go through a call too -->
      <section
        v-else
        class="card px-4 sm:px-6 py-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div class="flex items-start gap-3 min-w-0">
          <div class="flex items-center justify-center size-10 shrink-0 rounded-lg bg-brand-50 dark:bg-brand-950 text-brand-600 dark:text-brand-400">
            <CalendarCheck class="size-5" />
          </div>
          <div class="min-w-0">
            <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.settings.billing.talkToUsTitle') }}</h2>
            <p class="mt-0.5 text-sm text-surface-500 dark:text-surface-400">{{ $t('dashboard.settings.billing.talkToUsBody') }}</p>
          </div>
        </div>
        <a
          :href="bookDemoUrl('billing-paid')"
          target="_blank"
          rel="noopener"
          class="group inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white no-underline transition-colors hover:bg-brand-700"
          @click="trackBookDemo('billing-paid')"
        >
          {{ $t('dashboard.settings.billing.bookDemo') }}
          <ArrowRight class="size-4 transition-transform group-hover:translate-x-0.5" />
        </a>
      </section>

      <!-- MOCK: plan overview -->
      <BillingPlanOverview :current-tier="currentTier" />

      <p v-if="hasStripeManagedPlan" class="text-center text-xs text-surface-400">
        {{ $t('dashboard.settings.billing.paidNote') }}
      </p>
    </template>
  </div>
</template>
