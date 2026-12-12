<script setup lang="ts">
import { ArrowLeft, Pencil, Trash2, Mail, Phone, Calendar, Clock, Briefcase, FileText, Plus, Upload, Download, Eye, X, AlertTriangle, Venus, Mars, Archive, Users } from 'lucide-vue-next'
import { z } from 'zod'
import { usePreviewReadOnly } from '~/composables/usePreviewReadOnly'

definePageMeta({
  layout: 'dashboard',
  middleware: ['auth', 'require-org'],
})

const route = useRoute()
const candidateId = route.params.id as string
const { handlePreviewReadOnlyError } = usePreviewReadOnly()
const toast = useToast()

const { candidate, status: fetchStatus, error, refresh, updateCandidate, deleteCandidate } = useCandidate(candidateId)
const { formatCandidateName, formatDate } = useOrgSettings()

const { t } = useI18n()
const { tw, mode: workspaceMode } = useAwardTerms()
/** Grants workspaces review applications directly; there are no interviews to schedule. */
const isGrants = computed(() => workspaceMode.value === 'grants')
const { stage: stageByKey } = usePipelineStages()
/** The stage as the pipeline names it (Review, Shortlisted, Awarded…), not its key. */
function grantsStageName(key: string) {
  return stageByKey(key).name
}

useSeoMeta({
  title: computed(() =>
    candidate.value
      ? `${candidate.value.firstName} ${candidate.value.lastName}`
      : tw('dashboard.candidates.detail.seoTitle'),
  ),
})

// ─────────────────────────────────────────────
// Tabs
// ─────────────────────────────────────────────

const activeTab = ref<'applications' | 'documents' | 'timeline'>('applications')

// ─────────────────────────────────────────────
// Second opinion
// ─────────────────────────────────────────────
// Invite a colleague to this candidate, from the candidate: the invitation
// names them and lands here on acceptance (shared/invite-context.ts). The
// access goes through one of their applications.

const { allowed: canInvite } = usePermission({ invitation: ['create'] })
const showInviteModal = ref(false)
const inviteApplications = computed(() =>
  (candidate.value?.applications ?? []).map(app => ({ id: app.id, jobTitle: app.job.title })),
)

// ─────────────────────────────────────────────
// Talent bank
// ─────────────────────────────────────────────

const { allowed: canUpdateCandidate } = usePermission({ candidate: ['update'] })
/** Same right as the export on Privacy & Retention: a privacy action, not everyday reading. */
const { allowed: canExportData } = usePermission({ candidate: ['delete'] })

/** Everything stored about this person, as one file — for an access request (GDPR Art. 15). */
function downloadPersonData() {
  const a = document.createElement('a')
  a.href = `/api/candidates/${candidateId}/export`
  a.download = ''
  document.body.appendChild(a)
  a.click()
  a.remove()
  toast.success(t('retention.done.exported'), t('retention.done.exportedBody'))
}
const isWithdrawing = ref(false)
const confirmWithdraw = ref(false)

/** On the candidate's request — there is no recruiter-side way to add someone. */
async function withdrawFromTalentBank() {
  isWithdrawing.value = true
  try {
    await $fetch(`/api/candidates/${candidateId}/talent-bank`, { method: 'DELETE' })
    confirmWithdraw.value = false
    toast.success(t('dashboard.talentBank.withdrawnTitle'), tw('dashboard.talentBank.withdrawnBody'))
    await refresh()
  }
  catch (err: any) {
    if (handlePreviewReadOnlyError(err)) return
    toast.error(t('dashboard.talentBank.withdrawFailed'), { message: err?.data?.statusMessage })
  }
  finally {
    isWithdrawing.value = false
  }
}

// ─────────────────────────────────────────────
// Edit mode
// ─────────────────────────────────────────────

const isEditing = ref(false)
const editForm = ref({
  firstName: '',
  lastName: '',
  displayName: '',
  email: '',
  phone: '',
  gender: '' as '' | 'male' | 'female' | 'other' | 'prefer_not_to_say',
  dateOfBirth: '',
})

function startEdit() {
  if (!candidate.value) return
  editForm.value = {
    firstName: candidate.value.firstName,
    lastName: candidate.value.lastName,
    displayName: candidate.value.displayName ?? '',
    email: candidate.value.email,
    phone: candidate.value.phone ?? '',
    gender: (candidate.value.gender as '' | 'male' | 'female' | 'other' | 'prefer_not_to_say') ?? '',
    dateOfBirth: candidate.value.dateOfBirth ?? '',
  }
  isEditing.value = true
}

function cancelEdit() {
  isEditing.value = false
  editErrors.value = {}
}

const editSchema = computed(() => z.object({
  firstName: z.string().min(1, t('dashboard.candidates.detail.errFirstName')).max(100),
  lastName: z.string().min(1, t('dashboard.candidates.detail.errLastName')).max(100),
  displayName: z.string().max(200).optional(),
  email: z.string().min(1, t('dashboard.candidates.detail.errEmailRequired')).email(t('dashboard.candidates.detail.errEmailInvalid')).max(255),
  phone: z.string().max(50).optional(),
  gender: z.enum(['male', 'female', 'other', 'prefer_not_to_say']).optional(),
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, t('dashboard.candidates.detail.errDateFormat'))
    .refine((v) => {
      const d = new Date(v)
      return !isNaN(d.getTime()) && d.getFullYear() >= 1900 && d <= new Date()
    }, t('dashboard.candidates.detail.errDatePast'))
    .optional(),
}))

