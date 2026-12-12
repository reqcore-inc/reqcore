<script setup lang="ts">
import type { Component } from 'vue'
import {
  Users, UserPlus, Shield, ShieldCheck, Crown,
  Trash2, ChevronDown, Loader2,
  Mail, Clock, X, Check, AlertTriangle, RefreshCw,
  Link2, Copy, UserCheck, UserX, MessageSquare, Search,
  Briefcase, ClipboardList,
} from 'lucide-vue-next'
import { ASSIGNABLE_ORG_ROLES, type AssignableOrgRole } from '~~/shared/permissions'

/** Grant wording in a grants workspace; recruiting copy otherwise. */
const { tw } = useAwardTerms()

definePageMeta({})

const { t } = useI18n()

useSeoMeta({
  title: () => t('dashboard.settings.members.seoTitle'),
  description: () => t('dashboard.settings.members.subtitle'),
})

const { activeOrg } = useCurrentOrg()
const { data: session } = await authClient.useSession(useFetch)
const { allowed: canManageMembers } = usePermission({ member: ['create'] })
const { allowed: canInvite } = usePermission({ invitation: ['create'] })
const { track } = useTrack()
const { allowed: canCancelInvite } = usePermission({ invitation: ['cancel'] })
const {
  listInviteLinks: fetchInviteLinksApi,
  createInviteLink: createInviteLinkApi,
  revokeInviteLink: revokeInviteLinkApi,
} = useInviteLinks()

// ─────────────────────────────────────────────
// Members list
// ─────────────────────────────────────────────
const members = ref<Array<{
  id: string
  userId: string
  role: string
  user: { name: string; email: string; image?: string }
  createdAt: Date
}>>([])
const isLoadingMembers = ref(true)
const membersError = ref('')

async function fetchMembers() {
  isLoadingMembers.value = true
  membersError.value = ''
  try {
    const result = await authClient.organization.listMembers()
    if (result.error) throw new Error(String(result.error.message ?? t('dashboard.settings.members.errLoadMembers')))
    members.value = (result.data?.members ?? []) as typeof members.value
  }
  catch (err: unknown) {
    membersError.value = err instanceof Error ? err.message : t('dashboard.settings.members.errLoadMembers')
  }
  finally {
    isLoadingMembers.value = false
  }
}

onMounted(fetchMembers)

// ─────────────────────────────────────────────
// Members search & pagination
// ─────────────────────────────────────────────
const memberSearch = ref('')
const roleFilter = ref<'all' | string>('all')
const membersPerPage = 20
const visibleCount = ref(membersPerPage)

const filteredMembers = computed(() => {
  const q = memberSearch.value.trim().toLowerCase()
  return members.value.filter((m) => {
    if (roleFilter.value !== 'all' && m.role !== roleFilter.value) return false
    if (!q) return true
    return m.user.name?.toLowerCase().includes(q)
      || m.user.email?.toLowerCase().includes(q)
      || m.role.toLowerCase().includes(q)
  })
})

const visibleMembers = computed(() => filteredMembers.value.slice(0, visibleCount.value))
const hasMoreMembers = computed(() => visibleCount.value < filteredMembers.value.length)

function showMoreMembers() {
  visibleCount.value += membersPerPage
}

// Reset visible count when the list is narrowed down
watch([memberSearch, roleFilter], () => {
  visibleCount.value = membersPerPage
})

// ─────────────────────────────────────────────
// Invite member
// ─────────────────────────────────────────────
const showInviteForm = ref(false)
const inviteEmail = ref('')
const inviteRole = ref<AssignableOrgRole>('member')
const isInviting = ref(false)
const inviteSuccess = ref('')
const inviteError = ref('')

function resetInviteForm() {
  inviteEmail.value = ''
  inviteRole.value = 'member'
  inviteError.value = ''
  inviteSuccess.value = ''
}

async function handleInvite() {
  if (!canInvite.value || !inviteEmail.value.trim()) return
  isInviting.value = true
  inviteError.value = ''
  inviteSuccess.value = ''

  try {
    const result = await authClient.organization.inviteMember({
      email: inviteEmail.value.trim().toLowerCase(),
      role: inviteRole.value,
    })
    if (result.error) throw new Error(String(result.error.message ?? t('dashboard.settings.members.errSendInvite')))
    inviteSuccess.value = t('dashboard.settings.members.inviteSent', { email: inviteEmail.value.trim() })
    track('member_invited')
    inviteEmail.value = ''
    inviteRole.value = 'member'
    setTimeout(() => { inviteSuccess.value = '' }, 5000)
    // Show what was just created rather than leaving it behind another tab.
    activeTab.value = 'invitations'
    await fetchInvitations()
  }
  catch (err: unknown) {
    inviteError.value = err instanceof Error ? err.message : t('dashboard.settings.members.errSendInvite')
  }
  finally {
    isInviting.value = false
  }
}

// ─────────────────────────────────────────────
// Pending invitations
// ─────────────────────────────────────────────
const pendingInvitations = ref<Array<{
  id: string
  email: string
  role: string
  status: string
  expiresAt: Date
  inviterId: string
}>>([])
const isLoadingInvitations = ref(true)
const invitationsError = ref('')
const resendingInvitation = ref<string | null>(null)
const cancellingInvitation = ref<string | null>(null)
const resendSuccess = ref('')

async function fetchInvitations() {
  isLoadingInvitations.value = true
  invitationsError.value = ''
  try {
    const result = await authClient.organization.listInvitations({
      query: {},
    })
    if (result.error) throw new Error(String(result.error.message ?? t('dashboard.settings.members.errLoadInvitations')))
    const allInvitations = (result.data ?? []) as typeof pendingInvitations.value
    pendingInvitations.value = allInvitations.filter(inv => inv.status === 'pending')
  }
  catch (err: unknown) {
    invitationsError.value = err instanceof Error ? err.message : t('dashboard.settings.members.errLoadInvitations')
  }
  finally {
    isLoadingInvitations.value = false
  }
}

onMounted(fetchInvitations)

async function handleResendInvitation(invitation: { id: string; email: string; role: string }) {
  resendingInvitation.value = invitation.id
  resendSuccess.value = ''
  inviteError.value = ''

  try {
    const result = await authClient.organization.inviteMember({
      email: invitation.email,
      role: invitation.role as AssignableOrgRole,
      resend: true,
    })
    if (result.error) throw new Error(String(result.error.message ?? t('dashboard.settings.members.errResendInvite')))
    resendSuccess.value = t('dashboard.settings.members.inviteResent', { email: invitation.email })
    setTimeout(() => { resendSuccess.value = '' }, 5000)
    await fetchInvitations()
  }
  catch (err: unknown) {
    inviteError.value = err instanceof Error ? err.message : t('dashboard.settings.members.errResendInvite')
  }
  finally {
    resendingInvitation.value = null
  }
}

async function handleCancelInvitation(invitationId: string) {
  cancellingInvitation.value = invitationId

  try {
    const result = await authClient.organization.cancelInvitation({
      invitationId,
    })
    if (result.error) throw new Error(String(result.error.message ?? t('dashboard.settings.members.errCancelInvite')))
    await fetchInvitations()
  }
  catch (err: unknown) {
    invitationsError.value = err instanceof Error ? err.message : t('dashboard.settings.members.errCancelInvite')
  }
  finally {
    cancellingInvitation.value = null
  }
}

function isExpired(expiresAt: Date | string): boolean {
  return new Date(expiresAt) < new Date()
}

