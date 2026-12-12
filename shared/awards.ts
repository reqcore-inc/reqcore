/**
 * Awards — what happens after the "yes".
 *
 * One module serves two kinds of workspace. A grantmaker calls it an award: a
 * grant agreement, disbursements, interim and final reports, closeout. A
 * recruiting team uses the same records for an offer: the offer letter, a
 * signing bonus, 30/60/90-day check-ins, onboarding done. Only the words
 * differ (see `WORKSPACE_MODES` and the `awards.terms.*` i18n keys); the
 * rules below are shared.
 *
 * Two boundaries are deliberate and should not be crossed casually:
 *
 *  - Reqcore never moves money. A payment row is a schedule entry that a
 *    person marks paid after paying it from the organization's own bank or
 *    accounting system. There is no payout integration, no stored bank detail
 *    and no card data, so the platform carries no payment-services risk.
 *  - The built-in signature is a simple electronic signature: a typed name,
 *    an explicit consent tick, and evidence (time, IP, user agent, and a hash
 *    of the exact text signed). It is valid for most grant and employment
 *    agreements; documents the law requires to carry an advanced or qualified
 *    signature need an external provider.
 *
 * Everything here is pure so the server, the dashboard and the grantee portal
 * apply the same rules, and so the rules are unit-tested.
 */

// ─────────────────────────────────────────────
// Vocabulary
// ─────────────────────────────────────────────

/** How the workspace talks about its process. Only labels change. */
export const WORKSPACE_MODES = ['recruiting', 'grants'] as const
export type WorkspaceMode = typeof WORKSPACE_MODES[number]

/**
 * Where a grants workspace keeps its wording for an ordinary UI string. The
 * recruiting copy stays at its own key (`dashboard.nav.newJob`); a grants
 * workspace reads `awards.terms.grants.ui.dashboard.nav.newJob` instead when
 * that key exists, so recruiting mode never changes and an untranslated
 * override falls back to the recruiting copy.
 */
export const GRANTS_WORDING_PREFIX = 'awards.terms.grants.ui.'

/**
 * The i18n key to render for `key` in a workspace. `has` answers whether a
 * key exists in the locale (or its fallback); only a grants workspace with an
 * override is redirected.
 */
export function workspaceWordingKey(mode: WorkspaceMode, key: string, has: (key: string) => boolean): string {
  if (mode !== 'grants') return key
  const override = `${GRANTS_WORDING_PREFIX}${key}`
  return has(override) ? override : key
}

/**
 * Default pipeline stage names and what a grants workspace shows instead.
 * Only an untouched default name is relabelled: a stage someone renamed keeps
 * the name they chose. Values are keys under `awards.terms.grants.stages.*`.
 */
export const GRANTS_STAGE_RELABELS: Readonly<Record<string, string>> = {
  Interview: 'interview',
  Offer: 'offer',
  Hired: 'hired',
  Rejected: 'rejected',
}

/** The i18n key for a grants-mode stage label, or null to keep the stored name. */
export function grantsStageLabelKey(mode: WorkspaceMode, storedName: string): string | null {
  if (mode !== 'grants') return null
  const slug = GRANTS_STAGE_RELABELS[storedName.trim()]
  return slug ? `awards.terms.grants.stages.${slug}` : null
}

export const AWARD_STATUSES = ['draft', 'active', 'closed', 'cancelled'] as const
export type AwardStatus = typeof AWARD_STATUSES[number]

export const AWARD_PAYMENT_STATUSES = ['scheduled', 'approved', 'paid', 'cancelled'] as const
export type AwardPaymentStatus = typeof AWARD_PAYMENT_STATUSES[number]

export const AWARD_AGREEMENT_KINDS = ['agreement', 'amendment'] as const
export type AwardAgreementKind = typeof AWARD_AGREEMENT_KINDS[number]

export const AWARD_AGREEMENT_STATUSES = ['draft', 'sent', 'signed', 'void'] as const
export type AwardAgreementStatus = typeof AWARD_AGREEMENT_STATUSES[number]

export const AWARD_REPORT_KINDS = ['interim', 'final', 'other'] as const
export type AwardReportKind = typeof AWARD_REPORT_KINDS[number]

export const AWARD_REPORT_STATUSES = ['upcoming', 'submitted', 'changes_requested', 'approved', 'waived'] as const
export type AwardReportStatus = typeof AWARD_REPORT_STATUSES[number]