const isSaving = ref(false)
const editErrors = ref<Record<string, string>>({})

async function handleSave() {
  const result = editSchema.value.safeParse({
    ...editForm.value,
    gender: editForm.value.gender || undefined,
    dateOfBirth: editForm.value.dateOfBirth || undefined,
    displayName: editForm.value.displayName || undefined,
  })
  if (!result.success) {
    editErrors.value = {}
    for (const issue of result.error.issues) {
      const field = issue.path[0]?.toString()
      if (field) editErrors.value[field] = issue.message
    }
    return
  }
  editErrors.value = {}

  isSaving.value = true
  try {
    await updateCandidate({
      firstName: editForm.value.firstName,
      lastName: editForm.value.lastName,
      displayName: editForm.value.displayName || null,
      email: editForm.value.email,
      phone: editForm.value.phone || null,
      gender: (editForm.value.gender as 'male' | 'female' | 'other' | 'prefer_not_to_say') || null,
      dateOfBirth: editForm.value.dateOfBirth || null,
    })
    isEditing.value = false
  } catch (err: any) {
    if (handlePreviewReadOnlyError(err)) return
    const message = err.data?.statusMessage ?? t('dashboard.candidates.detail.errSave')
    if (err.statusCode === 409 || err.data?.statusCode === 409) {
      editErrors.value.email = message
    } else {
      toast.error(message, { message, statusCode: err.statusCode ?? err.data?.statusCode })
    }
  } finally {
    isSaving.value = false
  }
}

// ─────────────────────────────────────────────
// Delete
// ─────────────────────────────────────────────

const isDeleting = ref(false)
const showDeleteConfirm = ref(false)

async function handleDelete() {
  isDeleting.value = true
  try {
    await deleteCandidate()
  } catch (err: any) {
    if (handlePreviewReadOnlyError(err)) return
    toast.error(tw('dashboard.candidates.detail.errDelete'), { message: err.data?.statusMessage, statusCode: err.data?.statusCode })
    isDeleting.value = false
    showDeleteConfirm.value = false
  }
}

// ─────────────────────────────────────────────
// Display helpers
// ─────────────────────────────────────────────

const applicationStatusClasses: Record<string, string> = {
  new: 'bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-400',
  screening: 'bg-violet-50 text-violet-700 dark:bg-violet-950 dark:text-violet-400',
  interview: 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-400',
  offer: 'bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-400',
  hired: 'bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-400',
  rejected: 'bg-surface-100 text-surface-500 dark:bg-surface-800 dark:text-surface-400',
}

const genderLabels = computed<Record<string, string>>(() => ({
  male: t('dashboard.candidates.detail.male'),
  female: t('dashboard.candidates.detail.female'),
  other: t('dashboard.candidates.detail.docOther'),
  prefer_not_to_say: t('dashboard.candidates.detail.preferNotToSay'),
}))

const documentTypeLabels = computed<Record<string, string>>(() => ({
  resume: tw('dashboard.candidates.detail.docResume'),
  cover_letter: t('dashboard.candidates.detail.docCoverLetter'),
  other: t('dashboard.candidates.detail.docOther'),
}))

// ─────────────────────────────────────────────
// Apply to job modal
// ─────────────────────────────────────────────

const showApplyModal = ref(false)

function handleApplied() {
  showApplyModal.value = false
  refresh()
}

// ─────────────────────────────────────────────
// Interview scheduling
// ─────────────────────────────────────────────

const showInterviewSidebar = ref(false)
const interviewTargetApp = ref<{ id: string; jobTitle: string } | null>(null)

function openScheduleInterview(app: { id: string; job: { title: string } }) {
  interviewTargetApp.value = { id: app.id, jobTitle: app.job.title }
  showInterviewSidebar.value = true
}

// ─────────────────────────────────────────────
// Documents — upload, download, delete
// ─────────────────────────────────────────────

const { uploadDocument, downloadDocument, getPreviewUrl, deleteDocument } = useDocuments()

const fileInput = ref<HTMLInputElement | null>(null)
const selectedDocType = ref<'resume' | 'cover_letter' | 'other'>('resume')
const isUploading = ref(false)
const uploadError = ref<string | null>(null)
const showDocDeleteConfirm = ref<string | null>(null)
const isDeletingDoc = ref(false)

// Preview state
const showPreview = ref(false)
const previewUrl = ref<string | null>(null)
const previewFilename = ref('')
const previewMimeType = ref('')
const previewDocId = ref<string | null>(null)
const isLoadingPreview = ref(false)
const previewError = ref<string | null>(null)

/** Whether the current preview file is a PDF (renderable in iframe) */
const isPdfPreview = computed(() => previewMimeType.value === 'application/pdf')

async function handlePreview(docId: string, mimeType?: string) {
  // Only PDFs can be previewed inline — for DOC/DOCX, download directly
  if (mimeType && mimeType !== 'application/pdf') {
    await handleDownload(docId)
    return
  }

  previewError.value = null
  showPreview.value = true
  previewDocId.value = docId

  // Find the document name from the candidate data
  const doc = candidate.value?.documents?.find((d: any) => d.id === docId)
  previewFilename.value = doc?.originalFilename ?? 'Document'
  previewMimeType.value = doc?.mimeType ?? 'application/pdf'

  // Use the API endpoint URL directly — server streams the PDF (same-origin)
  previewUrl.value = getPreviewUrl(docId)
}

