import type { Ref } from 'vue'
import { answerMaxLength, isAnswerBlank, overlongAnswerLength } from '~~/shared/question-answers'
import { visibleQuestionIds, type QuestionCondition } from '~~/shared/question-conditions'
import { DRAFT_RESUME_KEY } from '~~/shared/application-drafts'
import { DEFAULT_UPLOAD_LIMIT_MB } from '~~/shared/upload-limits'
import { isCompleteRanking, isRankingType } from '~~/shared/ranking'
import { extensionAllowed, extensionList, type ApplicantFileKind } from '~~/shared/applicant-file-kinds'
import { ChunkedUploadError, uploadFileInChunks } from '~/composables/useChunkedUpload'

/**
 * The parts of the public job payload the application form needs. Kept
 * structural so both the classic apply page and the premium job page can hand
 * in their `useFetch` result without a shared type import.
 */
export interface PublicApplicationJob {
  phoneRequirement?: 'hidden' | 'optional' | 'required'
  /** Hidden / optional / required — the CV upload is not a boolean. */
  resumeRequirement?: 'hidden' | 'optional' | 'required'
  requireCoverLetter?: boolean
  aiScreeningEnabled?: boolean
  /** The org's open application — the keep-me-on-file box becomes required. */
  isOpenApplication?: boolean
  /** A grants workspace's programme: errors say "this grant", not "this position". */
  workspaceMode?: 'recruiting' | 'grants' | null
  /** The org's applicant file-size cap in MB (10 on Free, up to 100 on paid plans). */
  maxUploadMb?: number
  questions?: { id: string; type: string; required: boolean; options?: string[] | null; showIf?: QuestionCondition | null; fileKinds?: ApplicantFileKind[] | null }[]
}

/**
 * Read a single value from a query param. Job boards and ad platforms re-append
 * tracking params (`?ref=a&ref=b`), which Vue Router surfaces as an array — send
 * one string so attribution never blocks the submission.
 */
function firstQueryValue(value: unknown): string | undefined {
  const raw = Array.isArray(value) ? value.find((v) => typeof v === 'string' && v.length > 0) : value
  return typeof raw === 'string' && raw.length > 0 ? raw : undefined
}

/**
 * Field names the server can name in a validation failure, mapped to the label
 * the candidate sees above that field. Used to fill `{field}` in the generic
 * `field_required` / `field_too_long` messages, so a Norwegian applicant gets
 * "Fornavn er påkrevd." rather than an English field name in a Norwegian
 * sentence — the mixed-language half-fix is barely better than no fix.
 */
const FIELD_LABEL_KEYS: Record<string, string> = {
  firstName: 'jobs.form.firstName',
  lastName: 'jobs.form.lastName',
  email: 'jobs.form.email',
  phone: 'jobs.form.phone',
  coverLetterText: 'jobs.form.coverLetter',
  coverLetter: 'jobs.form.coverLetter',
  resume: 'jobs.form.resume',
  responses: 'jobs.form.additionalQuestions',
}

/**
 * State, validation and submission for the public application form.
 *
 * Shared by the classic apply page (/jobs/:slug/apply) and the premium job
 * page, which embeds the same form at the end of the page. The form *layout*
 * is `ApplicationFormBody`; this is everything behind it, so the two pages
 * cannot drift in what they validate or send.
 */