export const AWARD_REPORT_QUESTION_TYPES = ['short_text', 'long_text', 'number'] as const
export type AwardReportQuestionType = typeof AWARD_REPORT_QUESTION_TYPES[number]

// ─────────────────────────────────────────────
// Limits
// ─────────────────────────────────────────────

export const AWARD_LIMITS = {
  titleMax: 200,
  textMax: 5000,
  agreementBodyMax: 100_000,
  /** Largest amount accepted, in minor units: 10^13 is 100 billion in a two-decimal currency. */
  amountMinorMax: 10_000_000_000_000,
  paymentsPerAward: 120,
  reportsPerAward: 60,
  questionsPerReport: 40,
  questionLabelMax: 300,
  answerShortMax: 500,
  answerLongMax: 20_000,
  filesPerReport: 20,
  /** 25 MB: reports carry photos, spreadsheets and recordings, not just CVs. */
  fileMaxBytes: 25 * 1024 * 1024,
  checklistItems: 30,
  signerNameMax: 200,
} as const

// ─────────────────────────────────────────────
// Money — stored as integer minor units, never floats
// ─────────────────────────────────────────────

/** ISO 4217 code, upper case. */
export const CURRENCY_PATTERN = /^[A-Z]{3}$/

/** Decimal places a currency uses (2 for NOK/EUR/USD, 0 for JPY/ISK, 3 for KWD). */
export function currencyDigits(currency: string): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
  }
  catch {
    return 2
  }
}

/**
 * Parse what a person typed into minor units. Accepts `150000`, `150 000`,
 * `150000.50` and `150000,50`. Rejects anything ambiguous — `1,000` could be
 * one thousand or one — rather than guess an amount someone will be paid.
 * Returns null when the input is not a valid amount.
 */
export function parseMoneyToMinor(input: string | number, currency: string): number | null {
  const digits = currencyDigits(currency)
  const raw = typeof input === 'number' ? String(input) : input
  const compact = raw.replace(/[\s  _]/g, '')
  if (compact === '') return null

  const match = /^(\d+)(?:[.,](\d+))?$/.exec(compact)
  if (!match) return null
  const whole = match[1]!
  const fraction = match[2] ?? ''
  if (fraction.length > digits) return null

  const minor = Number(whole) * 10 ** digits + Number(fraction.padEnd(digits, '0') || '0')
  if (!Number.isSafeInteger(minor) || minor > AWARD_LIMITS.amountMinorMax) return null
  return minor
}

/** Minor units back to the plain decimal string an input field shows. */
export function minorToInput(minor: number, currency: string): string {
  const digits = currencyDigits(currency)
  if (digits === 0) return String(minor)
  const negative = minor < 0
  const abs = Math.abs(minor)
  const factor = 10 ** digits
  const whole = Math.floor(abs / factor)
  const fraction = String(abs % factor).padStart(digits, '0')
  return `${negative ? '-' : ''}${whole}.${fraction}`
}

/** Locale-aware display, e.g. "NOK 150,000.00" / "150 000,00 kr". */
export function formatMoney(minor: number, currency: string, locale = 'en'): string {
  const digits = currencyDigits(currency)
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(minor / 10 ** digits)
  }
  catch {
    return `${currency} ${minorToInput(minor, currency)}`
  }
}

// ─────────────────────────────────────────────
// Status transitions
// ─────────────────────────────────────────────

/**
 * Award lifecycle. `closed` is reached only through closeout (which checks
 * readiness), so it is not a target of the plain status change.
 */
const AWARD_TRANSITIONS: Record<AwardStatus, readonly AwardStatus[]> = {
  draft: ['active', 'cancelled'],
  active: ['draft', 'cancelled'],
  closed: ['active'],
  cancelled: ['draft'],
}

export function canTransitionAward(from: AwardStatus, to: AwardStatus): boolean {
  return AWARD_TRANSITIONS[from].includes(to)
}

/**
 * Payment schedule moves. `paid → approved` exists to correct a payment marked
 * paid by mistake; it is logged like every other change.
 */
const PAYMENT_TRANSITIONS: Record<AwardPaymentStatus, readonly AwardPaymentStatus[]> = {
  scheduled: ['approved', 'paid', 'cancelled'],
  approved: ['scheduled', 'paid', 'cancelled'],
  paid: ['approved'],
  cancelled: ['scheduled'],
}

export function canTransitionPayment(from: AwardPaymentStatus, to: AwardPaymentStatus): boolean {
  return from === to || PAYMENT_TRANSITIONS[from].includes(to)
}