function closePreview() {
  showPreview.value = false
  previewUrl.value = null
  previewFilename.value = ''
  previewMimeType.value = ''
  previewDocId.value = null
  previewError.value = null
}

function triggerFileSelect() {
  fileInput.value?.click()
}

async function handleFileSelected(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return

  uploadError.value = null
  isUploading.value = true

  try {
    await uploadDocument(candidateId, file, selectedDocType.value)
  } catch (err: any) {
    const msg = err.data?.statusMessage ?? err.statusMessage ?? t('dashboard.candidates.detail.errUpload')
    uploadError.value = msg
  } finally {
    isUploading.value = false
    // Reset input so the same file can be re-selected
    input.value = ''
  }
}

async function handleDownload(docId: string) {
  try {
    await downloadDocument(docId)
  } catch {
    toast.error(t('dashboard.candidates.detail.errDownload'))
  }
}

async function handleDeleteDoc(docId: string) {
  isDeletingDoc.value = true
  try {
    await deleteDocument(docId, candidateId)
    showDocDeleteConfirm.value = null
  } catch (err: any) {
    if (handlePreviewReadOnlyError(err)) return
    toast.error(t('dashboard.candidates.detail.errDeleteDocument'), { message: err.data?.statusMessage, statusCode: err.data?.statusCode })
  } finally {
    isDeletingDoc.value = false
  }
}

/** Format bytes into a human-readable string */
function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
</script>