export function usePublicApplicationForm(
  jobSlug: string,
  job: Ref<PublicApplicationJob | null | undefined>,
  options: {
    /**
     * True inside the recruiter's page builder, where this same form renders as
     * scenery. A preview must not emit funnel events, and must not put an
     * unsaved-changes prompt between the recruiter and the rest of the builder.
     */
    preview?: () => boolean
  } = {},
) {
  const route = useRoute()
  const { t, te } = useI18n()
  const maxUploadMb = computed(() => job.value?.maxUploadMb ?? DEFAULT_UPLOAD_LIMIT_MB)
  const { track } = useTrack()
  const localePath = useLocalePath()
  const isInert = () => options.preview?.() ?? false
  const { wordingKey } = usePublicWording(() => job.value?.workspaceMode)

  // Capture source tracking params from the URL once, at form creation.
  const sourceRef = firstQueryValue(route.query.ref)
  const utmSource = firstQueryValue(route.query.utm_source)
  const utmMedium = firstQueryValue(route.query.utm_medium)
  const utmCampaign = firstQueryValue(route.query.utm_campaign)
  const utmTerm = firstQueryValue(route.query.utm_term)
  const utmContent = firstQueryValue(route.query.utm_content)

  const form = ref({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    website: '', // honeypot
  })

  /** Dynamic question responses: questionId → value */
  const responses = ref<Record<string, string | string[] | number | boolean>>({})
  /** File uploads: questionId → File object */
  const fileUploads = ref<Record<string, File>>({})
  /** Built-in document uploads (resume) and cover letter text */
  const resumeFile = ref<File | null>(null)
  const coverLetterText = ref('')

  /**
   * Question files go up in chunks the moment they are chosen (see
   * useChunkedUpload), so a large file is on its way while the applicant
   * fills in the rest, and the submit only carries a token. `attached` means
   * the upload was handed to the saved draft, which then supplies the file.
   */
  interface UploadState {
    file: File
    promise: Promise<string | null>
    token: string | null
    progress: number
    status: 'uploading' | 'done' | 'attached' | 'error'
  }
  const uploads = ref<Record<string, UploadState>>({})
  /** 0..1 while a question's file is uploading; read by the form for the progress bar. */
  const uploadProgress = computed<Record<string, number>>(() => Object.fromEntries(
    Object.entries(uploads.value).filter(([, u]) => u.status === 'uploading').map(([id, u]) => [id, u.progress]),
  ))

  /**
   * Confirmation that the candidate read the Art. 13 notice at
   * /jobs/:slug/privacy. Gates the submit button, and is recorded against the
   * application server-side so the org can show what each applicant was told.
   */
  const privacyAccepted = ref(false)

  /**
   * "Keep me on file for future roles" consent. Optional on a role — consent
   * standing between someone and a job application would not be freely given.
   * Required on an open application, where there is no vacancy behind the
   * submission and so no other basis on which the CV could be kept at all.
   */
  const talentBankOptIn = ref(false)

  const isSubmitting = ref(false)
  const errors = ref<Record<string, string>>({})
  const submitError = ref<string | null>(null)

  // ─────────────────────────────────────────────
  // Save and continue later (see useApplicationDraft)
  // ─────────────────────────────────────────────

  const fileQuestionIds = () => new Set(
    job.value?.questions?.filter((q) => q.type === 'file_upload').map((q) => q.id) ?? [],
  )
  const draft = useApplicationDraft({
    jobSlug,
    form,
    responses,
    coverLetterText,
    fileQuestionIds,
    pendingFiles: () => [
      ...Object.entries(fileUploads.value),
      ...(resumeFile.value ? [[DRAFT_RESUME_KEY, resumeFile.value] as [string, File]] : []),
    ],
    stageUpload: async (key) => {
      const entry = uploads.value[key]
      return entry ? await entry.promise : null
    },
    onUploadAttached: (key) => {
      const entry = uploads.value[key]
      if (entry) entry.status = 'attached'
    },
    isInert,
  })

  /** Upload errors from the draft, shown on the field the file was chosen for. */
  function draftUploadError(code: string): string {
    if (code === 'file_too_large') return t('jobs.apply.validation.fileTooLarge', { max: maxUploadMb.value })
    if (code === 'invalid_file_type') return t('jobs.manage.invalidFileType')
    if (code === 'upload_failed' || code === 'upload_missing') return t('jobs.apply.upload.failed')
    return t('jobs.apply.draft.uploadFailed')
  }

  // A CV chosen after the draft exists is kept with it at once.
  watch(resumeFile, async (file) => {
    delete errors.value.resume
    if (!draft.state.active) return
    if (!file && !draft.state.files[DRAFT_RESUME_KEY]) return
    const code = await draft.syncFile(DRAFT_RESUME_KEY, file)
    if (code) errors.value.resume = draftUploadError(code)
  })

  /** "Save and continue later" button. */
  async function saveDraft() {
    const result = await draft.saveForLater()
    if (result === 'needs_email') {
      errors.value.email = form.value.email.trim()
        ? t('jobs.apply.validation.emailInvalid')
        : t('jobs.apply.draft.emailNeeded')
      revealFirstProblem()
    }
    else if (result === 'error') {
      submitError.value = t('jobs.apply.draft.saveFailed')
    }
    else {
      delete errors.value.email
      if (submitError.value === t('jobs.apply.draft.saveFailed')) submitError.value = null
    }
  }

  // ─────────────────────────────────────────────
  // Work in progress — the funnel event and the navigation guard
  // ─────────────────────────────────────────────

  /**
   * True once the candidate has put something into the form that would be lost.
   *
   * Deliberately content only. The two checkboxes are excluded: re-ticking a box
   * is not work, and a prompt on the way out of a page where someone only
   * clicked "I have read the privacy notice" is the kind of false alarm that
   * teaches people to dismiss the real one without reading it.
   */
  const isDirty = computed(() =>
    form.value.firstName.trim() !== ''
    || form.value.lastName.trim() !== ''
    || form.value.email.trim() !== ''
    || form.value.phone.trim() !== ''
    || coverLetterText.value.trim() !== ''
    || resumeFile.value !== null
    || Object.keys(fileUploads.value).length > 0
    || Object.values(responses.value).some((value) => !isAnswerBlank(value)),
  )

  /** Set the moment a submission succeeds, so leaving for the confirmation
   *  page — the one navigation that is not a loss — never prompts. */
  const hasSubmitted = ref(false)

  /**
   * `application_started` fires on the first real edit, not on page view.
   *
   * On the premium design the form lives at the foot of the job page itself, so
   * firing on mount counted every visitor — including everyone who read the ad
   * and left — as having started an application, and the started→submitted step
   * of the funnel measured nothing. "Typed something into the form" is the
   * definition that holds for both designs, which also makes the two
   * comparable; `public_job_viewed` and `application_form_viewed` still carry
   * the view step.
   */
  const startTracked = ref(false)
  watch(isDirty, (dirty) => {
    if (!dirty || startTracked.value || isInert()) return
    startTracked.value = true
    track('application_started', { slug: jobSlug })
  })

  onMounted(() => {
    if (!isInert()) track('application_form_viewed', { slug: jobSlug })
  })

  /**
   * Guard against losing a part-written application.
   *
   * Two mechanisms because they cover different exits: `beforeunload` catches a
   * tab close, a reload and a link to another site (the browser supplies its own
   * wording there and ignores ours), while the router guard catches in-app
   * navigation — on the premium page every nav link, the career-site link and
   * the privacy link are client-side routes, so without this a stray click on a
   * page carrying five essay answers discards all of them silently.
   */
  function warnBeforeUnload(event: BeforeUnloadEvent) {
    if (!isDirty.value || hasSubmitted.value || isInert() || draft.isSafe.value) return
    event.preventDefault()
    // Legacy browsers require a truthy assignment; the string is never shown.
    event.returnValue = ''
  }

  onMounted(() => window.addEventListener('beforeunload', warnBeforeUnload))
  onBeforeUnmount(() => window.removeEventListener('beforeunload', warnBeforeUnload))

  onBeforeRouteLeave(() => {
    if (!import.meta.client || !isDirty.value || hasSubmitted.value || isInert() || draft.isSafe.value) return true
    return window.confirm(t('jobs.apply.unsavedWarning'))
  })

  /**
   * Handle file selection from DynamicField.
   * Stores the File object separately from the model value.
   */
  function questionKinds(questionId: string) {
    return job.value?.questions?.find(q => q.id === questionId)?.fileKinds ?? null
  }

  function startUpload(questionId: string, file: File) {
    const entry: UploadState = { file, promise: Promise.resolve(null), token: null, progress: 0, status: 'uploading' }
    entry.promise = uploadFileInChunks({
      jobSlug,
      questionId,
      file,
      onProgress: (fraction) => {
        const current = uploads.value[questionId]
        if (current?.file === file) current.progress = fraction
      },
    }).then((result) => {
      const current = uploads.value[questionId]
      if (current?.file === file) {
        current.token = result.token
        if (current.status === 'uploading') current.status = 'done'
      }
      return result.token
    }).catch((err: unknown) => {
      const current = uploads.value[questionId]
      if (current?.file === file) {
        current.status = 'error'
        const code = err instanceof ChunkedUploadError ? err.code : 'upload_failed'
        // Name what this question does accept, not the CV's PDF/Word rule.
        errors.value[`q-${questionId}`] = code === 'invalid_file_type'
          ? t('jobs.apply.upload.wrongType', { types: extensionList(questionKinds(questionId)) })
          : draftUploadError(code)
      }
      return null
    })
    uploads.value[questionId] = entry
  }

  function handleFileSelected(questionId: string, file: File | null) {
    // A new choice replaces whatever was wrong with the last one.
    delete errors.value[`q-${questionId}`]
    if (file) {
      // Refuse a wrong kind of file straight away, not after it has uploaded.
      const kinds = questionKinds(questionId)
      if (!extensionAllowed(file.name, kinds)) {
        errors.value[`q-${questionId}`] = t('jobs.apply.upload.wrongType', { types: extensionList(kinds) })
        delete fileUploads.value[questionId]
        delete uploads.value[questionId]
        return
      }
      if (file.size > maxUploadMb.value * 1024 * 1024) {
        errors.value[`q-${questionId}`] = t('jobs.apply.validation.fileTooLarge', { max: maxUploadMb.value })
        delete fileUploads.value[questionId]
        delete uploads.value[questionId]
        return
      }
      fileUploads.value[questionId] = file
      startUpload(questionId, file)
    } else {
      delete fileUploads.value[questionId]
      delete uploads.value[questionId]
    }
    if (draft.state.active && (file || draft.state.files[questionId])) {
      void draft.syncFile(questionId, file).then((code) => {
        if (code && !errors.value[`q-${questionId}`]) {
          errors.value[`q-${questionId}`] = code === 'invalid_file_type'
            ? t('jobs.apply.upload.wrongType', { types: extensionList(questionKinds(questionId)) })
            : draftUploadError(code)
        }
      })
    }
  }

  function clearError(key: string) {
    delete errors.value[key]
  }

  function validate(): boolean {
    errors.value = {}
    const maxSize = maxUploadMb.value * 1024 * 1024
    const j = job.value

    if (!form.value.firstName.trim()) errors.value.firstName = t('jobs.apply.validation.firstNameRequired')
    if (!form.value.lastName.trim()) errors.value.lastName = t('jobs.apply.validation.lastNameRequired')
    if (!form.value.email.trim()) {
      errors.value.email = t('jobs.apply.validation.emailRequired')
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.value.email)) {
      errors.value.email = t('jobs.apply.validation.emailInvalid')
    }
    if (j?.phoneRequirement === 'required' && !form.value.phone.trim()) {
      errors.value.phone = t('jobs.apply.validation.phoneRequired')
    }

    if (j?.resumeRequirement === 'required' && !resumeFile.value && !draft.state.files[DRAFT_RESUME_KEY]) {
      errors.value.resume = t('jobs.apply.validation.resumeRequired')
    }

    if (j?.requireCoverLetter && !coverLetterText.value.trim()) {
      errors.value.coverLetter = t('jobs.apply.validation.coverLetterRequired')
    } else if (coverLetterText.value.length > 10_000) {
      errors.value.coverLetter = t('jobs.apply.validation.coverLetterTooLong')
    }

    if (resumeFile.value && resumeFile.value.size > maxSize) {
      errors.value.resume = t('jobs.apply.validation.fileTooLarge', { max: maxUploadMb.value })
    }

    if (!privacyAccepted.value) {
      errors.value.privacyAccepted = t('jobs.form.privacyConsentRequired')
    }

    if (j?.isOpenApplication && !talentBankOptIn.value) {
      errors.value.talentBankOptIn = t('jobs.form.openApplicationConsentRequired')
    }

    // A question the applicant's answers hid is neither checked nor sent.
    const visible = visibleQuestionIds(j?.questions ?? [], responses.value)
    for (const q of j?.questions ?? []) {
      if (!visible.has(q.id)) {
        delete errors.value[`q-${q.id}`]
        continue
      }
      // Length is checked on every answer, required or not. The endpoint
      // enforces the same cap per question type; catching it here means the
      // candidate is told which question is too long while the text is still on
      // screen, rather than after a round trip.
      const length = overlongAnswerLength(q.type, responses.value[q.id])
      if (length !== null) {
        errors.value[`q-${q.id}`] = t('jobs.apply.validation.answerTooLong', { max: answerMaxLength(q.type) })
        continue
      }
      // A ranking is all the items or none: no ties, no skipped items.
      if (isRankingType(q.type) && !isAnswerBlank(responses.value[q.id])
        && !isCompleteRanking(responses.value[q.id], q.options)) {
        errors.value[`q-${q.id}`] = t('jobs.apply.validation.rankingIncomplete')
        continue
      }

      if (!q.required) continue
      if (q.type === 'file_upload') {
        if (!fileUploads.value[q.id] && !draft.state.files[q.id]) {
          errors.value[`q-${q.id}`] = t('jobs.apply.validation.fieldRequired')
        }
      } else if (q.type === 'checkbox') {
        // The field initialises to `false`, which is a value, not an answer. A
        // required box has to be ticked.
        if (responses.value[q.id] !== true) {
          errors.value[`q-${q.id}`] = t('jobs.apply.validation.fieldRequired')
        }
      } else if (isAnswerBlank(responses.value[q.id])) {
        // Whitespace is not an answer — a single space used to satisfy this
        // check and the server's, making every required question skippable.
        errors.value[`q-${q.id}`] = t('jobs.apply.validation.fieldRequired')
      }
    }

    for (const [questionId, file] of Object.entries(fileUploads.value)) {
      if (file.size > maxSize) {
        errors.value[`q-${questionId}`] = t('jobs.apply.validation.fileTooLarge', { max: maxUploadMb.value })
      }
    }

    return Object.keys(errors.value).length === 0
  }

  /**
   * Turn a failed submission into a sentence in the candidate's own language.
   *
   * The endpoint's `statusMessage` is written once, in English, for logs and for
   * clients that are not this form. What the applicant reads is resolved from
   * the stable `code` the endpoint sends alongside it — so a Norwegian
   * candidate on a Norwegian job ad no longer gets "You have already applied to
   * this position" in the middle of an otherwise Norwegian page.
   *
   * Falls back to the English `statusMessage` for any code this build does not
   * know, which keeps a server deployed ahead of the client honest: a partly
   * English message beats no message at all.
   */
  function localizeSubmitError(detail: Record<string, unknown>, status: number | undefined, statusMessage?: string): string {
    const fallback = statusMessage ?? t('jobs.apply.genericError')

    // The rate limiter is shared infrastructure and sends no code of its own.
    if (status === 429) return t('jobs.apply.errors.rate_limited')

    const code = typeof detail.code === 'string' ? detail.code : null
    if (!code) return fallback

    const key = `jobs.apply.errors.${code}`
    if (!te(key)) return fallback

    // `{field}` is filled with the label above the field, not the server's
    // English field name — half a translated sentence is barely a fix.
    const fieldKey = typeof detail.field === 'string' ? FIELD_LABEL_KEYS[detail.field] : undefined
    if (key.startsWith('jobs.apply.errors.field_') && !fieldKey) return fallback

    return t(wordingKey(key), {
      ...detail,
      field: fieldKey ? t(fieldKey) : undefined,
    })
  }

  /**
   * Bring the first problem into view. The submit button sits at the bottom of
   * a long form and the errors render beside their fields, so on a phone a
   * failed submit would otherwise look like nothing happened. Fields are found
   * in document order, not error-key order, so the topmost one wins; text
   * fields also take focus so the keyboard opens on the thing to fix.
   */
  function revealFirstProblem() {
    if (!import.meta.client) return
    const ids = new Set(Object.keys(errors.value).map((k) => (k === 'coverLetter' ? 'coverLetterText' : k)))
    nextTick(() => {
      const field = Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select'))
        .find((el) => ids.has(el.id))
      const target = field ?? document.querySelector<HTMLElement>('[role="alert"]')
      if (!target) return
      target.scrollIntoView({ behavior: 'smooth', block: 'center' })
      // Checkboxes take focus too — the privacy confirmation is the most common
      // thing missing, and its error is a line of small text a long way from
      // the button that was pressed. Only the visually hidden file inputs are
      // left alone, where focus would move without anything appearing to.
      if (field && field.type !== 'file') {
        field.focus({ preventScroll: true })
      }
    })
  }

  async function handleSubmit() {
    submitError.value = null
    if (!validate()) {
      revealFirstProblem()
      return
    }

    const j = job.value
    isSubmitting.value = true
    try {
      // Build responses array from the map (exclude file_upload questions — those go as files)
      const fileQuestionIds = new Set(
        j?.questions?.filter((q) => q.type === 'file_upload').map((q) => q.id) ?? [],
      )
      const visibleIds = visibleQuestionIds(j?.questions ?? [], responses.value)

      const responseArray = Object.entries(responses.value)
        .filter(([questionId, value]) => visibleIds.has(questionId) && !fileQuestionIds.has(questionId) && !isAnswerBlank(value))
        .map(([questionId, value]) => ({
          questionId,
          // Trim before sending: trailing whitespace is never part of an
          // answer, and it counts against the length cap on the way in.
          value: typeof value === 'string' ? value.trim() : value,
        }))

      // Finish any question file still on its way, then send its token. A
      // file already handed to the saved draft comes from the draft instead.
      const uploadTokens: Record<string, string> = {}
      for (const questionId of Object.keys(fileUploads.value)) {
        if (!visibleIds.has(questionId)) continue
        const entry = uploads.value[questionId]
        if (!entry) continue
        if (entry.status === 'attached' && draft.state.files[questionId]) continue
        const token = await entry.promise
        if (!token) {
          errors.value[`q-${questionId}`] ||= t('jobs.apply.upload.failed')
          submitError.value = t('jobs.apply.upload.failed')
          revealFirstProblem()
          return
        }
        uploadTokens[questionId] = token
      }

      const hasAnyFiles = Object.keys(uploadTokens).length > 0 || !!resumeFile.value

      if (hasAnyFiles) {
        const formData = new FormData()
        formData.append('firstName', form.value.firstName.trim())
        formData.append('lastName', form.value.lastName.trim())
        formData.append('email', form.value.email.trim())
        if (j?.phoneRequirement !== 'hidden' && form.value.phone.trim()) {
          formData.append('phone', form.value.phone.trim())
        }
        if (form.value.website) {
          formData.append('website', form.value.website)
        }
        formData.append('privacyAccepted', String(privacyAccepted.value))
        formData.append('talentBankOptIn', String(talentBankOptIn.value))
        formData.append('responses', JSON.stringify(responseArray))
        for (const [questionId, token] of Object.entries(uploadTokens)) {
          formData.append(`upload:${questionId}`, token)
        }
        if (resumeFile.value) {
          formData.append('resume', resumeFile.value)
        }
        if (coverLetterText.value.trim()) {
          formData.append('coverLetterText', coverLetterText.value.trim())
        }
        if (sourceRef) formData.append('ref', sourceRef)
        if (utmSource) formData.append('utmSource', utmSource)
        if (utmMedium) formData.append('utmMedium', utmMedium)
        if (utmCampaign) formData.append('utmCampaign', utmCampaign)
        if (utmTerm) formData.append('utmTerm', utmTerm)
        if (utmContent) formData.append('utmContent', utmContent)
        if (draft.token.value) formData.append('draftToken', draft.token.value)

        await $fetch(`/api/public/jobs/${jobSlug}/apply`, { method: 'POST', body: formData })
      } else {
        await $fetch(`/api/public/jobs/${jobSlug}/apply`, {
          method: 'POST',
          body: {
            firstName: form.value.firstName.trim(),
            lastName: form.value.lastName.trim(),
            email: form.value.email.trim(),
            phone: j?.phoneRequirement !== 'hidden' ? (form.value.phone.trim() || undefined) : undefined,
            website: form.value.website, // honeypot
            privacyAccepted: privacyAccepted.value,
            talentBankOptIn: talentBankOptIn.value,
            coverLetterText: coverLetterText.value.trim() || undefined,
            responses: responseArray,
            ref: sourceRef,
            utmSource,
            utmMedium,
            utmCampaign,
            utmTerm,
            utmContent,
            draftToken: draft.token.value ?? undefined,
          },
        })
      }
      draft.forget()

      track('application_submitted', { slug: jobSlug })
      // The answers are on the server now, so leaving is no longer a loss —
      // release the guard before navigating or it would prompt on the way to
      // the thank-you page.
      hasSubmitted.value = true
      // Under the locale prefix the candidate applied from, so a /nb/ applicant
      // is not thanked in English.
      await navigateTo(localePath(`/jobs/${jobSlug}/confirmation`))
    } catch (err: any) {
      const detail = (err.data?.data ?? {}) as Record<string, unknown>
      const status = err.data?.statusCode ?? err.statusCode
      const message = localizeSubmitError(detail, status, err.data?.statusMessage)
      submitError.value = message

      // Show the failure next to the thing that caused it, where the endpoint
      // named one. Matched on the field the server sends rather than on words
      // in the message — the message is now translated, so sniffing it for
      // "resume" would only ever have worked in English.
      const field = typeof detail.field === 'string' ? detail.field : undefined
      const questionId = typeof detail.questionId === 'string' ? detail.questionId : undefined

      if (field === 'website') {
        // The honeypot was filled — by the browser, for a real person, or this
        // code would not be running. Empty it so the retry goes through.
        form.value.website = ''
      } else if (questionId) {
        errors.value[`q-${questionId}`] = message
      } else if (field === 'resume' || field === 'coverLetter' || field === 'privacyAccepted' || field === 'talentBankOptIn') {
        errors.value[field] = message
      } else if (field === 'coverLetterText') {
        errors.value.coverLetter = message
      } else if (field && field in form.value) {
        errors.value[field] = message
      }
      revealFirstProblem()
    } finally {
      isSubmitting.value = false
    }
  }

  return {
    form,
    responses,
    fileUploads,
    uploadProgress,
    resumeFile,
    coverLetterText,
    privacyAccepted,
    talentBankOptIn,
    isSubmitting,
    errors,
    submitError,
    /** True while the form holds work that a navigation would discard. */
    isDirty,
    handleFileSelected,
    clearError,
    validate,
    handleSubmit,
    /** Save-and-continue-later state for the form to show. */
    draftState: draft.state,
    saveDraft,
  }
}
