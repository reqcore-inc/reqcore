<script setup lang="ts">
import {
  ArrowRight, Calendar, Clock, FileText,
  MessageSquare, Trash2, Mail, Phone, ExternalLink, Inbox, SlidersHorizontal,
  Plus, Pencil, Download, Eye, X, Brain, History, StickyNote, MapPin, Users,
  CheckCircle2, XCircle, AlertTriangle, Video, Building2, Code2, UsersRound, ChevronDown,
  FoldHorizontal, UnfoldHorizontal, ShieldCheck, EyeOff, ClipboardCheck,
  Lock, Award as AwardIcon,
} from 'lucide-vue-next'
import type { Component } from 'vue'
import type { Interview } from '~/composables/useInterviews'
import { usePreviewReadOnly } from '~/composables/usePreviewReadOnly'
import { isInterviewStageKey } from '~~/shared/pipeline-stages'
import type { ApplicationDetailTab } from '~~/shared/application-detail-tabs'

const { t, locale } = useI18n()

/** Names the calendar an interview was synced to (Google Calendar or Microsoft 365). */
const calendarProviderName = useCalendarProviderName()

const props = withDefaults(defineProps<{
  applicationId: string
  variant?: 'page' | 'drawer'
  /** Tab to open on. Lets deep links land on a tab (e.g. `?tab=inbox`). */
  initialTab?: ApplicationDetailTab
}>(), {
  variant: 'page',
  initialTab: 'overview',
})

const emit = defineEmits<{
  deleted: []
  close: []
}>()

const localePath = useLocalePath()
const { handlePreviewReadOnlyError } = usePreviewReadOnly()
const { track } = useTrack()
const toast = useToast()
const { formatCandidateName } = useOrgSettings()
const { getPreviewUrl } = useDocuments()

const { application, status: fetchStatus, error, refresh, updateApplication, deleteApplication } = useApplication(() => props.applicationId)

useSeoMeta({
  title: computed(() => {
    if (props.variant !== 'page') return undefined
    return application.value
      ? `${application.value.candidate.firstName} ${application.value.candidate.lastName} → ${application.value.job.title}`
      : t('dashboard.applications.detail.seoTitle')
  }),
})

// ─────────────────────────────────────────────
// Tabs & Overview sections
// ─────────────────────────────────────────────

type DetailTab = ApplicationDetailTab
const detailTab = ref<DetailTab>(props.initialTab)

// Toggle the page between centered (max-w-4xl) and full width
const isWideDetail = ref(false)
const detailWidthClass = computed(() => isWideDetail.value ? 'max-w-none' : 'max-w-4xl')

// Full-page variant wraps content in a centered, toggleable width container; the drawer fills its panel.
const rootClass = computed(() =>
  props.variant === 'page'
    ? `mx-auto transition-[max-width] duration-300 ${detailWidthClass.value}`
    : '',
)

const hasCoverLetter = computed(() => Boolean(application.value?.coverLetterText?.trim()))
const responseCount = computed(() => application.value?.responses?.length ?? 0)
const documentCount = computed(() => application.value?.candidate?.documents?.length ?? 0)

type DetailSection
  = 'coverLetter' | 'aiAnalysis' | 'interviews' | 'scorecards' | 'documents'
    | 'responses' | 'properties' | 'privacy' | 'notes' | 'timeline'

// Which tab each section is shown on besides the overview. Overview is the
// summary and shows everything except the two decision surfaces (scorecards,
// timeline), which are meaningless as a glance and live only on their tab.
const SECTION_TABS: Record<DetailSection, readonly DetailTab[]> = {
  coverLetter: ['overview'],
  aiAnalysis: ['overview'],
  interviews: ['overview', 'interviews'],
  scorecards: ['interviews'],
  documents: ['overview', 'details'],
  responses: ['overview', 'details'],
  properties: ['overview', 'details'],
  privacy: ['overview', 'details'],
  notes: ['overview', 'activity'],
  timeline: ['activity'],
}

const isOverview = computed(() => detailTab.value === 'overview')

function showSection(section: DetailSection) {
  return SECTION_TABS[section].includes(detailTab.value)
}

// Sections a reader folded away on the overview. Deliberately not reset when
// the drawer moves to another application: someone who hides the AI analysis
// wants it hidden for the next candidate too.
const collapsedSections = reactive(new Set<DetailSection>())

function isCollapsed(section: DetailSection) {
  return isOverview.value && collapsedSections.has(section)
}

function toggleSection(section: DetailSection) {
  if (collapsedSections.has(section)) collapsedSections.delete(section)
  else collapsedSections.add(section)
}

interface DetailTabDef {
  key: DetailTab
  label: string
  icon?: Component
  count?: number
}

const { awardsEnabled, term: awardTerm, tw, mode: workspaceMode } = useAwardTerms()
/**
 * A grants workspace has no interviews: the panel scores the application
 * itself (ApplicationReviewPanel), and nothing is sent to the applicant. The
 * interview scheduler, its buttons and the hire scorecard stay out of sight.
 */
const isGrants = computed(() => workspaceMode.value === 'grants')

const detailTabDefs = computed<DetailTabDef[]>(() => [
  { key: 'overview', label: t('dashboard.applications.detail.tabOverview') },
  { key: 'inbox', label: t('dashboard.jobs.pipeline.tabInbox'), icon: Inbox },
  isGrants.value
    ? { key: 'interviews', label: t('dashboard.reviews.tab'), icon: ClipboardCheck }
    : { key: 'interviews', label: tw('dashboard.applications.detail.tabInterviews'), icon: Calendar, count: currentApplicationInterviews.value.length },
  { key: 'activity', label: t('dashboard.applications.detail.tabActivity'), icon: History, count: notes.value.length },
  { key: 'details', label: t('dashboard.applications.detail.tabDetails'), icon: FileText, count: documentCount.value },
  ...(awardsEnabled.value || detailTab.value === 'award'
    ? [{ key: 'award' as const, label: awardTerm('award'), icon: AwardIcon }]
    : []),
])

// ─────────────────────────────────────────────
// Status transitions
// ─────────────────────────────────────────────

// Stages are the ones this application's job uses (see usePipelineStages); an
// application can move from any stage to any other, so every other stage is offered.
const {
  stage: pipelineStage,
  movesFrom: stageMovesFrom,
  actionLabel: stageActionLabel,
  buttonClasses: stageButtonClasses,
  classes: stageColorClasses,
  label: stageLabel,
} = usePipelineStages(() => application.value?.jobId)

function transitionLabel(key: string) {
  return stageActionLabel(pipelineStage(key))
}

function transitionClass(key: string) {
  return stageButtonClasses(pipelineStage(key))
}

function statusBadgeClass(key: string) {
  return stageColorClasses(key).badge
}

const allowedTransitions = computed(() => {
  if (!application.value) return []
  return stageMovesFrom(application.value.status).map(stage => stage.key)
})

const isMutating = ref(false)

async function changeStatus(newStatus: string) {
  if (!application.value || isMutating.value) return
  isMutating.value = true
  try {
    track('application_status_changed', {
      from_stage: application.value.status,
      to_stage: newStatus,
    })
    await updateApplication({ status: newStatus as any })
  } catch (err: any) {
    if (handlePreviewReadOnlyError(err)) return
    toast.error(t('dashboard.applications.detail.errStatus'), { message: err.data?.statusMessage, statusCode: err.data?.statusCode })
  } finally {
    isMutating.value = false
  }
}

// ─────────────────────────────────────────────
// Interviews for this application
// ─────────────────────────────────────────────

const { data: jobInterviewsData, refresh: refreshApplicationInterviews } = useFetch<{ data: Interview[] }>('/api/interviews', {
  key: computed(() => `application-interviews-${props.applicationId}`),
  query: computed(() => ({ applicationId: props.applicationId, limit: 100 })),
  headers: useRequestHeaders(['cookie']),
})

const currentApplicationInterviews = computed(() => jobInterviewsData.value?.data ?? [])

// Every round's scorecards, blind-aware per round (see the API handler). This is
// the view a hire/no-hire call is actually made from.
const {
  rounds: scorecardRounds,
  overall: scorecardOverall,
  pendingForMe: scorecardsPendingForMe,
  refresh: refreshApplicationScorecards,
} = useApplicationScorecards(() => props.applicationId)

/** The job a round belongs to, so its scorecard picker offers that role's rubrics. */
function jobIdForRound(interviewId: string) {
  return currentApplicationInterviews.value.find(iv => iv.id === interviewId)?.jobId
}

// Self-service booking links for this application. Open links sit beside the
// scheduled interviews so the team sees what is still waiting on the candidate.
const { requests: applicationBookingRequests, refresh: refreshApplicationBookingRequests } = useInterviewBookingRequests({
  applicationId: () => props.applicationId,
  limit: 20,
})
const visibleBookingRequests = computed(() => applicationBookingRequests.value.filter(request => (
  request.effectiveStatus === 'open' || request.effectiveStatus === 'declined'
)))

const interviewTypeIcons: Record<string, any> = {
  video: Video,
  phone: Phone,
  in_person: Building2,
  technical: Code2,
  panel: UsersRound,
  take_home: FileText,
}

const interviewTypeLabels = computed<Record<string, string>>(() => ({
  video: t('dashboard.interviews.types.video'),
  phone: t('dashboard.interviews.types.phone'),
  in_person: t('dashboard.interviews.types.in_person'),
  technical: t('dashboard.interviews.types.technical'),
  panel: t('dashboard.interviews.types.panel'),
  take_home: t('dashboard.interviews.types.take_home'),
}))

