<script setup lang="ts">
import {
  Briefcase, Plus, Bell,
  Kanban, FileText, LogOut, Table2,
  Sun, Moon, MessageSquarePlus, Settings,
  ChevronDown, Menu, X, Users, ChevronLeft,
  ArrowUpCircle,
  Sparkles, Radio, History,
  Languages, Lock, Inbox, Upload, Zap, Megaphone, Globe2,
} from 'lucide-vue-next'
import type { PlanFeature } from '~~/shared/billing'
import { isDemoAccountEmail } from '~~/shared/demo-accounts'

const route = useRoute()
const { t } = useI18n()
const { tw } = useAwardTerms()
const localePath = useLocalePath()
const getRouteBaseName = useRouteBaseName()
const { data: session } = await authClient.useSession(useFetch)
const isSigningOut = ref(false)
const { isDark, toggle: toggleColorMode } = useColorMode()

const showFeedbackModal = ref(false)
const showUserMenu = ref(false)
const showMobileMenu = ref(false)
const showMoreNav = ref(false)
const showJobMoreNav = ref(false)
const jobMoreMenuPosition = ref({ top: 0, left: 0 })
let jobMoreCloseTimer: ReturnType<typeof setTimeout> | undefined

const config = useRuntimeConfig()
const { activeOrg } = useCurrentOrg()

// Demo identity: the configured demo workspace, or any built-in showcase login
// (`demo@`, `demokonto@` and its display members). These accounts are read-only
// server-side, so the mobile menu offers them a way to create their own
// workspace; on desktop that lives in the corner BookDemoAlert.
const isDemo = computed(() => {
  const slug = config.public.demoOrgSlug
  return Boolean(slug && activeOrg.value?.slug === slug)
    || isDemoAccountEmail(session.value?.user?.email, config.public.liveDemoEmail as string)
})


const userName = computed(() => session.value?.user?.name ?? t('dashboard.nav.userFallback'))
const userEmail = computed(() => session.value?.user?.email ?? '')
// Portrait first, account image second, initials last — see useUserAvatar.
const { avatarUrl } = await useUserAvatar()

async function handleSignOut() {
  isSigningOut.value = true
  await authClient.signOut()
  clearNuxtData()
  await navigateTo(localePath('/auth/sign-in'))
}

// ─────────────────────────────────────────────
// Dynamic job context
// ─────────────────────────────────────────────

const activeJobId = computed(() => {
  const baseName = getRouteBaseName(route)
  if (typeof baseName !== 'string' || !baseName.startsWith('dashboard-jobs-id')) return null
  const idParam = route.params.id
  if (typeof idParam !== 'string' || idParam === 'new') return null
  return idParam
})

const {
  data: sidebarJobsData,
} = useFetch('/api/jobs', {
  key: 'sidebar-jobs-list',
  query: { limit: 100 },
  headers: useRequestHeaders(['cookie']),
})

const sidebarJobs = computed(() => sidebarJobsData.value?.data ?? [])

const activeJobTitle = computed(() => {
  if (!activeJobId.value) return null
  const found = sidebarJobs.value.find((j: any) => j.id === activeJobId.value)
  return found?.title ?? tw('dashboard.nav.jobFallback')
})

const activeJobStatus = computed(() => {
  if (!activeJobId.value) return null
  const found = sidebarJobs.value.find((j: any) => j.id === activeJobId.value)
  return (found as any)?.status ?? null
})

const jobStatusBadgeClasses: Record<string, string> = {
  draft: 'bg-surface-50 text-surface-600 ring-surface-200 dark:bg-surface-800/60 dark:text-surface-400 dark:ring-surface-700',
  open: 'bg-success-50 text-success-700 ring-success-200 dark:bg-success-950/60 dark:text-success-400 dark:ring-success-800',
  closed: 'bg-warning-50 text-warning-700 ring-warning-200 dark:bg-warning-950/60 dark:text-warning-400 dark:ring-warning-800',
  archived: 'bg-surface-50 text-surface-400 ring-surface-200 dark:bg-surface-800/60 dark:text-surface-500 dark:ring-surface-700',
}

const { data: feedbackConfig } = useFetch('/api/feedback/config', {
  key: 'feedback-config',
  headers: useRequestHeaders(['cookie']),
})

const isFeedbackEnabled = computed(() => feedbackConfig.value?.enabled === true)

const { aiFeature } = useAiFeatures()