/** Whether staff may still change a report's requirement (title, due date, questions). */
export function isReportRequirementEditable(status: AwardReportStatus): boolean {
  return status === 'upcoming' || status === 'changes_requested'
}

/**
 * Whether the award takes report work from the grantee at all. The lifecycle
 * is draft → active → closed: while it is a draft the grantee may already
 * open the page and sign the agreement (agreements are sent on a draft award),
 * but reports belong to a running award — the same rule the reminder task
 * follows, which only reminds on active awards.
 */
export function areAwardReportsOpen(status: AwardStatus): boolean {
  return status === 'active'
}

/** Whether the grantee may save or submit answers. */
export function isReportOpenForGrantee(status: AwardReportStatus): boolean {
  return status === 'upcoming' || status === 'changes_requested'
}

/** Whether a report counts as dealt with for closeout and payment release. */
export function isReportSettled(status: AwardReportStatus): boolean {
  return status === 'approved' || status === 'waived'
}

/** An agreement's text is frozen once it leaves draft. */
export function isAgreementEditable(status: AwardAgreementStatus): boolean {
  return status === 'draft'
}

// ─────────────────────────────────────────────
// Payment summary
// ─────────────────────────────────────────────

export interface PaymentLike {
  amountMinor: number
  status: AwardPaymentStatus
}

export interface PaymentSummary {
  /** Sum of every payment that is not cancelled. */
  scheduledMinor: number
  paidMinor: number
  /** Award amount minus what has been paid. */
  outstandingMinor: number
  /** Award amount minus everything scheduled; negative when over-allocated. */
  unallocatedMinor: number
  overAllocated: boolean
}

export function summarizePayments(awardAmountMinor: number, payments: readonly PaymentLike[]): PaymentSummary {
  let scheduledMinor = 0
  let paidMinor = 0
  for (const p of payments) {
    if (p.status === 'cancelled') continue
    scheduledMinor += p.amountMinor
    if (p.status === 'paid') paidMinor += p.amountMinor
  }
  const unallocatedMinor = awardAmountMinor - scheduledMinor
  return {
    scheduledMinor,
    paidMinor,
    outstandingMinor: awardAmountMinor - paidMinor,
    unallocatedMinor,
    overAllocated: unallocatedMinor < 0,
  }
}

/**
 * Split an amount into `count` instalments that add up exactly — the
 * remainder goes on the first instalment, so no cent is lost to rounding.
 */
export function splitIntoInstalments(totalMinor: number, count: number): number[] {
  if (!Number.isInteger(count) || count < 1) return []
  const base = Math.floor(totalMinor / count)
  const remainder = totalMinor - base * count
  return Array.from({ length: count }, (_, i) => base + (i === 0 ? remainder : 0))
}

// ─────────────────────────────────────────────
// Award email greeting
// ─────────────────────────────────────────────

/**
 * Who an award email greets.
 *
 *  - A contact name on the award terms wins: that is the person the email is for.
 *  - A contact email that isn't the applicant's, with no name, belongs to
 *    someone we can't name (a finance inbox, a colleague), so greet neutrally
 *    rather than call them by the applicant's name.
 *  - Otherwise the email goes to the applicant, greeted by first name.
 *
 * Returns null for the neutral greeting.
 */
export function awardGreetingName(input: {
  contactName?: string | null
  contactEmail?: string | null
  recipientName: string
  recipientEmail?: string | null
}): string | null {
  const contactName = input.contactName?.trim()
  if (contactName) return contactName
  const contactEmail = input.contactEmail?.trim().toLowerCase()
  const recipientEmail = input.recipientEmail?.trim().toLowerCase()
  if (contactEmail && contactEmail !== recipientEmail) return null
  const name = input.recipientName.trim()
  return name.split(/\s+/)[0] || null
}

// ─────────────────────────────────────────────
// Instalment dates
// ─────────────────────────────────────────────

/** `YYYY-MM-DD` plus whole months, clamped to the month's last day (31 Jan + 1 month = 28/29 Feb). */
export function addMonthsIso(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  const date = new Date(Date.UTC(y, m - 1 + months, 1))
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
  date.setUTCDate(Math.min(d, lastDay))
  return date.toISOString().slice(0, 10)
}

/**
 * Whole months an award period covers, counting the end date as included:
 * 1 Jan – 31 Dec is 12 months, 1 Jan – 30 Jun is 6. Null without both dates.
 */