const interviewStatusClasses: Record<string, string> = {
  scheduled: 'bg-brand-50 text-brand-700 ring-brand-200 dark:bg-brand-950/50 dark:text-brand-300 dark:ring-brand-800',
  completed: 'bg-success-50 text-success-700 ring-success-200 dark:bg-success-950/50 dark:text-success-300 dark:ring-success-800',
  cancelled: 'bg-surface-100 text-surface-500 ring-surface-200 dark:bg-surface-800/50 dark:text-surface-400 dark:ring-surface-700',
  no_show: 'bg-danger-50 text-danger-700 ring-danger-200 dark:bg-danger-950/50 dark:text-danger-300 dark:ring-danger-800',
}

const interviewStatusIcons: Record<string, any> = {
  scheduled: Calendar,
  completed: CheckCircle2,
  cancelled: XCircle,
  no_show: AlertTriangle,
}

function formatInterviewDateTime(dateStr: string) {
  const d = new Date(dateStr)
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
    + ' at '
    + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}

function formatInterviewDateTimeFull(dateStr: string) {
  return new Date(dateStr).toLocaleString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
}

const expandedInterviewId = ref<string | null>(null)

function toggleInterviewExpand(id: string) {
  expandedInterviewId.value = expandedInterviewId.value === id ? null : id
}

// ── Interview scheduling sidebar ──────────────

const showInterviewSidebar = ref(false)
const interviewToReschedule = ref<Interview | null>(null)
const interviewSidebarAllowsSkip = ref(false)

function openInterviewScheduler() {
  interviewToReschedule.value = null
  interviewSidebarAllowsSkip.value = false
  showInterviewSidebar.value = true
}

/** "Interview" status transition — scheduling is offered, but skippable. */
function openInterviewSchedulerForStatus() {
  openInterviewScheduler()
  interviewSidebarAllowsSkip.value = true
}

async function skipInterviewScheduling() {
  closeInterviewSidebar()
  await changeStatus('interview')
}

function openReschedule(iv: Interview) {
  interviewToReschedule.value = iv
  showInterviewSidebar.value = true
}

function closeInterviewSidebar() {
  showInterviewSidebar.value = false
  interviewToReschedule.value = null
  interviewSidebarAllowsSkip.value = false
}

async function handleInterviewScheduled() {
  const wasRescheduled = !!interviewToReschedule.value
  showInterviewSidebar.value = false
  interviewToReschedule.value = null
  track(wasRescheduled ? 'interview_rescheduled' : 'interview_scheduled')
  await Promise.all([refreshApplicationInterviews(), refreshApplicationBookingRequests()])
  await refresh()
}

// ─────────────────────────────────────────────
// Notes (threaded comments)
// ─────────────────────────────────────────────

interface ApplicationNote {
  id: string
  body: string
  createdAt: string
  updatedAt: string
  authorId: string
  authorName: string | null
  authorEmail: string | null
  authorImage: string | null
  isPrivate: boolean
}

const { allowed: canCreateNote, role: noteRole } = usePermission({ comment: ['create'] })

const currentUserId = ref<string | null>(null)
onMounted(async () => {
  const { data } = await authClient.getSession()
  currentUserId.value = data?.user?.id ?? null
})

const canDeleteAnyNote = computed(() => noteRole.value === 'admin' || noteRole.value === 'owner')

const notes = ref<ApplicationNote[]>([])
const notesLoading = ref(false)
const notesError = ref<string | null>(null)
const notesLoaded = ref(false)

const noteDraft = ref('')
const isSavingNote = ref(false)
const editingNoteId = ref<string | null>(null)
const editingNoteBody = ref('')
const isUpdatingNote = ref(false)
const deletingNoteId = ref<string | null>(null)
// Sticky across notes: a reviewer writing several private notes in a row
// should not have to re-arm it each time. Errs toward private, never toward shared.
const noteDraftPrivate = ref(false)
const togglingPrivacyNoteId = ref<string | null>(null)

const NOTE_MAX_LENGTH = 10000

function canEditNote(note: ApplicationNote) {
  return note.authorId === currentUserId.value
}

function canRemoveNote(note: ApplicationNote) {
  return canDeleteAnyNote.value || note.authorId === currentUserId.value
}

function noteAuthorLabel(note: ApplicationNote) {
  return note.authorName ?? note.authorEmail ?? 'Unknown'
}

async function loadNotes(silent = false) {
  if (!props.applicationId) return
  if (!silent) notesLoading.value = true
  notesError.value = null
  try {
    const result = await $fetch<{ data: ApplicationNote[] }>('/api/comments', {
      query: { targetType: 'application', targetId: props.applicationId, limit: 100 },
    })
    notes.value = result.data
    notesLoaded.value = true
  } catch (err: any) {
    notesError.value = err?.data?.statusMessage ?? t('dashboard.applications.detail.errNotesLoad')
  } finally {
    notesLoading.value = false
  }
}

watch([() => showSection('notes'), () => props.applicationId], () => {
  if (import.meta.server) return
  if (showSection('notes') && !notesLoaded.value && props.applicationId) {
    loadNotes()
  }
}, { immediate: true })

async function addNote() {
  const body = noteDraft.value.trim()
  if (!body || !props.applicationId || isSavingNote.value) return
  isSavingNote.value = true
  try {
    await $fetch('/api/comments', {
      method: 'POST',
      body: { targetType: 'application', targetId: props.applicationId, body, isPrivate: noteDraftPrivate.value },
    })
    noteDraft.value = ''
    await loadNotes(true)
  } catch (err: any) {
    if (handlePreviewReadOnlyError(err)) return
    toast.error(t('dashboard.applications.detail.errNoteAdd'), { message: err?.data?.statusMessage, statusCode: err?.data?.statusCode })
  } finally {
    isSavingNote.value = false
  }
}

function startEditNote(note: ApplicationNote) {
  editingNoteId.value = note.id
  editingNoteBody.value = note.body
}

function cancelEditNote() {
  editingNoteId.value = null
  editingNoteBody.value = ''
}

async function saveNote() {
  const noteId = editingNoteId.value
  const body = editingNoteBody.value.trim()
  if (!noteId || !body || isUpdatingNote.value) return
  isUpdatingNote.value = true
  try {
    const updated = await $fetch<ApplicationNote>(`/api/comments/${noteId}`, {
      method: 'PATCH',
      body: { body },
    })
    const existing = notes.value.find(n => n.id === noteId)
    if (existing) {
      existing.body = updated.body
      existing.updatedAt = updated.updatedAt
    }
    cancelEditNote()
  } catch (err: any) {
    if (handlePreviewReadOnlyError(err)) return
    toast.error(t('dashboard.applications.detail.errNoteSave'), { message: err?.data?.statusMessage, statusCode: err?.data?.statusCode })
  } finally {
    isUpdatingNote.value = false
  }
}

/** Author-only: share a private note with the team, or take a shared one back. */
async function toggleNotePrivacy(note: ApplicationNote) {
  if (togglingPrivacyNoteId.value) return
  togglingPrivacyNoteId.value = note.id
  try {
    const updated = await $fetch<ApplicationNote>(`/api/comments/${note.id}`, {
      method: 'PATCH',
      body: { body: note.body, isPrivate: !note.isPrivate },
    })
    note.isPrivate = updated.isPrivate
    note.updatedAt = updated.updatedAt
  } catch (err: any) {
    if (handlePreviewReadOnlyError(err)) return
    toast.error(t('dashboard.notes.errNotePrivacy'), { message: err?.data?.statusMessage, statusCode: err?.data?.statusCode })
  } finally {
    togglingPrivacyNoteId.value = null
  }
}

async function deleteNote(note: ApplicationNote) {
  if (deletingNoteId.value) return
  if (!confirm(t('dashboard.applications.detail.confirmDeleteNote'))) return
  deletingNoteId.value = note.id
  try {
    await $fetch(`/api/comments/${note.id}`, { method: 'DELETE' })
    notes.value = notes.value.filter(n => n.id !== note.id)
    if (editingNoteId.value === note.id) cancelEditNote()
  } catch (err: any) {
    if (handlePreviewReadOnlyError(err)) return
    toast.error(t('dashboard.applications.detail.errNoteDelete'), { message: err?.data?.statusMessage, statusCode: err?.data?.statusCode })
  } finally {
    deletingNoteId.value = null
  }
}

// ─────────────────────────────────────────────
// Delete application
// ─────────────────────────────────────────────

const showDeleteConfirm = ref(false)
const isDeleting = ref(false)

async function handleDelete() {
  isDeleting.value = true
  try {
    await deleteApplication()
    emit('deleted')
  } catch (err: any) {
    if (handlePreviewReadOnlyError(err)) return
    toast.error(t('dashboard.applications.detail.errDelete'), { message: err.data?.statusMessage, statusCode: err.data?.statusCode })
  } finally {
    isDeleting.value = false
  }
}

// ─────────────────────────────────────────────
// Timeline
// ─────────────────────────────────────────────

interface TimelineEntry {
  id: string
  action: string
  resourceType: string
  resourceId: string
  metadata: Record<string, unknown> | null
  createdAt: string
  actorName: string | null
  actorEmail: string | null
  actorImage: string | null
  resourceName: string | null
  jobTitle: string | null
  candidateName: string | null
}

const timelineItems = ref<TimelineEntry[]>([])
const timelineLoading = ref(false)
const timelineError = ref<string | null>(null)
const timelineLoaded = ref(false)

const timelineActionLabels = computed<Record<string, string>>(() => ({
  created: t('dashboard.timeline.actions.created'),
  updated: t('dashboard.timeline.actions.updated'),
  deleted: t('dashboard.timeline.actions.deleted'),
  status_changed: t('dashboard.timeline.actions.statusChanged'),
  comment_added: t('dashboard.timeline.actions.commentAdded'),
  scored: t('dashboard.jobs.pipeline.timelineScored'),
  // Derived from application_privacy_notice by the timeline endpoint, not an
  // activity_log action — see server/utils/candidate-timeline.ts.
  privacy_notice_accepted: t('dashboard.jobs.pipeline.privacyAccepted'),
}))