function formatExpiresAt(expiresAt: Date | string): string {
  const date = new Date(expiresAt)
  if (date < new Date()) return 'Expired'
  const diffMs = date.getTime() - Date.now()
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60))
  if (diffHours < 1) {
    const diffMinutes = Math.floor(diffMs / (1000 * 60))
    return t('dashboard.settings.members.expiresMinutes', { count: diffMinutes })
  }
  if (diffHours < 24) return t('dashboard.settings.members.expiresHours', { count: diffHours })
  const diffDays = Math.floor(diffHours / 24)
  return t('dashboard.settings.members.expiresDays', { count: diffDays })
}

// ─────────────────────────────────────────────
// Invite links (shareable)
// ─────────────────────────────────────────────
const inviteLinks = ref<InviteLink[]>([])
const isLoadingLinks = ref(true)
const linksError = ref('')
const showCreateLinkForm = ref(false)
const newLinkRole = ref<AssignableOrgRole>('member')
const newLinkMaxUses = ref<string | number>('')
const newLinkExpiresInHours = ref(168) // 7 days default
const isCreatingLink = ref(false)
const createLinkError = ref('')
const createLinkSuccess = ref('')
const copiedLinkId = ref<string | null>(null)
const revokingLinkId = ref<string | null>(null)

async function fetchInviteLinks() {
  isLoadingLinks.value = true
  linksError.value = ''
  try {
    inviteLinks.value = await fetchInviteLinksApi()
  }
  catch (err: unknown) {
    linksError.value = err instanceof Error ? err.message : t('dashboard.settings.members.errLoadLinks')
  }
  finally {
    isLoadingLinks.value = false
  }
}

onMounted(fetchInviteLinks)

async function handleCreateLink() {
  isCreatingLink.value = true
  createLinkError.value = ''
  createLinkSuccess.value = ''

  try {
    // Vue 3 auto-coerces type="number" input values to numbers (even without .number
    // modifier), so newLinkMaxUses.value can be a number or an empty string.
    const rawMaxUses = newLinkMaxUses.value
    const maxUses = (rawMaxUses !== '' && rawMaxUses !== null)
      ? parseInt(String(rawMaxUses), 10)
      : null
    if (maxUses !== null && (isNaN(maxUses) || maxUses < 1)) {
      createLinkError.value = t('dashboard.settings.members.errMaxUses')
      return
    }

    await createInviteLinkApi({
      role: newLinkRole.value,
      maxUses,
      expiresInHours: newLinkExpiresInHours.value,
    })

    createLinkSuccess.value = t('dashboard.settings.members.linkCreated')
    showCreateLinkForm.value = false
    newLinkRole.value = 'member'
    newLinkMaxUses.value = ''
    newLinkExpiresInHours.value = 168
    setTimeout(() => { createLinkSuccess.value = '' }, 5000)
    await fetchInviteLinks()
  }
  catch (err: any) {
    createLinkError.value = err?.data?.statusMessage || t('dashboard.settings.members.errCreateLink')
  }
  finally {
    isCreatingLink.value = false
  }
}

function getInviteLinkUrl(token: string): string {
  return `${window.location.origin}/join/${token}`
}

async function copyLinkToClipboard(link: { id: string; token: string }) {
  try {
    await navigator.clipboard.writeText(getInviteLinkUrl(link.token))
    copiedLinkId.value = link.id
    setTimeout(() => { copiedLinkId.value = null }, 2000)
  }
  catch {
    // Fallback for non-secure contexts
    const textArea = document.createElement('textarea')
    textArea.value = getInviteLinkUrl(link.token)
    document.body.appendChild(textArea)
    textArea.select()
    document.execCommand('copy')
    document.body.removeChild(textArea)
    copiedLinkId.value = link.id
    setTimeout(() => { copiedLinkId.value = null }, 2000)
  }
}

async function handleRevokeLink(linkId: string) {
  revokingLinkId.value = linkId

  try {
    await revokeInviteLinkApi(linkId)
    await fetchInviteLinks()
  }
  catch (err: any) {
    linksError.value = err?.data?.statusMessage || t('dashboard.settings.members.errRevokeLink')
  }
  finally {
    revokingLinkId.value = null
  }
}

function isLinkActive(link: { expiresAt: string; maxUses: number | null; useCount: number }): boolean {
  const notExpired = new Date(link.expiresAt) > new Date()
  const notExhausted = link.maxUses === null || link.useCount < link.maxUses
  return notExpired && notExhausted
}

const expiryOptions = computed(() => [
  { label: t('dashboard.settings.members.expiry.h1'), value: 1 },
  { label: t('dashboard.settings.members.expiry.h6'), value: 6 },
  { label: t('dashboard.settings.members.expiry.h24'), value: 24 },
  { label: t('dashboard.settings.members.expiry.d3'), value: 72 },
  { label: t('dashboard.settings.members.expiry.d7'), value: 168 },
  { label: t('dashboard.settings.members.expiry.d14'), value: 336 },
  { label: t('dashboard.settings.members.expiry.d30'), value: 720 },
])

// ─────────────────────────────────────────────
// Join requests
// ─────────────────────────────────────────────
const joinRequests = ref<Array<{
  id: string
  message: string | null
  status: string
  createdAt: string
  userName: string
  userEmail: string
  userImage: string | null
}>>([])
const isLoadingJoinRequests = ref(true)
const joinRequestsError = ref('')
const approvingRequestId = ref<string | null>(null)
const rejectingRequestId = ref<string | null>(null)
const joinRequestActionError = ref('')

async function fetchJoinRequests() {
  isLoadingJoinRequests.value = true
  joinRequestsError.value = ''
  try {
    const data = await $fetch('/api/join-requests')
    joinRequests.value = data as typeof joinRequests.value
  }
  catch (err: unknown) {
    joinRequestsError.value = err instanceof Error ? err.message : t('dashboard.settings.members.errLoadRequests')
  }
  finally {
    isLoadingJoinRequests.value = false
  }
}

onMounted(fetchJoinRequests)

async function handleApproveRequest(requestId: string) {
  approvingRequestId.value = requestId
  joinRequestActionError.value = ''

  try {
    await $fetch(`/api/join-requests/${requestId}/approve`, { method: 'POST' })
    await Promise.all([fetchJoinRequests(), fetchMembers()])
  }
  catch (err: any) {
    joinRequestActionError.value = err?.data?.statusMessage || t('dashboard.settings.members.errApprove')
  }
  finally {
    approvingRequestId.value = null
  }
}

async function handleRejectRequest(requestId: string) {
  rejectingRequestId.value = requestId
  joinRequestActionError.value = ''

  try {
    await $fetch(`/api/join-requests/${requestId}/reject`, { method: 'POST' })
    await fetchJoinRequests()
  }
  catch (err: any) {
    joinRequestActionError.value = err?.data?.statusMessage || t('dashboard.settings.members.errReject')
  }
  finally {
    rejectingRequestId.value = null
  }
}

// ─────────────────────────────────────────────
// Role management
// ─────────────────────────────────────────────
const activeDropdown = ref<string | null>(null)
const isUpdatingRole = ref<string | null>(null)
const roleUpdateError = ref('')

function toggleDropdown(memberId: string) {
  activeDropdown.value = activeDropdown.value === memberId ? null : memberId
}

function closeDropdown() {
  activeDropdown.value = null
}

async function handleUpdateRole(memberId: string, newRole: AssignableOrgRole) {
  isUpdatingRole.value = memberId
  roleUpdateError.value = ''

  try {
    const result = await authClient.organization.updateMemberRole({
      memberId,
      role: newRole,
    })
    if (result.error) throw new Error(String(result.error.message ?? t('dashboard.settings.members.errUpdateRole')))
    await fetchMembers()
  }
  catch (err: unknown) {
    roleUpdateError.value = err instanceof Error ? err.message : t('dashboard.settings.members.errUpdateRole')
  }
  finally {
    isUpdatingRole.value = null
    closeDropdown()
  }
}

// ─────────────────────────────────────────────
// Remove member
// ─────────────────────────────────────────────
const memberToRemove = ref<{ id: string; name: string } | null>(null)
const isRemoving = ref(false)
const removeError = ref('')

