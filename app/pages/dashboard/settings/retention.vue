<script setup lang="ts">
import { ShieldAlert, Save, Check, Loader2, Trash2, RotateCcw, ShieldOff, Download, ShieldCheck, AlertTriangle, X } from 'lucide-vue-next'

/** Grant wording in a grants workspace; recruiting copy otherwise. */
const { tw } = useAwardTerms()

definePageMeta({})
const { t } = useI18n()

useSeoMeta({
  title: () => t('retention.title'),
  description: () => tw('retention.description'),
})

const { allowed: canManage } = usePermission({ candidate: ['delete'] })
const { allowed: canUpdateOrg, isLoading: permissionLoading } = usePermission({ organization: ['update'] })
const { settings, updateSettings, formatDateTime } = useOrgSettings()

// Retention policy controls are available on every plan — storage limitation is
// a legal obligation, not an upsell. Only the org-update permission gates them.
const policyDisabled = computed(() => !canUpdateOrg.value)

// An org can enable a policy that never runs: GDPR_CLEANUP_ENABLED is an
// instance-wide master switch the org cannot see or change. Say so plainly
// rather than letting the checkbox imply enforcement.
const sweepUnavailable = computed(() =>
  settings.value?.automatedDeletionAvailable === false && enabled.value,
)

// ── Policy form state ──
const enabled = ref(false)
const months = ref<number | null>(24)
const quarantineDays = ref<number | null>(30)
const policyUrl = ref('')
const policyText = ref('')
const contactEmail = ref('')

watch(settings, (s) => {
  if (!s) return
  enabled.value = s.retentionEnabled ?? false
  months.value = s.retentionMonths ?? 24
  quarantineDays.value = s.quarantineDays ?? 30
  policyUrl.value = s.privacyPolicyUrl ?? ''
  policyText.value = s.privacyPolicyText ?? ''
  contactEmail.value = s.privacyContactEmail ?? ''
}, { immediate: true })

const isSaving = ref(false)
const saveSuccess = ref(false)
const saveError = ref('')

type IntegerField = 'months' | 'quarantineDays'

function handleIntegerInput(event: Event, field: IntegerField) {
  const input = event.target as HTMLInputElement
  const digits = input.value.replace(/\D/g, '')

  // Keep the rendered value in sync even when Vue's numeric value is unchanged.
  input.value = digits
  const value = digits === '' ? null : Number(digits)

  if (field === 'months') months.value = value
  else quarantineDays.value = value
}

function normalizeIntegerField(field: IntegerField, min: number, max: number, fallback: number) {
  const current = field === 'months' ? months.value : quarantineDays.value
  const normalized = Math.min(max, Math.max(min, current ?? fallback))

  if (field === 'months') months.value = normalized
  else quarantineDays.value = normalized

  return normalized
}

async function handleSave() {
  if (!canUpdateOrg.value) return
  isSaving.value = true
  saveError.value = ''
  saveSuccess.value = false
  try {
    await updateSettings({
      retentionEnabled: enabled.value,
      retentionMonths: normalizeIntegerField('months', 1, 120, 24),
      quarantineDays: normalizeIntegerField('quarantineDays', 0, 365, 30),
      privacyPolicyUrl: policyUrl.value || null,
      privacyPolicyText: policyText.value || null,
      privacyContactEmail: contactEmail.value || null,
    })
    saveSuccess.value = true
    setTimeout(() => { saveSuccess.value = false }, 3000)
  }
  catch (err: unknown) {
    saveError.value = err instanceof Error ? err.message : t('retention.errors.save')
  }
  finally {
    isSaving.value = false
  }
}

// ── Review list ──
interface ReviewItem {
  id: string
  name: string
  email: string
  status: 'expiring' | 'expired' | 'quarantined' | 'exempt'
  expiresAt: string
  quarantinedAt: string | null
  scheduledPurgeAt: string | null
  exemptUntil: string | null
  exemptReason: string | null
}

const { data: review, refresh: refreshReview, status: reviewStatus } = useFetch<{
  cleanupEnabled: boolean
  retentionEnabled: boolean
  retentionMonths: number
  count: number
  items: ReviewItem[]
}>('/api/admin/retention/review', {
  headers: useRequestHeaders(['cookie']),
})

