import type { Ref } from 'vue'
import {
  DRAFT_AUTOSAVE_DELAY_MS, DRAFT_RESUME_KEY, draftStorageKey,
  type DraftAnswer, type DraftData, type DraftFileSummary,
} from '~~/shared/application-drafts'

/**
 * "Save and continue later" for the public application form — see
 * shared/application-drafts.ts. Used only through usePublicApplicationForm.
 *
 * Holds the resume token, reloads a draft from `?draft=` (the emailed link) or
 * from this browser's storage, autosaves typed answers after a short pause,
 * and keeps chosen files with the draft as soon as they are picked.
 */
export type DraftNotice =
  | { kind: 'created', email: string }
  | { kind: 'emailed', email: string }
  | { kind: 'restored' }
  | { kind: 'expired' }
  | { kind: 'gone' }
  | { kind: 'closed' }

export type DraftStatus = 'idle' | 'saving' | 'saved' | 'error'

export interface ApplicationDraftState {
  /** True once a draft exists for this browser (a token is held). */
  active: boolean
  status: DraftStatus
  savedAt: Date | null
  notice: DraftNotice | null
  /** True while the first save (which needs the email) is in flight. */
  starting: boolean
  files: Record<string, DraftFileSummary>
}

export function useApplicationDraft(params: {
  jobSlug: string
  form: Ref<{ firstName: string, lastName: string, email: string, phone: string }>
  responses: Ref<Record<string, DraftAnswer>>
  coverLetterText: Ref<string>
  /** Question ids whose answers are files (their model holds a placeholder, not data). */
  fileQuestionIds: () => Set<string>
  /** Pending local files to push once the draft exists. */
  pendingFiles: () => [string, File][]
  /** A question file already uploaded in chunks: its token, once it has arrived. */
  stageUpload?: (key: string) => Promise<string | null>
  /** Called when a chunked upload was handed to the draft (its token is then used up). */
  onUploadAttached?: (key: string) => void
  isInert: () => boolean
}) {
  const route = useRoute()
  const router = useRouter()
  const token = ref<string | null>(null)
  const state = reactive<ApplicationDraftState>({
    active: false, status: 'idle', savedAt: null, notice: null, starting: false, files: {},
  })

  // ── Browser storage, guarded: private windows and blocked storage throw ──
  function readStoredToken(): string | null {
    try { return localStorage.getItem(draftStorageKey(params.jobSlug)) }
    catch { return null }
  }
  function storeToken(value: string | null) {
    try {
      if (value) localStorage.setItem(draftStorageKey(params.jobSlug), value)
      else localStorage.removeItem(draftStorageKey(params.jobSlug))
    }
    catch { /* a draft still works for this visit; the email link covers the rest */ }
  }

  function setToken(value: string | null) {
    token.value = value
    state.active = value !== null
    storeToken(value)
  }

  function snapshot(): DraftData {
    const fileIds = params.fileQuestionIds()
    const responses: Record<string, DraftAnswer> = {}
    for (const [id, value] of Object.entries(params.responses.value)) {
      if (fileIds.has(id) || value === undefined || value === null) continue
      responses[id] = value
    }
    return {
      firstName: params.form.value.firstName,
      lastName: params.form.value.lastName,
      phone: params.form.value.phone,
      coverLetterText: params.coverLetterText.value,
      responses,
    }
  }

  // ── Load ──
  let hydrating = false
  async function load() {
    if (params.isInert()) return
    const fromLink = typeof route.query.draft === 'string' ? route.query.draft : null
    const candidate = fromLink ?? readStoredToken()
    if (fromLink) {
      // The link is a credential: take it out of the address bar (and so out
      // of history, bookmarks and anything the page shares) straight away.
      const { draft: _drop, ...rest } = route.query
      await router.replace({ query: rest, hash: route.hash })
    }
    if (!candidate) return

    try {
      const res = await $fetch<{
        jobSlug: string
        accepting: boolean
        email: string
        data: DraftData
        files: Record<string, DraftFileSummary>
        updatedAt: string
      }>(`/api/public/drafts/${encodeURIComponent(candidate)}`)
      if (res.jobSlug !== params.jobSlug) {
        if (!fromLink) storeToken(null)
        return
      }
      hydrating = true
      params.form.value.firstName = res.data.firstName ?? params.form.value.firstName
      params.form.value.lastName = res.data.lastName ?? params.form.value.lastName
      params.form.value.phone = res.data.phone ?? params.form.value.phone
      params.form.value.email = res.email
      params.coverLetterText.value = res.data.coverLetterText ?? params.coverLetterText.value
      params.responses.value = { ...params.responses.value, ...(res.data.responses ?? {}) }
      state.files = res.files
      setToken(candidate)
      state.status = 'saved'
      state.savedAt = new Date(res.updatedAt)
      state.notice = res.accepting ? { kind: 'restored' } : { kind: 'closed' }
      await nextTick()
      hydrating = false
    }
    catch (err: any) {
      hydrating = false
      storeToken(null)
      const code = err?.data?.data?.code
      if (fromLink && code === 'draft_link_expired') state.notice = { kind: 'expired' }
      // Submitted (drafts are deleted on submit) or swept as stale.
      else if (fromLink && code === 'draft_not_found') state.notice = { kind: 'gone' }
    }
  }
  onMounted(load)

  // ── Autosave ──
  let timer: ReturnType<typeof setTimeout> | null = null
  const pending = ref(false)

  async function flush() {
    if (timer) { clearTimeout(timer); timer = null }
    if (!token.value) return
    pending.value = false
    state.status = 'saving'
    try {
      const res = await $fetch<{ updatedAt: string }>(`/api/public/drafts/${encodeURIComponent(token.value)}`, {
        method: 'PUT',
        body: { data: snapshot() },
      })
      state.status = 'saved'
      state.savedAt = new Date(res.updatedAt)
    }
    catch (err: any) {
      state.status = 'error'
      if (err?.data?.data?.code === 'job_not_open') state.notice = { kind: 'closed' }
    }
  }

  watch([params.form, params.responses, params.coverLetterText], () => {
    if (hydrating || !token.value || params.isInert()) return
    pending.value = true
    if (timer) clearTimeout(timer)
    timer = setTimeout(flush, DRAFT_AUTOSAVE_DELAY_MS)
  }, { deep: true })

  onBeforeUnmount(() => {
    if (timer && token.value) void flush()
  })

  // ── Files ──
  async function syncFile(key: string, file: File | null): Promise<string | null> {
    if (!token.value || params.isInert()) return null
    const body = new FormData()
    body.append('key', key)
    // A question's file is already being uploaded in pieces; hand the draft
    // its token instead of sending the whole file a second time.
    const staged = file && key !== DRAFT_RESUME_KEY && params.stageUpload ? await params.stageUpload(key) : null
    if (file && key !== DRAFT_RESUME_KEY && params.stageUpload && !staged) return 'upload_failed'
    if (staged) body.append('uploadToken', staged)
    else if (file) body.append('file', file)
    state.status = 'saving'
    try {
      const res = await $fetch<{ key: string, file: DraftFileSummary | null }>(
        `/api/public/drafts/${encodeURIComponent(token.value)}`,
        { method: 'POST', body },
      )
      if (staged) params.onUploadAttached?.(key)
      if (res.file) state.files = { ...state.files, [key]: res.file }
      else {
        const { [key]: _removed, ...rest } = state.files
        state.files = rest
      }
      state.status = 'saved'
      state.savedAt = new Date()
      return null
    }
    catch (err: any) {
      state.status = 'error'
      return (err?.data?.data?.code as string | undefined) ?? 'upload_failed'
    }
  }

  /** "Save and continue later". Needs a valid email the first time. */
  async function saveForLater(): Promise<'needs_email' | 'ok' | 'error'> {
    if (token.value) {
      await flush()
      state.notice = null
      return state.status === 'error' ? 'error' : 'ok'
    }
    const email = params.form.value.email.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'needs_email'

    state.starting = true
    try {
      const res = await $fetch<{ created: boolean, token?: string }>(
        `/api/public/jobs/${encodeURIComponent(params.jobSlug)}/draft`,
        { method: 'POST', body: { email, data: snapshot() } },
      )
      if (res.created && res.token) {
        setToken(res.token)
        state.status = 'saved'
        state.savedAt = new Date()
        state.notice = { kind: 'created', email }
        for (const [key, file] of params.pendingFiles()) await syncFile(key, file)
      }
      else {
        state.notice = { kind: 'emailed', email }
      }
      return 'ok'
    }
    catch {
      state.status = 'error'
      return 'error'
    }
    finally {
      state.starting = false
    }
  }

  /** After a successful submit: this browser forgets the draft (the server deleted it). */
  function forget() {
    if (timer) { clearTimeout(timer); timer = null }
    setToken(null)
  }

  /** Nothing typed since the last save: leaving the page loses nothing. */
  const isSafe = computed(() => state.active && !pending.value && state.status === 'saved')

  return { token, state, saveForLater, syncFile, flush, forget, isSafe, RESUME_KEY: DRAFT_RESUME_KEY }
}
