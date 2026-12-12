/**
 * useSettingsNav — the one list of settings pages.
 *
 * Drawn by the settings sidebar and by the Organization page's settings
 * directory, so a page added here appears in both. Each item says what it
 * takes to *change* it (`manage`): the Organization page uses that to tell a
 * member whether a page is theirs to edit or only to read. Items without
 * `manage` are personal (profile, account, notifications) — anyone edits
 * their own.
 */
import type { Component } from 'vue'
import {
  Archive, Award, Bell, Brain, Building2, ClipboardCheck, Columns3, CreditCard, Globe, Globe2, Inbox, Network, Plug,
  ShieldAlert, ShieldCheck, UserCircle, UserRound, Users,
} from 'lucide-vue-next'
import type { PlanFeature } from '~~/shared/billing'
import type { PermissionResource } from '~~/shared/org-overview'

export type SettingsPermissionRequest = Partial<Record<PermissionResource, readonly string[]>>

export interface SettingsNavItem {
  key: string
  label: string
  description: string
  to: string
  icon: Component
  exact: boolean
  badge?: string
  /** When set and the plan isn't entitled, the item shows a lock hint. */
  feature?: PlanFeature
  /** What editing the page requires; absent for per-user pages. */
  manage?: SettingsPermissionRequest
}

export interface SettingsNavGroup {
  key: 'organization' | 'recruiting' | 'integrations' | 'security' | 'account'
  label: string
  items: SettingsNavItem[]
}

