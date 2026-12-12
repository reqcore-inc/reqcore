/**
 * useDashboardNav — the top-level areas of the app.
 *
 * Drawn by the top bar (desktop links, More menu, mobile sheet) and by the
 * Organization page, which lists the same areas so a member can see at a
 * glance what their role and plan let them open.
 */
import type { Component } from 'vue'
import {
  Award, Briefcase, Building2, Calendar, FileText, Gift, Globe2, History, Inbox, LayoutDashboard, MessageCircle, Radio,
  Settings, Sparkles, Users,
} from 'lucide-vue-next'
import type { PlanFeature } from '~~/shared/billing'
import type { AiFeature } from '~~/shared/ai-features'

export interface DashboardNavItem {
  key: string
  label: string
  to: string
  icon: Component
  exact: boolean
  comingSoon?: boolean
  /** When set and the plan isn't entitled, the link shows a lock hint. */
  feature?: PlanFeature
  /** When set, the link is hidden while the org is in AI-Free mode. */
  aiFeature?: AiFeature
  /**
   * Label hides on tight desktop widths (icon and tooltip stay), so adding
   * the link did not push Settings out of a 1280px bar.
   */
  compact?: boolean
}

export function useDashboardNav() {
  const { t } = useI18n()
  const { talentBank } = useAccess()
  const { aiFeature } = useAiFeatures()
  const { mode, awardsEnabled, term, tw } = useAwardTerms()
  const { hasPage } = useEdition()

  const navItems = computed<DashboardNavItem[]>(() => {
    const items: DashboardNavItem[] = [
      { key: 'dashboard', label: t('dashboard.nav.items.dashboard'), to: '/dashboard', icon: LayoutDashboard, exact: true },
      // A grants workspace runs programmes for applicants; the pages are the same.
      { key: 'jobs', label: mode.value === 'grants' ? term('programs') : tw('dashboard.nav.items.jobs'), to: '/dashboard/jobs', icon: Briefcase, exact: false },
      { key: 'candidates', label: mode.value === 'grants' ? term('applicants') : tw('dashboard.nav.items.candidates'), to: '/dashboard/candidates', icon: Users, exact: false },
      { key: 'applications', label: t('dashboard.nav.items.applications'), to: '/dashboard/applications', icon: FileText, exact: false },
      { key: 'inbox', label: t('dashboard.nav.items.inbox'), to: '/dashboard/inbox', icon: Inbox, exact: true, feature: 'candidateMessaging' },
      { key: 'interviews', label: t('dashboard.nav.items.interviews'), to: '/dashboard/interviews', icon: Calendar, exact: false },
      ...(awardsEnabled.value
        ? [{ key: 'awards', label: term('awards'), to: '/dashboard/awards', icon: Award, exact: true, feature: 'awards' as const, compact: true }]
        : []),
      { key: 'assistant', label: t('dashboard.nav.items.assistant'), to: '/dashboard/chatbot', icon: MessageCircle, exact: false, feature: 'chatbot', aiFeature: 'chatbot' },
      { key: 'organization', label: t('dashboard.nav.items.organization'), to: '/dashboard/organization', icon: Building2, exact: true, compact: true },
      { key: 'timeline', label: t('dashboard.nav.items.timeline'), to: '/dashboard/timeline', icon: History, exact: true, feature: 'activityTimeline' },
      { key: 'sourceTracking', label: t('dashboard.nav.items.sourceTracking'), to: '/dashboard/source-tracking', icon: Radio, exact: true, feature: 'sourceAnalytics' },
      { key: 'referrals', label: t('dashboard.nav.items.referrals'), to: '/dashboard/referrals', icon: Gift, exact: true },
      { key: 'aiAnalysis', label: t('dashboard.nav.items.aiAnalysis'), to: '/dashboard/ai-analysis', icon: Sparkles, exact: true, feature: 'aiAnalytics', aiFeature: 'applicationScoring' },
      { key: 'careerPage', label: t('dashboard.nav.items.careerPage'), to: '/dashboard/settings/career-page', icon: Globe2, exact: true, feature: 'careerPage' },
      { key: 'settings', label: t('dashboard.nav.items.settings'), to: '/dashboard/settings', icon: Settings, exact: false },
    ]
    // The talent bank is the only area a role can lose outright: a panellist
    // sees candidates through their interviews, never the whole database.
    return items
      // Enterprise pages are absent from a Community build.
      .filter(item => hasPage(item.to))
      .filter(item => item.key !== 'candidates' || talentBank.value)
      .filter(item => !item.aiFeature || aiFeature(item.aiFeature))
      // Grant applications are reviewed directly, never interviewed.
      .filter(item => item.key !== 'interviews' || mode.value !== 'grants')
  })

  /** Keys shown as links in the bar; the rest go under More. */
  const primaryNavKeys = ['dashboard', 'jobs', 'candidates', 'applications', 'inbox', 'interviews', 'awards', 'assistant', 'organization', 'settings']
  const primaryNavItems = computed(() => navItems.value.filter(i => primaryNavKeys.includes(i.key)))
  const moreNavItems = computed(() => navItems.value.filter(i => !primaryNavKeys.includes(i.key)))

  return { navItems, primaryNavItems, moreNavItems }
}