const actionError = ref('')
const toast = useToast()

function errorText(err: unknown, fallback: string) {
  const e = err as { data?: { statusMessage?: string }, message?: string }
  return e?.data?.statusMessage || e?.message || fallback
}

async function restore(id: string) {
  actionError.value = ''
  try {
    await $fetch(`/api/candidates/${id}/restore`, { method: 'POST' })
    toast.success(t('retention.done.restored'))
    await refreshReview()
  }
  catch (err: unknown) {
    actionError.value = err instanceof Error ? err.message : tw('retention.errors.restore')
  }
}

// ── Legal hold: a reason, asked for in the page rather than a browser prompt ──
const holdTarget = ref<ReviewItem | null>(null)
const holdReason = ref('')
function exempt(item: ReviewItem) {
  actionError.value = ''
  holdReason.value = ''
  holdTarget.value = item
}

async function confirmHold() {
  const item = holdTarget.value
  if (!item) return
  // Exempt for 12 months from now.
  const until = new Date()
  until.setFullYear(until.getFullYear() + 1)
  try {
    await $fetch(`/api/candidates/${item.id}/retention`, {
      method: 'PATCH',
      body: { exemptUntil: until.toISOString(), reason: holdReason.value.trim() },
    })
    holdTarget.value = null
    toast.success(t('retention.done.held'))
    await refreshReview()
  }
  catch (err: unknown) {
    actionError.value = err instanceof Error ? err.message : t('retention.errors.hold')
  }
}

async function clearExemption(id: string) {
  actionError.value = ''
  try {
    await $fetch(`/api/candidates/${id}/retention`, {
      method: 'PATCH',
      body: { exemptUntil: null },
    })
    toast.success(t('retention.done.holdCleared'))
    await refreshReview()
  }
  catch (err: unknown) {
    actionError.value = err instanceof Error ? err.message : t('retention.errors.clearHold')
  }
}

// ── Erase now: an in-page confirmation that cannot be clicked through ──
//
// This used to be a browser prompt. Prompts are suppressed by some browsers and
// automation, and an empty answer matched an empty name, so an erasure could
// happen with no question asked. Now the dialog states plainly that it cannot
// be undone, and the button stays disabled until the exact name (or alias, for
// an anonymous applicant) is typed.
const eraseTarget = ref<ReviewItem | null>(null)
const eraseTyped = ref('')
const isErasing = ref(false)
const eraseMatches = computed(() =>
  !!eraseTarget.value && eraseTyped.value.trim().length > 0 && eraseTyped.value.trim() === eraseTarget.value.name.trim())

function eraseNow(item: ReviewItem) {
  actionError.value = ''
  eraseTyped.value = ''
  eraseTarget.value = item
}

async function confirmErase() {
  const item = eraseTarget.value
  if (!item || !eraseMatches.value) return
  isErasing.value = true
  try {
    await $fetch(`/api/candidates/${item.id}?permanent=true`, { method: 'DELETE' })
    eraseTarget.value = null
    toast.success(tw('retention.done.erased'), tw('retention.done.erasedBody'))
    await refreshReview()
  }
  catch (err: unknown) {
    actionError.value = errorText(err, tw('retention.errors.erase'))
  }
  finally {
    isErasing.value = false
  }
}

function exportData(item: ReviewItem) {
  // A plain link download keeps the session cookie and needs no pop-up.
  const a = document.createElement('a')
  a.href = `/api/candidates/${item.id}/export`
  a.download = ''
  document.body.appendChild(a)
  a.click()
  a.remove()
  toast.success(t('retention.done.exported'), t('retention.done.exportedBody'))
}

const statusStyles: Record<ReviewItem['status'], string> = {
  expiring: 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800',
  expired: 'bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-400 border-orange-200 dark:border-orange-800',
  quarantined: 'bg-danger-50 dark:bg-danger-950/40 text-danger-700 dark:text-danger-400 border-danger-200 dark:border-danger-800',
  exempt: 'bg-surface-100 dark:bg-surface-800 text-surface-600 dark:text-surface-400 border-surface-200 dark:border-surface-700',
}
</script>