export function awardPeriodMonths(startDate: string | null | undefined, endDate: string | null | undefined): number | null {
  if (!startDate || !endDate || endDate < startDate) return null
  const [sy, sm, sd] = startDate.split('-').map(Number) as [number, number, number]
  const [ey, em, ed] = endDate.split('-').map(Number) as [number, number, number]
  const dayAfterEnd = new Date(Date.UTC(ey, em - 1, ed + 1))
  let months = (dayAfterEnd.getUTCFullYear() - sy) * 12 + (dayAfterEnd.getUTCMonth() + 1 - sm)
  if (dayAfterEnd.getUTCDate() < sd) months--
  return Math.max(0, months)
}

/**
 * Default months between instalments: the award period spread evenly over
 * the instalments, so 3 instalments on a 12-month award fall 4 months apart
 * and all inside the period. Without a full period it keeps the old yearly
 * spacing, since there is nothing to fit inside.
 */
export function defaultInstalmentSpacingMonths(count: number, startDate: string | null | undefined, endDate: string | null | undefined): number {
  const months = awardPeriodMonths(startDate, endDate)
  if (months === null) return 12
  if (count <= 1) return 0
  return Math.floor(months / count)
}

/** Due date of each instalment, `everyMonths` apart from the first. Empty without a first date. */
export function instalmentDueDates(firstDue: string | null | undefined, count: number, everyMonths: number): string[] {
  if (!firstDue || !Number.isInteger(count) || count < 1) return []
  const step = Math.max(0, Math.floor(everyMonths))
  return Array.from({ length: count }, (_, i) => addMonthsIso(firstDue, i * step))
}

/** 1-based numbers of the instalments due after the award ends. A warning, not a block. */
export function instalmentsAfterEnd(dueDates: readonly string[], endDate: string | null | undefined): number[] {
  if (!endDate) return []
  return dueDates.flatMap((due, i) => (due > endDate ? [i + 1] : []))
}

// ─────────────────────────────────────────────
// Agreement templates
// ─────────────────────────────────────────────

export const AGREEMENT_MERGE_FIELDS = [
  'recipient_name',
  'recipient_organization',
  'organization_name',
  'program_name',
  'award_title',
  'amount',
  'start_date',
  'end_date',
  'payment_schedule',
  'reporting_schedule',
  'today',
] as const
export type AgreementMergeField = typeof AGREEMENT_MERGE_FIELDS[number]

export type AgreementMergeValues = Partial<Record<AgreementMergeField, string>>

/**
 * Fill `{{field}}` placeholders. Unknown placeholders are left as written so a
 * typo is visible in the draft instead of silently disappearing.
 */
export function renderAgreementTemplate(template: string, values: AgreementMergeValues): string {
  // A recipient applying as a person has no organization, and the organization
  // field falls back to their name. The default wording would then read
  // "…and Ada Okafor, represented by Ada Okafor", naming the signer twice.
  if (values.recipient_organization && values.recipient_organization === values.recipient_name) {
    template = template.replace(
      /\{\{\s*recipient_organization\s*\}\},\s*represented by\s*\{\{\s*recipient_name\s*\}\}/g,
      '{{recipient_name}}',
    )
  }
  return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (whole, key: string) => {
    if (!(AGREEMENT_MERGE_FIELDS as readonly string[]).includes(key)) return whole
    const value = values[key as AgreementMergeField]
    return value === undefined || value === '' ? '—' : value
  })
}

/** Placeholders still present after rendering — shown as a warning before sending. */
export function unresolvedPlaceholders(body: string): string[] {
  return [...new Set([...body.matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)].map(m => m[1]!))]
}

/**
 * The exact text that is hashed and signed. Line endings are normalised so the
 * same agreement hashes the same whether it was typed on Windows or macOS.
 */
export function normalizeAgreementBody(body: string): string {
  return body.replace(/\r\n?/g, '\n').trim()
}

export const DEFAULT_AGREEMENT_TEMPLATE = `# {{award_title}}

This agreement is made on {{today}} between {{organization_name}} ("the Funder") and {{recipient_organization}}, represented by {{recipient_name}} ("the Recipient").

## 1. The award
The Funder awards the Recipient {{amount}} under {{program_name}}, for the period {{start_date}} to {{end_date}}.

## 2. Payments
The award is paid in the following instalments. The Funder pays each instalment from its own accounts; any instalment tied to a report is paid after that report is approved.

{{payment_schedule}}

## 3. Reporting
The Recipient submits the following reports through the link the Funder provides:

{{reporting_schedule}}

## 4. Use of funds
The Recipient uses the award only for the purpose described in its application, keeps records of how the funds are spent, and tells the Funder promptly about any significant change to the project.

## 5. Changes
Any change to this agreement is made as a written amendment signed by both parties.

## 6. Signature
By signing electronically the Recipient confirms that they have read this agreement, have the authority to sign it, and accept its terms.`

