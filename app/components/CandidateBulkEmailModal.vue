<script setup lang="ts">
import { AlertCircle, Eye, EyeOff, Loader2, Mail, Send, X } from 'lucide-vue-next'
import {
  BULK_EMAIL_MAX_RECIPIENTS,
  BULK_EMAIL_VARIABLES,
  bulkEmailVariablesFor,
  renderBulkEmailTemplate,
  type BulkActionResult,
} from '~~/shared/bulk-actions'

/**
 * Write one message to a selection of applicants.
 *
 * Each recipient gets their own thread — this is not a group mail — so the
 * message is written once with `{{placeholders}}` and rendered per candidate on
 * the server. The preview here shows the first recipient's version, which is
 * the only reliable way to notice a template that reads wrong before it goes to
 * forty people.
 */
interface BulkEmailRecipient {
  /** Application id — what the send endpoint addresses. */
  id: string
  firstName: string
  lastName: string
  displayName: string
  email: string
  jobTitle: string
  /** Masked by blind screening: the browser has no name or address for them. */
  anonymized?: boolean
}

const props = defineProps<{
  recipients: BulkEmailRecipient[]
}>()

const emit = defineEmits<{
  close: []
  sent: [result: BulkActionResult]
}>()

const { t } = useI18n()
const { activeOrg } = useCurrentOrg()
const { isEmailing, emailMany } = useApplicationBulkActions()

const subject = ref('')
const body = ref('')
const showPreview = ref(false)

const subjectInput = ref<HTMLInputElement | null>(null)
const bodyInput = ref<HTMLTextAreaElement | null>(null)
/** Which field a variable chip inserts into — the one last edited. */
const lastFocused = ref<'subject' | 'body'>('body')

const overLimit = computed(() => props.recipients.length > BULK_EMAIL_MAX_RECIPIENTS)
const anyAnonymized = computed(() => props.recipients.some(r => r.anonymized))
const canSend = computed(() =>
  !overLimit.value
  && !isEmailing.value
  && subject.value.trim().length > 0
  && body.value.trim().length > 0,
)

// The preview names one real recipient rather than sample data: a template that
// reads badly for an actual candidate should read badly here too.
const previewVariables = computed(() => {
  const first = props.recipients[0]
  return bulkEmailVariablesFor({
    candidateFirstName: first?.firstName ?? '',
    candidateLastName: first?.lastName ?? '',
    jobTitle: first?.jobTitle ?? '',
    organizationName: activeOrg.value?.name ?? '',
  })
})

const previewSubject = computed(() => renderBulkEmailTemplate(subject.value, previewVariables.value))
const previewBody = computed(() => renderBulkEmailTemplate(body.value, previewVariables.value))

/** Recipients named in the header; the rest are counted. */
const NAMED_RECIPIENTS = 5
const namedRecipients = computed(() => props.recipients.slice(0, NAMED_RECIPIENTS))
const extraRecipientCount = computed(() => Math.max(0, props.recipients.length - NAMED_RECIPIENTS))

/**
 * The `{{name}}` token a chip inserts and shows. Built here rather than in the
 * template: Vue closes a text interpolation at the first `}}`, so a literal
 * `{{${name}}}` inside mustaches doesn't compile.
 */
function variableToken(name: string): string {
  return `{{${name}}}`
}

function insertVariable(name: string) {
  const token = variableToken(name)
  const target = lastFocused.value === 'subject' ? subjectInput.value : bodyInput.value
  const model = lastFocused.value === 'subject' ? subject : body
  if (!target) {
    model.value += token
    return
  }
  const start = target.selectionStart ?? model.value.length
  const end = target.selectionEnd ?? model.value.length
  model.value = model.value.slice(0, start) + token + model.value.slice(end)
  nextTick(() => {
    target.focus()
    const caret = start + token.length
    target.setSelectionRange(caret, caret)
  })
}