<template>
  <div class="mx-auto max-w-2xl space-y-6">
    <div class="mb-2">
      <h1 class="text-lg font-semibold text-surface-900 dark:text-surface-50">{{ t('retention.title') }}</h1>
      <p class="text-sm text-surface-500 dark:text-surface-400 mt-0.5">
        {{ tw('retention.description') }}
      </p>
    </div>

    <!-- Retention policy -->
    <section class="card overflow-hidden">
      <div class="px-4 sm:px-6 py-5 border-b border-surface-200 dark:border-surface-800">
        <div class="flex items-center gap-3">
          <div class="flex items-center justify-center size-10 shrink-0 rounded-lg bg-brand-50 dark:bg-brand-950 text-brand-600 dark:text-brand-400">
            <ShieldAlert class="size-5" />
          </div>
          <div>
            <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ t('retention.policy.title') }}</h2>
            <p class="text-sm text-surface-500 dark:text-surface-400">{{ tw('retention.policy.description') }}</p>
          </div>
        </div>
      </div>

      <div class="px-4 sm:px-6 py-5 space-y-5">
        <div v-if="sweepUnavailable"
          class="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3">
          <p class="text-sm font-medium text-amber-900 dark:text-amber-200">{{ t('retention.policy.sweepOffTitle') }}</p>
          <p class="text-xs text-amber-800 dark:text-amber-300 mt-1">{{ tw('retention.policy.sweepOffBody') }}</p>
        </div>

        <label class="flex items-start gap-3" :class="policyDisabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'">
          <input v-model="enabled" type="checkbox" class="mt-0.5 accent-brand-600" :disabled="policyDisabled" />
          <span>
            <span class="block text-sm font-medium text-surface-800 dark:text-surface-200">{{ t('retention.policy.enable') }}</span>
            <span class="block text-xs text-surface-400 mt-0.5">{{ tw('retention.policy.enableHelp') }}</span>
          </span>
        </label>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4" :class="{ 'opacity-60': policyDisabled }">
          <div>
            <label class="field-label">{{ t('retention.policy.months') }}</label>
            <input :value="months ?? ''" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="3"
              aria-valuemin="1" aria-valuemax="120" :disabled="policyDisabled"
              @input="handleIntegerInput($event, 'months')"
              @blur="normalizeIntegerField('months', 1, 120, 24)"
              class="w-full rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-3 py-2 text-sm" />
          </div>
          <div>
            <label class="field-label">{{ t('retention.policy.quarantineDays') }}</label>
            <input :value="quarantineDays ?? ''" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="3"
              aria-valuemin="0" aria-valuemax="365" :disabled="policyDisabled"
              @input="handleIntegerInput($event, 'quarantineDays')"
              @blur="normalizeIntegerField('quarantineDays', 0, 365, 30)"
              class="w-full rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-3 py-2 text-sm" />
            <p class="text-xs text-surface-400 mt-1">{{ t('retention.policy.quarantineHelp') }}</p>
          </div>
        </div>
      </div>
    </section>

    <!-- Privacy notice -->
    <section class="card overflow-hidden">
      <div class="px-4 sm:px-6 py-5 border-b border-surface-200 dark:border-surface-800">
        <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ t('retention.privacy.title') }}</h2>
        <p class="text-sm text-surface-500 dark:text-surface-400">{{ tw('retention.privacy.description') }}</p>
      </div>
      <div class="px-4 sm:px-6 py-5 space-y-4">
        <div>
          <label class="field-label">{{ t('retention.privacy.url') }}</label>
          <input v-model="policyUrl" type="url" placeholder="https://example.com/privacy" :disabled="!canUpdateOrg"
            class="w-full rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-3 py-2 text-sm" />
        </div>
        <div>
          <label class="field-label">{{ t('retention.privacy.email') }}</label>
          <input v-model="contactEmail" type="email" placeholder="privacy@example.com" :disabled="!canUpdateOrg"
            class="w-full rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-3 py-2 text-sm" />
        </div>
        <div>
          <label class="field-label">{{ t('retention.privacy.text') }}</label>
          <textarea v-model="policyText" rows="3" :placeholder="tw('retention.privacy.textPlaceholder')" :disabled="!canUpdateOrg"
            class="w-full rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-3 py-2 text-sm" />
        </div>
      </div>
    </section>

    <div v-if="saveError" class="rounded-lg border border-danger-200 dark:border-danger-800 bg-danger-50 dark:bg-danger-950 px-4 py-3 text-sm text-danger-700 dark:text-danger-400">
      {{ saveError }}
    </div>
    <div class="flex items-center gap-3">
      <button :disabled="!canUpdateOrg || isSaving"
        class="btn btn-primary"
        @click="handleSave">
        <Check v-if="saveSuccess" class="size-4" />
        <Loader2 v-else-if="isSaving" class="size-4 animate-spin" />
        <Save v-else class="size-4" />
        {{ saveSuccess ? t('retention.save.saved') : isSaving ? t('retention.save.saving') : t('retention.save.button') }}
      </button>
      <p v-if="!canUpdateOrg && !permissionLoading" class="text-xs text-surface-400">{{ t('retention.save.permission') }}</p>
    </div>

    <!-- Upcoming-deletion review -->
    <section class="card overflow-hidden">
      <div class="px-4 sm:px-6 py-5 border-b border-surface-200 dark:border-surface-800">
        <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ t('retention.review.title') }}</h2>
        <p class="text-sm text-surface-500 dark:text-surface-400">{{ tw('retention.review.description') }}</p>
      </div>

      <div class="px-4 sm:px-6 py-5">
        <div
          v-if="review && !review.cleanupEnabled"
          class="mb-4 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950 px-4 py-3 text-sm text-amber-700 dark:text-amber-400"
        >
          {{ t('retention.review.instanceDisabled') }}
        </div>
        <div v-if="actionError" class="mb-4 rounded-lg border border-danger-200 dark:border-danger-800 bg-danger-50 dark:bg-danger-950 px-4 py-3 text-sm text-danger-700 dark:text-danger-400">
          {{ actionError }}
        </div>

        <div v-if="reviewStatus === 'pending'" class="flex items-center gap-2 text-sm text-surface-400">
          <Loader2 class="size-4 animate-spin" /> {{ t('retention.review.loading') }}
        </div>
        <p v-else-if="!review?.items?.length" class="text-sm text-surface-400">{{ tw('retention.review.empty') }}</p>

        <ul v-else class="divide-y divide-surface-100 dark:divide-surface-800">
          <li v-for="item in review.items" :key="item.id" class="py-3 flex items-start justify-between gap-3">
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <span class="text-sm font-medium text-surface-900 dark:text-surface-100 truncate">{{ item.name }}</span>
                <span class="shrink-0 inline-flex items-center rounded-full border px-2 py-0.5 text-3xs font-medium capitalize" :class="statusStyles[item.status]">
                  {{ t(`retention.status.${item.status}`) }}
                </span>
              </div>
              <p class="text-xs text-surface-400 truncate">{{ item.email }}</p>
              <p v-if="item.status === 'quarantined' && item.scheduledPurgeAt" class="text-xs text-danger-500 mt-0.5">
                {{ t('retention.review.erases', { date: formatDateTime(item.scheduledPurgeAt) }) }}
              </p>
              <p v-else-if="item.status === 'exempt' && item.exemptUntil" class="text-xs text-surface-400 mt-0.5">
                {{ t('retention.review.exemptUntil', { date: formatDateTime(item.exemptUntil) }) }}<template v-if="item.exemptReason"> — {{ item.exemptReason }}</template>
              </p>
              <p v-else class="text-xs text-surface-400 mt-0.5">{{ t('retention.review.expires', { date: formatDateTime(item.expiresAt) }) }}</p>
            </div>

            <div v-if="canManage" class="flex shrink-0 flex-wrap items-center justify-end gap-1">
              <button type="button" :title="t('retention.actions.exportHint')" class="btn btn-ghost btn-sm" @click="exportData(item)">
                <Download class="size-4" />
                {{ t('retention.actions.export') }}
              </button>
              <button v-if="item.status === 'quarantined'" type="button" :title="t('retention.actions.restoreHint')" class="btn btn-ghost btn-sm" @click="restore(item.id)">
                <RotateCcw class="size-4" />
                {{ t('retention.actions.restore') }}
              </button>
              <button v-if="item.status === 'exempt'" type="button" :title="t('retention.actions.clearHoldHint')" class="btn btn-ghost btn-sm" @click="clearExemption(item.id)">
                <ShieldOff class="size-4" />
                {{ t('retention.actions.clearHold') }}
              </button>
              <button v-else type="button" :title="t('retention.actions.holdHint')" class="btn btn-ghost btn-sm" @click="exempt(item)">
                <ShieldCheck class="size-4" />
                {{ t('retention.actions.hold') }}
              </button>
              <button type="button" :title="t('retention.actions.eraseHint')" class="btn btn-ghost btn-sm text-danger-600 hover:bg-danger-50 dark:text-danger-400 dark:hover:bg-danger-950" @click="eraseNow(item)">
                <Trash2 class="size-4" />
                {{ t('retention.actions.erase') }}
              </button>
            </div>
          </li>
        </ul>
      </div>
    </section>

    <Teleport to="body">
      <!-- Erase: says it cannot be undone, and waits for the name -->
      <div v-if="eraseTarget" class="fixed inset-0 z-50 flex items-center justify-center bg-surface-950/40 px-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="erase-title">
        <div class="card w-full max-w-md p-6 shadow-xl">
          <h3 id="erase-title" class="flex items-center gap-2 text-base font-semibold text-surface-900 dark:text-surface-50">
            <AlertTriangle class="size-4 text-danger-500" />
            {{ tw('retention.eraseDialog.title', { name: eraseTarget.name }) }}
          </h3>
          <p class="mt-2 text-sm leading-relaxed text-surface-600 dark:text-surface-300">{{ tw('retention.eraseDialog.body') }}</p>
          <p class="mt-2 text-sm font-semibold text-danger-700 dark:text-danger-400">{{ t('retention.eraseDialog.cannotUndo') }}</p>
          <label for="erase-confirm-name" class="field-label mt-4">{{ tw('retention.eraseDialog.typeName', { name: eraseTarget.name }) }}</label>
          <input id="erase-confirm-name" v-model="eraseTyped" type="text" class="input" autocomplete="off" @keydown.enter="confirmErase" />
          <div class="mt-5 flex justify-end gap-2">
            <button type="button" class="btn btn-secondary" @click="eraseTarget = null">
              <X class="size-4" />
              {{ t('common.cancel') }}
            </button>
            <button type="button" class="btn btn-danger" :disabled="!eraseMatches || isErasing" @click="confirmErase">
              <Loader2 v-if="isErasing" class="size-4 animate-spin" />
              <Trash2 v-else class="size-4" />
              {{ t('retention.eraseDialog.confirm') }}
            </button>
          </div>
        </div>
      </div>

      <!-- Legal hold: the reason goes on the record -->
      <div v-if="holdTarget" class="fixed inset-0 z-50 flex items-center justify-center bg-surface-950/40 px-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="hold-title">
        <div class="card w-full max-w-md p-6 shadow-xl">
          <h3 id="hold-title" class="text-base font-semibold text-surface-900 dark:text-surface-50">{{ t('retention.holdDialog.title', { name: holdTarget.name }) }}</h3>
          <label for="hold-reason" class="field-label mt-4">{{ t('retention.actions.holdPrompt') }}</label>
          <input id="hold-reason" v-model="holdReason" type="text" maxlength="500" class="input" @keydown.enter="confirmHold" />
          <div class="mt-5 flex justify-end gap-2">
            <button type="button" class="btn btn-secondary" @click="holdTarget = null">{{ t('common.cancel') }}</button>
            <button type="button" class="btn btn-primary" @click="confirmHold">
              <ShieldCheck class="size-4" />
              {{ t('retention.holdDialog.confirm') }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
