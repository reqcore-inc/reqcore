<script setup lang="ts">
/**
 * Founder console — the instance operator's own tools for running demos:
 * create a workspace for a prospect, put it on a plan or a pilot that ends by
 * itself, invite the prospect, and hand ownership over after the call.
 *
 * Access is decided entirely on the server (server/utils/founder.ts). This page
 * renders nothing until /api/founder/me answers, and everyone who is not on
 * the FOUNDER_EMAILS allowlist gets a plain 404. Internal tool, so English only.
 */
import { Building2, Crown, Loader2, LogIn, Plus, RefreshCw, Search, ShieldCheck, UserPlus, History } from 'lucide-vue-next'
import { tierDisplayName, type BillingTier } from '~~/shared/billing'

definePageMeta({ layout: false, middleware: ['auth'] })
useHead({
  title: 'Founder console',
  meta: [{ name: 'robots', content: 'noindex, nofollow' }],
})

interface Workspace {
  id: string
  name: string
  slug: string
  createdAt: string
  owners: string[]
  memberCount: number
  founderRole: string | null
  tier: BillingTier
  roleLimit: number
  pilotEndsAt: string | null
  pilotExpired: boolean
  stripeManaged: boolean
  openRoles: number
  applications: number
  pendingInvitations: { email: string, role: string, expiresAt: string }[]
}

interface AuditEntry {
  id: string
  actorEmail: string
  action: string
  organizationName: string | null
  targetEmail: string | null
  metadata: Record<string, unknown> | null
  ipAddress: string | null
  createdAt: string
}

const REAUTH_CODE = 'FOUNDER_REAUTH_REQUIRED'
const TIERS: { id: 'free' | 'solo' | 'team' | 'agency', label: string }[] = [
  { id: 'free', label: 'Free' },
  { id: 'solo', label: 'Start (3 roles)' },
  { id: 'team', label: 'Team (12 roles)' },
  { id: 'agency', label: 'Enterprise (unlimited)' },
]

const status = ref<'checking' | 'ready' | 'denied'>('checking')
const me = ref<{ email: string, sessionFreshUntil: string } | null>(null)
const workspaces = ref<Workspace[]>([])
const audit = ref<AuditEntry[]>([])
const showAudit = ref(false)
const search = ref('')
const loadingList = ref(false)
const busy = ref<string | null>(null)
const notice = ref<{ kind: 'success' | 'error', text: string, reauth?: boolean } | null>(null)

const sessionIsFresh = computed(() => !!me.value && new Date(me.value.sessionFreshUntil) > new Date())

function errorText(error: unknown): { text: string, reauth: boolean } {
  const e = error as { data?: { statusMessage?: string, message?: string, data?: { code?: string } }, statusMessage?: string, message?: string }
  const reauth = e?.data?.data?.code === REAUTH_CODE
  const text = e?.data?.statusMessage || e?.data?.message || e?.statusMessage || e?.message || 'Something went wrong'
  return { text, reauth }
}

function showError(error: unknown) {
  const { text, reauth } = errorText(error)
  notice.value = { kind: 'error', text, reauth }
}

function showSuccess(text: string) {
  notice.value = { kind: 'success', text }
}

async function loadWorkspaces() {
  loadingList.value = true
  try {
    workspaces.value = await $fetch<Workspace[]>('/api/founder/workspaces', {
      query: search.value.trim() ? { q: search.value.trim() } : {},
    })
  }
  catch (error) {
    showError(error)
  }
  finally {
    loadingList.value = false
  }
}

async function loadAudit() {
  try {
    audit.value = await $fetch<AuditEntry[]>('/api/founder/audit')
  }
  catch (error) {
    showError(error)
  }
}

onMounted(async () => {
  try {
    me.value = await $fetch<{ email: string, sessionFreshUntil: string }>('/api/founder/me')
    status.value = 'ready'
    await loadWorkspaces()
  }
  catch {
    status.value = 'denied'
  }
})

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(search, () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(loadWorkspaces, 300)
})

async function signInAgain() {
  await authClient.signOut()
  window.location.href = '/auth/sign-in'
}

// ── Create a demo workspace ────────────────────────────────────────
const createForm = reactive({
  name: '',
  slug: '',
  inviteEmail: '',
  tier: 'solo' as 'free' | 'solo' | 'team' | 'agency',
  pilotDays: 30 as number | null,
})
const slugTouched = ref(false)

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/å/g, 'a')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
}