async function handleSend() {
  if (!canSend.value) return
  const result = await emailMany(
    props.recipients.map(r => r.id),
    subject.value.trim(),
    body.value.trim(),
  )
  // A null result means the request itself failed and has already been
  // reported; the draft stays on screen so it isn't lost.
  if (result) emit('sent', result)
}
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-50 flex items-center justify-center">
      <div class="absolute inset-0 bg-black/40 backdrop-blur-[2px]" @click="emit('close')" />

      <div class="relative mx-4 flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl shadow-surface-900/10 ring-1 ring-surface-200/80 dark:bg-surface-900 dark:shadow-black/30 dark:ring-surface-700/60">
        <!-- Header -->
        <div class="shrink-0 border-b border-surface-200/80 px-4 py-4 dark:border-surface-800/60 sm:px-6">
          <div class="flex items-start justify-between gap-3">
            <div class="flex min-w-0 items-center gap-2.5">
              <div class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 dark:bg-brand-950/40">
                <Mail class="size-4.5 text-brand-600 dark:text-brand-400" />
              </div>
              <div class="min-w-0">
                <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">
                  {{ $t('dashboard.applications.bulk.emailTitle', { n: recipients.length }, recipients.length) }}
                </h2>
                <p class="truncate text-xs text-surface-500 dark:text-surface-400">
                  {{ namedRecipients.map(r => r.displayName).join(', ') }}
                  <span v-if="extraRecipientCount > 0">
                    {{ $t('dashboard.applications.bulk.andMore', { n: extraRecipientCount }) }}
                  </span>
                </p>
              </div>
            </div>
            <button
              class="rounded-lg p-1.5 text-surface-400 transition-all hover:bg-surface-100 hover:text-surface-600 dark:hover:bg-surface-800 dark:hover:text-surface-300"
              @click="emit('close')"
            >
              <X class="size-5" />
            </button>
          </div>
        </div>

        <div class="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          <!-- Over the batch cap -->
          <div
            v-if="overLimit"
            class="mb-4 flex items-start gap-2.5 rounded-xl border border-danger-200/80 bg-danger-50 p-3.5 text-sm text-danger-700 dark:border-danger-800/60 dark:bg-danger-950/40 dark:text-danger-300"
          >
            <AlertCircle class="mt-0.5 size-4 shrink-0" />
            {{ $t('dashboard.applications.bulk.emailLimit', { n: BULK_EMAIL_MAX_RECIPIENTS }) }}
          </div>

          <p class="mb-4 text-xs leading-5 text-surface-500 dark:text-surface-400">
            {{ $t('dashboard.applications.bulk.emailIntro') }}
          </p>

          <template v-if="!showPreview">
            <label class="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-surface-500 dark:text-surface-400">
              {{ $t('dashboard.applications.bulk.subject') }}
            </label>
            <input
              ref="subjectInput"
              v-model="subject"
              type="text"
              maxlength="300"
              class="mb-4 w-full rounded-lg border border-surface-200 bg-white px-3 py-2 text-sm text-surface-900 transition-colors placeholder:text-surface-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-surface-700 dark:bg-surface-950 dark:text-surface-100"
              :placeholder="$t('dashboard.applications.bulk.subjectPlaceholder')"
              @focus="lastFocused = 'subject'"
            />

            <label class="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-surface-500 dark:text-surface-400">
              {{ $t('dashboard.applications.bulk.message') }}
            </label>
            <textarea
              ref="bodyInput"
              v-model="body"
              rows="10"
              maxlength="20000"
              class="w-full rounded-lg border border-surface-200 bg-white px-3 py-2 text-sm leading-6 text-surface-900 transition-colors placeholder:text-surface-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-surface-700 dark:bg-surface-950 dark:text-surface-100"
              :placeholder="$t('dashboard.applications.bulk.messagePlaceholder')"
              @focus="lastFocused = 'body'"
            />

            <!-- Placeholders -->
            <div class="mt-3 flex flex-wrap items-center gap-1.5">
              <span class="text-xs text-surface-500 dark:text-surface-400">{{ $t('dashboard.applications.bulk.insert') }}</span>
              <button
                v-for="variable in BULK_EMAIL_VARIABLES"
                :key="variable"
                type="button"
                class="rounded-md bg-surface-100 px-2 py-1 font-mono text-2xs text-surface-600 transition-colors hover:bg-surface-200 dark:bg-surface-800 dark:text-surface-300 dark:hover:bg-surface-700"
                @click="insertVariable(variable)"
              >
                {{ variableToken(variable) }}
              </button>
            </div>
            <p v-if="anyAnonymized" class="mt-2 text-xs text-surface-500 dark:text-surface-400">
              {{ $t('dashboard.applications.bulk.anonymizedNote') }}
            </p>
          </template>

          <!-- Preview -->
          <div v-else class="rounded-xl border border-surface-200 bg-surface-50 p-4 dark:border-surface-700 dark:bg-surface-950/60">
            <p class="mb-1 text-xs font-semibold uppercase tracking-wide text-surface-400 dark:text-surface-500">
              {{ $t('dashboard.applications.bulk.previewFor', { name: recipients[0]?.displayName ?? '' }) }}
            </p>
            <p class="mb-3 text-sm font-semibold text-surface-900 dark:text-surface-100">{{ previewSubject }}</p>
            <p class="whitespace-pre-wrap text-sm leading-6 text-surface-700 dark:text-surface-300">{{ previewBody }}</p>
          </div>
        </div>

        <!-- Footer -->
        <div class="flex shrink-0 items-center justify-between gap-3 border-t border-surface-200/80 px-4 py-3 dark:border-surface-800/60 sm:px-6">
          <button
            type="button"
            class="inline-flex items-center gap-1.5 text-sm font-medium text-surface-500 transition-colors hover:text-surface-800 dark:text-surface-400 dark:hover:text-surface-200"
            @click="showPreview = !showPreview"
          >
            <component :is="showPreview ? EyeOff : Eye" class="size-4" />
            {{ showPreview ? $t('dashboard.applications.bulk.hidePreview') : $t('dashboard.applications.bulk.preview') }}
          </button>

          <div class="flex items-center gap-2">
            <button
              type="button"
              class="rounded-lg px-3 py-2 text-sm font-medium text-surface-600 transition-colors hover:bg-surface-100 dark:text-surface-300 dark:hover:bg-surface-800"
              @click="emit('close')"
            >
              {{ $t('common.cancel') }}
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
              :disabled="!canSend"
              @click="handleSend"
            >
              <Loader2 v-if="isEmailing" class="size-4 animate-spin" />
              <Send v-else class="size-4" />
              {{ $t('dashboard.applications.bulk.send', { n: recipients.length }, recipients.length) }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