<template>
  <div class="mx-auto max-w-3xl">
    <!-- Back link -->
    <NuxtLink
      :to="$localePath('/dashboard/candidates')"
      class="inline-flex items-center gap-1 text-sm text-surface-500 hover:text-surface-700 mb-6 transition-colors"
    >
      <ArrowLeft class="size-4" />
      {{ tw('dashboard.candidates.detail.back') }}
    </NuxtLink>

    <!-- Loading -->
    <div v-if="fetchStatus === 'pending'" class="text-center py-12 text-surface-400">
      {{ tw('dashboard.candidates.detail.loading') }}
    </div>

    <!-- Error / not found -->
    <div
      v-else-if="error"
      class="rounded-lg border border-danger-200 bg-danger-50 p-4 text-sm text-danger-700"
    >
      {{ error.statusCode === 404 ? tw('dashboard.actions.candidateNotFound') : tw('dashboard.actions.candidateLoadFailed') }}
      <NuxtLink :to="$localePath('/dashboard/candidates')" class="underline ml-1">{{ tw('dashboard.candidates.detail.back') }}</NuxtLink>
    </div>

    <!-- Candidate detail -->
    <template v-else-if="candidate">
      <!-- VIEW MODE -->
      <div v-if="!isEditing">
        <!-- Header -->
        <div class="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-6">
          <div class="min-w-0">
            <h1 class="text-2xl font-bold text-surface-900 dark:text-surface-50 truncate mb-1">
              {{ formatCandidateName(candidate) }}
            </h1>
            <div class="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4 text-sm text-surface-500">
              <a
                :href="`mailto:${candidate.email}`"
                target="_blank"
                class="inline-flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 hover:underline cursor-pointer transition-colors"
              >
                <Mail class="size-3.5" />
                {{ candidate.email }}
              </a>
              <span v-if="candidate.phone" class="inline-flex items-center gap-1">
                <Phone class="size-3.5" />
                {{ candidate.phone }}
              </span>
            </div>
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <button
              v-if="canInvite"
              class="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 dark:border-brand-800 bg-brand-50 dark:bg-brand-950/30 px-3 py-1.5 text-sm font-medium text-brand-700 dark:text-brand-300 hover:bg-brand-100 dark:hover:bg-brand-950/50 transition-colors"
              :title="$t('dashboard.contextualInvite.title.candidate', { label: formatCandidateName(candidate) })"
              @click="showInviteModal = true"
            >
              <Users class="size-3.5" />
              {{ $t('dashboard.candidates.detail.secondOpinion') }}
            </button>
            <button
              v-if="canExportData"
              type="button"
              class="btn btn-secondary btn-sm"
              :title="tw('dashboard.candidates.detail.downloadDataHint')"
              @click="downloadPersonData"
            >
              <Download class="size-3.5" />
              {{ tw('dashboard.candidates.detail.downloadData') }}
            </button>
            <button
              class="btn btn-secondary btn-sm inline-flex items-center gap-1.5"
              @click="startEdit"
            >
              <Pencil class="size-3.5" />
              {{ $t('dashboard.candidates.detail.edit') }}
            </button>
            <button
              class="inline-flex items-center gap-1.5 rounded-lg border border-danger-300 dark:border-danger-700 px-3 py-1.5 text-sm font-medium text-danger-600 dark:text-danger-400 hover:bg-danger-50 dark:hover:bg-danger-950 transition-colors"
              @click="showDeleteConfirm = true"
            >
              <Trash2 class="size-3.5" />
              {{ $t('dashboard.candidates.detail.delete') }}
            </button>
          </div>
        </div>

        <!-- Contact details -->
        <div class="rounded-lg border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 p-5 mb-4">
          <h2 class="text-sm font-semibold text-surface-700 dark:text-surface-200 mb-3">{{ $t('dashboard.candidates.detail.details') }}</h2>
          <dl class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div>
              <dt class="text-surface-400">{{ $t('dashboard.candidates.detail.email') }}</dt>
              <dd class="text-surface-700 dark:text-surface-200 font-medium">
                <a
                  :href="`mailto:${candidate.email}`"
                  target="_blank"
                  class="hover:text-brand-600 dark:hover:text-brand-400 hover:underline cursor-pointer transition-colors"
                >{{ candidate.email }}</a>
              </dd>
            </div>
            <div>
              <dt class="text-surface-400">{{ $t('dashboard.candidates.detail.phone') }}</dt>
              <dd class="text-surface-700 dark:text-surface-200 font-medium">
                {{ candidate.phone || '—' }}
              </dd>
            </div>
            <div v-if="candidate.gender">
              <dt class="text-surface-400">{{ $t('dashboard.candidates.detail.gender') }}</dt>
              <dd class="text-surface-700 dark:text-surface-200 font-medium">
                {{ genderLabels[candidate.gender] ?? candidate.gender }}
              </dd>
            </div>
            <div v-if="candidate.dateOfBirth">
              <dt class="text-surface-400">{{ $t('dashboard.candidates.detail.dateOfBirth') }}</dt>
              <dd class="text-surface-700 dark:text-surface-200 font-medium">
                {{ formatDate(candidate.dateOfBirth) }}
              </dd>
            </div>
            <div v-if="candidate.displayName">
              <dt class="text-surface-400">{{ $t('dashboard.candidates.detail.displayName') }}</dt>
              <dd class="text-surface-700 dark:text-surface-200 font-medium">
                {{ candidate.displayName }}
              </dd>
            </div>
            <div>
              <dt class="text-surface-400 inline-flex items-center gap-1">
                <Calendar class="size-3.5" />
                {{ $t('dashboard.candidates.detail.created') }}
              </dt>
              <dd class="text-surface-700 dark:text-surface-200 font-medium">
                <TimelineDateLink :date="candidate.createdAt">{{ new Date(candidate.createdAt).toLocaleDateString() }}</TimelineDateLink>
              </dd>
            </div>
            <div>
              <dt class="text-surface-400 inline-flex items-center gap-1">
                <Clock class="size-3.5" />
                {{ $t('dashboard.candidates.detail.updated') }}
              </dt>
              <dd class="text-surface-700 dark:text-surface-200 font-medium">
                <TimelineDateLink :date="candidate.updatedAt">{{ new Date(candidate.updatedAt).toLocaleDateString() }}</TimelineDateLink>
              </dd>
            </div>
          </dl>
        </div>

        <!-- Custom properties (Notion-style) -->
        <div class="rounded-lg border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 p-4 mb-4">
          <h2 class="text-sm font-semibold text-surface-700 dark:text-surface-200 mb-2 px-2">{{ $t('dashboard.candidates.detail.properties') }}</h2>
          <PropertyBlock
            entity-type="candidate"
            :entity-id="candidateId"
            :entries="(candidate.properties ?? []) as import('~~/shared/properties').PropertyEntry[]"
            @refresh="refresh()"
          />
        </div>

        <!-- Talent bank -->
        <div
          v-if="candidate.talentBank && candidate.talentBank.status !== 'none'"
          class="rounded-lg border p-4 mb-4"
          :class="candidate.talentBank.status === 'expired'
            ? 'border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900'
            : 'border-brand-200/70 dark:border-brand-900/60 bg-brand-50/40 dark:bg-brand-950/20'"
        >
          <div class="flex flex-col sm:flex-row sm:items-center gap-3">
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2">
                <Archive class="size-4 text-brand-600 dark:text-brand-400" />
                <h2 class="text-sm font-semibold text-surface-800 dark:text-surface-100">{{ $t('dashboard.talentBank.cardTitle') }}</h2>
              </div>
              <p class="mt-1 text-sm text-surface-600 dark:text-surface-300">
                <template v-if="candidate.talentBank.status === 'expired'">
                  {{ tw('dashboard.talentBank.cardExpired', { date: candidate.talentBank.expiresAt ? formatDate(candidate.talentBank.expiresAt) : '' }) }}
                </template>
                <template v-else>
                  {{ tw('dashboard.talentBank.cardOnFile', { date: candidate.talentBank.expiresAt ? formatDate(candidate.talentBank.expiresAt) : '' }) }}
                </template>
              </p>
              <p v-if="candidate.talentBank.status === 'expiring'" class="mt-0.5 text-xs text-amber-700 dark:text-amber-300">
                {{ tw('dashboard.talentBank.cardExpiring') }}
              </p>
            </div>
            <div v-if="canUpdateCandidate && candidate.talentBank.status !== 'expired'" class="shrink-0">
              <button
                v-if="!confirmWithdraw"
                type="button"
                class="rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-1.5 text-xs font-medium text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800 transition-colors"
                @click="confirmWithdraw = true"
              >
                {{ $t('dashboard.talentBank.withdraw') }}
              </button>
              <div v-else class="flex items-center gap-2">
                <button
                  type="button"
                  :disabled="isWithdrawing"
                  class="rounded-lg bg-danger-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-danger-700 disabled:opacity-60 transition-colors"
                  @click="withdrawFromTalentBank"
                >
                  {{ $t('dashboard.talentBank.withdrawConfirm') }}
                </button>
                <button type="button" class="text-xs text-surface-500 hover:underline" @click="confirmWithdraw = false">
                  {{ $t('dashboard.candidates.detail.cancel') }}
                </button>
              </div>
            </div>
          </div>
          <p v-if="confirmWithdraw" class="mt-2 text-xs text-surface-500 dark:text-surface-400">
            {{ tw('dashboard.talentBank.withdrawHelp') }}
          </p>
        </div>

        <!-- Tabs -->
        <div class="border-b border-surface-200 dark:border-surface-800 mb-4">
          <div class="flex gap-1">
            <button
              class="px-3 py-2 text-sm font-medium transition-colors border-b-2 -mb-px"
              :class="activeTab === 'applications'
                ? 'border-brand-600 text-brand-600'
                : 'border-transparent text-surface-500 hover:text-surface-700 hover:border-surface-300 dark:hover:text-surface-300'"
              @click="activeTab = 'applications'"
            >
              Applications ({{ candidate.applications?.length ?? 0 }})
            </button>
            <button
              class="px-3 py-2 text-sm font-medium transition-colors border-b-2 -mb-px"
              :class="activeTab === 'documents'
                ? 'border-brand-600 text-brand-600'
                : 'border-transparent text-surface-500 hover:text-surface-700 hover:border-surface-300 dark:hover:text-surface-300'"
              @click="activeTab = 'documents'"
            >
              Documents ({{ candidate.documents?.length ?? 0 }})
            </button>
            <button
              class="px-3 py-2 text-sm font-medium transition-colors border-b-2 -mb-px"
              :class="activeTab === 'timeline'
                ? 'border-brand-600 text-brand-600'
                : 'border-transparent text-surface-500 hover:text-surface-700 hover:border-surface-300 dark:hover:text-surface-300'"
              @click="activeTab = 'timeline'"
            >
              {{ $t('dashboard.candidateSidebar.timeline') }}
            </button>
          </div>
        </div>

        <!-- Timeline tab -->
        <div v-if="activeTab === 'timeline'" class="rounded-lg border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 p-5 mb-4">
          <CandidateTimeline :candidate-id="candidateId" />
        </div>

        <!-- Applications tab -->
        <div v-if="activeTab === 'applications'">
          <!-- Apply to Job button -->
          <div class="flex justify-end mb-3">
            <button
              class="inline-flex items-center gap-1.5 rounded-lg border border-surface-300 dark:border-surface-600 px-3 py-1.5 text-sm font-medium text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800 transition-colors"
              @click="showApplyModal = true"
            >
              <Plus class="size-3.5" />
              {{ tw('dashboard.candidates.detail.applyToJob') }}
            </button>
          </div>

          <div
            v-if="!candidate.applications?.length"
            class="rounded-lg border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 p-8 text-center"
          >
            <Briefcase class="size-8 text-surface-300 dark:text-surface-600 mx-auto mb-2" />
            <p class="text-sm text-surface-500 dark:text-surface-400">{{ $t('dashboard.candidates.detail.noApplications') }}</p>
          </div>

          <div v-else class="space-y-2">
            <div
              v-for="app in candidate.applications"
              :key="app.id"
              class="flex flex-col sm:flex-row sm:items-center sm:justify-between rounded-lg border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 px-4 py-3 hover:border-surface-300 dark:hover:border-surface-700 hover:shadow-sm transition-all group gap-2"
            >
              <NuxtLink
                :to="$localePath(`/dashboard/applications/${app.id}`)"
                class="min-w-0 flex-1 block"
              >
                <h4 class="text-sm font-semibold text-surface-900 dark:text-surface-100 group-hover:text-brand-600 transition-colors truncate">
                  {{ app.job.title }}
                </h4>
                <span class="text-xs text-surface-400">
                  {{ $t('dashboard.candidates.detail.applied') }} <TimelineDateLink :date="app.createdAt">{{ new Date(app.createdAt).toLocaleDateString() }}</TimelineDateLink>
                </span>
              </NuxtLink>
              <div class="flex items-center gap-2 shrink-0 sm:ml-3">
                <button
                  v-if="!isGrants"
                  class="inline-flex items-center gap-1 rounded-lg border border-surface-200 dark:border-surface-700 px-2 py-1 text-xs font-medium text-surface-600 dark:text-surface-400 hover:border-brand-400 dark:hover:border-brand-600 hover:bg-brand-50 dark:hover:bg-brand-950/30 hover:text-brand-700 dark:hover:text-brand-300 transition-all"
                  :title="tw('dashboard.candidates.detail.scheduleInterview')"
                  @click="openScheduleInterview(app)"
                >
                  <Calendar class="size-3" />
                  {{ $t('dashboard.candidates.detail.schedule') }}
                </button>
                <span
                  class="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium shrink-0"
                  :class="applicationStatusClasses[app.status] ?? 'bg-surface-100 text-surface-600'"
                >
                  {{ isGrants ? grantsStageName(app.status) : app.status }}
                </span>
              </div>
            </div>
          </div>
        </div>

        <!-- Second opinion: invite a colleague to this candidate -->
        <ContextualInviteModal
          v-if="showInviteModal"
          resource-type="candidate"
          :resource-id="candidateId"
          :label="formatCandidateName(candidate)"
          :applications="inviteApplications"
          @close="showInviteModal = false"
          @sent="showInviteModal = false"
        />

        <!-- Apply to Job Modal -->
        <ApplyToJobModal
          v-if="showApplyModal"
          :candidate-id="candidateId"
          @close="showApplyModal = false"
          @created="handleApplied"
        />

        <!-- Interview Schedule Sidebar -->
        <InterviewScheduleSidebar
          v-if="showInterviewSidebar && interviewTargetApp"
          :application-id="interviewTargetApp.id"
          :candidate-name="`${candidate.firstName} ${candidate.lastName}`"
          :job-title="interviewTargetApp.jobTitle"
          @close="showInterviewSidebar = false"
          @scheduled="showInterviewSidebar = false"
        />

        <!-- Documents tab -->
        <div v-if="activeTab === 'documents'">
          <!-- Hidden file input -->
          <input
            ref="fileInput"
            type="file"
            accept=".pdf,.doc,.docx"
            class="hidden"
            @change="handleFileSelected"
          />

          <!-- ── Inline PDF preview (replaces document list when active) ── -->
          <template v-if="showPreview">
            <!-- Preview toolbar -->
            <div class="flex items-center justify-between mb-3">
              <button
                class="inline-flex items-center gap-1.5 text-sm font-medium text-surface-600 dark:text-surface-300 hover:text-brand-600 dark:hover:text-brand-400 transition-colors"
                @click="closePreview"
              >
                <ArrowLeft class="size-3.5" />
                {{ $t('dashboard.candidates.detail.backToDocuments') }}
              </button>
              <div class="flex items-center gap-1">
                <button
                  v-if="previewDocId"
                  class="rounded-lg p-1.5 text-surface-400 hover:text-brand-600 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
                  :title="$t('dashboard.candidates.detail.download')"
                  @click="handleDownload(previewDocId!)"
                >
                  <Download class="size-4" />
                </button>
              </div>
            </div>

            <!-- Filename -->
            <div v-if="previewFilename" class="flex items-center gap-2 mb-3">
              <FileText class="size-4 text-surface-400 shrink-0" />
              <span class="text-sm font-medium text-surface-700 dark:text-surface-200 truncate">
                {{ previewFilename }}
              </span>
            </div>

            <!-- Error state -->
            <div
              v-if="previewError"
              class="rounded-lg border border-danger-200 dark:border-danger-800 bg-danger-50 dark:bg-danger-950 p-6 text-center"
            >
              <AlertTriangle class="size-8 text-danger-400 mx-auto mb-2" />
              <p class="text-sm text-danger-700 dark:text-danger-400">{{ previewError }}</p>
              <button
                class="mt-3 text-sm text-brand-600 hover:text-brand-700 dark:text-brand-400 font-medium"
                @click="closePreview"
              >
                {{ $t('dashboard.candidates.detail.goBack') }}
              </button>
            </div>

            <!-- PDF iframe — same-origin, server streams the bytes -->
            <iframe
              v-else-if="previewUrl && isPdfPreview"
              :src="previewUrl"
              class="w-full rounded-lg border border-surface-200 dark:border-surface-800"
              style="height: 70vh;"
              :title="$t('dashboard.candidates.detail.documentPreview')"
            />
          </template>

          <!-- ── Document list (normal state) ── -->
          <template v-else>
            <!-- Upload controls -->
            <div class="flex items-center justify-between mb-3">
              <div class="flex items-center gap-2">
                <select
                  v-model="selectedDocType"
                  class="rounded-lg border border-surface-300 dark:border-surface-600 bg-white dark:bg-surface-800 px-2.5 py-1.5 text-sm text-surface-700 dark:text-surface-300 focus:outline-none focus:ring-2 focus:ring-brand-500"
                >
                  <option value="resume">{{ tw('dashboard.candidates.detail.docResume') }}</option>
                  <option value="cover_letter">{{ $t('dashboard.candidates.detail.docCoverLetter') }}</option>
                  <option value="other">{{ $t('dashboard.candidates.detail.docOther') }}</option>
                </select>
              </div>
              <button
                :disabled="isUploading"
                class="inline-flex items-center gap-1.5 rounded-lg border border-surface-300 dark:border-surface-600 px-3 py-1.5 text-sm font-medium text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800 disabled:opacity-50 transition-colors"
                @click="triggerFileSelect"
              >
                <Upload class="size-3.5" />
                {{ isUploading ? $t('dashboard.actions.uploading') : $t('dashboard.actions.uploadDocument') }}
              </button>
            </div>

            <!-- Upload error -->
            <div
              v-if="uploadError"
              class="rounded-lg border border-danger-200 dark:border-danger-800 bg-danger-50 dark:bg-danger-950 p-3 text-sm text-danger-700 dark:text-danger-400 mb-3"
            >
              {{ uploadError }}
              <button class="underline ml-1" @click="uploadError = null">{{ $t('dashboard.candidates.detail.dismiss') }}</button>
            </div>

            <!-- Empty state -->
            <div
              v-if="!candidate.documents?.length"
              class="rounded-lg border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 p-8 text-center"
            >
              <FileText class="size-8 text-surface-300 dark:text-surface-600 mx-auto mb-2" />
              <p class="text-sm text-surface-500 dark:text-surface-400">{{ $t('dashboard.candidates.detail.noDocuments') }}</p>
              <p class="text-xs text-surface-400 mt-1">
                {{ tw('dashboard.candidates.detail.uploadHint') }}
              </p>
            </div>

            <!-- Document list -->
            <div v-else class="space-y-2">
              <div
                v-for="doc in candidate.documents"
                :key="doc.id"
                class="group flex items-center justify-between rounded-lg border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 px-4 py-3 transition-colors"
                :class="doc.mimeType === 'application/pdf' ? 'cursor-pointer hover:border-brand-300 dark:hover:border-brand-700 hover:bg-brand-50/50 dark:hover:bg-brand-950/30' : ''"
                @click="doc.mimeType === 'application/pdf' ? handlePreview(doc.id, doc.mimeType) : undefined"
              >
                <div class="flex items-center gap-3 min-w-0">
                  <FileText class="size-4 shrink-0" :class="doc.mimeType === 'application/pdf' ? 'text-danger-500 dark:text-danger-400' : 'text-surface-400'" />
                  <div class="min-w-0">
                    <p class="text-sm font-medium text-surface-700 dark:text-surface-200 truncate">
                      {{ doc.originalFilename }}
                    </p>
                    <span class="text-xs text-surface-400">
                      {{ documentTypeLabels[doc.type] ?? doc.type }}
                      · <TimelineDateLink :date="doc.createdAt">{{ new Date(doc.createdAt).toLocaleDateString() }}</TimelineDateLink>
                      <template v-if="doc.mimeType === 'application/pdf'"> · <span class="text-brand-500 dark:text-brand-400">{{ $t('dashboard.candidates.detail.clickToPreview') }}</span></template>
                    </span>
                  </div>
                </div>
                <div class="flex items-center gap-1 shrink-0" @click.stop>
                  <button
                    v-if="doc.mimeType === 'application/pdf'"
                    class="rounded-lg p-1.5 text-surface-400 hover:text-brand-600 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
                    :title="$t('dashboard.candidates.detail.previewPdf')"
                    @click="handlePreview(doc.id, doc.mimeType)"
                  >
                    <Eye class="size-4" />
                  </button>
                  <button
                    class="rounded-lg p-1.5 text-surface-400 hover:text-brand-600 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
                    :title="$t('dashboard.candidates.detail.download')"
                    @click="handleDownload(doc.id)"
                  >
                    <Download class="size-4" />
                  </button>
                  <button
                    class="rounded-lg p-1.5 text-surface-400 hover:text-danger-600 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
                    :title="$t('dashboard.candidates.detail.delete')"
                    @click="showDocDeleteConfirm = doc.id"
                  >
                    <Trash2 class="size-4" />
                  </button>
                </div>
              </div>
            </div>
          </template>

          <!-- Document delete confirmation dialog -->
          <Teleport to="body">
            <div v-if="showDocDeleteConfirm" class="fixed inset-0 z-50 flex items-center justify-center">
              <div class="absolute inset-0 bg-black/50" @click="showDocDeleteConfirm = null" />
              <div class="relative bg-white dark:bg-surface-900 rounded-xl shadow-xl p-6 max-w-sm w-full mx-4">
                <h3 class="text-lg font-semibold text-surface-900 dark:text-surface-50 mb-2">{{ $t('dashboard.candidates.detail.deleteDocument') }}</h3>
                <p class="text-sm text-surface-600 dark:text-surface-400 mb-4">
                  {{ $t('dashboard.candidates.detail.deleteDocumentConfirm') }}
                </p>
                <div class="flex justify-end gap-2">
                  <button
                    :disabled="isDeletingDoc"
                    class="rounded-lg border border-surface-300 dark:border-surface-600 px-3 py-1.5 text-sm font-medium text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800 transition-colors"
                    @click="showDocDeleteConfirm = null"
                  >
                    {{ $t('dashboard.candidates.detail.cancel') }}
                  </button>
                  <button
                    :disabled="isDeletingDoc"
                    class="btn btn-danger btn-sm"
                    @click="handleDeleteDoc(showDocDeleteConfirm!)"
                  >
                    {{ isDeletingDoc ? $t('dashboard.actions.deleting') : $t('dashboard.actions.delete') }}
                  </button>
                </div>
              </div>
            </div>
          </Teleport>
        </div>
      </div>

      <!-- EDIT MODE -->
      <div v-else>
        <h1 class="text-2xl font-bold text-surface-900 dark:text-surface-50 mb-6">{{ tw('dashboard.candidates.detail.editCandidate') }}</h1>

        <form class="space-y-5" @submit.prevent="handleSave">
          <!-- First Name -->
          <div>
            <label for="edit-firstName" class="field-label">
              {{ $t('dashboard.candidates.detail.firstName') }} <span class="text-danger-500">*</span>
            </label>
            <input
              id="edit-firstName"
              v-model="editForm.firstName"
              type="text"
              class="w-full rounded-lg border px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
              :class="editErrors.firstName ? 'border-danger-300' : 'border-surface-300 dark:border-surface-700'"
            />
            <p v-if="editErrors.firstName" class="mt-1 text-xs text-danger-600 dark:text-danger-400">{{ editErrors.firstName }}</p>
          </div>

          <!-- Last Name -->
          <div>
            <label for="edit-lastName" class="field-label">
              {{ $t('dashboard.candidates.detail.lastName') }} <span class="text-danger-500">*</span>
            </label>
            <input
              id="edit-lastName"
              v-model="editForm.lastName"
              type="text"
              class="w-full rounded-lg border px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
              :class="editErrors.lastName ? 'border-danger-300' : 'border-surface-300 dark:border-surface-700'"
            />
            <p v-if="editErrors.lastName" class="mt-1 text-xs text-danger-600 dark:text-danger-400">{{ editErrors.lastName }}</p>
          </div>

          <!-- Email -->
          <div>
            <label for="edit-email" class="field-label">
              Email <span class="text-danger-500">*</span>
            </label>
            <input
              id="edit-email"
              v-model="editForm.email"
              type="email"
              class="w-full rounded-lg border px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
              :class="editErrors.email ? 'border-danger-300' : 'border-surface-300 dark:border-surface-700'"
            />
            <p v-if="editErrors.email" class="mt-1 text-xs text-danger-600 dark:text-danger-400">{{ editErrors.email }}</p>
          </div>

          <!-- Phone -->
          <div>
            <label for="edit-phone" class="field-label">
              {{ $t('dashboard.candidates.detail.phone') }}
            </label>
            <input
              id="edit-phone"
              v-model="editForm.phone"
              type="tel"
              class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
            />
          </div>

          <!-- Display Name -->
          <div>
            <label for="edit-displayName" class="field-label">
              Display Name
              <span class="ml-1 text-xs font-normal text-surface-400">{{ $t('dashboard.candidates.detail.displayNameHint') }}</span>
            </label>
            <input
              id="edit-displayName"
              v-model="editForm.displayName"
              type="text"
              :placeholder="$t('dashboard.candidates.detail.phDisplayName')"
              class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
            />
          </div>

          <!-- Gender + Date of Birth -->
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label for="edit-gender" class="field-label">
                {{ $t('dashboard.candidates.detail.gender') }}
              </label>
              <select
                id="edit-gender"
                v-model="editForm.gender"
                class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
              >
                <option value="">{{ $t('dashboard.candidates.detail.notSpecified') }}</option>
                <option value="male">{{ $t('dashboard.candidates.detail.male') }}</option>
                <option value="female">{{ $t('dashboard.candidates.detail.female') }}</option>
                <option value="other">{{ $t('dashboard.candidates.detail.docOther') }}</option>
                <option value="prefer_not_to_say">{{ $t('dashboard.candidates.detail.preferNotToSay') }}</option>
              </select>
            </div>
            <div>
              <label for="edit-dateOfBirth" class="field-label">
                {{ $t('dashboard.candidates.detail.dateOfBirth') }}
              </label>
              <input
                id="edit-dateOfBirth"
                v-model="editForm.dateOfBirth"
                type="date"
                :max="new Date().toISOString().split('T')[0]"
                class="w-full rounded-lg border px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                :class="editErrors.dateOfBirth ? 'border-danger-300' : 'border-surface-300 dark:border-surface-700'"
              />
              <p v-if="editErrors.dateOfBirth" class="mt-1 text-xs text-danger-600 dark:text-danger-400">{{ editErrors.dateOfBirth }}</p>
            </div>
          </div>

          <!-- Actions -->
          <div class="flex items-center gap-3 pt-2">
            <button
              type="submit"
              :disabled="isSaving"
              class="inline-flex items-center rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50 transition-colors"
            >
              {{ isSaving ? $t('dashboard.actions.saving') : $t('dashboard.actions.saveChanges') }}
            </button>
            <button
              type="button"
              class="btn btn-secondary"
              @click="cancelEdit"
            >
              {{ $t('dashboard.candidates.detail.cancel') }}
            </button>
          </div>
        </form>
      </div>

      <!-- Delete confirmation dialog -->
      <Teleport to="body">
        <div v-if="showDeleteConfirm" class="fixed inset-0 z-50 flex items-center justify-center">
          <div class="absolute inset-0 bg-black/50" @click="showDeleteConfirm = false" />
          <div class="relative bg-white dark:bg-surface-900 rounded-xl shadow-xl p-6 max-w-sm w-full mx-4">
            <h3 class="text-lg font-semibold text-surface-900 dark:text-surface-50 mb-2">{{ tw('dashboard.candidates.detail.deleteCandidate') }}</h3>
            <p class="text-sm text-surface-600 dark:text-surface-400 mb-4">
              <i18n-t keypath="dashboard.candidates.detail.deleteConfirm" tag="span" scope="global">
                <template #name><strong>{{ formatCandidateName(candidate) }}</strong></template>
                <template #settings><strong>{{ $t('dashboard.candidates.detail.retentionSettings') }}</strong></template>
              </i18n-t>
            </p>
            <div class="flex justify-end gap-2">
              <button
                :disabled="isDeleting"
                class="btn btn-secondary btn-sm"
                @click="showDeleteConfirm = false"
              >
                {{ $t('dashboard.candidates.detail.cancel') }}
              </button>
              <button
                :disabled="isDeleting"
                class="btn btn-danger btn-sm"
                @click="handleDelete"
              >
                {{ isDeleting ? $t('dashboard.actions.deleting') : $t('dashboard.actions.delete') }}
              </button>
            </div>
          </div>
        </div>
      </Teleport>
    </template>
  </div>
</template>