watch(() => createForm.name, (name) => {
  if (!slugTouched.value) createForm.slug = slugify(name)
})

async function createWorkspace() {
  busy.value = 'create'
  notice.value = null
  try {
    const result = await $fetch<{ name: string, invited: string | null, pilotEndsAt: string | null }>('/api/founder/workspaces', {
      method: 'POST',
      body: {
        name: createForm.name,
        slug: createForm.slug,
        tier: createForm.tier,
        pilotDays: createForm.tier === 'free' ? null : createForm.pilotDays,
        ...(createForm.inviteEmail.trim() ? { inviteEmail: createForm.inviteEmail.trim() } : {}),
      },
    })
    const parts = [`Created "${result.name}"`]
    if (result.pilotEndsAt) parts.push(`pilot until ${formatDate(result.pilotEndsAt)}`)
    if (result.invited) parts.push(`invited ${result.invited} as admin`)
    showSuccess(`${parts.join(' · ')}.`)
    Object.assign(createForm, { name: '', slug: '', inviteEmail: '', tier: 'solo', pilotDays: 30 })
    slugTouched.value = false
    await loadWorkspaces()
  }
  catch (error) {
    showError(error)
    await loadWorkspaces()
  }
  finally {
    busy.value = null
  }
}

// ── Per-workspace actions ──────────────────────────────────────────
const planDraft = reactive<Record<string, { tier: 'free' | 'solo' | 'team' | 'agency', pilotDays: number | null }>>({})
const inviteDraft = reactive<Record<string, string>>({})
const handoverDraft = reactive<Record<string, string>>({})

function planFor(ws: Workspace) {
  if (!planDraft[ws.id]) {
    const tier = (['free', 'solo', 'team', 'agency'] as const).includes(ws.tier as never) ? ws.tier as 'free' | 'solo' | 'team' | 'agency' : 'solo'
    planDraft[ws.id] = { tier, pilotDays: 30 }
  }
  return planDraft[ws.id]!
}

async function savePlan(ws: Workspace) {
  const draft = planFor(ws)
  const pilotDays = draft.tier === 'free' || !draft.pilotDays ? null : draft.pilotDays
  const description = draft.tier === 'free'
    ? 'Free'
    : `${tierDisplayName(draft.tier)}${pilotDays ? ` as a ${pilotDays}-day pilot` : ' with no end date'}`
  if (!confirm(`Put "${ws.name}" on ${description}?`)) return
  busy.value = `plan:${ws.id}`
  notice.value = null
  try {
    const result = await $fetch<{ pilotEndsAt: string | null }>(`/api/founder/workspaces/${ws.id}/plan`, {
      method: 'POST',
      body: { tier: draft.tier, pilotDays },
    })
    showSuccess(`"${ws.name}" is now on ${description}${result.pilotEndsAt ? ` (ends ${formatDate(result.pilotEndsAt)})` : ''}.`)
    await loadWorkspaces()
  }
  catch (error) {
    showError(error)
  }
  finally {
    busy.value = null
  }
}

async function sendInvite(ws: Workspace, resend = false, emailOverride?: string) {
  const email = (emailOverride ?? inviteDraft[ws.id] ?? '').trim()
  if (!email) return
  busy.value = `invite:${ws.id}`
  notice.value = null
  try {
    await $fetch<unknown>(`/api/founder/workspaces/${ws.id}/invite`, {
      method: 'POST',
      body: { email, role: 'admin', resend },
    })
    showSuccess(`${resend ? 'Re-sent' : 'Sent'} the invitation to ${email}. It expires in 48 hours.`)
    inviteDraft[ws.id] = ''
    await loadWorkspaces()
  }
  catch (error) {
    showError(error)
  }
  finally {
    busy.value = null
  }
}

async function handover(ws: Workspace) {
  const email = (handoverDraft[ws.id] ?? '').trim()
  if (!email) return
  if (!confirm(`Make ${email} the owner of "${ws.name}"? You will stay in the workspace as admin. This cannot be undone from the console.`)) return
  busy.value = `handover:${ws.id}`
  notice.value = null
  try {
    await $fetch<unknown>(`/api/founder/workspaces/${ws.id}/handover`, { method: 'POST', body: { email } })
    showSuccess(`${email} now owns "${ws.name}". You are an admin there.`)
    handoverDraft[ws.id] = ''
    await loadWorkspaces()
  }
  catch (error) {
    showError(error)
  }
  finally {
    busy.value = null
  }
}