const { hasPage } = useEdition()
const jobTabs = computed(() => {
  if (!activeJobId.value) return []
  const base = `/dashboard/jobs/${activeJobId.value}`
  const tabs = [
    { label: t('dashboard.nav.jobTabs.pipeline'), to: base, icon: Kanban, exact: true, placement: 'primary' },
    { label: tw('dashboard.nav.jobTabs.candidates'), to: `${base}/candidates`, icon: Table2, exact: true, placement: 'primary' },
    { label: t('dashboard.nav.jobTabs.inbox'), to: `${base}/inbox`, icon: Inbox, exact: true, placement: 'primary' },
    { label: t('dashboard.nav.jobTabs.applicationForm'), to: `${base}/application-form`, icon: FileText, exact: true, placement: 'primary' },
    { label: t('dashboard.nav.jobTabs.promote'), to: `${base}/promote`, icon: Megaphone, exact: true, placement: 'primary' },
    { label: tw('dashboard.nav.jobTabs.import'), description: tw('dashboard.nav.jobTabs.importDesc'), to: `${base}/import`, icon: Upload, exact: true, placement: 'more' },
    { label: t('dashboard.nav.jobTabs.automation'), description: t('dashboard.nav.jobTabs.automationDesc'), to: `${base}/rules`, icon: Zap, exact: true, placement: 'more' },
    { label: t('dashboard.nav.jobTabs.sourceTracking'), description: tw('dashboard.nav.jobTabs.sourceTrackingDesc'), to: `${base}/source-tracking`, icon: Radio, exact: true, placement: 'more' },
    { label: t('dashboard.nav.jobTabs.aiAnalysis'), description: tw('dashboard.nav.jobTabs.aiAnalysisDesc'), to: `${base}/ai-analysis`, icon: Sparkles, exact: true, placement: 'more' },
    { label: tw('dashboard.nav.jobTabs.hiringTeam'), description: tw('dashboard.nav.jobTabs.hiringTeamDesc'), to: `${base}/hiring-team`, icon: Users, exact: true, placement: 'more' },
    { label: t('dashboard.nav.jobTabs.settings'), to: `${base}/settings`, icon: Settings, exact: true, placement: 'settings' },
  ]
  // AI-Free mode: the per-job AI analysis tab has nothing to show.
  // Enterprise job tabs (import, source tracking) are absent from a Community build.
  const available = tabs.filter(tab => hasPage(tab.to))
  return aiFeature('applicationScoring') ? available : available.filter(tab => tab.to !== `${base}/ai-analysis`)
})

const primaryJobTabs = computed(() => jobTabs.value.filter(tab => tab.placement === 'primary'))
const moreJobTabs = computed(() => jobTabs.value.filter(tab => tab.placement === 'more'))
const settingsJobTab = computed(() => jobTabs.value.find(tab => tab.placement === 'settings'))
const isMoreJobTabActive = computed(() => moreJobTabs.value.some(tab => isActiveRoute(tab.to, tab.exact)))

const jobMoreButtonRef = useTemplateRef<HTMLElement>('jobMoreButtonRoot')

function cancelJobMoreClose() {
  if (jobMoreCloseTimer) clearTimeout(jobMoreCloseTimer)
  jobMoreCloseTimer = undefined
}

function openJobMoreNav() {
  cancelJobMoreClose()
  const rect = jobMoreButtonRef.value?.getBoundingClientRect()
  if (rect) {
    const menuWidth = 256
    const pageGutter = 12
    jobMoreMenuPosition.value = {
      top: rect.bottom + 6,
      left: Math.min(Math.max(rect.left, pageGutter), window.innerWidth - menuWidth - pageGutter),
    }
  }
  showJobMoreNav.value = true
}

function toggleJobMoreNav() {
  if (showJobMoreNav.value) {
    showJobMoreNav.value = false
    return
  }
  openJobMoreNav()
}

function scheduleJobMoreClose() {
  cancelJobMoreClose()
  jobMoreCloseTimer = setTimeout(() => {
    showJobMoreNav.value = false
  }, 160)
}

// ─────────────────────────────────────────────
// Main navigation
// ─────────────────────────────────────────────

// The list itself lives in useDashboardNav() so the Organization page can show
// the same areas; `key` drives the primary/more split, never the label text.
const { navItems, primaryNavItems, moreNavItems } = useDashboardNav()