export function useSettingsNav() {
  const { t } = useI18n()
  const { tw } = useAwardTerms()
  const { hasPage } = useEdition()

  const allGroups = computed<SettingsNavGroup[]>(() => [
    {
      key: 'organization',
      label: t('dashboard.settingsSidebar.groups.organization'),
      items: [
        {
          key: 'general',
          label: t('dashboard.settingsSidebar.nav.general.label'),
          description: t('dashboard.settingsSidebar.nav.general.description'),
          to: '/dashboard/settings',
          icon: Building2,
          exact: true,
          manage: { organization: ['update'] },
        },
        {
          key: 'localization',
          label: t('dashboard.settingsSidebar.nav.localization.label'),
          description: t('dashboard.settingsSidebar.nav.localization.description'),
          to: '/dashboard/settings/localization',
          icon: Globe,
          exact: true,
          manage: { organization: ['update'] },
        },
        {
          key: 'members',
          label: t('dashboard.settingsSidebar.nav.members.label'),
          description: t('dashboard.settingsSidebar.nav.members.description'),
          to: '/dashboard/settings/members',
          icon: Users,
          exact: true,
          manage: { member: ['create'] },
        },
        {
          key: 'departments',
          label: t('dashboard.settingsSidebar.nav.departments.label'),
          description: tw('dashboard.settingsSidebar.nav.departments.description'),
          to: '/dashboard/settings/departments',
          icon: Network,
          exact: true,
          feature: 'departments',
          manage: { department: ['update'] },
        },
        {
          key: 'billing',
          label: t('dashboard.settingsSidebar.nav.billing.label'),
          description: t('dashboard.settingsSidebar.nav.billing.description'),
          to: '/dashboard/settings/billing',
          icon: CreditCard,
          exact: true,
          manage: { organization: ['update'] },
        },
      ],
    },
    {
      key: 'recruiting',
      label: tw('dashboard.settingsSidebar.groups.recruiting'),
      items: [
        {
          key: 'pipeline',
          label: t('dashboard.settingsSidebar.nav.pipeline.label'),
          description: tw('dashboard.settingsSidebar.nav.pipeline.description'),
          to: '/dashboard/settings/pipeline',
          icon: Columns3,
          exact: true,
          manage: { pipelineStage: ['update'] },
        },
        {
          key: 'scorecards',
          label: tw('dashboard.settingsSidebar.nav.scorecards.label'),
          description: tw('dashboard.settingsSidebar.nav.scorecards.description'),
          to: '/dashboard/settings/scorecards',
          icon: ClipboardCheck,
          exact: true,
          manage: { scorecard: ['update'] },
        },
        {
          key: 'careerPage',
          label: tw('dashboard.settingsSidebar.nav.careerPage.label'),
          description: tw('dashboard.settingsSidebar.nav.careerPage.description'),
          to: '/dashboard/settings/career-page',
          icon: Globe2,
          exact: true,
          feature: 'careerPage',
          manage: { organization: ['update'] },
        },
        {
          key: 'openApplications',
          label: t('dashboard.openApplication.settings.title'),
          description: t('dashboard.openApplication.settings.navDescription'),
          to: '/dashboard/settings/open-applications',
          icon: Inbox,
          exact: true,
          manage: { job: ['update'] },
        },
        {
          key: 'talentBank',
          label: t('dashboard.talentBank.settings.title'),
          description: tw('dashboard.talentBank.settings.navDescription'),
          to: '/dashboard/settings/talent-bank',
          icon: Archive,
          exact: true,
          manage: { organization: ['update'] },
        },
        {
          key: 'awards',
          label: t('awards.settings.title'),
          description: t('awards.settings.navDescription'),
          to: '/dashboard/settings/awards',
          icon: Award,
          exact: true,
          badge: 'Beta',
          feature: 'awards',
          manage: { organization: ['update'] },
        },
      ],
    },
    {
      key: 'integrations',
      label: t('dashboard.settingsSidebar.groups.integrations'),
      items: [
        {
          key: 'integrations',
          label: t('dashboard.settingsSidebar.nav.integrations.label'),
          description: t('dashboard.settingsSidebar.nav.integrations.description'),
          to: '/dashboard/settings/integrations',
          icon: Plug,
          exact: true,
          feature: 'calendar',
        },
        {
          key: 'ai',
          label: t('dashboard.settingsSidebar.nav.ai.label'),
          description: t('dashboard.settingsSidebar.nav.ai.description'),
          to: '/dashboard/settings/ai',
          icon: Brain,
          // The only settings route with children: /ai/new and /ai/:id must
          // keep the AI item highlighted.
          exact: false,
          feature: 'byok',
          manage: { aiConfig: ['update'] },
        },
      ],
    },
    {
      key: 'security',
      label: t('dashboard.settingsSidebar.groups.security'),
      items: [
        {
          key: 'sso',
          label: t('dashboard.settingsSidebar.nav.sso.label'),
          description: t('dashboard.settingsSidebar.nav.sso.description'),
          to: '/dashboard/settings/sso',
          icon: ShieldCheck,
          exact: true,
          badge: 'Beta',
          feature: 'sso',
          manage: { organization: ['update'] },
        },
        {
          key: 'retention',
          label: t('retention.title'),
          description: t('retention.policy.title'),
          to: '/dashboard/settings/retention',
          icon: ShieldAlert,
          exact: true,
          manage: { organization: ['update'] },
        },
      ],
    },
    {
      key: 'account',
      label: t('dashboard.settingsSidebar.groups.account'),
      items: [
        {
          key: 'profile',
          label: t('dashboard.settingsSidebar.nav.profile.label'),
          description: t('dashboard.settingsSidebar.nav.profile.description'),
          to: '/dashboard/settings/profile',
          icon: UserRound,
          exact: true,
        },
        {
          key: 'account',
          label: t('dashboard.settingsSidebar.nav.account.label'),
          description: t('dashboard.settingsSidebar.nav.account.description'),
          to: '/dashboard/settings/account',
          icon: UserCircle,
          exact: true,
        },
        // Notification preferences are per user, not per organization.
        {
          key: 'notifications',
          label: t('dashboard.settingsSidebar.nav.notifications.label'),
          description: t('dashboard.settingsSidebar.nav.notifications.description'),
          to: '/dashboard/settings/notifications',
          icon: Bell,
          exact: true,
        },
      ],
    },
  ])

  // Enterprise settings pages (departments, awards, calendar, SSO) are absent
  // from a Community build; drop their entries and any group left empty.
  const groups = computed<SettingsNavGroup[]>(() => allGroups.value
    .map(group => ({ ...group, items: group.items.filter(item => hasPage(item.to)) }))
    .filter(group => group.items.length > 0))

  const items = computed(() => groups.value.flatMap(group => group.items))

  return { groups, items }
}