async function openWorkspace(ws: Workspace) {
  busy.value = `open:${ws.id}`
  try {
    await authClient.organization.setActive({ organizationId: ws.id })
    window.location.href = '/dashboard'
  }
  catch (error) {
    showError(error)
    busy.value = null
  }
}

async function toggleAudit() {
  showAudit.value = !showAudit.value
  if (showAudit.value) await loadAudit()
}

// ── Formatting ─────────────────────────────────────────────────────
function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

function daysLeft(iso: string): number {
  return Math.ceil((new Date(iso).getTime() - Date.now()) / (24 * 60 * 60 * 1000))
}

function roleLimitLabel(limit: number): string {
  return Number.isFinite(limit) ? String(limit) : '∞'
}
</script>

<template>
  <div class="min-h-screen bg-surface-50 dark:bg-surface-950 text-surface-900 dark:text-surface-100">
    <!-- Nothing renders until the server has confirmed access. -->
    <div v-if="status === 'checking'" class="flex min-h-screen items-center justify-center">
      <Loader2 class="size-6 animate-spin text-surface-400" />
    </div>

    <div v-else-if="status === 'denied'" class="flex min-h-screen flex-col items-center justify-center gap-2 px-4 text-center">
      <p class="text-4xl font-semibold text-surface-300 dark:text-surface-700">404</p>
      <p class="text-sm text-surface-500">Page not found</p>
      <NuxtLink to="/dashboard" class="btn btn-ghost btn-sm mt-4">Back to dashboard</NuxtLink>
    </div>

    <div v-else class="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <!-- Header -->
      <header class="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-3">
          <div class="flex size-10 items-center justify-center rounded-xl bg-brand-100 dark:bg-brand-950">
            <ShieldCheck class="size-5 text-brand-600 dark:text-brand-400" />
          </div>
          <div>
            <h1 class="text-xl font-semibold">Founder console</h1>
            <p class="text-xs text-surface-500">Signed in as {{ me?.email }}</p>
          </div>
        </div>
        <div class="flex items-center gap-2">
          <span
            v-if="!sessionIsFresh"
            class="rounded-lg bg-warning-50 px-2 py-1 text-xs text-warning-700 dark:bg-warning-950 dark:text-warning-400"
          >
            Sign in again to make changes
          </span>
          <button type="button" class="btn btn-ghost btn-sm" @click="toggleAudit">
            <History class="size-4" /> Audit log
          </button>
          <NuxtLink to="/dashboard" class="btn btn-secondary btn-sm">Dashboard</NuxtLink>
        </div>
      </header>

      <!-- Notice -->
      <div
        v-if="notice"
        class="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm"
        :class="notice.kind === 'success'
          ? 'bg-success-50 text-success-800 dark:bg-success-950 dark:text-success-300'
          : 'bg-danger-50 text-danger-800 dark:bg-danger-950 dark:text-danger-300'"
      >
        <span>{{ notice.text }}</span>
        <div class="flex gap-2">
          <button v-if="notice.reauth" type="button" class="btn btn-primary btn-sm" @click="signInAgain">
            <LogIn class="size-4" /> Sign in again
          </button>
          <button type="button" class="btn btn-ghost btn-sm" @click="notice = null">Dismiss</button>
        </div>
      </div>

      <!-- Audit log -->
      <section v-if="showAudit" class="card mb-6 p-5">
        <h2 class="mb-3 text-sm font-semibold">Recent actions</h2>
        <p v-if="audit.length === 0" class="text-sm text-surface-500">Nothing recorded yet.</p>
        <ul v-else class="divide-y divide-surface-100 text-sm dark:divide-surface-800">
          <li v-for="entry in audit" :key="entry.id" class="flex flex-wrap items-baseline justify-between gap-2 py-2">
            <span>
              <span class="font-medium">{{ entry.action }}</span>
              <span v-if="entry.organizationName" class="text-surface-600 dark:text-surface-400"> · {{ entry.organizationName }}</span>
              <span v-if="entry.targetEmail" class="text-surface-600 dark:text-surface-400"> · {{ entry.targetEmail }}</span>
            </span>
            <span class="text-xs text-surface-500">{{ formatDateTime(entry.createdAt) }} · {{ entry.actorEmail }} · {{ entry.ipAddress ?? 'unknown IP' }}</span>
          </li>
        </ul>
      </section>

      <!-- New demo workspace -->
      <section class="card mb-6 p-5">
        <h2 class="mb-1 flex items-center gap-2 text-sm font-semibold">
          <Plus class="size-4" /> New demo workspace
        </h2>
        <p class="mb-4 text-xs text-surface-500">
          You become the owner so you can prepare it before the call. Invite the prospect now or later, and hand ownership over once they have joined.
        </p>
        <form class="grid gap-4 sm:grid-cols-2" @submit.prevent="createWorkspace">
          <div>
            <label class="field-label" for="ws-name">Company name</label>
            <input id="ws-name" v-model="createForm.name" class="input" required minlength="2" maxlength="100" placeholder="StructureMedic">
          </div>
          <div>
            <label class="field-label" for="ws-slug">Workspace slug</label>
            <input
              id="ws-slug"
              v-model="createForm.slug"
              class="input"
              required
              minlength="2"
              maxlength="60"
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              placeholder="structuremedic"
              @input="slugTouched = true"
            >
          </div>
          <div>
            <label class="field-label" for="ws-invite">Prospect email <span class="text-surface-400">(optional, invited as admin)</span></label>
            <input id="ws-invite" v-model="createForm.inviteEmail" type="email" class="input" placeholder="name@company.com">
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="field-label" for="ws-tier">Plan</label>
              <select id="ws-tier" v-model="createForm.tier" class="input">
                <option v-for="tier in TIERS" :key="tier.id" :value="tier.id">{{ tier.label }}</option>
              </select>
            </div>
            <div>
              <label class="field-label" for="ws-days">Pilot days</label>
              <input
                id="ws-days"
                v-model.number="createForm.pilotDays"
                type="number"
                min="1"
                max="90"
                class="input"
                :disabled="createForm.tier === 'free'"
                required
              >
            </div>
          </div>
          <div class="sm:col-span-2 flex justify-end">
            <button type="submit" class="btn btn-primary" :disabled="busy === 'create' || !sessionIsFresh">
              <Loader2 v-if="busy === 'create'" class="size-4 animate-spin" />
              <Building2 v-else class="size-4" />
              Create workspace
            </button>
          </div>
        </form>
      </section>

      <!-- Workspaces -->
      <section>
        <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 class="text-sm font-semibold">Workspaces</h2>
          <div class="flex items-center gap-2">
            <div class="relative">
              <Search class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-surface-400" />
              <input v-model="search" type="search" class="input pl-9" placeholder="Search name, slug or email">
            </div>
            <button type="button" class="btn btn-ghost btn-sm" :disabled="loadingList" aria-label="Refresh" @click="loadWorkspaces">
              <RefreshCw class="size-4" :class="{ 'animate-spin': loadingList }" />
            </button>
          </div>
        </div>

        <p v-if="!loadingList && workspaces.length === 0" class="card p-5 text-sm text-surface-500">No workspaces found.</p>

        <ul class="space-y-3">
          <li v-for="ws in workspaces" :key="ws.id" class="card p-5">
            <!-- Summary -->
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="min-w-0">
                <p class="truncate font-semibold">{{ ws.name }}</p>
                <p class="text-xs text-surface-500">
                  {{ ws.slug }} · created {{ formatDate(ws.createdAt) }} · {{ ws.memberCount }} member{{ ws.memberCount === 1 ? '' : 's' }}
                </p>
                <p class="mt-1 flex items-center gap-1 text-xs text-surface-600 dark:text-surface-400">
                  <Crown class="size-3.5 text-warning-600" />
                  {{ ws.owners.length ? ws.owners.join(', ') : 'No owner' }}
                  <span v-if="ws.founderRole" class="text-surface-400">· you: {{ ws.founderRole }}</span>
                </p>
              </div>
              <div class="flex flex-wrap items-center gap-2 text-xs">
                <span class="rounded-lg bg-brand-50 px-2 py-1 font-medium text-brand-700 dark:bg-brand-950 dark:text-brand-300">
                  {{ tierDisplayName(ws.tier) }}
                </span>
                <span
                  v-if="ws.pilotEndsAt && !ws.pilotExpired"
                  class="rounded-lg bg-info-50 px-2 py-1 text-info-700 dark:bg-info-950 dark:text-info-300"
                >
                  Pilot · {{ daysLeft(ws.pilotEndsAt) }} days left
                </span>
                <span
                  v-else-if="ws.pilotExpired"
                  class="rounded-lg bg-warning-50 px-2 py-1 text-warning-700 dark:bg-warning-950 dark:text-warning-400"
                >
                  Pilot ended {{ formatDate(ws.pilotEndsAt!) }}
                </span>
                <span v-if="ws.stripeManaged" class="rounded-lg bg-success-50 px-2 py-1 text-success-700 dark:bg-success-950 dark:text-success-300">
                  Paying (Stripe)
                </span>
              </div>
            </div>

            <!-- Usage -->
            <div class="mt-3 flex flex-wrap gap-4 text-xs text-surface-600 dark:text-surface-400">
              <span>Open roles <strong class="text-surface-900 dark:text-surface-100">{{ ws.openRoles }} / {{ roleLimitLabel(ws.roleLimit) }}</strong></span>
              <span>Applications <strong class="text-surface-900 dark:text-surface-100">{{ ws.applications }}</strong></span>
              <span v-for="inv in ws.pendingInvitations" :key="inv.email">
                Invited {{ inv.email }} ({{ inv.role }}) · expires {{ formatDateTime(inv.expiresAt) }}
                <button
                  v-if="ws.founderRole"
                  type="button"
                  class="ml-1 text-brand-600 hover:underline dark:text-brand-400"
                  :disabled="!sessionIsFresh || busy === `invite:${ws.id}`"
                  @click="sendInvite(ws, true, inv.email)"
                >
                  Resend
                </button>
              </span>
            </div>

            <!-- Actions -->
            <div class="mt-4 grid gap-3 border-t border-surface-100 pt-4 lg:grid-cols-3 dark:border-surface-800">
              <!-- Plan -->
              <div>
                <p class="field-label">Plan</p>
                <div v-if="ws.stripeManaged" class="text-xs text-surface-500">Billed through Stripe — change it there.</div>
                <div v-else class="flex gap-2">
                  <select v-model="planFor(ws).tier" class="input" :aria-label="`Plan for ${ws.name}`">
                    <option v-for="tier in TIERS" :key="tier.id" :value="tier.id">{{ tier.label }}</option>
                  </select>
                  <input
                    v-model.number="planFor(ws).pilotDays"
                    type="number"
                    min="1"
                    max="90"
                    class="input w-20"
                    placeholder="∞"
                    title="Pilot days — leave empty for no end date"
                    :aria-label="`Pilot days for ${ws.name}`"
                    :disabled="planFor(ws).tier === 'free'"
                  >
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    :disabled="!sessionIsFresh || busy === `plan:${ws.id}`"
                    @click="savePlan(ws)"
                  >
                    Save
                  </button>
                </div>
              </div>

              <!-- Invite -->
              <div>
                <p class="field-label">Invite as admin</p>
                <div v-if="!ws.founderRole" class="text-xs text-surface-500">You are not a member of this workspace.</div>
                <form v-else class="flex gap-2" @submit.prevent="sendInvite(ws)">
                  <input v-model="inviteDraft[ws.id]" type="email" class="input" placeholder="name@company.com" :aria-label="`Invite to ${ws.name}`" required>
                  <button type="submit" class="btn btn-secondary btn-sm" :disabled="!sessionIsFresh || busy === `invite:${ws.id}`">
                    <UserPlus class="size-4" />
                  </button>
                </form>
              </div>

              <!-- Handover / open -->
              <div>
                <p class="field-label">Hand over ownership</p>
                <form class="flex gap-2" @submit.prevent="handover(ws)">
                  <input
                    v-model="handoverDraft[ws.id]"
                    type="email"
                    class="input"
                    placeholder="member's email"
                    :aria-label="`New owner of ${ws.name}`"
                    required
                  >
                  <button type="submit" class="btn btn-secondary btn-sm" :disabled="!sessionIsFresh || busy === `handover:${ws.id}`">
                    <Crown class="size-4" />
                  </button>
                </form>
              </div>
            </div>

            <div v-if="ws.founderRole" class="mt-3 flex justify-end">
              <button type="button" class="btn btn-primary btn-sm" :disabled="busy === `open:${ws.id}`" @click="openWorkspace(ws)">
                <Loader2 v-if="busy === `open:${ws.id}`" class="size-4 animate-spin" />
                Open workspace
              </button>
            </div>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