function formatTimelineDate(dateStr: string) {
  const d = new Date(dateStr)
  return d.toLocaleDateString(locale.value, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

interface TimelineActionStyle {
  icon: typeof Plus
  color: string
  bg: string
}

function getTimelineActionStyle(action: string): TimelineActionStyle {
  const map: Record<string, TimelineActionStyle> = {
    created: { icon: Plus, color: 'text-success-600 dark:text-success-400', bg: 'bg-success-50 dark:bg-success-950/50' },
    updated: { icon: Pencil, color: 'text-brand-600 dark:text-brand-400', bg: 'bg-brand-50 dark:bg-brand-950/50' },
    deleted: { icon: Trash2, color: 'text-danger-600 dark:text-danger-400', bg: 'bg-danger-50 dark:bg-danger-950/50' },
    status_changed: { icon: ArrowRight, color: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-50 dark:bg-blue-950/50' },
    comment_added: { icon: MessageSquare, color: 'text-violet-600 dark:text-violet-400', bg: 'bg-violet-50 dark:bg-violet-950/50' },
    scored: { icon: Brain, color: 'text-accent-600 dark:text-accent-400', bg: 'bg-accent-50 dark:bg-accent-950/50' },
    privacy_notice_accepted: { icon: ShieldCheck, color: 'text-success-600 dark:text-success-400', bg: 'bg-success-50 dark:bg-success-950/50' },
  }
  return map[action] ?? { icon: Clock, color: 'text-surface-500 dark:text-surface-400', bg: 'bg-surface-100 dark:bg-surface-800' }
}

/**
 * A stage referenced by an audit entry. Entries snapshot the stage label at the
 * time (`fromLabel` / `toLabel`), so renamed or deleted stages still read right;
 * older entries fall back to the current stage list, then to the raw key.
 */
function timelineStage(metadata: Record<string, unknown>, side: 'from' | 'to') {
  const key = metadata[side] ?? metadata[`${side}_status`] ?? metadata[`${side}Status`]
  if (key === undefined || key === null || key === '') return null
  const label = metadata[`${side}Label`]
  return pipelineStage(String(key), typeof label === 'string' ? label : null)
}

const activity = useActivitySentence()

/** Who did it: the member, the applicant (a withdrawal), or the system. */
function timelineActor(item: { actorName: string | null, actorEmail: string | null, metadata?: Record<string, unknown> | null }) {
  if (item.actorName || item.actorEmail) return item.actorName ?? item.actorEmail
  if (item.metadata?.withdrawnByApplicant) return t('dashboard.applications.detail.withdrawnByApplicant')
  return t('dashboard.jobs.pipeline.systemActor')
}

function getTimelineStatusBadge(status: string): string {
  return stageColorClasses(status).chip
}

async function loadTimeline() {
  const candId = application.value?.candidate?.id
  if (!candId) return
  timelineLoading.value = true
  timelineError.value = null
  try {
    const result = await $fetch<{ items: TimelineEntry[] }>('/api/activity-log/candidate-timeline', {
      query: { candidateId: candId },
    })
    timelineItems.value = result.items
    timelineLoaded.value = true
  } catch (err: any) {
    timelineError.value = err?.data?.statusMessage ?? t('dashboard.applications.detail.errTimeline')
  } finally {
    timelineLoading.value = false
  }
}

watch([() => showSection('timeline'), application], () => {
  if (import.meta.server) return
  if (showSection('timeline') && !timelineLoaded.value && application.value?.candidate?.id) {
    loadTimeline()
  }
}, { immediate: true })

// ─────────────────────────────────────────────
// Document preview
// ─────────────────────────────────────────────

const showDocPreview = ref(false)
const docPreviewUrl = ref<string | null>(null)
const docPreviewFilename = ref('')
const docPreviewMimeType = ref('')
const docPreviewDocId = ref<string | null>(null)

const isDocPreviewPdf = computed(() => docPreviewMimeType.value === 'application/pdf')

type SwipeDocument = {
  id: string
  type: 'resume' | 'cover_letter' | 'other'
  originalFilename: string
  mimeType: string
  createdAt: string | Date
}

function handleDocPreview(doc: SwipeDocument) {
  track('document_viewed', { document_type: doc.type, mime_type: doc.mimeType })
  if (doc.mimeType !== 'application/pdf') {
    window.open(`/api/documents/${doc.id}/download`, '_blank')
    return
  }
  docPreviewDocId.value = doc.id
  docPreviewFilename.value = doc.originalFilename
  docPreviewMimeType.value = doc.mimeType
  docPreviewUrl.value = getPreviewUrl(doc.id)
  showDocPreview.value = true
}

function closeDocPreview() {
  showDocPreview.value = false
  docPreviewUrl.value = null
  docPreviewFilename.value = ''
  docPreviewMimeType.value = ''
  docPreviewDocId.value = null
}

// Escape closes nested modals first, then bubbles `close` up to the host (drawer).
function handleKeyNavigation(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  if (showDocPreview.value) {
    closeDocPreview()
    return
  }
  if (showDeleteConfirm.value) {
    showDeleteConfirm.value = false
    return
  }
  emit('close')
}

onMounted(() => window.addEventListener('keydown', handleKeyNavigation))
onBeforeUnmount(() => window.removeEventListener('keydown', handleKeyNavigation))

// ─────────────────────────────────────────────
// Reset transient UI state when the underlying application changes
// (the drawer swaps applications without remounting; a no-op on the page).
// ─────────────────────────────────────────────

watch(() => props.applicationId, () => {
  // Back to the requested tab, not a hardcoded 'overview': navigating between
  // two `?tab=inbox` deep links keeps the component mounted, and resetting to
  // overview there would contradict the URL.
  detailTab.value = props.initialTab
  isWideDetail.value = false
  expandedInterviewId.value = null
  showDeleteConfirm.value = false
  closeInterviewSidebar()
  closeDocPreview()
  noteDraft.value = ''
  cancelEditNote()
  notes.value = []
  notesLoaded.value = false
  timelineItems.value = []
  timelineLoaded.value = false
})

// ─────────────────────────────────────────────
// Display helpers
// ─────────────────────────────────────────────

/**
 * A file question's answer is the id of the document it created; show the
 * file's name (it is listed under Documents) rather than the raw id.
 */
function formatResponseFor(response: { value: unknown, question?: { type?: string } | null }): string {
  if (response.question?.type === 'file_upload' && typeof response.value === 'string') {
    const doc = application.value?.candidate?.documents?.find(d => d.id === response.value)
    if (doc) return doc.originalFilename
  }
  return formatResponseValue(response.value)
}

function formatResponseValue(value: unknown): string {
  if (Array.isArray(value)) return value.join(', ')
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  return String(value ?? '—')
}

function formatDocumentType(value: SwipeDocument['type']) {
  if (value === 'cover_letter') return t('dashboard.applications.detail.coverLetter')
  if (value === 'resume') return 'Resume'
  return 'Other'
}

function getCandidateInitials(firstName?: string, lastName?: string) {
  const first = firstName?.trim().charAt(0) ?? ''
  const last = lastName?.trim().charAt(0) ?? ''
  return `${first}${last}`.toUpperCase() || 'C'
}

function timeAgo(date: string | Date) {
  const diff = Date.now() - new Date(date).getTime()
  const mins = Math.floor(diff / 60_000)
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  if (days < 30) return `${days}d ago`
  return new Date(date).toLocaleDateString()
}

function scoreClass(score: number) {
  if (score >= 75) return 'bg-success-50 text-success-700 ring-success-200 dark:bg-success-950 dark:text-success-400 dark:ring-success-800'
  if (score >= 40) return 'bg-warning-50 text-warning-700 ring-warning-200 dark:bg-warning-950 dark:text-warning-400 dark:ring-warning-800'
  return 'bg-danger-50 text-danger-700 ring-danger-200 dark:bg-danger-950 dark:text-danger-400 dark:ring-danger-800'
}
</script>

<template>
  <div :class="rootClass">
    <!-- Host chrome (e.g. the page's back link) -->
    <slot name="top" />

    <!-- Loading -->
    <div v-if="fetchStatus === 'pending'" class="flex flex-col items-center justify-center gap-3 py-24">
      <div class="size-8 rounded-full border-2 border-brand-200 border-t-brand-600 dark:border-brand-800 dark:border-t-brand-400 animate-spin" />
      <p class="text-sm font-medium text-surface-400">{{ $t('dashboard.applications.detail.loading') }}</p>
    </div>

    <!-- Error / not found -->
    <div
      v-else-if="error"
      class="rounded-lg border border-danger-200 bg-danger-50 p-4 text-sm text-danger-700"
    >
      {{ error.statusCode === 404 ? $t('dashboard.actions.applicationNotFound') : $t('dashboard.actions.applicationLoadFailed') }}
      <NuxtLink :to="$localePath('/dashboard/applications')" class="underline ml-1">{{ $t('dashboard.applications.detail.back') }}</NuxtLink>
    </div>

    <!-- Application detail -->
    <template v-else-if="application">
      <!-- Status-transition bar -->
      <div v-if="allowedTransitions.length > 0" class="mb-4 rounded-xl border border-surface-200/80 bg-white/95 px-4 py-2.5 dark:border-surface-800/60 dark:bg-surface-900/95">
        <div class="flex flex-wrap items-center gap-2">
          <button
            v-for="(nextStatus, idx) in allowedTransitions"
            :key="nextStatus"
            :disabled="isMutating"
            class="rounded-lg px-3 py-1.5 text-xs font-semibold transition-all duration-150 disabled:opacity-50 shadow-sm inline-flex items-center gap-1.5"
            :class="transitionClass(nextStatus)"
            @click="isInterviewStageKey(nextStatus) && !isGrants ? openInterviewSchedulerForStatus() : changeStatus(nextStatus)"
          >
            {{ transitionLabel(nextStatus) }}
            <kbd v-if="idx < 9" class="inline-flex items-center justify-center rounded px-1 py-0.5 text-3xs font-mono leading-none opacity-60 bg-black/10 dark:bg-white/10 min-w-[16px]">{{ idx + 1 }}</kbd>
          </button>
          <div class="ml-auto flex items-center gap-2">
            <button
              v-if="isGrants"
              class="inline-flex items-center gap-1.5 rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-1.5 text-xs font-medium text-surface-700 dark:text-surface-300 hover:border-brand-400 dark:hover:border-brand-600 hover:bg-brand-50 dark:hover:bg-brand-950/30 hover:text-brand-700 dark:hover:text-brand-300 transition-all duration-150 focus:outline-none"
              @click="detailTab = 'interviews'"
            >
              <ClipboardCheck class="size-3.5" />
              {{ $t('dashboard.reviews.tab') }}
            </button>
            <button
              v-else
              class="inline-flex items-center gap-1.5 rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-1.5 text-xs font-medium text-surface-700 dark:text-surface-300 hover:border-brand-400 dark:hover:border-brand-600 hover:bg-brand-50 dark:hover:bg-brand-950/30 hover:text-brand-700 dark:hover:text-brand-300 transition-all duration-150 focus:outline-none"
              @click="openInterviewScheduler"
            >
              <Calendar class="size-3.5" />
              {{ tw('dashboard.applications.detail.scheduleInterview') }}
            </button>
            <button
              class="inline-flex items-center gap-1.5 rounded-lg border border-danger-300 dark:border-danger-700 px-3 py-1.5 text-xs font-medium text-danger-600 dark:text-danger-400 hover:bg-danger-50 dark:hover:bg-danger-950 transition-colors"
              @click="showDeleteConfirm = true"
            >
              <Trash2 class="size-3.5" />
              {{ $t('dashboard.applications.detail.deleteApplication') }}
            </button>
          </div>
        </div>
      </div>

      <!-- Candidate header (high density) -->
      <div class="card mb-4 px-5 py-4">
        <div class="flex items-start gap-4">
          <!-- Initials are the photo here: two letters of a real name are
               enough to guess at origin and gender, which is the whole point of
               screening blind. A masked candidate gets a neutral mark instead. -->
          <div
            v-if="application.anonymized"
            class="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-surface-200 text-surface-500 shadow-sm ring-1 ring-inset ring-surface-300/60 dark:bg-surface-800 dark:text-surface-400 dark:ring-surface-700"
          >
            <EyeOff class="size-6" />
          </div>
          <div v-else class="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-brand-600 text-lg font-bold text-white shadow-sm ring-1 ring-inset ring-brand-700/20 dark:bg-brand-600 dark:ring-brand-500/40">
            {{ getCandidateInitials(application.candidate.firstName, application.candidate.lastName) }}
          </div>
          <div class="min-w-0 flex-1 space-y-2">
            <div class="flex flex-wrap items-center gap-2.5">
              <h1 class="truncate text-xl font-semibold tracking-tight text-surface-900 dark:text-surface-50">
                {{ formatCandidateName(application.candidate) }}
              </h1>
              <AnonymousBadge v-if="application.anonymized" variant="full" />
              <span
                class="inline-flex shrink-0 items-center rounded-lg px-2.5 py-1 text-2xs font-semibold uppercase tracking-wide ring-1 ring-inset"
                :class="statusBadgeClass(application.status)"
              >
                {{ stageLabel(application.status) }}
              </span>
              <span
                v-if="application.withdrawnAt"
                class="inline-flex shrink-0 items-center rounded-lg bg-warning-50 dark:bg-warning-950/50 px-2.5 py-1 text-2xs font-semibold text-warning-700 dark:text-warning-300 ring-1 ring-inset ring-warning-200 dark:ring-warning-800"
                :title="application.withdrawalReason || undefined"
              >
                {{ $t('dashboard.applications.detail.withdrawnByApplicant') }}
              </span>
              <span
                v-if="application.score != null"
                class="inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-2xs font-semibold ring-1 ring-inset"
                :class="scoreClass(application.score)"
              >
                {{ application.score }} pts
              </span>
              <button
                v-if="variant === 'page'"
                class="ml-auto flex shrink-0 items-center justify-center rounded-lg border border-surface-200 p-1.5 text-surface-500 transition-all duration-150 hover:border-surface-300 hover:bg-white hover:text-surface-700 dark:border-surface-700 dark:text-surface-400 dark:hover:border-surface-600 dark:hover:bg-surface-800 dark:hover:text-surface-300"
                :aria-pressed="isWideDetail"
                :title="isWideDetail ? $t('dashboard.applications.detail.useCentered') : $t('dashboard.applications.detail.useFullWidth')"
                @click="isWideDetail = !isWideDetail"
              >
                <FoldHorizontal v-if="isWideDetail" class="size-4" />
                <UnfoldHorizontal v-else class="size-4" />
              </button>
            </div>
            <div class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-surface-500 dark:text-surface-400">
              <!-- No contact details while the first pass is blind: an email
                   address is a name. They come back the moment the application
                   is moved on, which is also when writing to the person is the
                   next thing anyone wants to do. -->
              <span v-if="application.anonymized" class="inline-flex items-center gap-1.5">
                <Mail class="size-3.5" />
                {{ tw('anonymousScreening.contactHidden') }}
              </span>
              <a
                v-else
                :href="`mailto:${application.candidate.email}`"
                target="_blank"
                class="inline-flex items-center gap-1.5 hover:text-brand-600 dark:hover:text-brand-400 hover:underline cursor-pointer transition-colors"
              >
                <Mail class="size-3.5" />
                {{ application.candidate.email }}
              </a>
              <span v-if="!application.anonymized && application.candidate.phone" class="inline-flex items-center gap-1.5">
                <Phone class="size-3.5" />
                {{ application.candidate.phone }}
              </span>
              <span class="inline-flex items-center gap-1.5 text-surface-400 dark:text-surface-500">
                <ArrowRight class="size-3.5" />
                <NuxtLink
                  :to="$localePath(`/dashboard/jobs/${application.job.id}`)"
                  class="hover:text-brand-600 dark:hover:text-brand-400 hover:underline transition-colors"
                >
                  {{ application.job.title }}
                </NuxtLink>
              </span>
            </div>
            <div class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-surface-400 dark:text-surface-500">
              <TimelineDateLink :date="application.createdAt" class="inline-flex items-center gap-1">
                <Clock class="size-3" />
                Applied {{ new Date(application.createdAt).toLocaleDateString() }}
              </TimelineDateLink>
              <span v-if="application.updatedAt !== application.createdAt" class="inline-flex items-center gap-1">
                · <TimelineDateLink :date="application.updatedAt">Updated {{ new Date(application.updatedAt).toLocaleDateString() }}</TimelineDateLink>
              </span>
              <!-- Evidence that this candidate was shown the privacy notice.
                   Absent on applications created before the checkbox existed,
                   and on candidates a recruiter added by hand — in both cases
                   there genuinely is no acceptance to show. -->
              <span
                v-if="application.privacyNotice"
                class="inline-flex items-center gap-1"
                :title="$t('dashboard.applications.detail.noticeVersion', { version: application.privacyNotice.noticeVersion })
            + (application.privacyNotice.aiScreeningDisclosed ? ` · ${$t('dashboard.applications.detail.automatedDisclosed')}` : '')"
              >
                <ShieldCheck class="size-3" />
                Privacy notice accepted {{ new Date(application.privacyNotice.acceptedAt).toLocaleDateString() }}
              </span>
            </div>
          </div>
        </div>
      </div>

      <!-- Tabs -->
      <div class="mb-5 border-b border-surface-200/80 dark:border-surface-800/60">
        <div class="flex items-center gap-0.5">
          <button
            v-for="tab in detailTabDefs"
            :key="tab.key"
            class="shrink-0 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors duration-150 flex items-center gap-1.5"
            :class="detailTab === tab.key
              ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300'
              : 'text-surface-500 hover:text-surface-700 hover:bg-surface-100 dark:text-surface-400 dark:hover:text-surface-300 dark:hover:bg-surface-800/60'"
            @click="detailTab = tab.key"
          >
            <component :is="tab.icon" v-if="tab.icon" class="size-3.5" />
            {{ tab.label }}
            <span v-if="tab.count" class="text-xs tabular-nums" :class="detailTab === tab.key ? 'text-brand-500/70 dark:text-brand-400/70' : 'text-surface-400'">
              ({{ tab.count }})
            </span>
          </button>
        </div>
      </div>

      <!-- Detail content -->
      <div
        :class="detailTab === 'inbox' ? 'flex min-h-[60vh] flex-1 flex-col overflow-hidden' : 'space-y-6'"
      >
        <!-- CANDIDATE INBOX -->
        <div v-if="detailTab === 'inbox'" class="h-full min-h-0 min-w-0 w-full">
          <CandidateMessagingPanel
            :key="application.id"
            :application-id="application.id"
            :candidate-name="formatCandidateName(application.candidate)"
            :candidate-email="application.candidate.email"
            :job-title="application.job.title"
          />
        </div>

        <!-- AWARD (agreement, payments, reports, closeout) -->
        <EeComponent v-if="detailTab === 'award'" :key="`award-${application.id}`" name="AwardPanel" :application-id="application.id" />

        <!-- CANDIDATE CHANGES (living application) -->
        <ApplicationRevisions
          v-if="isOverview && application?.candidateRevisions?.length"
          :revisions="application.candidateRevisions"
          :masked="!!application.anonymized"
        />

        <!-- COVER LETTER SECTION -->
        <div v-if="showSection('coverLetter') && hasCoverLetter">
          <ApplicationDetailSectionHeader
            :icon="FileText"
            :title="$t('dashboard.applications.detail.coverLetter')"
            :collapsible="isOverview"
            :collapsed="isCollapsed('coverLetter')"
            @toggle="toggleSection('coverLetter')"
          />
          <div v-if="!isCollapsed('coverLetter')" class="rounded-xl border border-surface-200/80 bg-white p-4 shadow-sm shadow-surface-900/[0.03] dark:border-surface-800/60 dark:bg-surface-900 dark:shadow-none">
            <p class="text-sm leading-relaxed text-surface-600 dark:text-surface-300 whitespace-pre-wrap">
              {{ application.coverLetterText }}
            </p>
          </div>
        </div>

        <!-- AI SCORE BREAKDOWN -->
        <!-- ScoreBreakdown carries its own collapsible header, so no section header here. -->
        <div v-if="showSection('aiAnalysis')">
          <ScoreBreakdown :application-id="application.id" @scored="refresh()" />
        </div>

        <!-- GRANT REVIEW (grants workspaces: in place of interviews and scorecards) -->
        <div v-if="isGrants && detailTab === 'interviews'">
          <ApplicationReviewPanel :application-id="applicationId" :job-id="application.jobId" @changed="refresh()" />
        </div>

        <!-- INTERVIEWS SECTION -->
        <div v-if="showSection('interviews') && !isGrants">
          <ApplicationDetailSectionHeader
            :icon="Calendar"
            :title="tw('dashboard.applications.detail.tabInterviews')"
            :count="currentApplicationInterviews.length"
            :collapsible="isOverview"
            :collapsed="isCollapsed('interviews')"
            @toggle="toggleSection('interviews')"
          >
            <button
              class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 dark:border-surface-700/80 px-2.5 py-1.5 text-xs font-medium text-surface-600 dark:text-surface-300 hover:bg-white hover:border-surface-300 dark:hover:bg-surface-800 dark:hover:border-surface-600 transition-all duration-150"
              @click="openInterviewScheduler"
            >
              <Plus class="size-3.5" />
              {{ tw('dashboard.applications.detail.scheduleInterview') }}
            </button>
          </ApplicationDetailSectionHeader>
          <div v-if="!isCollapsed('interviews')" class="space-y-3">
          <div v-if="visibleBookingRequests.length > 0" class="space-y-2">
            <BookingRequestCard
              v-for="request in visibleBookingRequests"
              :key="request.id"
              :request="request"
              @changed="refreshApplicationBookingRequests"
            />
          </div>

          <div v-if="currentApplicationInterviews.length > 0" class="space-y-3">
            <div
              v-for="iv in currentApplicationInterviews"
              :key="iv.id"
              class="rounded-xl border bg-white shadow-sm shadow-surface-900/[0.03] dark:bg-surface-900 dark:shadow-none transition-all duration-200"
              :class="expandedInterviewId === iv.id
                ? 'border-brand-300 dark:border-brand-700 shadow-md'
                : 'border-surface-200/80 dark:border-surface-800/60 hover:border-surface-300 dark:hover:border-surface-700'"
            >
              <!-- Interview card header -->
              <button
                class="flex w-full items-center justify-between gap-4 px-4 py-3 text-left"
                @click="toggleInterviewExpand(iv.id)"
              >
                <div class="flex items-center gap-3 min-w-0">
                  <div class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 dark:bg-brand-950/40">
                    <component :is="interviewTypeIcons[iv.type] ?? Calendar" class="size-4 text-brand-600 dark:text-brand-400" />
                  </div>
                  <div class="min-w-0">
                    <p class="text-sm font-medium text-surface-800 dark:text-surface-100 truncate">
                      {{ iv.title }}
                    </p>
                    <p class="text-xs text-surface-500 dark:text-surface-400 mt-0.5">
                      <TimelineDateLink :date="iv.scheduledAt">{{ formatInterviewDateTime(iv.scheduledAt) }}</TimelineDateLink> · {{ iv.duration }} min · {{ interviewTypeLabels[iv.type] ?? iv.type }}
                    </p>
                    <div v-if="iv.googleCalendarEventId" class="mt-1">
                      <a
                        v-if="iv.googleCalendarEventLink"
                        :href="iv.googleCalendarEventLink"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/30 px-2 py-0.5 text-3xs font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-950/50 transition-colors"
                        @click.stop
                      >
                        <Calendar class="size-2.5" />
                        {{ calendarProviderName(iv.calendarProvider) }}
                        <ExternalLink class="size-2" />
                      </a>
                      <span v-else class="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/30 px-2 py-0.5 text-3xs font-medium text-emerald-700 dark:text-emerald-400">
                        <Calendar class="size-2.5" />
                        {{ calendarProviderName(iv.calendarProvider) }}
                      </span>
                    </div>
                  </div>
                </div>
                <div class="flex items-center gap-2.5 shrink-0">
                  <span
                    class="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-3xs font-semibold uppercase tracking-wide ring-1 ring-inset"
                    :class="interviewStatusClasses[iv.status] ?? 'bg-surface-100 text-surface-500 ring-surface-200'"
                  >
                    <component :is="interviewStatusIcons[iv.status] ?? Calendar" class="size-3" />
                    {{ iv.status === 'no_show' ? $t('dashboard.applications.detail.noShow') : iv.status }}
                  </span>
                  <ChevronDown class="size-4 text-surface-400 transition-transform duration-200" :class="{ 'rotate-180': expandedInterviewId === iv.id }" />
                </div>
              </button>

              <!-- Expanded interview detail -->
              <div v-if="expandedInterviewId === iv.id" class="border-t border-surface-200/80 dark:border-surface-800/60">
                <div class="px-5 py-4">
                  <dl class="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
                    <div>
                      <dt class="text-2xs font-medium text-surface-400 dark:text-surface-500 mb-0.5">{{ $t('dashboard.applications.detail.dateTime') }}</dt>
                      <dd class="text-surface-800 dark:text-surface-200 font-medium text-[13px]">
                        <TimelineDateLink :date="iv.scheduledAt">{{ formatInterviewDateTimeFull(iv.scheduledAt) }}</TimelineDateLink>
                      </dd>
                    </div>
                    <div>
                      <dt class="text-2xs font-medium text-surface-400 dark:text-surface-500 mb-0.5">{{ $t('dashboard.applications.detail.duration') }}</dt>
                      <dd class="text-surface-800 dark:text-surface-200 font-medium text-[13px] flex items-center gap-1.5">
                        <Clock class="size-3.5 text-surface-400" />
                        {{ iv.duration }} minutes
                      </dd>
                    </div>
                    <div>
                      <dt class="text-2xs font-medium text-surface-400 dark:text-surface-500 mb-0.5">{{ $t('dashboard.applications.detail.type') }}</dt>
                      <dd class="text-surface-800 dark:text-surface-200 font-medium text-[13px] flex items-center gap-1.5">
                        <component :is="interviewTypeIcons[iv.type] ?? Calendar" class="size-3.5 text-surface-400" />
                        {{ interviewTypeLabels[iv.type] ?? iv.type }}
                      </dd>
                    </div>
                    <div v-if="iv.location">
                      <dt class="text-2xs font-medium text-surface-400 dark:text-surface-500 mb-0.5">{{ $t('dashboard.applications.detail.location') }}</dt>
                      <dd class="text-surface-800 dark:text-surface-200 font-medium text-[13px] flex items-center gap-1.5">
                        <MapPin class="size-3.5 text-surface-400" />
                        {{ iv.location }}
                      </dd>
                    </div>
                    <div v-if="iv.interviewers?.length" class="col-span-2">
                      <dt class="text-2xs font-medium text-surface-400 dark:text-surface-500 mb-0.5">{{ tw('dashboard.applications.detail.interviewers') }}</dt>
                      <dd class="text-surface-800 dark:text-surface-200 font-medium text-[13px] flex items-center gap-1.5">
                        <Users class="size-3.5 text-surface-400" />
                        {{ iv.interviewers.join(', ') }}
                      </dd>
                    </div>
                    <div v-if="iv.notes" class="col-span-2">
                      <dt class="text-2xs font-medium text-surface-400 dark:text-surface-500 mb-0.5">{{ $t('dashboard.applications.detail.tabNotes') }}</dt>
                      <dd class="text-surface-700 dark:text-surface-300 text-[13px] leading-relaxed whitespace-pre-wrap">
                        {{ iv.notes }}
                      </dd>
                    </div>
                  </dl>
                  <div class="flex items-center gap-3 mt-4 pt-3 border-t border-surface-100 dark:border-surface-800/60">
                    <button
                      v-if="iv.status === 'scheduled'"
                      type="button"
                      class="inline-flex items-center gap-1.5 text-xs font-medium text-brand-600 hover:text-brand-700 dark:text-brand-400 dark:hover:text-brand-300 transition-colors"
                      @click.stop="openReschedule(iv)"
                    >
                      <Calendar class="size-3" />
                      {{ $t('dashboard.applications.detail.reschedule') }}
                    </button>
                    <NuxtLink
                      :to="$localePath(`/dashboard/interviews/${iv.id}`)"
                      class="inline-flex items-center gap-1.5 text-xs font-medium text-surface-500 hover:text-surface-700 dark:text-surface-400 dark:hover:text-surface-300 transition-colors"
                      @click.stop
                    >
                      <ExternalLink class="size-3" />
                      {{ $t('dashboard.applications.detail.fullPage') }}
                    </NuxtLink>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Empty state -->
          <div v-else class="rounded-xl border border-surface-200/80 bg-white px-6 py-9 text-center shadow-sm shadow-surface-900/[0.03] dark:border-surface-800/60 dark:bg-surface-900 dark:shadow-none">
            <div class="flex size-11 items-center justify-center rounded-xl bg-surface-100 dark:bg-surface-800/60 mx-auto mb-3">
              <Calendar class="size-5 text-surface-400 dark:text-surface-500" />
            </div>
            <p class="text-sm font-medium text-surface-600 dark:text-surface-300">{{ tw('dashboard.applications.detail.noInterviews') }}</p>
            <p class="mt-1 text-xs text-surface-400 dark:text-surface-500">{{ tw('dashboard.applications.detail.noInterviewsBody') }}</p>
          </div>
          </div>
        </div>

        <!-- SCORECARDS SECTION -->
        <div v-if="showSection('scorecards') && !isGrants" class="space-y-4">
          <div>
            <h2 class="mb-1 flex items-center gap-2 text-sm font-semibold text-surface-800 dark:text-surface-200">
              <ClipboardCheck class="size-4 text-surface-400 dark:text-surface-500" />
              {{ tw('dashboard.scorecards.title') }}
            </h2>
            <p class="text-xs leading-relaxed text-surface-500 dark:text-surface-400">
              {{ tw('dashboard.scorecards.applicationSubtitle') }}
            </p>
          </div>

          <div
            v-if="scorecardsPendingForMe > 0"
            class="flex items-start gap-2.5 rounded-lg border border-brand-200 bg-brand-50/60 px-4 py-3 text-sm text-surface-700 dark:border-brand-900 dark:bg-brand-950/20 dark:text-surface-200"
          >
            <EyeOff class="mt-0.5 size-4 shrink-0 text-brand-600 dark:text-brand-400" />
            <span>{{ tw('dashboard.scorecards.youOwe', scorecardsPendingForMe) }}</span>
          </div>

          <!-- Across every round, where the rounds share a scale -->
          <div v-if="scorecardOverall && scorecardRounds.length > 1">
            <p class="mb-2 text-2xs font-medium uppercase tracking-wide text-surface-400 dark:text-surface-500">
              {{ $t('dashboard.scorecards.acrossRounds') }}
            </p>
            <ScorecardComparison
              :comparison="scorecardOverall"
              :scale-max="scorecardRounds[0]!.scaleMax"
              :scale-labels="scorecardRounds[0]!.scaleLabels"
              :scorecards="scorecardRounds.flatMap(r => (r.own ? [r.own, ...r.others] : r.others))"
              compact
            />
          </div>

          <div v-for="round in scorecardRounds" :key="round.interviewId" class="space-y-3">
            <div class="flex flex-wrap items-baseline justify-between gap-2 border-t border-surface-100 pt-4 dark:border-surface-800/60">
              <h3 class="text-sm font-medium text-surface-800 dark:text-surface-100">{{ round.interview.title }}</h3>
              <NuxtLink
                :to="$localePath(`/dashboard/interviews/${round.interviewId}`)"
                class="inline-flex items-center gap-1.5 text-xs font-medium text-surface-500 transition-colors hover:text-surface-700 dark:text-surface-400 dark:hover:text-surface-200"
              >
                <ExternalLink class="size-3" />
                {{ $t('dashboard.applications.detail.fullPage') }}
              </NuxtLink>
            </div>
            <InterviewScorecard
              :interview-id="round.interviewId"
              :job-id="jobIdForRound(round.interviewId)"
              @changed="refreshApplicationScorecards()"
            />
          </div>

          <div
            v-if="!scorecardRounds.length"
            class="rounded-xl border border-surface-200/80 bg-white px-6 py-9 text-center shadow-sm shadow-surface-900/[0.03] dark:border-surface-800/60 dark:bg-surface-900 dark:shadow-none"
          >
            <div class="mx-auto mb-3 flex size-11 items-center justify-center rounded-xl bg-surface-100 dark:bg-surface-800/60">
              <ClipboardCheck class="size-5 text-surface-400 dark:text-surface-500" />
            </div>
            <p class="text-sm font-medium text-surface-600 dark:text-surface-300">{{ tw('dashboard.scorecards.noRounds') }}</p>
            <p class="mx-auto mt-1 max-w-md text-xs leading-relaxed text-surface-400 dark:text-surface-500">
              {{ currentApplicationInterviews.length
                ? tw('dashboard.scorecards.noRoundsWithInterviews')
                : tw('dashboard.scorecards.noRoundsNoInterviews') }}
            </p>
          </div>
        </div>

        <!-- DOCUMENTS SECTION -->
        <div v-if="showSection('documents')">
          <ApplicationDetailSectionHeader
            :icon="FileText"
            :title="$t('dashboard.applications.detail.tabDocuments')"
            :count="documentCount"
            :collapsible="isOverview"
            :collapsed="isCollapsed('documents')"
            @toggle="toggleSection('documents')"
          />
          <template v-if="!isCollapsed('documents')">
          <div v-if="application.candidate.documents?.length" class="space-y-3">
            <div
              v-for="doc in application.candidate.documents"
              :key="doc.id"
              class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-surface-200/80 bg-white px-4 py-3 shadow-sm shadow-surface-900/[0.03] dark:border-surface-800/60 dark:bg-surface-900 dark:shadow-none transition-colors hover:border-surface-300 dark:hover:border-surface-700"
            >
              <div class="flex items-center gap-3 min-w-0">
                <div class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-100 dark:bg-surface-800/60">
                  <FileText class="size-4 text-surface-500 dark:text-surface-400" />
                </div>
                <div class="min-w-0">
                  <p class="text-sm font-medium text-surface-800 dark:text-surface-100 truncate">
                    {{ doc.originalFilename }}
                  </p>
                  <p class="text-xs text-surface-500 dark:text-surface-400 mt-0.5">
                    {{ formatDocumentType(doc.type) }} · <TimelineDateLink :date="doc.createdAt">{{ new Date(doc.createdAt).toLocaleDateString() }}</TimelineDateLink>
                  </p>
                </div>
              </div>
              <div class="flex items-center gap-2">
                <button
                  class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 px-3 py-1.5 text-xs font-medium text-surface-600 hover:bg-surface-50 hover:border-surface-300 dark:border-surface-700 dark:text-surface-300 dark:hover:bg-surface-800 dark:hover:border-surface-600 transition-all duration-150"
                  @click="handleDocPreview(doc)"
                >
                  <Eye class="size-3.5" />
                  {{ $t('dashboard.applications.detail.preview') }}
                </button>
                <a
                  :href="`/api/documents/${doc.id}/download`"
                  class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 px-3 py-1.5 text-xs font-medium text-surface-600 hover:bg-surface-50 hover:border-surface-300 dark:border-surface-700 dark:text-surface-300 dark:hover:bg-surface-800 dark:hover:border-surface-600 transition-all duration-150"
                >
                  <Download class="size-3.5" />
                  {{ $t('dashboard.applications.detail.download') }}
                </a>
              </div>
            </div>
          </div>
          <div v-else-if="isOverview" class="flex items-center gap-2.5 rounded-lg border border-dashed border-surface-200 px-3.5 py-2.5 dark:border-surface-800/70">
            <FileText class="size-4 shrink-0 text-surface-300 dark:text-surface-600" />
            <p class="text-xs text-surface-400 dark:text-surface-500">{{ $t('dashboard.applications.detail.noDocumentsShort') }}</p>
          </div>
          <div v-else class="rounded-xl border border-surface-200/80 bg-white px-6 py-9 text-center shadow-sm shadow-surface-900/[0.03] dark:border-surface-800/60 dark:bg-surface-900 dark:shadow-none">
            <div class="flex size-11 items-center justify-center rounded-xl bg-surface-100 dark:bg-surface-800/60 mx-auto mb-3">
              <FileText class="size-5 text-surface-400 dark:text-surface-500" />
            </div>
            <p class="text-sm font-medium text-surface-600 dark:text-surface-300">{{ $t('dashboard.applications.detail.noDocuments') }}</p>
            <p class="mt-1 text-xs text-surface-400 dark:text-surface-500">{{ $t('dashboard.applications.detail.noDocumentsBody') }}</p>
          </div>
          </template>
        </div>

        <!-- RESPONSES SECTION -->
        <div v-if="showSection('responses')">
          <ApplicationDetailSectionHeader
            :icon="MessageSquare"
            :title="$t('dashboard.applications.detail.tabResponses')"
            :count="responseCount"
            :collapsible="isOverview"
            :collapsed="isCollapsed('responses')"
            @toggle="toggleSection('responses')"
          />
          <template v-if="isCollapsed('responses')" />
          <template v-else-if="application.responses?.length">
            <div class="divide-y divide-surface-100 rounded-xl border border-surface-200/80 bg-white shadow-sm shadow-surface-900/[0.03] dark:divide-surface-800/60 dark:border-surface-800/60 dark:bg-surface-900 dark:shadow-none">
              <div
                v-for="response in application.responses"
                :key="response.id"
                class="px-4 py-3"
              >
                <p class="text-2xs font-semibold text-surface-400 dark:text-surface-500 uppercase tracking-wider mb-1">
                  {{ response.question?.label ?? $t('dashboard.actions.unknownQuestion') }}
                </p>
                <RankingAnswer
                  v-if="response.question?.type === 'ranking' && Array.isArray(response.value)"
                  :items="response.value as string[]"
                  class="text-sm text-surface-700 dark:text-surface-200 leading-relaxed"
                />
                <p v-else class="text-sm text-surface-700 dark:text-surface-200 leading-relaxed">
                  {{ formatResponseFor(response) }}
                </p>
              </div>
            </div>
          </template>
          <div v-else-if="isOverview" class="flex items-center gap-2.5 rounded-lg border border-dashed border-surface-200 px-3.5 py-2.5 dark:border-surface-800/70">
            <MessageSquare class="size-4 shrink-0 text-surface-300 dark:text-surface-600" />
            <p class="text-xs text-surface-400 dark:text-surface-500">{{ $t('dashboard.applications.detail.noResponsesShort') }}</p>
          </div>
          <div v-else class="rounded-xl border border-surface-200/80 bg-white px-6 py-9 text-center shadow-sm shadow-surface-900/[0.03] dark:border-surface-800/60 dark:bg-surface-900 dark:shadow-none">
            <div class="flex size-11 items-center justify-center rounded-xl bg-surface-100 dark:bg-surface-800/60 mx-auto mb-3">
              <MessageSquare class="size-5 text-surface-400 dark:text-surface-500" />
            </div>
            <p class="text-sm font-medium text-surface-600 dark:text-surface-300">{{ $t('dashboard.applications.detail.noResponses') }}</p>
            <p class="mt-1 text-xs text-surface-400 dark:text-surface-500">{{ $t('dashboard.applications.detail.noResponsesBody') }}</p>
          </div>
        </div>

        <!-- PROPERTIES SECTION -->
        <div v-if="showSection('properties')">
          <ApplicationDetailSectionHeader
            :icon="SlidersHorizontal"
            :title="$t('dashboard.applications.detail.tabProperties')"
            :collapsible="isOverview"
            :collapsed="isCollapsed('properties')"
            @toggle="toggleSection('properties')"
          />
          <div v-if="!isCollapsed('properties')" class="rounded-xl border border-surface-200/80 bg-white p-4 shadow-sm shadow-surface-900/[0.03] dark:border-surface-800/60 dark:bg-surface-900 dark:shadow-none">
            <PropertyBlock
              entity-type="application"
              :entity-id="application.id"
              :job-id="application.job.id"
              :entries="(application.properties ?? []) as import('~~/shared/properties').PropertyEntry[]"
              @refresh="refresh()"
            />
          </div>
        </div>

        <!-- PRIVACY SECTION -->
        <div v-if="showSection('privacy')">
          <ApplicationDetailSectionHeader
            :icon="ShieldCheck"
            :title="$t('dashboard.applications.detail.privacyTitle')"
            :collapsible="isOverview"
            :collapsed="isCollapsed('privacy')"
            @toggle="toggleSection('privacy')"
          />
          <ApplicationPrivacyPanel v-if="!isCollapsed('privacy')" :notice="application.privacyNotice" />
        </div>

        <!-- NOTES SECTION -->
        <div v-if="showSection('notes')">
          <ApplicationDetailSectionHeader
            :icon="StickyNote"
            :title="$t('dashboard.applications.detail.tabNotes')"
            :count="notes.length"
            :collapsible="isOverview"
            :collapsed="isCollapsed('notes')"
            @toggle="toggleSection('notes')"
          />
          <div v-if="!isCollapsed('notes')" class="space-y-3">
          <!-- Composer -->
          <NoteEditor
            v-if="canCreateNote"
            v-model="noteDraft"
            v-model:private="noteDraftPrivate"
            :saving="isSavingNote"
            :maxlength="NOTE_MAX_LENGTH"
            :placeholder="noteDraftPrivate ? $t('dashboard.notes.privatePlaceholder') : tw('dashboard.applications.detail.phAddNote')"
            @submit="addNote"
          />

          <!-- Loading -->
          <div v-if="notesLoading" class="text-center py-12 text-surface-400">
            <div class="size-6 rounded-full border-2 border-brand-200 border-t-brand-600 dark:border-brand-800 dark:border-t-brand-400 animate-spin mx-auto mb-3" />
            <p class="text-sm">{{ $t('dashboard.applications.detail.loadingNotes') }}</p>
          </div>

          <!-- Error -->
          <div v-else-if="notesError" class="rounded-xl border border-danger-200 bg-danger-50/60 p-6 text-center dark:border-danger-900/60 dark:bg-danger-950/30">
            <AlertTriangle class="size-6 text-danger-400 mx-auto mb-2" />
            <p class="text-sm text-danger-700 dark:text-danger-400">{{ notesError }}</p>
            <button type="button" class="mt-3 rounded-lg border border-danger-200 px-3 py-1.5 text-xs font-medium text-danger-700 transition-colors hover:bg-danger-100 dark:border-danger-800 dark:text-danger-400 dark:hover:bg-danger-950/60" @click="loadNotes()">
              {{ $t('dashboard.applications.detail.tryAgain') }}
            </button>
          </div>

          <!-- Empty -->
          <div v-else-if="notes.length === 0 && isOverview" class="flex items-center gap-2.5 rounded-lg border border-dashed border-surface-200 px-3.5 py-2.5 dark:border-surface-800/70">
            <StickyNote class="size-4 shrink-0 text-surface-300 dark:text-surface-600" />
            <p class="text-xs text-surface-400 dark:text-surface-500">{{ $t('dashboard.applications.detail.noNotesShort') }}</p>
          </div>
          <div v-else-if="notes.length === 0" class="rounded-xl border border-surface-200/80 bg-white px-6 py-9 text-center shadow-sm shadow-surface-900/[0.03] dark:border-surface-800/60 dark:bg-surface-900 dark:shadow-none">
            <div class="flex size-11 items-center justify-center rounded-xl bg-surface-100 dark:bg-surface-800/60 mx-auto mb-3">
              <StickyNote class="size-5 text-surface-400 dark:text-surface-500" />
            </div>
            <p class="text-sm font-medium text-surface-600 dark:text-surface-300">{{ $t('dashboard.applications.detail.noNotes') }}</p>
            <p class="mt-1 text-xs text-surface-400 dark:text-surface-500">{{ tw('dashboard.applications.detail.noNotesBody') }}</p>
          </div>

          <!-- Notes list -->
          <div v-else class="space-y-3">
            <div
              v-for="note in notes"
              :key="note.id"
              class="rounded-xl border p-4 shadow-sm"
              :class="noteSurfaceClass(note.isPrivate)"
            >
              <div class="flex items-start justify-between gap-3">
                <NoteAuthor
                  :name="noteAuthorLabel(note)"
                  :image="note.authorImage"
                  :is-private="note.isPrivate"
                  :is-own="note.authorId === currentUserId"
                >
                  <TimelineDateLink :date="note.createdAt">{{ timeAgo(note.createdAt) }}</TimelineDateLink>
                  <span v-if="note.updatedAt !== note.createdAt"> {{ $t('dashboard.applications.detail.edited') }}</span>
                </NoteAuthor>
                <div v-if="editingNoteId !== note.id" class="flex shrink-0 items-center gap-1">
                  <button
                    v-if="canEditNote(note) && note.isPrivate"
                    type="button"
                    class="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-warning-800 transition-colors hover:bg-warning-100 disabled:opacity-50 dark:text-warning-300 dark:hover:bg-warning-950/60"
                    :disabled="togglingPrivacyNoteId === note.id"
                    :title="$t('dashboard.notes.shareNoteHint')"
                    @click="toggleNotePrivacy(note)"
                  >
                    <Users class="size-3.5" />
                    {{ $t('dashboard.notes.shareNote') }}
                  </button>
                  <button
                    v-else-if="canEditNote(note)"
                    type="button"
                    class="rounded-lg p-1.5 text-surface-400 transition-colors hover:bg-warning-50 hover:text-warning-700 disabled:opacity-50 dark:hover:bg-warning-950/40 dark:hover:text-warning-400"
                    :disabled="togglingPrivacyNoteId === note.id"
                    :title="$t('dashboard.notes.makeNotePrivate')"
                    @click="toggleNotePrivacy(note)"
                  >
                    <Lock class="size-3.5" />
                  </button>
                  <button v-if="canEditNote(note)" type="button" class="rounded-lg p-1.5 text-surface-400 transition-colors hover:bg-surface-100 hover:text-surface-600 dark:hover:bg-surface-800 dark:hover:text-surface-300" :title="$t('dashboard.applications.detail.editNote')" @click="startEditNote(note)">
                    <Pencil class="size-3.5" />
                  </button>
                  <button v-if="canRemoveNote(note)" type="button" class="rounded-lg p-1.5 text-surface-400 transition-colors hover:bg-danger-50 hover:text-danger-600 disabled:opacity-50 dark:hover:bg-danger-950/40 dark:hover:text-danger-400" :disabled="deletingNoteId === note.id" :title="$t('dashboard.applications.detail.deleteNote')" @click="deleteNote(note)">
                    <Trash2 class="size-3.5" />
                  </button>
                </div>
              </div>

              <NoteEditor
                v-if="editingNoteId === note.id"
                v-model="editingNoteBody"
                mode="edit"
                class="mt-3"
                autofocus
                :saving="isUpdatingNote"
                :maxlength="NOTE_MAX_LENGTH"
                @submit="saveNote"
                @cancel="cancelEditNote"
              />
              <p v-else class="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-surface-700 dark:text-surface-300">
                {{ note.body }}
              </p>
            </div>
          </div>
          </div>
        </div>

        <!-- TIMELINE SECTION -->
        <div v-if="showSection('timeline')" class="space-y-3">
          <ApplicationDetailSectionHeader :icon="History" :title="$t('dashboard.applications.detail.timeline')" />

          <!-- Loading -->
          <div v-if="timelineLoading" class="text-center py-12 text-surface-400">
            <div class="size-6 rounded-full border-2 border-brand-200 border-t-brand-600 dark:border-brand-800 dark:border-t-brand-400 animate-spin mx-auto mb-3" />
            {{ $t('dashboard.applications.detail.loadingTimeline') }}
          </div>

          <!-- Error -->
          <div v-else-if="timelineError" class="rounded-xl border border-danger-200/80 dark:border-danger-800/60 bg-danger-50 dark:bg-danger-950/40 p-5 text-center">
            <AlertTriangle class="size-6 text-danger-400 mx-auto mb-2" />
            <p class="text-sm text-danger-700 dark:text-danger-400">{{ timelineError }}</p>
            <button class="mt-3 text-sm text-brand-600 hover:text-brand-700 dark:text-brand-400 font-medium" @click="loadTimeline">
              {{ $t('dashboard.applications.detail.retry') }}
            </button>
          </div>

          <!-- Empty -->
          <div v-else-if="timelineItems.length === 0" class="rounded-xl border border-surface-200/80 bg-white px-6 py-9 text-center shadow-sm shadow-surface-900/[0.03] dark:border-surface-800/60 dark:bg-surface-900 dark:shadow-none">
            <div class="flex size-11 items-center justify-center rounded-xl bg-surface-100 dark:bg-surface-800/60 mx-auto mb-3">
              <History class="size-5 text-surface-400 dark:text-surface-500" />
            </div>
            <p class="text-sm font-medium text-surface-600 dark:text-surface-300">{{ $t('dashboard.applications.detail.noActivity') }}</p>
            <p class="mt-1 text-xs text-surface-400 dark:text-surface-500">{{ tw('dashboard.applications.detail.noActivityBody') }}</p>
          </div>

          <!-- Timeline list -->
          <div v-else>
            <div
              v-for="(item, index) in timelineItems"
              :key="item.id"
              class="group flex items-start gap-3 py-1.5 px-1 transition-colors duration-150 hover:bg-surface-50 dark:hover:bg-surface-800/40 rounded-lg"
            >
              <div class="flex flex-col items-center shrink-0">
                <div class="flex items-center justify-center size-6 rounded shrink-0" :class="getTimelineActionStyle(item.action).bg">
                  <component :is="getTimelineActionStyle(item.action).icon" class="size-3" :class="getTimelineActionStyle(item.action).color" />
                </div>
                <div v-if="index < timelineItems.length - 1" class="w-px flex-1 min-h-[10px] bg-surface-200 dark:bg-surface-800 mt-0.5" />
              </div>

              <div class="min-w-0 flex-1">
                <p v-if="activity.enabled.value" class="text-[13px] text-surface-900 dark:text-surface-100">{{ activity.sentence({ ...item, candidateName: application.candidate ? formatCandidateName(application.candidate) : null }) }}</p>
                <div v-else class="flex items-center gap-1.5 flex-wrap">
                  <span class="text-[13px] font-medium text-surface-900 dark:text-surface-100 shrink-0">{{ timelineActionLabels[item.action] ?? item.action }}</span>
                  <!-- The privacy label already names what happened; appending
                       the resource would read "Privacy notice accepted application". -->
                  <span v-if="item.action !== 'privacy_notice_accepted'" class="text-[13px] text-surface-500 dark:text-surface-400">{{ item.resourceType }}</span>
                  <template v-if="item.action === 'status_changed' && item.metadata">
                    <span v-if="timelineStage(item.metadata, 'from')" class="inline-flex items-center rounded px-1.5 py-0.5 text-3xs font-medium leading-none" :class="getTimelineStatusBadge(timelineStage(item.metadata, 'from')!.key)">{{ timelineStage(item.metadata, 'from')!.name }}</span>
                    <ArrowRight class="size-2.5 text-surface-400 dark:text-surface-500 shrink-0" />
                    <span v-if="timelineStage(item.metadata, 'to')" class="inline-flex items-center rounded px-1.5 py-0.5 text-3xs font-medium leading-none" :class="getTimelineStatusBadge(timelineStage(item.metadata, 'to')!.key)">{{ timelineStage(item.metadata, 'to')!.name }}</span>
                  </template>
                  <template v-else-if="item.action === 'scored' && item.metadata?.score">
                    <span class="inline-flex items-center rounded px-1.5 py-0.5 text-3xs font-medium leading-none bg-accent-100 text-accent-700 dark:bg-accent-900/60 dark:text-accent-300">{{ item.metadata.score }} pts</span>
                  </template>
                  <template v-else-if="item.action === 'privacy_notice_accepted' && item.metadata">
                    <span class="inline-flex items-center rounded px-1.5 py-0.5 text-3xs font-medium leading-none font-mono bg-surface-100 text-surface-600 dark:bg-surface-800 dark:text-surface-300">{{ item.metadata.noticeVersion }}</span>
                    <span v-if="item.metadata.aiScreeningDisclosed" class="inline-flex items-center rounded px-1.5 py-0.5 text-3xs font-medium leading-none bg-accent-100 text-accent-700 dark:bg-accent-900/60 dark:text-accent-300">{{ $t('dashboard.applications.detail.automatedDisclosed') }}</span>
                  </template>
                </div>
                <div class="flex items-center gap-2 mt-0.5">
                  <span v-if="!activity.enabled.value" class="text-2xs text-surface-400 dark:text-surface-500">{{ timelineActor(item) }}</span>
                  <span class="text-2xs text-surface-400 dark:text-surface-500 tabular-nums">{{ formatTimelineDate(item.createdAt) }}</span>
                  <span v-if="item.jobTitle" class="text-3xs text-surface-400 dark:text-surface-500 bg-surface-100 dark:bg-surface-800 rounded px-1.5 py-0.5 truncate max-w-[140px]">
                    {{ item.jobTitle }}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>

    <!-- Delete confirmation dialog -->
    <Teleport to="body">
      <div v-if="showDeleteConfirm && application" class="fixed inset-0 z-[70] flex items-center justify-center">
        <div class="absolute inset-0 bg-black/50" @click="showDeleteConfirm = false" />
        <div class="relative w-full max-w-sm rounded-lg bg-white p-6 shadow-xl dark:bg-surface-900 mx-4" role="dialog" aria-modal="true" aria-labelledby="delete-application-title">
          <h2 id="delete-application-title" class="mb-2 text-lg font-semibold text-surface-900 dark:text-surface-50">{{ $t('dashboard.applications.detail.deleteTitle') }}</h2>
          <p class="mb-4 text-sm text-surface-600 dark:text-surface-400">
            <i18n-t keypath="dashboard.applications.detail.deleteConfirm" tag="span" scope="global">
              <template #name>{{ formatCandidateName(application.candidate) }}</template>
              <template #job><strong>{{ application.job.title }}</strong></template>
            </i18n-t>
          </p>
          <div class="flex justify-end gap-2">
            <button
              :disabled="isDeleting"
              class="rounded-lg border border-surface-300 px-3 py-1.5 text-sm font-medium text-surface-700 hover:bg-surface-50 disabled:opacity-50 dark:border-surface-600 dark:text-surface-300 dark:hover:bg-surface-800"
              @click="showDeleteConfirm = false"
            >
              {{ $t('dashboard.applications.detail.cancel') }}
            </button>
            <button
              :disabled="isDeleting"
              class="rounded-lg bg-danger-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-danger-700 disabled:opacity-50"
              @click="handleDelete"
            >
              {{ isDeleting ? $t('dashboard.actions.deleting') : $t('dashboard.applications.detail.deleteApplication') }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- Interview Schedule Sidebar -->
    <InterviewScheduleSidebar
      v-if="showInterviewSidebar && application"
      :application-id="application.id"
      :candidate-name="formatCandidateName(application.candidate)"
      :job-title="application.job.title"
      :interview="interviewToReschedule"
      :allow-skip="interviewSidebarAllowsSkip"
      @close="closeInterviewSidebar"
      @scheduled="handleInterviewScheduled"
      @skip="skipInterviewScheduling"
    />

    <!-- Document Preview Modal -->
    <Teleport to="body">
      <div v-if="showDocPreview" class="fixed inset-0 z-[80] flex items-center justify-center px-4 py-6">
        <div class="absolute inset-0 bg-black/60 backdrop-blur-sm" @click="closeDocPreview" />
        <div class="relative flex flex-col bg-white dark:bg-surface-900 rounded-2xl shadow-2xl shadow-surface-900/10 dark:shadow-black/30 ring-1 ring-surface-200/80 dark:ring-surface-700/60 w-full max-w-4xl" style="height: calc(100vh - 3rem);">
          <div class="flex items-center justify-between px-5 py-3 border-b border-surface-200/80 dark:border-surface-800/60 shrink-0">
            <div class="flex items-center gap-2.5 min-w-0">
              <FileText class="size-4 text-surface-400 shrink-0" />
              <span class="text-sm font-medium text-surface-800 dark:text-surface-100 truncate">{{ docPreviewFilename }}</span>
            </div>
            <div class="flex items-center gap-2 shrink-0 ml-4">
              <a
                v-if="docPreviewDocId"
                :href="`/api/documents/${docPreviewDocId}/download`"
                class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 px-2.5 py-1.5 text-xs font-medium text-surface-600 hover:bg-surface-50 hover:border-surface-300 dark:border-surface-700 dark:text-surface-300 dark:hover:bg-surface-800 transition-all duration-150"
              >
                <Download class="size-3.5" />
                {{ $t('dashboard.applications.detail.download') }}
              </a>
              <button class="rounded-lg p-1.5 text-surface-500 hover:text-surface-700 hover:bg-surface-100 dark:hover:text-surface-300 dark:hover:bg-surface-800 transition-colors" :title="$t('dashboard.applications.detail.close')" @click="closeDocPreview">
                <X class="size-4" />
              </button>
            </div>
          </div>
          <iframe
            v-if="docPreviewUrl && isDocPreviewPdf"
            :src="docPreviewUrl"
            class="flex-1 w-full rounded-b-2xl min-h-0"
            :title="$t('dashboard.applications.detail.documentPreview')"
          />
          <div v-else class="flex-1 flex items-center justify-center p-8 text-center">
            <div>
              <FileText class="size-12 text-surface-300 dark:text-surface-600 mx-auto mb-3" />
              <p class="text-sm font-medium text-surface-600 dark:text-surface-300">{{ $t('dashboard.applications.detail.previewUnavailable') }}</p>
              <a
                v-if="docPreviewDocId"
                :href="`/api/documents/${docPreviewDocId}/download`"
                class="mt-3 inline-flex items-center gap-1.5 text-sm text-brand-600 hover:text-brand-700 dark:text-brand-400 font-medium"
              >
                <Download class="size-3.5" />
                {{ $t('dashboard.applications.detail.downloadInstead') }}
              </a>
            </div>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