// ─────────────────────────────────────────────
// Signing
// ─────────────────────────────────────────────

export interface SignatureInput {
  signerName: string
  consent: boolean
}

export type SignatureProblem = 'name_required' | 'name_too_long' | 'consent_required'

/** Validate what the signer typed. The name is free text — the signer may sign for an organisation. */
export function signatureProblems(input: SignatureInput): SignatureProblem[] {
  const problems: SignatureProblem[] = []
  const name = input.signerName.trim()
  if (name.length < 2) problems.push('name_required')
  if (name.length > AWARD_LIMITS.signerNameMax) problems.push('name_too_long')
  if (input.consent !== true) problems.push('consent_required')
  return problems
}

// ─────────────────────────────────────────────
// Reports
// ─────────────────────────────────────────────

export interface AwardReportQuestion {
  id: string
  label: string
  type: AwardReportQuestionType
  required: boolean
  help?: string | null
}

export type AwardReportAnswers = Record<string, string | number | null>

export type AnswerProblem = 'required' | 'too_long' | 'not_a_number' | 'wrong_type'

/**
 * Check answers against the report's questions. `mode: 'draft'` only checks
 * types and lengths so a grantee can save half-finished work; `'submit'` also
 * requires every required question. Answers to unknown questions are dropped
 * by `cleanReportAnswers`, not reported here.
 */
export function reportAnswerProblems(
  questions: readonly AwardReportQuestion[],
  answers: AwardReportAnswers,
  mode: 'draft' | 'submit',
): Record<string, AnswerProblem> {
  const problems: Record<string, AnswerProblem> = {}
  for (const q of questions) {
    const value = answers[q.id]
    const blank = value === undefined || value === null || (typeof value === 'string' && value.trim() === '')
    if (blank) {
      if (mode === 'submit' && q.required) problems[q.id] = 'required'
      continue
    }
    if (q.type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) problems[q.id] = 'not_a_number'
      continue
    }
    if (typeof value !== 'string') {
      problems[q.id] = 'wrong_type'
      continue
    }
    const max = q.type === 'short_text' ? AWARD_LIMITS.answerShortMax : AWARD_LIMITS.answerLongMax
    if (value.length > max) problems[q.id] = 'too_long'
  }
  return problems
}

/** Keep only answers to questions that exist, trimmed. */
export function cleanReportAnswers(
  questions: readonly AwardReportQuestion[],
  answers: AwardReportAnswers,
): AwardReportAnswers {
  const out: AwardReportAnswers = {}
  for (const q of questions) {
    const value = answers[q.id]
    if (value === undefined) continue
    out[q.id] = typeof value === 'string' ? value.trim() : value
  }
  return out
}

/** A sensible starting set of questions for a new report, editable per report. */
export function defaultReportQuestions(kind: AwardReportKind, newId: () => string): AwardReportQuestion[] {
  const narrative: AwardReportQuestion = {
    id: newId(), label: 'What did you do in this period?', type: 'long_text', required: true, help: null,
  }
  const outcomes: AwardReportQuestion = {
    id: newId(), label: 'What results or outcomes did you achieve?', type: 'long_text', required: true, help: null,
  }
  const reach: AwardReportQuestion = {
    id: newId(), label: 'How many people did the work reach?', type: 'number', required: false, help: null,
  }
  const spent: AwardReportQuestion = {
    id: newId(), label: 'How much of the award have you spent so far?', type: 'number', required: false, help: null,
  }
  const reflections: AwardReportQuestion = {
    id: newId(), label: 'Reflections, challenges and lessons learned', type: 'long_text', required: false, help: null,
  }
  if (kind === 'final') {
    return [narrative, outcomes, reach, spent, reflections, {
      id: newId(), label: 'What happens next for this work?', type: 'long_text', required: false, help: null,
    }]
  }
  return [narrative, outcomes, reach, spent, reflections]
}

// ─────────────────────────────────────────────
// Reminders
// ─────────────────────────────────────────────

/**
 * Days relative to the due date at which the grantee is reminded: two weeks
 * before, three days before, on the day, then one and two weeks overdue.
 * Each step is sent once; a report created late starts at the step it is in
 * rather than sending every missed step at once.
 */