async function handleRemoveMember() {
  if (!memberToRemove.value) return

  // Guard: prevent removing yourself even if called programmatically
  const currentUserId = session.value?.user?.id
  const targetMember = members.value.find(m => m.id === memberToRemove.value?.id)
  if (targetMember && currentUserId && targetMember.userId === currentUserId) {
    removeError.value = t('dashboard.settings.members.errRemoveSelf')
    return
  }

  isRemoving.value = true
  removeError.value = ''

  try {
    const result = await authClient.organization.removeMember({
      memberIdOrEmail: memberToRemove.value.id,
    })
    if (result.error) throw new Error(String(result.error.message ?? t('dashboard.settings.members.errRemoveMember')))
    memberToRemove.value = null
    await fetchMembers()
  }
  catch (err: unknown) {
    removeError.value = err instanceof Error ? err.message : t('dashboard.settings.members.errRemoveMember')
  }
  finally {
    isRemoving.value = false
  }
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────
// The `member` key is Better Auth's default and the column value; the UI calls
// it a recruiter (see shared/permissions.ts).
const roleConfig = computed<Record<string, { label: string; color: string; bg: string; icon: Component }>>(() => ({
  owner: { label: t('dashboard.settings.members.roleOwner'), color: 'text-warning-700 dark:text-warning-400', bg: 'bg-warning-50 dark:bg-warning-950', icon: Crown },
  admin: { label: t('dashboard.settings.members.roleAdmin'), color: 'text-brand-700 dark:text-brand-400', bg: 'bg-brand-50 dark:bg-brand-950', icon: ShieldCheck },
  member: { label: tw('dashboard.settings.members.roleRecruiter'), color: 'text-surface-700 dark:text-surface-300', bg: 'bg-surface-100 dark:bg-surface-800', icon: Shield },
  hiringManager: { label: tw('dashboard.settings.members.roleHiringManager'), color: 'text-success-700 dark:text-success-400', bg: 'bg-success-50 dark:bg-success-950', icon: Briefcase },
  interviewer: { label: tw('dashboard.settings.members.roleInterviewer'), color: 'text-surface-600 dark:text-surface-400', bg: 'bg-surface-50 dark:bg-surface-800/60', icon: ClipboardList },
}))

function getRoleConfig(role: string) {
  return roleConfig.value[role] ?? roleConfig.value.member!
}

/** What each assignable role reaches, for the invite form and the role menu. */
const roleDescriptionKeys: Record<AssignableOrgRole, string> = {
  admin: 'dashboard.settings.members.roleDescAdmin',
  member: 'dashboard.settings.members.roleDescRecruiter',
  hiringManager: 'dashboard.settings.members.roleDescHiringManager',
  interviewer: 'dashboard.settings.members.roleDescInterviewer',
}

const assignableRoleOptions = computed(() => ASSIGNABLE_ORG_ROLES.map(role => ({
  value: role,
  label: getRoleConfig(role).label,
  description: t(roleDescriptionKeys[role]),
  icon: getRoleConfig(role).icon,
  color: getRoleConfig(role).color,
})))

/** Role filter options, each with how many members currently hold that role. */
const memberRoleOptions = computed(() => {
  const counts = new Map<string, number>()
  for (const m of members.value) counts.set(m.role, (counts.get(m.role) ?? 0) + 1)
  return [...counts.entries()].map(([role, count]) => ({
    value: role,
    label: `${getRoleConfig(role).label} (${count})`,
  }))
})

// ─────────────────────────────────────────────
// Tabs — one home per thing you can act on, so the page opens on the team
// instead of a stack of half-empty cards.
// ─────────────────────────────────────────────
type MembersTab = 'members' | 'invitations' | 'requests' | 'links'

const activeTab = ref<MembersTab>('members')

const activeLinkCount = computed(() => inviteLinks.value.filter(isLinkActive).length)

const tabs = computed(() => {
  const list: Array<{
    id: MembersTab
    label: string
    icon: Component
    count: number
    /** Draws the eye: something is waiting for a decision. */
    attention?: boolean
  }> = [
    { id: 'members', label: t('dashboard.settings.members.tabMembers'), icon: Users, count: members.value.length },
  ]
  if (!canInvite.value) return list

  list.push(
    { id: 'invitations', label: t('dashboard.settings.members.tabInvitations'), icon: Mail, count: pendingInvitations.value.length },
    {
      id: 'requests',
      label: t('dashboard.settings.members.tabRequests'),
      icon: UserCheck,
      count: joinRequests.value.length,
      attention: joinRequests.value.length > 0,
    },
    { id: 'links', label: t('dashboard.settings.members.tabLinks'), icon: Link2, count: activeLinkCount.value },
  )
  return list
})

/** Open the email invite panel — it sits above the tabs, so it is always reachable. */
function startInvite() {
  showInviteForm.value = true
  inviteError.value = ''
  nextTick(() => document.getElementById('invite-email')?.focus())
}

/** Jump to the links tab with the create form already open. */
function startCreateLink() {
  activeTab.value = 'links'
  showCreateLinkForm.value = true
  createLinkError.value = ''
}

/** The last member standing has no one to manage — offer the two ways out. */
const showSoloPrompt = computed(() =>
  canInvite.value
  && !isLoadingMembers.value
  && !membersError.value
  && members.value.length === 1
  && pendingInvitations.value.length === 0,
)

function isCurrentUser(userId: string) {
  return session.value?.user?.id === userId
}

// Your own row uses the avatar the rest of the dashboard shows, portrait and
// all. Colleagues fall back to their account image: their org portraits are
// served from an own-profile route, so this list cannot read them.
const { avatarUrl } = await useUserAvatar()
function memberAvatar(userId: string, image?: string | null) {
  return isCurrentUser(userId) ? avatarUrl.value : (image ?? null)
}

// Close dropdown on click outside — store reference for cleanup
function handleClickOutside(e: MouseEvent) {
  const target = e.target as HTMLElement
  if (!target.closest('[data-member-actions]')) {
    closeDropdown()
  }
}

onMounted(() => {
  document.addEventListener('click', handleClickOutside)
})

onUnmounted(() => {
  document.removeEventListener('click', handleClickOutside)
})

// ─────────────────────────────────────────────
// Shared classes — same vocabulary as the other settings pages
// ─────────────────────────────────────────────
const cardClass = 'rounded-xl border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900'
const cardHeaderClass = 'px-4 sm:px-6 py-4 border-b border-surface-200 dark:border-surface-800'
const primaryButtonClass = 'inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
const secondaryButtonClass = 'inline-flex items-center gap-1.5 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 px-3.5 py-2 text-sm font-medium text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800 transition-colors disabled:opacity-50'
const rowButtonClass = 'inline-flex items-center gap-1.5 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-3 py-1.5 text-xs font-medium text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-700 transition-colors disabled:opacity-50'
const rowDangerButtonClass = 'inline-flex items-center gap-1.5 rounded-lg border border-danger-200 dark:border-danger-800 bg-white dark:bg-surface-800 px-3 py-1.5 text-xs font-medium text-danger-600 dark:text-danger-400 hover:bg-danger-50 dark:hover:bg-danger-950/40 transition-colors disabled:opacity-50'
const closeButtonClass = 'p-1 rounded-md text-surface-400 hover:text-surface-600 dark:hover:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors'
const selectClass = 'appearance-none rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 pl-3 pr-8 py-2 text-sm text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors'
const listRowClass = 'px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 hover:bg-surface-50 dark:hover:bg-surface-800/50 transition-colors'
const emptyStateClass = 'px-4 sm:px-6 py-10 text-center text-sm text-surface-500 dark:text-surface-400'
</script>
<template>
  <div class="mx-auto max-w-3xl">
    <!-- ── Page header: what this page is, and the two ways to grow the team ── -->
    <div class="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <h1 class="text-lg font-semibold text-surface-900 dark:text-surface-50">
          {{ $t('dashboard.settings.members.title') }}
        </h1>
        <p class="text-sm text-surface-500 dark:text-surface-400 mt-0.5">
          {{ $t('dashboard.settings.members.subtitle') }}
        </p>
      </div>

      <div v-if="canInvite" class="flex shrink-0 items-center gap-2">
        <button type="button" :class="secondaryButtonClass" @click="startCreateLink">
          <Link2 class="size-4" />
          {{ $t('dashboard.settings.members.createLink') }}
        </button>
        <button type="button" :class="primaryButtonClass" @click="startInvite">
          <UserPlus class="size-4" />
          {{ $t('dashboard.settings.members.inviteButton') }}
        </button>
      </div>
    </div>

    <!-- ── Invite panel — above the tabs, so it is reachable from anywhere ── -->
    <Transition
      enter-active-class="transition-all duration-200"
      leave-active-class="transition-all duration-200"
      enter-from-class="opacity-0 -translate-y-2"
      leave-to-class="opacity-0 -translate-y-2"
    >
      <div v-if="canInvite && showInviteForm" :class="[cardClass, 'mb-6 p-5']">
        <div class="flex items-start justify-between gap-3 mb-4">
          <div class="flex items-center gap-2">
            <UserPlus class="size-5 text-brand-600 dark:text-brand-400" />
            <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">
              {{ $t('dashboard.settings.members.inviteTitle') }}
            </h2>
          </div>
          <button
            type="button"
            :class="closeButtonClass"
            :aria-label="$t('dashboard.settings.members.close')"
            @click="showInviteForm = false; resetInviteForm()"
          >
            <X class="size-4" />
          </button>
        </div>

        <label for="invite-email" class="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
          {{ $t('dashboard.settings.members.email') }}
        </label>
        <input
          id="invite-email"
          v-model="inviteEmail"
          type="email"
          :placeholder="$t('dashboard.settings.members.phEmail')"
          class="input"
          @keydown.enter="handleInvite"
        />

        <!-- Roles as cards: the access each one grants is the whole decision. -->
        <p class="mt-4 mb-2 text-xs font-medium text-surface-600 dark:text-surface-400">
          {{ $t('dashboard.settings.members.chooseRole') }}
        </p>
        <div class="grid gap-2 sm:grid-cols-2">
          <label
            v-for="opt in assignableRoleOptions"
            :key="opt.value"
            class="flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 transition-colors"
            :class="inviteRole === opt.value
              ? 'border-brand-500 bg-brand-50/50 dark:border-brand-600 dark:bg-brand-950/30'
              : 'border-surface-200 dark:border-surface-700 hover:border-surface-300 dark:hover:border-surface-600'"
          >
            <input v-model="inviteRole" type="radio" :value="opt.value" class="mt-0.5 accent-brand-600" />
            <span class="min-w-0">
              <span class="flex items-center gap-1.5 text-sm font-medium text-surface-800 dark:text-surface-200">
                <component :is="opt.icon" class="size-3.5" :class="opt.color" />
                {{ opt.label }}
              </span>
              <span class="mt-0.5 block text-xs text-surface-500 dark:text-surface-400">{{ opt.description }}</span>
            </span>
          </label>
        </div>

        <div class="mt-4 flex items-center gap-3">
          <button
            type="button"
            :disabled="isInviting || !inviteEmail.trim()"
            :class="primaryButtonClass"
            @click="handleInvite"
          >
            <Loader2 v-if="isInviting" class="size-4 animate-spin" />
            <Mail v-else class="size-4" />
            {{ isInviting ? $t('dashboard.actions.sending') : $t('dashboard.settings.members.sendInvite') }}
          </button>
        </div>

        <Transition
          enter-active-class="transition-opacity duration-300"
          leave-active-class="transition-opacity duration-300"
          enter-from-class="opacity-0"
          leave-to-class="opacity-0"
        >
          <div v-if="inviteSuccess" class="mt-3 flex items-center gap-2 text-sm text-success-600 dark:text-success-400">
            <Check class="size-4" />
            {{ inviteSuccess }}
          </div>
        </Transition>

        <div v-if="inviteError" class="mt-3 rounded-lg bg-danger-50 dark:bg-danger-950/40 border border-danger-200 dark:border-danger-900 px-3 py-2 text-sm text-danger-700 dark:text-danger-400">
          {{ inviteError }}
        </div>
      </div>
    </Transition>

    <!-- ── Page-level banners ─────────────────────────────────────── -->
    <div v-if="roleUpdateError" class="mb-4 rounded-lg bg-danger-50 dark:bg-danger-950/40 border border-danger-200 dark:border-danger-900 px-4 py-3 text-sm text-danger-700 dark:text-danger-400 flex items-center justify-between">
      <span>{{ roleUpdateError }}</span>
      <button
        type="button"
        class="text-danger-500 hover:text-danger-700 transition-colors"
        :aria-label="$t('dashboard.settings.members.close')"
        @click="roleUpdateError = ''"
      >
        <X class="size-4" />
      </button>
    </div>

    <Transition
      enter-active-class="transition-opacity duration-300"
      leave-active-class="transition-opacity duration-300"
      enter-from-class="opacity-0"
      leave-to-class="opacity-0"
    >
      <div v-if="resendSuccess" class="mb-4 flex items-center gap-2 rounded-lg bg-success-50 dark:bg-success-950/40 border border-success-200 dark:border-success-900 px-4 py-3 text-sm text-success-700 dark:text-success-400">
        <Check class="size-4" />
        {{ resendSuccess }}
      </div>
    </Transition>

    <Transition
      enter-active-class="transition-opacity duration-300"
      leave-active-class="transition-opacity duration-300"
      enter-from-class="opacity-0"
      leave-to-class="opacity-0"
    >
      <div v-if="createLinkSuccess" class="mb-4 flex items-center gap-2 rounded-lg bg-success-50 dark:bg-success-950/40 border border-success-200 dark:border-success-900 px-4 py-3 text-sm text-success-700 dark:text-success-400">
        <Check class="size-4" />
        {{ createLinkSuccess }}
      </div>
    </Transition>

    <!-- ── Tabs ───────────────────────────────────────────────────── -->
    <div v-if="tabs.length > 1" class="mb-4 flex items-center gap-1 overflow-x-auto scrollbar-none border-b border-surface-200 dark:border-surface-800" role="tablist">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        role="tab"
        :aria-selected="activeTab === tab.id"
        class="-mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors"
        :class="activeTab === tab.id
          ? 'border-brand-600 text-brand-700 dark:border-brand-500 dark:text-brand-400'
          : 'border-transparent text-surface-500 dark:text-surface-400 hover:text-surface-800 dark:hover:text-surface-200'"
        @click="activeTab = tab.id"
      >
        <component :is="tab.icon" class="size-4" />
        {{ tab.label }}
        <span
          v-if="tab.count > 0"
          class="rounded-full px-1.5 py-0.5 text-xs font-semibold tabular-nums"
          :class="tab.attention
            ? 'bg-warning-100 text-warning-700 dark:bg-warning-950 dark:text-warning-400'
            : 'bg-surface-100 text-surface-600 dark:bg-surface-800 dark:text-surface-300'"
        >{{ tab.count }}</span>
      </button>
    </div>

    <!-- ── Members ────────────────────────────────────────────────── -->
    <section v-if="activeTab === 'members'" :class="cardClass">
      <div :class="cardHeaderClass">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex items-center gap-3">
            <div class="flex items-center justify-center size-10 shrink-0 rounded-lg bg-brand-50 dark:bg-brand-950 text-brand-600 dark:text-brand-400">
              <Users class="size-5" />
            </div>
            <div>
              <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.settings.members.teamMembers') }}</h2>
              <p class="text-sm text-surface-500 dark:text-surface-400">
                {{ isLoadingMembers ? $t('dashboard.actions.loading') : $t('dashboard.settings.members.memberCount', members.length) }}
              </p>
            </div>
          </div>

          <div v-if="!isLoadingMembers && members.length > 5" class="flex shrink-0 items-center gap-2">
            <div class="relative flex-1 sm:flex-none">
              <Search class="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-surface-400 pointer-events-none" />
              <input
                v-model="memberSearch"
                type="text"
                :placeholder="$t('dashboard.settings.members.phSearchMembers')"
                class="w-full sm:w-44 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 pl-8.5 pr-3 py-1.5 text-sm text-surface-900 dark:text-surface-100 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
              />
            </div>
            <div class="relative">
              <select
                v-model="roleFilter"
                :aria-label="$t('dashboard.settings.members.role')"
                class="appearance-none rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 pl-3 pr-8 py-1.5 text-sm text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500 transition-colors"
              >
                <option value="all">{{ $t('dashboard.settings.members.filterAllRoles') }}</option>
                <option v-for="opt in memberRoleOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
              </select>
              <ChevronDown class="absolute right-2.5 top-1/2 -translate-y-1/2 size-3 text-surface-400 pointer-events-none" />
            </div>
          </div>
        </div>
      </div>

      <!-- Loading state -->
      <div v-if="isLoadingMembers" class="px-4 sm:px-6 py-8 text-center text-surface-400 text-sm">
        <Loader2 class="size-5 animate-spin mx-auto mb-2" />
        {{ $t('dashboard.settings.members.loadingMembers') }}
      </div>

      <!-- Error state -->
      <div v-else-if="membersError" class="px-4 sm:px-6 py-8 text-center">
        <AlertTriangle class="size-6 text-danger-400 mx-auto mb-2" />
        <p class="text-sm text-danger-600 dark:text-danger-400">{{ membersError }}</p>
        <button type="button" class="mt-2 text-sm text-brand-600 hover:text-brand-700 underline" @click="fetchMembers">
          {{ $t('dashboard.settings.members.retry') }}
        </button>
      </div>

      <template v-else>
        <!-- No match for the current search or filter -->
        <div v-if="filteredMembers.length === 0" :class="emptyStateClass">
          <p>{{ $t('dashboard.settings.members.noSearchMatches') }}</p>
          <button
            type="button"
            class="mt-2 text-sm font-medium text-brand-600 dark:text-brand-400 hover:text-brand-700 transition-colors"
            @click="memberSearch = ''; roleFilter = 'all'"
          >
            {{ $t('dashboard.settings.members.clearFilters') }}
          </button>
        </div>

        <div v-else class="divide-y divide-surface-100 dark:divide-surface-800">
          <div
            v-for="m in visibleMembers"
            :key="m.id"
            class="px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 hover:bg-surface-50 dark:hover:bg-surface-800/50 transition-colors"
          >
            <div class="flex items-center gap-3 sm:gap-4 flex-1 min-w-0">
              <UserAvatar
                :src="memberAvatar(m.userId, m.user.image)"
                :name="m.user.name"
                size="md"
                ring="ring-2 ring-surface-100 dark:ring-surface-800"
              />

              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2">
                  <span class="text-sm font-medium text-surface-900 dark:text-surface-100 truncate">
                    {{ m.user.name }}
                  </span>
                  <span v-if="isCurrentUser(m.userId)" class="text-xs text-surface-400 dark:text-surface-500">{{ $t('dashboard.settings.members.you') }}</span>
                </div>
                <div class="text-sm text-surface-500 dark:text-surface-400 truncate">
                  <a
                    :href="`mailto:${m.user.email}`"
                    target="_blank"
                    class="hover:text-brand-600 dark:hover:text-brand-400 hover:underline cursor-pointer transition-colors"
                  >{{ m.user.email }}</a>
                </div>
              </div>
            </div>

            <!-- The role badge is the control: a menu behind a static pill is a
                 dead end nobody clicks. -->
            <div class="flex items-center gap-2 pl-[3.25rem] sm:pl-0 flex-shrink-0">
              <div
                v-if="canManageMembers && !isCurrentUser(m.userId) && m.role !== 'owner'"
                class="relative"
                data-member-actions
              >
                <button
                  type="button"
                  :class="[getRoleConfig(m.role).bg, getRoleConfig(m.role).color]"
                  class="inline-flex items-center gap-1.5 rounded-full border border-transparent px-2.5 py-1 text-xs font-medium hover:border-surface-300 dark:hover:border-surface-600 transition-colors"
                  :title="$t('dashboard.settings.members.changeRole')"
                  :aria-expanded="activeDropdown === m.id"
                  aria-haspopup="menu"
                  @click.stop="toggleDropdown(m.id)"
                >
                  <component :is="getRoleConfig(m.role).icon" class="size-3" />
                  {{ getRoleConfig(m.role).label }}
                  <ChevronDown class="size-3 opacity-60" />
                </button>

                <Transition
                  enter-active-class="transition-all duration-150"
                  leave-active-class="transition-all duration-100"
                  enter-from-class="opacity-0 scale-95"
                  leave-to-class="opacity-0 scale-95"
                >
                  <div
                    v-if="activeDropdown === m.id"
                    role="menu"
                    class="absolute right-0 top-full mt-1 w-64 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 shadow-lg z-50 overflow-hidden"
                  >
                    <div class="py-1 border-b border-surface-100 dark:border-surface-800">
                      <div class="px-3 py-1.5 text-xs font-medium text-surface-400 dark:text-surface-500 uppercase tracking-wider">
                        {{ $t('dashboard.settings.members.changeRole') }}
                      </div>
                      <button
                        v-for="opt in assignableRoleOptions.filter(o => o.value !== m.role)"
                        :key="opt.value"
                        type="button"
                        role="menuitem"
                        :disabled="isUpdatingRole === m.id"
                        class="w-full px-3 py-2 text-left hover:bg-surface-50 dark:hover:bg-surface-800 transition-colors flex items-start gap-2 disabled:opacity-50 bg-transparent border-0"
                        @click="handleUpdateRole(m.id, opt.value)"
                      >
                        <component :is="opt.icon" class="mt-0.5 size-3.5 shrink-0" :class="opt.color" />
                        <span class="min-w-0">
                          <span class="block text-sm text-surface-700 dark:text-surface-300">{{ opt.label }}</span>
                          <span class="block text-xs text-surface-400 dark:text-surface-500">{{ opt.description }}</span>
                        </span>
                      </button>
                    </div>

                    <div class="py-1">
                      <button
                        type="button"
                        role="menuitem"
                        class="w-full px-3 py-2 text-left text-sm text-danger-600 dark:text-danger-400 hover:bg-danger-50 dark:hover:bg-danger-950/40 transition-colors flex items-center gap-2 bg-transparent border-0"
                        @click="memberToRemove = { id: m.id, name: m.user.name }; closeDropdown()"
                      >
                        <Trash2 class="size-3.5" />
                        {{ $t('dashboard.settings.members.removeMember') }}
                      </button>
                    </div>
                  </div>
                </Transition>
              </div>

              <span
                v-else
                :class="[getRoleConfig(m.role).bg, getRoleConfig(m.role).color]"
                class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium"
              >
                <component :is="getRoleConfig(m.role).icon" class="size-3" />
                {{ getRoleConfig(m.role).label }}
              </span>

              <Loader2 v-if="isUpdatingRole === m.id" class="size-4 shrink-0 animate-spin text-brand-500" />
            </div>
          </div>

          <div v-if="hasMoreMembers" class="px-4 sm:px-6 py-3 text-center">
            <button
              type="button"
              class="text-sm font-medium text-brand-600 dark:text-brand-400 hover:text-brand-700 dark:hover:text-brand-300 transition-colors"
              @click="showMoreMembers"
            >
              {{ $t('dashboard.settings.members.showMore', { count: filteredMembers.length - visibleCount }) }}
            </button>
          </div>
        </div>

        <!-- Alone in the org: say so, and give the two ways out. -->
        <div v-if="showSoloPrompt" class="px-4 sm:px-6 pb-5 pt-4">
          <div class="rounded-xl border border-dashed border-surface-300 dark:border-surface-700 px-5 py-6 text-center">
            <div class="mx-auto mb-3 flex size-10 items-center justify-center rounded-full bg-brand-50 dark:bg-brand-950 text-brand-600 dark:text-brand-400">
              <UserPlus class="size-5" />
            </div>
            <h3 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.settings.members.soloTitle') }}</h3>
            <p class="mx-auto mt-1 max-w-sm text-sm text-surface-500 dark:text-surface-400">{{ $t('dashboard.settings.members.soloBody') }}</p>
            <div class="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button type="button" :class="primaryButtonClass" @click="startInvite">
                <Mail class="size-4" />
                {{ $t('dashboard.settings.members.inviteByEmail') }}
              </button>
              <button type="button" :class="secondaryButtonClass" @click="startCreateLink">
                <Link2 class="size-4" />
                {{ $t('dashboard.settings.members.shareLink') }}
              </button>
            </div>
          </div>
        </div>
      </template>

      <!-- What every role reaches — the question the role column always raises. -->
      <details class="border-t border-surface-100 dark:border-surface-800 px-4 sm:px-6 py-3 group">
        <summary class="flex cursor-pointer list-none items-center gap-1.5 text-sm font-medium text-surface-600 dark:text-surface-400 hover:text-surface-900 dark:hover:text-surface-200">
          <ChevronDown class="size-4 transition-transform group-open:rotate-180" />
          {{ $t('dashboard.settings.members.rolesTitle') }}
        </summary>
        <dl class="mt-3 grid gap-2.5 sm:grid-cols-2">
          <div v-for="opt in assignableRoleOptions" :key="opt.value" class="flex items-start gap-2">
            <component :is="opt.icon" class="mt-0.5 size-3.5 shrink-0" :class="opt.color" />
            <div class="min-w-0">
              <dt class="text-sm font-medium text-surface-800 dark:text-surface-200">{{ opt.label }}</dt>
              <dd class="text-xs text-surface-500 dark:text-surface-400">{{ opt.description }}</dd>
            </div>
          </div>
          <div class="flex items-start gap-2">
            <Crown class="mt-0.5 size-3.5 shrink-0 text-warning-600 dark:text-warning-400" />
            <div class="min-w-0">
              <dt class="text-sm font-medium text-surface-800 dark:text-surface-200">{{ $t('dashboard.settings.members.roleOwner') }}</dt>
              <dd class="text-xs text-surface-500 dark:text-surface-400">{{ $t('dashboard.settings.members.roleDescOwner') }}</dd>
            </div>
          </div>
        </dl>
      </details>
    </section>

    <!-- ── Pending invitations ────────────────────────────────────── -->
    <section v-else-if="activeTab === 'invitations'" :class="cardClass">
      <div :class="cardHeaderClass">
        <div class="flex items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            <div class="flex items-center justify-center size-10 shrink-0 rounded-lg bg-warning-50 dark:bg-warning-950 text-warning-600 dark:text-warning-400">
              <Clock class="size-5" />
            </div>
            <div class="min-w-0">
              <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.settings.members.pendingInvitations') }}</h2>
              <p class="text-sm text-surface-500 dark:text-surface-400">
                {{ isLoadingInvitations ? $t('dashboard.actions.loading') : $t('dashboard.settings.members.invitationCount', pendingInvitations.length) }}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div v-if="isLoadingInvitations" class="px-4 sm:px-6 py-8 text-center text-surface-400 text-sm">
        <Loader2 class="size-5 animate-spin mx-auto mb-2" />
        {{ $t('dashboard.settings.members.loadingInvitations') }}
      </div>

      <div v-else-if="invitationsError" class="px-4 sm:px-6 py-8 text-center">
        <AlertTriangle class="size-6 text-danger-400 mx-auto mb-2" />
        <p class="text-sm text-danger-600 dark:text-danger-400">{{ invitationsError }}</p>
        <button type="button" class="mt-2 text-sm text-brand-600 hover:text-brand-700 underline" @click="fetchInvitations">
          {{ $t('dashboard.settings.members.retry') }}
        </button>
      </div>

      <div v-else-if="pendingInvitations.length === 0" :class="emptyStateClass">
        <Mail class="mx-auto mb-2 size-5 text-surface-300 dark:text-surface-600" />
        <p class="mx-auto max-w-sm">{{ $t('dashboard.settings.members.noPendingInvitations') }}</p>
        <button type="button" :class="[primaryButtonClass, 'mt-4']" @click="startInvite">
          <Mail class="size-4" />
          {{ $t('dashboard.settings.members.inviteByEmail') }}
        </button>
      </div>

      <div v-else class="divide-y divide-surface-100 dark:divide-surface-800">
        <div v-for="inv in pendingInvitations" :key="inv.id" :class="listRowClass">
          <div class="flex items-center gap-3 sm:gap-4 flex-1 min-w-0">
            <div class="size-9 shrink-0 rounded-full bg-surface-100 dark:bg-surface-800 flex items-center justify-center text-surface-400 dark:text-surface-500">
              <Mail class="size-4" />
            </div>
            <div class="min-w-0">
              <div class="text-sm font-medium text-surface-900 dark:text-surface-100 truncate">
                <a
                  :href="`mailto:${inv.email}`"
                  target="_blank"
                  class="hover:text-brand-600 dark:hover:text-brand-400 hover:underline cursor-pointer transition-colors"
                >{{ inv.email }}</a>
              </div>
              <div class="flex items-center gap-2 text-xs text-surface-400 dark:text-surface-500">
                <span
                  :class="[getRoleConfig(inv.role).bg, getRoleConfig(inv.role).color]"
                  class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
                >
                  <component :is="getRoleConfig(inv.role).icon" class="size-2.5" />
                  {{ getRoleConfig(inv.role).label }}
                </span>
                <span :class="isExpired(inv.expiresAt) ? 'text-danger-500' : ''">
                  {{ formatExpiresAt(inv.expiresAt) }}
                </span>
              </div>
            </div>
          </div>

          <div v-if="canCancelInvite" class="flex items-center gap-1.5 flex-shrink-0 pl-12 sm:pl-0">
            <button
              type="button"
              :disabled="resendingInvitation === inv.id"
              :class="rowButtonClass"
              :title="$t('dashboard.settings.members.resendTitle')"
              @click="handleResendInvitation(inv)"
            >
              <Loader2 v-if="resendingInvitation === inv.id" class="size-3 animate-spin" />
              <RefreshCw v-else class="size-3" />
              {{ $t('dashboard.settings.members.resend') }}
            </button>
            <button
              type="button"
              :disabled="cancellingInvitation === inv.id"
              :class="rowDangerButtonClass"
              :title="$t('dashboard.settings.members.cancelInvitation')"
              @click="handleCancelInvitation(inv.id)"
            >
              <Loader2 v-if="cancellingInvitation === inv.id" class="size-3 animate-spin" />
              <X v-else class="size-3" />
              {{ $t('dashboard.settings.members.cancel') }}
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- ── Join requests ──────────────────────────────────────────── -->
    <section v-else-if="activeTab === 'requests'" :class="cardClass">
      <div :class="cardHeaderClass">
        <div class="flex items-center gap-3">
          <div class="flex items-center justify-center size-10 shrink-0 rounded-lg bg-warning-50 dark:bg-warning-950 text-warning-600 dark:text-warning-400">
            <UserCheck class="size-5" />
          </div>
          <div>
            <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.settings.members.joinRequests') }}</h2>
            <p class="text-sm text-surface-500 dark:text-surface-400">
              {{ isLoadingJoinRequests ? $t('dashboard.actions.loading') : $t('dashboard.settings.members.requestCount', joinRequests.length) }}
            </p>
          </div>
        </div>
      </div>

      <div v-if="joinRequestActionError" class="px-4 sm:px-6 py-2 flex items-center justify-between text-sm text-danger-700 dark:text-danger-400 bg-danger-50 dark:bg-danger-950/40 border-b border-danger-200 dark:border-danger-900">
        <span>{{ joinRequestActionError }}</span>
        <button
          type="button"
          class="text-danger-500 hover:text-danger-700 transition-colors"
          :aria-label="$t('dashboard.settings.members.close')"
          @click="joinRequestActionError = ''"
        >
          <X class="size-4" />
        </button>
      </div>

      <div v-if="isLoadingJoinRequests" class="px-4 sm:px-6 py-8 text-center text-surface-400 text-sm">
        <Loader2 class="size-5 animate-spin mx-auto mb-2" />
        {{ $t('dashboard.settings.members.loadingJoinRequests') }}
      </div>

      <div v-else-if="joinRequestsError" class="px-4 sm:px-6 py-8 text-center">
        <AlertTriangle class="size-6 text-danger-400 mx-auto mb-2" />
        <p class="text-sm text-danger-600 dark:text-danger-400">{{ joinRequestsError }}</p>
        <button type="button" class="mt-2 text-sm text-brand-600 hover:text-brand-700 underline" @click="fetchJoinRequests">
          {{ $t('dashboard.settings.members.retry') }}
        </button>
      </div>

      <div v-else-if="joinRequests.length === 0" :class="emptyStateClass">
        <UserCheck class="mx-auto mb-2 size-5 text-surface-300 dark:text-surface-600" />
        <p class="mx-auto max-w-sm">{{ $t('dashboard.settings.members.noJoinRequests') }}</p>
      </div>

      <div v-else class="divide-y divide-surface-100 dark:divide-surface-800">
        <div v-for="req in joinRequests" :key="req.id" :class="listRowClass">
          <div class="flex items-center gap-3 sm:gap-4 flex-1 min-w-0">
            <UserAvatar
              :src="req.userImage"
              :name="req.userName"
              size="sm"
              ring="ring-2 ring-surface-100 dark:ring-surface-800"
            />

            <div class="flex-1 min-w-0">
              <div class="text-sm font-medium text-surface-900 dark:text-surface-100 truncate">
                {{ req.userName }}
              </div>
              <div class="text-xs text-surface-500 dark:text-surface-400 truncate">
                {{ req.userEmail }}
              </div>
              <div v-if="req.message" class="mt-1 text-xs text-surface-500 dark:text-surface-400 italic flex items-start gap-1">
                <MessageSquare class="size-3 mt-0.5 flex-shrink-0" />
                <span class="truncate">"{{ req.message }}"</span>
              </div>
            </div>
          </div>

          <div class="flex items-center gap-1.5 flex-shrink-0 pl-12 sm:pl-0">
            <button
              type="button"
              :disabled="approvingRequestId === req.id"
              class="inline-flex items-center gap-1.5 rounded-lg bg-success-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-success-700 transition-colors disabled:opacity-50"
              :title="$t('dashboard.settings.members.approveTitle')"
              @click="handleApproveRequest(req.id)"
            >
              <Loader2 v-if="approvingRequestId === req.id" class="size-3 animate-spin" />
              <UserCheck v-else class="size-3" />
              {{ $t('dashboard.settings.members.approve') }}
            </button>
            <button
              type="button"
              :disabled="rejectingRequestId === req.id"
              :class="rowDangerButtonClass"
              :title="$t('dashboard.settings.members.rejectTitle')"
              @click="handleRejectRequest(req.id)"
            >
              <Loader2 v-if="rejectingRequestId === req.id" class="size-3 animate-spin" />
              <UserX v-else class="size-3" />
              {{ $t('dashboard.settings.members.reject') }}
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- ── Invite links ───────────────────────────────────────────── -->
    <section v-else-if="activeTab === 'links'" :class="cardClass">
      <div :class="cardHeaderClass">
        <div class="flex items-center gap-3 min-w-0">
          <div class="flex items-center justify-center size-10 shrink-0 rounded-lg bg-brand-50 dark:bg-brand-950 text-brand-600 dark:text-brand-400">
            <Link2 class="size-5" />
          </div>
          <div class="min-w-0">
            <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.settings.members.inviteLinks') }}</h2>
            <p class="text-sm text-surface-500 dark:text-surface-400">
              {{ $t('dashboard.settings.members.inviteLinksBody') }}
            </p>
          </div>
        </div>
      </div>

      <Transition
        enter-active-class="transition-all duration-200"
        leave-active-class="transition-all duration-200"
        enter-from-class="opacity-0 -translate-y-2"
        leave-to-class="opacity-0 -translate-y-2"
      >
        <div v-if="showCreateLinkForm" class="px-4 sm:px-6 py-4 border-b border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-800/50">
          <div class="flex items-center justify-between mb-3">
            <h3 class="text-sm font-medium text-surface-900 dark:text-surface-100">{{ $t('dashboard.settings.members.newInviteLink') }}</h3>
            <button
              type="button"
              :class="closeButtonClass"
              :aria-label="$t('dashboard.settings.members.close')"
              @click="showCreateLinkForm = false; createLinkError = ''"
            >
              <X class="size-4" />
            </button>
          </div>

          <div class="flex flex-wrap gap-3 items-end">
            <div>
              <label for="link-role" class="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">{{ $t('dashboard.settings.members.role') }}</label>
              <div class="relative">
                <select id="link-role" v-model="newLinkRole" :class="[selectClass, 'py-1.5']">
                  <option v-for="opt in assignableRoleOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                </select>
                <ChevronDown class="absolute right-2.5 top-1/2 -translate-y-1/2 size-3 text-surface-400 pointer-events-none" />
              </div>
            </div>

            <div>
              <label for="link-expiry" class="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">{{ $t('dashboard.settings.members.expiresIn') }}</label>
              <div class="relative">
                <select id="link-expiry" v-model="newLinkExpiresInHours" :class="[selectClass, 'py-1.5']">
                  <option v-for="opt in expiryOptions" :key="opt.value" :value="opt.value">
                    {{ opt.label }}
                  </option>
                </select>
                <ChevronDown class="absolute right-2.5 top-1/2 -translate-y-1/2 size-3 text-surface-400 pointer-events-none" />
              </div>
            </div>

            <div>
              <label for="link-max-uses" class="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">{{ $t('dashboard.settings.members.maxUses') }}</label>
              <input
                id="link-max-uses"
                v-model="newLinkMaxUses"
                type="number"
                min="1"
                :placeholder="$t('dashboard.settings.members.phUnlimited')"
                class="w-28 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-3 py-1.5 text-sm text-surface-900 dark:text-surface-100 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 transition-colors"
              />
            </div>

            <button type="button" :disabled="isCreatingLink" :class="[primaryButtonClass, 'py-1.5']" @click="handleCreateLink">
              <Loader2 v-if="isCreatingLink" class="size-3.5 animate-spin" />
              {{ $t('dashboard.settings.members.create') }}
            </button>
          </div>

          <div v-if="createLinkError" class="mt-2 text-xs text-danger-600 dark:text-danger-400">
            {{ createLinkError }}
          </div>
        </div>
      </Transition>

      <div v-if="isLoadingLinks" class="px-4 sm:px-6 py-8 text-center text-surface-400 text-sm">
        <Loader2 class="size-5 animate-spin mx-auto mb-2" />
        {{ $t('dashboard.settings.members.loadingLinks') }}
      </div>

      <div v-else-if="linksError" class="px-4 sm:px-6 py-8 text-center">
        <AlertTriangle class="size-6 text-danger-400 mx-auto mb-2" />
        <p class="text-sm text-danger-600 dark:text-danger-400">{{ linksError }}</p>
        <button type="button" class="mt-2 text-sm text-brand-600 hover:text-brand-700 underline" @click="fetchInviteLinks">
          {{ $t('dashboard.settings.members.retry') }}
        </button>
      </div>

      <div v-else-if="inviteLinks.length === 0" :class="emptyStateClass">
        <Link2 class="mx-auto mb-2 size-5 text-surface-300 dark:text-surface-600" />
        <p class="mx-auto max-w-sm">{{ $t('dashboard.settings.members.noLinks') }}</p>
        <button v-if="!showCreateLinkForm" type="button" :class="[primaryButtonClass, 'mt-4']" @click="startCreateLink">
          <Link2 class="size-4" />
          {{ $t('dashboard.settings.members.createLink') }}
        </button>
      </div>

      <div v-else class="divide-y divide-surface-100 dark:divide-surface-800">
        <div
          v-for="link in inviteLinks"
          :key="link.id"
          :class="listRowClass"
        >
          <div class="flex items-center gap-3 sm:gap-4 flex-1 min-w-0" :class="{ 'opacity-60': !isLinkActive(link) }">
            <div class="flex-shrink-0">
              <div
                class="size-9 rounded-full flex items-center justify-center"
                :class="isLinkActive(link) ? 'bg-brand-100 dark:bg-brand-950 text-brand-600 dark:text-brand-400' : 'bg-surface-100 dark:bg-surface-800 text-surface-400'"
              >
                <Link2 class="size-4" />
              </div>
            </div>

            <div class="min-w-0">
              <div class="flex items-center gap-2 text-sm font-medium text-surface-900 dark:text-surface-100">
                <span
                  :class="[getRoleConfig(link.role).bg, getRoleConfig(link.role).color]"
                  class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
                >
                  <component :is="getRoleConfig(link.role).icon" class="size-2.5" />
                  {{ getRoleConfig(link.role).label }}
                </span>
                <span v-if="!isLinkActive(link)" class="text-xs text-danger-500">{{ $t('dashboard.settings.members.inactive') }}</span>
              </div>
              <div class="flex flex-wrap items-center gap-x-3 text-xs text-surface-400 dark:text-surface-500 mt-0.5">
                <span>
                  {{ link.maxUses
                    ? $t('dashboard.settings.members.linkUses', { count: link.useCount, max: link.maxUses })
                    : $t('dashboard.settings.members.linkUsesUnlimited', { count: link.useCount }) }}
                </span>
                <span :class="isExpired(link.expiresAt) ? 'text-danger-500' : ''">
                  {{ formatExpiresAt(link.expiresAt) }}
                </span>
                <span v-if="link.createdByName">{{ $t('dashboard.settings.members.createdBy', { name: link.createdByName }) }}</span>
              </div>
            </div>
          </div>

          <div class="flex items-center gap-1.5 flex-shrink-0 pl-12 sm:pl-0">
            <button
              v-if="isLinkActive(link)"
              type="button"
              :class="rowButtonClass"
              :title="copiedLinkId === link.id ? $t('dashboard.settings.members.copied') : $t('dashboard.settings.members.copyLink')"
              @click="copyLinkToClipboard(link)"
            >
              <Check v-if="copiedLinkId === link.id" class="size-3 text-success-500" />
              <Copy v-else class="size-3" />
              {{ copiedLinkId === link.id ? $t('dashboard.actions.copied') : $t('dashboard.actions.copy') }}
            </button>
            <button
              type="button"
              :disabled="revokingLinkId === link.id"
              :class="rowDangerButtonClass"
              :title="$t('dashboard.settings.members.revokeLink')"
              @click="handleRevokeLink(link.id)"
            >
              <Loader2 v-if="revokingLinkId === link.id" class="size-3 animate-spin" />
              <Trash2 v-else class="size-3" />
              {{ $t('dashboard.settings.members.revoke') }}
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- ── Remove member confirmation ─────────────────────────────── -->
    <Teleport to="body">
      <Transition
        enter-active-class="transition-opacity duration-200"
        leave-active-class="transition-opacity duration-150"
        enter-from-class="opacity-0"
        leave-to-class="opacity-0"
      >
        <div v-if="memberToRemove" class="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm" @click.self="memberToRemove = null">
          <Transition
            enter-active-class="transition-all duration-200"
            leave-active-class="transition-all duration-150"
            enter-from-class="opacity-0 scale-95"
            leave-to-class="opacity-0 scale-95"
          >
            <div v-if="memberToRemove" class="w-full max-w-md bg-white dark:bg-surface-900 rounded-2xl border border-surface-200 dark:border-surface-800 shadow-2xl p-6">
              <div class="flex items-center gap-3 mb-4">
                <div class="flex items-center justify-center size-10 rounded-full bg-danger-100 dark:bg-danger-950 text-danger-600 dark:text-danger-400">
                  <AlertTriangle class="size-5" />
                </div>
                <div>
                  <h3 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.settings.members.removeMember') }}</h3>
                  <p class="text-sm text-surface-500 dark:text-surface-400">{{ $t('dashboard.settings.members.removeUndoNote') }}</p>
                </div>
              </div>

              <p class="text-sm text-surface-600 dark:text-surface-400 mb-5">
                <i18n-t keypath="dashboard.settings.members.removeConfirm" tag="span" scope="global">
                  <template #name><strong class="text-surface-900 dark:text-surface-100">{{ memberToRemove.name }}</strong></template>
                  <template #org><strong class="text-surface-900 dark:text-surface-100">{{ activeOrg?.name }}</strong></template>
                </i18n-t>
              </p>

              <div v-if="removeError" class="mb-4 rounded-lg bg-danger-50 dark:bg-danger-950/40 border border-danger-200 dark:border-danger-900 px-3 py-2 text-sm text-danger-700 dark:text-danger-400">
                {{ removeError }}
              </div>

              <div class="flex items-center gap-3 justify-end">
                <button
                  type="button"
                  class="rounded-lg px-4 py-2 text-sm font-medium text-surface-600 dark:text-surface-400 hover:text-surface-900 dark:hover:text-surface-100 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
                  @click="memberToRemove = null; removeError = ''"
                >
                  {{ $t('dashboard.settings.members.cancel') }}
                </button>
                <button
                  type="button"
                  :disabled="isRemoving"
                  class="inline-flex items-center gap-2 rounded-lg bg-danger-600 px-4 py-2 text-sm font-medium text-white hover:bg-danger-700 transition-colors disabled:opacity-50"
                  @click="handleRemoveMember"
                >
                  <Loader2 v-if="isRemoving" class="size-4 animate-spin" />
                  <Trash2 v-else class="size-4" />
                  {{ isRemoving ? $t('dashboard.actions.removing') : $t('dashboard.actions.remove') }}
                </button>
              </div>
            </div>
          </Transition>
        </div>
      </Transition>
    </Teleport>

    <!-- ── Read-only notice ───────────────────────────────────────── -->
    <div v-if="!canManageMembers" class="mt-6 rounded-lg bg-surface-50 dark:bg-surface-800/50 border border-surface-200 dark:border-surface-800 px-4 py-3 text-sm text-surface-500 dark:text-surface-400">
      {{ $t('dashboard.settings.members.noPermission') }}
    </div>
  </div>
</template>