// Show a lock affordance on nav items the org's plan can't access yet. The
// link still works — it lands on the page's in-context upgrade card.
const { hasFeature } = usePlanFeature()
function isNavLocked(item: { feature?: PlanFeature }): boolean {
  return item.feature != null && !hasFeature(item.feature)
}

function isActiveRoute(to: string, exact: boolean) {
  const localizedTo = localePath(to)
  if (exact) return route.path === localizedTo
  return route.path === localizedTo || route.path.startsWith(`${localizedTo}/`)
}

// A plain mouse wheel only scrolls vertically, so on a narrow desktop window the
// overflowing nav links would be unreachable without a trackpad. Translate the
// vertical delta into horizontal scrolling while there's somewhere left to go.
const navScroller = useTemplateRef<HTMLElement>('navScrollerRoot')
function onNavWheel(e: WheelEvent) {
  const el = navScroller.value
  if (!el || e.deltaY === 0 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
  const max = el.scrollWidth - el.clientWidth
  if (max <= 0) return
  const next = Math.min(Math.max(el.scrollLeft + e.deltaY, 0), max)
  if (next === el.scrollLeft) return
  e.preventDefault()
  el.scrollLeft = next
}

// Close menus on route change
watch(() => route.path, () => {
  showUserMenu.value = false
  showMobileMenu.value = false
  showJobMoreNav.value = false
})

// ─────────────────────────────────────────────
// New Job button
// ─────────────────────────────────────────────

const newJobResetSignal = useState('new-job-reset-signal', () => 0)

function handleNewJobClick() {
  const newJobPath = localePath('/dashboard/jobs/new')
  // The test walkthrough sits on this same path under ?mode=test. From there
  // this button has to navigate, so the query — and the sample role it fills
  // the wizard with — is actually dropped.
  if (route.path === newJobPath && !route.query.mode) {
    // Already on the page: signal the wizard to reset instead of navigating
    newJobResetSignal.value++
  } else {
    navigateTo(newJobPath)
  }
}

// Close user menu on outside click
const userMenuRef = useTemplateRef<HTMLElement>('userMenuRoot')
const jobMoreMenuRef = useTemplateRef<HTMLElement>('jobMoreMenuRoot')
function onClickOutsideUser(e: MouseEvent) {
  if (userMenuRef.value && !userMenuRef.value.contains(e.target as Node)) {
    showUserMenu.value = false
  }
  if (
    jobMoreButtonRef.value
    && !jobMoreButtonRef.value.contains(e.target as Node)
    && !jobMoreMenuRef.value?.contains(e.target as Node)
  ) {
    showJobMoreNav.value = false
  }
}
onMounted(() => {
  document.addEventListener('click', onClickOutsideUser)
})
onUnmounted(() => {
  document.removeEventListener('click', onClickOutsideUser)
  cancelJobMoreClose()
})
</script>

<template>
  <header class="sticky top-0 z-50 w-full">
    <!-- Primary navigation bar -->
  <div v-if="!activeJobId" class="relative z-20 border-b border-surface-200/80 dark:border-surface-800/80 bg-white/80 dark:bg-surface-900/80 backdrop-blur-xl">
      <div class="flex h-14 items-center justify-between px-4 lg:px-6">
        <!-- Left: Logo + Nav -->
        <div class="flex min-w-0 flex-1 items-center gap-1 lg:gap-2">
          <!-- Logo — links to marketing site (reqcore.com), not app root -->
          <a
            :href="useRuntimeConfig().public.marketingUrl"
            class="flex shrink-0 items-center gap-2.5 px-2 py-1.5 rounded-lg no-underline hover:bg-surface-100/60 dark:hover:bg-surface-800/60 transition-colors mr-1 lg:mr-4"
          >
            <img src="/eagle-mascot-logo.png" :alt="$t('dashboard.nav.mascotAlt')" class="size-7 shrink-0 object-contain" />
            <span class="text-[15px] font-bold text-surface-900 dark:text-surface-100 hidden sm:block tracking-tight">Reqcore</span>
          </a>

          <!-- Desktop nav links — scroll horizontally once they outgrow the bar.
               The More dropdown sits outside the scroll box so its panel, which
               hangs below the 56px row, isn't clipped by the overflow. -->
          <nav class="hidden md:flex min-w-0 flex-1 items-center gap-0.5">
            <div
              ref="navScrollerRoot"
              class="flex min-w-0 items-center gap-0.5 overflow-x-auto scrollbar-none"
              @wheel="onNavWheel"
            >
              <NuxtLink
                v-for="item in primaryNavItems"
                :key="item.to"
                :to="$localePath(item.to)"
                class="relative flex shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 py-1.5 rounded-lg text-[13px] font-medium transition-all duration-200 no-underline"
                :class="isActiveRoute(item.to, item.exact)
                  ? 'text-brand-700 dark:text-brand-300 bg-brand-50/80 dark:bg-brand-950/40'
                  : 'text-surface-600 dark:text-surface-400 hover:text-surface-900 dark:hover:text-surface-100 hover:bg-surface-100/80 dark:hover:bg-surface-800/60'"
                :title="item.compact ? item.label : undefined"
                :aria-label="item.compact ? item.label : undefined"
              >
                <component :is="item.icon" class="size-4" />
                <span :class="item.compact && 'hidden min-[1400px]:inline'">{{ item.label }}</span>
              </NuxtLink>
            </div>

            <!-- More nav dropdown -->
            <div
              v-if="moreNavItems.length"
              class="relative shrink-0"
              @mouseenter="showMoreNav = true"
              @mouseleave="showMoreNav = false"
            >
              <button
                class="relative flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-medium transition-all duration-200 border-0 bg-transparent"
                :class="moreNavItems.some(i => isActiveRoute(i.to, i.exact))
                  ? 'text-brand-700 dark:text-brand-300 bg-brand-50/80 dark:bg-brand-950/40'
                  : 'text-surface-600 dark:text-surface-400 hover:text-surface-900 dark:hover:text-surface-100 hover:bg-surface-100/80 dark:hover:bg-surface-800/60'"
              >
                {{ $t('dashboard.nav.more') }}
                <ChevronDown
                  class="size-3 opacity-60 transition-transform duration-200"
                  :class="showMoreNav ? 'rotate-180' : ''"
                />
              </button>
  <Transition
    v-if="!activeJobId"
                enter-active-class="transition duration-150 ease-out"
                enter-from-class="opacity-0 scale-95 -translate-y-1"
                enter-to-class="opacity-100 scale-100 translate-y-0"
                leave-active-class="transition duration-100 ease-in"
                leave-from-class="opacity-100 scale-100 translate-y-0"
                leave-to-class="opacity-0 scale-95 -translate-y-1"
              >
                <div
                  v-if="showMoreNav"
                  class="absolute left-0 top-full z-50 pt-1.5"
                >
                  <div class="w-52 rounded-xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 shadow-xl shadow-surface-900/8 dark:shadow-surface-950/30 overflow-hidden py-1">
                    <NuxtLink
                      v-for="item in moreNavItems"
                      :key="item.to"
                      :to="$localePath(item.to)"
                      class="flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium transition-colors no-underline"
                      :class="isActiveRoute(item.to, item.exact)
                        ? 'text-brand-700 dark:text-brand-300 bg-brand-50 dark:bg-brand-950/40'
                        : 'text-surface-600 dark:text-surface-400 hover:text-surface-900 dark:hover:text-surface-100 hover:bg-surface-100 dark:hover:bg-surface-800'"
                    >
                      <component :is="item.icon" class="size-4" />
                      {{ item.label }}
                      <Lock
                        v-if="isNavLocked(item)"
                        class="ml-auto size-3 text-surface-400 dark:text-surface-500"
                      />
                    </NuxtLink>
                  </div>
                </div>
              </Transition>
            </div>
          </nav>
        </div>

        <!-- Right: Actions -->
        <div class="flex shrink-0 items-center gap-1 lg:gap-1.5 pl-2">
          <!-- Email verification pill (only while the signed-in user is unverified) -->
          <ClientOnly>
            <EmailVerificationPill
              v-if="session?.user && !session.user.emailVerified"
              :email="session.user.email"
            />
          </ClientOnly>

          <!-- New Job button (desktop) -->
          <button
            class="hidden sm:inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-1.5 text-[13px] font-semibold text-white shadow-sm shadow-brand-600/20 hover:bg-brand-700 hover:shadow-md hover:shadow-brand-600/25 active:bg-brand-800 transition-all duration-200 border-0"
            @click="handleNewJobClick"
          >
            <Plus class="size-3.5" />
            {{ tw('dashboard.nav.newJob') }}
          </button>

          <!-- Divider -->
          <div class="hidden sm:block w-px h-6 bg-surface-200 dark:bg-surface-700 mx-0.5" />

          <!-- User menu (desktop only — below md the hamburger menu carries all of this) -->
          <div ref="userMenuRoot" class="relative hidden md:block">
            <button
              class="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-100/80 dark:hover:bg-surface-800/60 transition-all duration-200 border-0 bg-transparent"
              @click="showUserMenu = !showUserMenu"
            >
              <UserAvatar :src="avatarUrl" :name="userName" size="xs" tone="gradient" />
              <ChevronDown
                class="size-3 text-surface-400 transition-transform duration-200"
                :class="showUserMenu ? 'rotate-180' : ''"
              />
            </button>

            <!-- User dropdown -->
            <Transition
              enter-active-class="transition duration-150 ease-out"
              enter-from-class="opacity-0 scale-95 -translate-y-1"
              enter-to-class="opacity-100 scale-100 translate-y-0"
              leave-active-class="transition duration-100 ease-in"
              leave-from-class="opacity-100 scale-100 translate-y-0"
              leave-to-class="opacity-0 scale-95 -translate-y-1"
            >
              <div
                v-if="showUserMenu"
                class="absolute right-0 top-[calc(100%+6px)] w-64 rounded-xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 shadow-xl shadow-surface-900/8 dark:shadow-surface-950/30"
              >
                <!-- User info header -->
                <div class="rounded-t-xl overflow-hidden px-4 py-3 border-b border-surface-100 dark:border-surface-800">
                  <div class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ userName }}</div>
                  <div class="text-xs text-surface-500 dark:text-surface-400 truncate mt-0.5">{{ userEmail }}</div>
                </div>

                <!-- Org switcher -->
                <div class="border-b border-surface-100 dark:border-surface-800 p-2">
                  <OrgSwitcher />
                </div>

                <!-- Preferences -->
                <div class="border-b border-surface-100 dark:border-surface-800 py-1">
                  <button
                    class="flex items-center gap-2.5 w-full px-4 py-2 text-sm text-surface-600 dark:text-surface-400 hover:bg-surface-50 dark:hover:bg-surface-800 hover:text-surface-900 dark:hover:text-surface-100 transition-colors border-0 bg-transparent text-left"
                    @click="toggleColorMode"
                  >
                    <Sun v-if="isDark" class="size-4" />
                    <Moon v-else class="size-4" />
                    {{ isDark ? $t('dashboard.nav.lightMode') : $t('dashboard.nav.darkMode') }}
                  </button>
                  <div class="flex items-center justify-between gap-2 px-4 py-2">
                    <span class="flex items-center gap-2.5 text-sm text-surface-600 dark:text-surface-400">
                      <Languages class="size-4" />
                      {{ $t('dashboard.nav.language') }}
                    </span>
                    <LanguageSwitcher drop-up />
                  </div>
                </div>

                <!-- Links -->
                <div class="border-b border-surface-100 dark:border-surface-800 py-1">
                  <NuxtLink
                    :to="$localePath('/dashboard/settings')"
                    class="flex items-center gap-2.5 px-4 py-2 text-sm transition-colors no-underline"
                    :class="isActiveRoute('/dashboard/settings', false)
                      ? 'text-brand-600 dark:text-brand-400 font-medium'
                      : 'text-surface-600 dark:text-surface-400 hover:bg-surface-50 dark:hover:bg-surface-800 hover:text-surface-900 dark:hover:text-surface-100'"
                  >
                    <Settings class="size-4" />
                    {{ $t('dashboard.nav.settings') }}
                  </NuxtLink>
                  <NuxtLink
                    :to="$localePath('/dashboard/updates')"
                    class="flex items-center gap-2.5 px-4 py-2 text-sm transition-colors no-underline"
                    :class="isActiveRoute('/dashboard/updates', false)
                      ? 'text-brand-600 dark:text-brand-400 font-medium'
                      : 'text-surface-600 dark:text-surface-400 hover:bg-surface-50 dark:hover:bg-surface-800 hover:text-surface-900 dark:hover:text-surface-100'"
                  >
                    <ArrowUpCircle class="size-4" />
                    {{ $t('dashboard.nav.updates') }}
                  </NuxtLink>
                  <button
                    v-if="isFeedbackEnabled"
                    class="flex items-center gap-2.5 w-full px-4 py-2 text-sm text-surface-600 dark:text-surface-400 hover:bg-surface-50 dark:hover:bg-surface-800 hover:text-surface-900 dark:hover:text-surface-100 transition-colors border-0 bg-transparent text-left"
                    @click="showFeedbackModal = true; showUserMenu = false"
                  >
                    <MessageSquarePlus class="size-4" />
                    {{ $t('dashboard.nav.reportIssue') }}
                  </button>
                </div>

                <!-- Sign out -->
                <div class="rounded-b-xl overflow-hidden py-1">
                  <button
                    class="flex items-center gap-2.5 w-full px-4 py-2 text-sm text-surface-600 dark:text-surface-400 hover:bg-surface-50 dark:hover:bg-surface-800 hover:text-surface-900 dark:hover:text-surface-100 transition-colors border-0 bg-transparent text-left"
                    :disabled="isSigningOut"
                    @click="handleSignOut"
                  >
                    <LogOut class="size-4" />
                    {{ isSigningOut ? $t('dashboard.nav.signingOut') : $t('dashboard.nav.signOut') }}
                  </button>
                </div>
              </div>
            </Transition>
          </div>

          <!-- Mobile hamburger -->
          <button
            class="flex md:hidden items-center justify-center size-8 rounded-lg text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:hover:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-800 transition-all duration-200 border-0 bg-transparent"
            @click="showMobileMenu = !showMobileMenu"
          >
            <X v-if="showMobileMenu" class="size-4" />
            <Menu v-else class="size-4" />
          </button>
        </div>
      </div>
    </div>

    <!-- Job context sub-navigation bar -->
    <Transition
      enter-active-class="transition duration-200 ease-out"
      enter-from-class="opacity-0 -translate-y-1"
      enter-to-class="opacity-100 translate-y-0"
    >
      <div
        v-if="activeJobId"
        class="relative z-10 border-b border-surface-200/60 dark:border-surface-800/60 bg-surface-50/90 dark:bg-surface-950/90 backdrop-blur-lg"
      >
        <div class="flex items-center gap-2 sm:gap-4 px-3 sm:px-4 lg:px-6 h-10 overflow-x-auto scrollbar-none">
          <NuxtLink
            :to="$localePath('/dashboard/jobs')"
            :aria-label="tw('dashboard.nav.allJobs')"
            class="flex items-center justify-center sm:justify-start gap-1 size-7 sm:size-auto rounded-lg sm:rounded-none hover:bg-surface-100 dark:hover:bg-surface-800 sm:hover:bg-transparent dark:sm:hover:bg-transparent text-xs font-medium text-surface-400 dark:text-surface-500 hover:text-surface-600 dark:hover:text-surface-300 transition-colors no-underline shrink-0 -ml-1 sm:ml-0"
          >
            <ChevronLeft class="size-4 sm:size-3.5" />
            <span class="hidden sm:inline">{{ tw('dashboard.nav.allJobs') }}</span>
          </NuxtLink>

          <div class="w-px h-4 bg-surface-200 dark:bg-surface-700 shrink-0" />

          <div class="hidden md:flex items-center gap-2 shrink-0 min-w-0">
            <Briefcase class="size-3.5 text-brand-500 shrink-0" />
            <span class="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate max-w-48">
              {{ activeJobTitle }}
            </span>
            <span
              v-if="activeJobStatus"
              class="inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-3xs font-semibold capitalize ring-1 ring-inset"
              :class="jobStatusBadgeClasses[activeJobStatus] ?? 'bg-surface-50 text-surface-600 ring-surface-200'"
            >
              {{ activeJobStatus }}
            </span>
          </div>

          <nav :aria-label="tw('dashboard.nav.jobNavAria')" class="flex items-center gap-0.5 md:ml-2">
            <NuxtLink
              v-for="tab in primaryJobTabs"
              :key="tab.to"
              :to="$localePath(tab.to)"
              class="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-all duration-200 no-underline whitespace-nowrap shrink-0"
              :class="isActiveRoute(tab.to, tab.exact)
                ? 'bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100 shadow-sm'
                : 'text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:hover:text-surface-200 hover:bg-white/60 dark:hover:bg-surface-800/60'"
            >
              <component :is="tab.icon" class="size-3.5" />
              <span class="hidden sm:inline">{{ tab.label }}</span>
            </NuxtLink>

            <div class="mx-1 h-4 w-px shrink-0 bg-surface-200 dark:bg-surface-700" />

            <div
              ref="jobMoreButtonRoot"
              class="relative shrink-0"
              @mouseenter="openJobMoreNav"
              @mouseleave="scheduleJobMoreClose"
            >
              <button
                type="button"
                class="flex items-center gap-1.5 whitespace-nowrap rounded-md border-0 bg-transparent px-2.5 py-1 text-xs font-medium transition-all duration-200"
                :class="isMoreJobTabActive
                  ? 'bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100 shadow-sm'
                  : 'text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:hover:text-surface-200 hover:bg-white/60 dark:hover:bg-surface-800/60'"
                :aria-expanded="showJobMoreNav"
                aria-haspopup="menu"
                aria-controls="job-more-navigation-menu"
                @click="toggleJobMoreNav"
                @keydown.esc="showJobMoreNav = false"
              >
                {{ $t('dashboard.nav.more') }}
                <ChevronDown
                  class="size-3 opacity-60 transition-transform duration-200"
                  :class="showJobMoreNav ? 'rotate-180' : ''"
                />
              </button>

            </div>

            <Teleport to="body">
              <Transition
                enter-active-class="transition duration-150 ease-out"
                enter-from-class="opacity-0 scale-95 -translate-y-1"
                enter-to-class="opacity-100 scale-100 translate-y-0"
                leave-active-class="transition duration-100 ease-in"
                leave-from-class="opacity-100 scale-100 translate-y-0"
                leave-to-class="opacity-0 scale-95 -translate-y-1"
              >
                <div
                  v-if="showJobMoreNav"
                  id="job-more-navigation-menu"
                  ref="jobMoreMenuRoot"
                  :style="{ top: `${jobMoreMenuPosition.top}px`, left: `${jobMoreMenuPosition.left}px` }"
                  class="fixed z-[200] w-64 origin-top-left overflow-hidden rounded-xl border border-surface-200 bg-white py-1.5 shadow-xl shadow-surface-900/8 dark:border-surface-700 dark:bg-surface-900 dark:shadow-surface-950/30"
                  role="menu"
                  @mouseenter="cancelJobMoreClose"
                  @mouseleave="scheduleJobMoreClose"
                >
                  <NuxtLink
                    v-for="tab in moreJobTabs"
                    :key="tab.to"
                    :to="$localePath(tab.to)"
                    class="flex items-start gap-3 px-3 py-2.5 no-underline transition-colors"
                    :class="isActiveRoute(tab.to, tab.exact)
                      ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300'
                      : 'text-surface-700 hover:bg-surface-50 dark:text-surface-300 dark:hover:bg-surface-800'"
                    role="menuitem"
                  >
                    <component :is="tab.icon" class="mt-0.5 size-4 shrink-0" />
                    <span class="min-w-0">
                      <span class="block text-sm font-medium leading-5">{{ tab.label }}</span>
                      <span class="block text-xs leading-4 text-surface-400 dark:text-surface-500">{{ tab.description }}</span>
                    </span>
                  </NuxtLink>
                </div>
              </Transition>
            </Teleport>

            <NuxtLink
              v-if="settingsJobTab"
              :to="$localePath(settingsJobTab.to)"
              class="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium no-underline transition-all duration-200"
              :class="isActiveRoute(settingsJobTab.to, settingsJobTab.exact)
                ? 'bg-white text-surface-900 shadow-sm dark:bg-surface-800 dark:text-surface-100'
                : 'text-surface-500 hover:bg-white/60 hover:text-surface-700 dark:text-surface-400 dark:hover:bg-surface-800/60 dark:hover:text-surface-200'"
            >
              <component :is="settingsJobTab.icon" class="size-3.5" />
              <span class="hidden lg:inline">{{ settingsJobTab.label }}</span>
            </NuxtLink>
          </nav>

          <div class="ml-auto flex items-center gap-2 shrink-0">
            <div id="job-sub-nav-actions" class="flex items-center gap-2" />
          </div>
        </div>
      </div>
    </Transition>

    <!-- Mobile navigation menu -->
    <Transition
      enter-active-class="transition duration-200 ease-out"
      enter-from-class="opacity-0 -translate-y-2"
      enter-to-class="opacity-100 translate-y-0"
      leave-active-class="transition duration-150 ease-in"
      leave-from-class="opacity-100 translate-y-0"
      leave-to-class="opacity-0 -translate-y-2"
    >
      <div
        v-if="showMobileMenu"
        class="relative z-10 md:hidden max-h-[calc(100dvh-3.5rem)] overflow-y-auto overscroll-contain border-b border-surface-200 dark:border-surface-800 bg-white/95 dark:bg-surface-900/95 backdrop-blur-xl"
      >
        <!-- Who you are signed in as -->
        <div class="px-4 pt-3 pb-2">
          <div class="flex items-center gap-3">
            <UserAvatar :src="avatarUrl" :name="userName" size="sm" tone="gradient" />
            <div class="min-w-0">
              <div class="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate">{{ userName }}</div>
              <div class="text-xs text-surface-500 dark:text-surface-400 truncate">{{ userEmail }}</div>
            </div>
          </div>
        </div>

        <nav class="px-4 pb-3 flex flex-col gap-1">
          <NuxtLink
            v-for="item in navItems"
            :key="item.to"
            :to="$localePath(item.to)"
            class="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all no-underline"
            :class="isActiveRoute(item.to, item.exact)
              ? 'bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300'
              : 'text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800'"
          >
            <component :is="item.icon" class="size-4" />
            {{ item.label }}
            <span
              v-if="item.comingSoon"
              class="ml-auto inline-flex items-center rounded-full bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 text-[9px] font-semibold leading-none text-amber-700 dark:text-amber-400 ring-1 ring-inset ring-amber-200/60 dark:ring-amber-800/40"
            >
              {{ $t('dashboard.nav.comingSoon') }}
            </span>
            <Lock
              v-else-if="isNavLocked(item)"
              class="ml-auto size-3.5 text-surface-400 dark:text-surface-500"
            />
          </NuxtLink>

          <button
            class="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium bg-brand-600 text-white hover:bg-brand-700 transition-colors sm:hidden mt-1 border-0 w-full"
            @click="handleNewJobClick(); showMobileMenu = false"
          >
            <Plus class="size-4" />
            {{ tw('dashboard.nav.newJob') }}
          </button>

          <!-- Get Started CTA (demo mode, mobile) -->
          <template v-if="isDemo">
            <div class="mt-2 pt-2 border-t border-surface-200 dark:border-surface-700">
              <p class="px-3 mb-1.5 text-xs font-medium text-surface-500 dark:text-surface-400 uppercase tracking-wider">{{ $t('dashboard.nav.getStarted') }}</p>
              <DemoSignupOptions compact @select="showMobileMenu = false" />
            </div>
          </template>
        </nav>

        <div class="px-4 pb-3 flex flex-col gap-2 border-t border-surface-100 dark:border-surface-800 pt-3">
          <OrgSwitcher />
          <LanguageSwitcher drop-up />
        </div>

        <!-- Account: mirrors the desktop avatar menu -->
        <div class="px-4 pb-3 pt-3 flex flex-col gap-1 border-t border-surface-100 dark:border-surface-800">
          <button
            class="flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-sm font-medium text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors border-0 bg-transparent text-left"
            @click="toggleColorMode"
          >
            <Sun v-if="isDark" class="size-4" />
            <Moon v-else class="size-4" />
            {{ isDark ? $t('dashboard.nav.lightMode') : $t('dashboard.nav.darkMode') }}
          </button>
          <NuxtLink
            :to="$localePath('/dashboard/updates')"
            class="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors no-underline"
            :class="isActiveRoute('/dashboard/updates', false)
              ? 'bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300'
              : 'text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800'"
          >
            <ArrowUpCircle class="size-4" />
            {{ $t('dashboard.nav.updates') }}
          </NuxtLink>
          <button
            v-if="isFeedbackEnabled"
            class="flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-sm font-medium text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors border-0 bg-transparent text-left"
            @click="showFeedbackModal = true; showMobileMenu = false"
          >
            <MessageSquarePlus class="size-4" />
            {{ $t('dashboard.nav.reportIssue') }}
          </button>
          <button
            class="flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-sm font-medium text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors border-0 bg-transparent text-left"
            :disabled="isSigningOut"
            @click="handleSignOut"
          >
            <LogOut class="size-4" />
            {{ isSigningOut ? $t('dashboard.nav.signingOut') : $t('dashboard.nav.signOut') }}
          </button>
        </div>
      </div>
    </Transition>
  </header>

  <!-- Feedback modal -->
  <FeedbackModal v-if="showFeedbackModal" @close="showFeedbackModal = false" />
</template>
