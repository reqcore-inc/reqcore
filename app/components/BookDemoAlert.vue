<script setup lang="ts">
/**
 * The single corner CTA for everyone who is not yet a paying customer.
 *
 * Two audiences ended up with two different upgrade surfaces — a pill next to
 * the logo for free-plan orgs, and a 380px signup card plus a top-right
 * "Get started" dropdown for the demo logins. Both said the same thing, so
 * they are now one minimal alert pinned to the bottom-left corner, out of the
 * way of the top bar's working controls. It turns amber once a free org has
 * hit one of its caps, because from then on the booked demo is the only way
 * forward (Reqcore is sold sales-led: no in-app checkout, no self-serve
 * upgrade).
 *
 * The usage meters that used to hang off the old pill live on the billing
 * page, which this alert does not replace.
 */
import { AlertTriangle, CalendarCheck } from 'lucide-vue-next'
import { freePlanUsage, useBillingStatus } from '~/composables/useBillingStatus'

const props = withDefaults(defineProps<{
  /** Read-only showcase login: always offered the demo, whatever it is billed. */
  demo?: boolean
}>(), { demo: false })

const localePath = useLocalePath()
const { url: bookDemoUrl, trackClick: trackBookDemo } = useBookDemo()

// No top-level await: this renders inside the (already-async) dashboard layout
// without a Suspense boundary of its own; the data ref fills in reactively.
const { data: status } = useBillingStatus()
const usage = computed(() => props.demo ? null : freePlanUsage(status.value))

const show = computed(() => props.demo || !!usage.value)

// Highlight the alert when the org has hit one of its caps.
const atLimit = computed(() => {
  const u = usage.value
  if (!u) return false
  const hit = (m: { used: number, limit: number | null }) =>
    m.limit != null && Number.isFinite(m.limit) && m.used >= m.limit
  return hit(u.activeRoles) || hit(u.aiAnalysis)
    || hit(u.aiAssistant) || hit(u.candidateConversations)
})

// `demo-workspace` matches the source the demo signup card already reported, so
// demo-originated bookings stay one series in PostHog across this move.
const source = computed(() => {
  if (props.demo) return 'demo-workspace'
  return atLimit.value ? 'corner-alert-limit' : 'corner-alert'
})

const startFreeTo = computed(() => localePath({ path: '/auth/sign-up', query: { plan: 'free' } }))
</script>

<template>
  <Teleport to="body">
    <!-- Hidden below sm: the mobile menu carries the same two links, and a
         pinned corner would collide with the mobile action bars. -->
    <div
      v-if="show"
      role="alert"
      class="fixed bottom-4 left-4 z-40 hidden sm:flex items-center gap-0.5 rounded-full border p-1 shadow-lg shadow-surface-900/5 backdrop-blur-xl"
      :class="atLimit
        ? 'border-amber-200 bg-amber-50/95 dark:border-amber-900/60 dark:bg-amber-950/60'
        : 'border-surface-200 bg-white/95 dark:border-surface-800 dark:bg-surface-950/95'"
    >
      <a
        :href="bookDemoUrl(source)"
        target="_blank"
        rel="noopener"
        class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold no-underline transition-colors"
        :class="atLimit
          ? 'bg-amber-100 text-amber-800 hover:bg-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-950/80'
          : 'bg-brand-50 text-brand-700 hover:bg-brand-100 dark:bg-brand-950/40 dark:text-brand-300 dark:hover:bg-brand-950/70'"
        @click="trackBookDemo(source)"
      >
        <component :is="atLimit ? AlertTriangle : CalendarCheck" class="size-3.5 shrink-0" />
        <span v-if="atLimit">{{ $t('dashboard.freePlanMenu.limitReached') }} · {{ $t('dashboard.freePlanUpsell.bookDemoCta') }}</span>
        <span v-else>{{ $t('dashboard.freePlanUpsell.bookDemoCta') }}</span>
      </a>

      <!-- The demo's other way out: a real free workspace, no call needed. -->
      <NuxtLink
        v-if="demo"
        :to="startFreeTo"
        class="rounded-full px-2.5 py-1 text-[12px] font-medium text-surface-500 no-underline transition-colors hover:bg-surface-100 hover:text-surface-900 dark:text-surface-400 dark:hover:bg-surface-800 dark:hover:text-surface-100"
      >
        {{ $t('dashboard.demoBanner.startFree') }}
      </NuxtLink>
    </div>
  </Teleport>
</template>