export const REPORT_REMINDER_OFFSETS_DAYS = [14, 3, 0, -7, -14] as const

const DAY_MS = 24 * 60 * 60 * 1000

/** Whole days from `now` (UTC date) until the `YYYY-MM-DD` due date. Negative when overdue. */
export function daysUntil(dueDate: string, now: Date): number {
  const due = Date.UTC(Number(dueDate.slice(0, 4)), Number(dueDate.slice(5, 7)) - 1, Number(dueDate.slice(8, 10)))
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  return Math.round((due - today) / DAY_MS)
}

/**
 * Which reminder step is due now, or null. `remindersSent` counts the steps
 * already passed (sent or skipped), so the caller stores `step + 1` after
 * sending and the same step is never sent twice — even if the task runs
 * several times a day or two runs overlap and one loses the update race.
 */
export function dueReminderStep(dueDate: string, remindersSent: number, now: Date): number | null {
  const days = daysUntil(dueDate, now)
  let reached = -1
  REPORT_REMINDER_OFFSETS_DAYS.forEach((offset, i) => {
    if (days <= offset) reached = i
  })
  if (reached < 0 || reached < remindersSent) return null
  return reached
}

export type DueState = 'none' | 'due_soon' | 'due_today' | 'overdue'

/** For badges: a report is "due soon" inside the last two weeks. */
export function reportDueState(dueDate: string, status: AwardReportStatus, now: Date): DueState {
  if (!isReportOpenForGrantee(status)) return 'none'
  const days = daysUntil(dueDate, now)
  if (days < 0) return 'overdue'
  if (days === 0) return 'due_today'
  if (days <= 14) return 'due_soon'
  return 'none'
}

// ─────────────────────────────────────────────
// Closeout
// ─────────────────────────────────────────────

export interface CloseoutChecklistItem {
  id: string
  label: string
  done: boolean
}

export const DEFAULT_CLOSEOUT_CHECKLIST_LABELS = [
  'Final report reviewed',
  'All payments reconciled with accounting',
  'Unspent funds returned or written off',
  'Records filed',
] as const

export type CloseoutBlocker =
  | 'award_not_active'
  | 'agreement_unsigned'
  | 'reports_outstanding'
  | 'payments_open'
  | 'checklist_incomplete'

export type CloseoutWarning = 'no_signed_agreement' | 'no_final_report' | 'unpaid_balance'

export interface CloseoutInput {
  status: AwardStatus
  amountMinor: number
  agreements: readonly { status: AwardAgreementStatus }[]
  payments: readonly PaymentLike[]
  reports: readonly { status: AwardReportStatus, kind: AwardReportKind }[]
  checklist: readonly CloseoutChecklistItem[]
}

/**
 * What stands between an award and closing it. Blockers must be resolved
 * (settle or waive the report, cancel or pay the payment, void the agreement);
 * warnings are shown but do not stop the close.
 */
export function closeoutReadiness(input: CloseoutInput): { blockers: CloseoutBlocker[], warnings: CloseoutWarning[] } {
  const blockers: CloseoutBlocker[] = []
  const warnings: CloseoutWarning[] = []

  if (input.status !== 'active') blockers.push('award_not_active')
  if (input.agreements.some(a => a.status === 'sent')) blockers.push('agreement_unsigned')
  if (input.reports.some(r => !isReportSettled(r.status))) blockers.push('reports_outstanding')
  if (input.payments.some(p => p.status === 'scheduled' || p.status === 'approved')) blockers.push('payments_open')
  if (input.checklist.some(item => !item.done)) blockers.push('checklist_incomplete')

  if (!input.agreements.some(a => a.status === 'signed')) warnings.push('no_signed_agreement')
  if (!input.reports.some(r => r.kind === 'final' && r.status === 'approved')) warnings.push('no_final_report')
  if (summarizePayments(input.amountMinor, input.payments).outstandingMinor > 0) warnings.push('unpaid_balance')

  return { blockers, warnings }
}

// ─────────────────────────────────────────────
// Export
// ─────────────────────────────────────────────

/**
 * One CSV cell. Values a spreadsheet would execute (`=`, `+`, `-`, `@`, tab,
 * carriage return) are prefixed with a quote so an exported grantee name can't
 * become a formula.
 */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return ''
  let text = String(value)
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`
  if (/[",\n\r]/.test(text)) text = `"${text.replace(/"/g, '""')}"`
  return text
}

export function toCsv(header: readonly string[], rows: readonly (readonly (string | number | null | undefined)[])[]): string {
  return [header, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}
