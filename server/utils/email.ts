import { Resend } from 'resend'
import nodemailer from 'nodemailer'
import type { Transporter } from 'nodemailer'
import { escapeHtml, renderNotificationLayout } from './notifications/templates'
import type { NotificationType } from '~~/shared/notifications'
import type { ContentLanguage } from '~~/shared/content-language'
import { inviteContextCopy } from '~~/shared/invite-context'
import type { InviteEmailContext } from './invite-context'
import {
  candidateEmailStrings, candidateEmailLocale, formatEmailDate,
} from './emails/candidate-strings'
import {
  awardEmailLocale, awardEmailStrings, awardSenderName, type AwardPortalReason, type AwardReminderState,
} from './emails/award-strings'

// ─── Resend client ────────────────────────────────────────────────────────────

let _resend: Resend | undefined
let _resendReceiving: Resend | undefined

export function getResendClient(): Resend | null {
  const apiKey = env.RESEND_API_KEY
  if (!apiKey) return null
  if (!_resend) _resend = new Resend(apiKey)
  return _resend
}

export function getResendReceivingClient(): Resend | null {
  const apiKey = env.RESEND_RECEIVING_API_KEY
  if (!apiKey) return null
  if (!_resendReceiving) _resendReceiving = new Resend(apiKey)
  return _resendReceiving
}

// ─── SMTP transporter ─────────────────────────────────────────────────────────

let _smtp: Transporter | undefined

function getSmtpTransporter(): Transporter | null {
  if (!env.SMTP_HOST) return null
  if (!_smtp) {
    _smtp = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      ...(env.SMTP_USER && env.SMTP_PASS
        ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } }
        : {}),
    })
  }
  return _smtp
}

/**
 * Returns the configured sender address for the active email provider.
 * SMTP uses SMTP_FROM; Resend uses RESEND_FROM_EMAIL.
 * Exported for use in routes that need the organizer address (e.g. ICS generation).
 */
export function getFromEmail(): string {
  return env.SMTP_HOST ? env.SMTP_FROM : env.RESEND_FROM_EMAIL
}

// ─── Internal unified send helper ────────────────────────────────────────────

interface EmailMessage {
  to: string
  /**
   * Display name for the From header, keeping the configured mailbox (e.g.
   * "Acme Foundation via Reqcore <noreply@reqcore.com>"). Defaults to the
   * configured From as is.
   */
  fromName?: string
  /** Where replies go, when that isn't the (no-reply) sender. */
  replyTo?: string | null
  subject: string
  html: string
  text: string
  /** Optional .ics binary attachment (calendar invite). */
  icsAttachment?: Buffer
  /** Resend-only metadata tags — silently ignored by SMTP. */
  resendTags?: Array<{ name: string; value: string }>
  /** Resend-only idempotency key — dedupes retried sends at the provider. */
  idempotencyKey?: string
  /** Message logged to console when no provider is configured (dev fallback). */
  logFallback: string
  /** logError category used on transport failure. */
  errorCategory: string
}

/** Outcome of a transport send. `providerMessageId` is Resend-only (null for SMTP/console). */
export interface SendEmailResult {
  providerMessageId: string | null
}

/**
 * Domains reserved by RFC 2606 / RFC 6761 that can never accept mail.
 *
 * The sample applicants behind "Create a test job" live at @example.com, and a
 * recruiter trying the product out will quite reasonably invite one of them to
 * an interview. Nothing about that is a mistake — but actually attempting the
 * send would post a message guaranteed to hard bounce, and hard bounces are
 * scored against the *sending domain*, so every fictional invitation would cost
 * a little deliverability for the real candidate emails that matter.
 *
 * Blocked at the transport rather than in the interview flow so it also covers
 * every other path that might mail a candidate, including ones added later.
 * These domains are reserved precisely so they can never belong to a real user,
 * so this can never swallow a message someone was waiting for.
 */
const UNDELIVERABLE_DOMAINS = ['example.com', 'example.org', 'example.net', 'localhost']
const UNDELIVERABLE_TLDS = ['.test', '.invalid', '.localhost', '.example']

export function isUndeliverableAddress(address: string): boolean {
  const domain = address.trim().toLowerCase().split('@').pop() ?? ''
  if (!domain) return false
  return UNDELIVERABLE_DOMAINS.includes(domain)
    || UNDELIVERABLE_TLDS.some(tld => domain.endsWith(tld))
}

/**
 * Route an outbound email through SMTP (preferred) → Resend → console fallback.
 * Priority: SMTP_HOST set → use SMTP. Else RESEND_API_KEY set → use Resend.
 * Otherwise logs the fallback message and returns (no error thrown).
 * Throws on transport errors so callers can decide whether to swallow them.
 * Returns the Resend message id when available so callers can track delivery.
 */
async function sendEmail(msg: EmailMessage): Promise<SendEmailResult> {
  const from = msg.fromName ? formatCandidateMessageSender(msg.fromName, getFromEmail()) : getFromEmail()
  const replyTo = msg.replyTo?.trim() || undefined

  // Treated as a successful no-op rather than an error: the caller is doing
  // something legitimate, and failing their interview invitation would make
  // the walkthrough look broken.
  if (isUndeliverableAddress(msg.to)) {
    console.info(`[Reqcore] Skipped send to reserved address ${msg.to} — ${msg.subject}`)
    return { providerMessageId: null }
  }

  // 1. SMTP — takes priority when SMTP_HOST is configured
  const smtp = getSmtpTransporter()
  if (smtp) {
    try {
      await smtp.sendMail({
        from,
        to: msg.to,
        ...(replyTo ? { replyTo } : {}),
        subject: msg.subject,
        html: msg.html,
        text: msg.text,
        ...(msg.icsAttachment
          ? { attachments: [{ filename: 'interview.ics', content: msg.icsAttachment, contentType: 'text/calendar; method=REQUEST' }] }
          : {}),
      })
    }
    catch (err) {
      logError(msg.errorCategory, {
        provider: 'smtp',
        error_message: err instanceof Error ? err.message : String(err),
      })
      throw err
    }
    return { providerMessageId: null }
  }

  // 2. Resend
  const resend = getResendClient()
  if (resend) {
    const resendAttachments = msg.icsAttachment
      ? [{ filename: 'interview.ics', content: msg.icsAttachment.toString('base64'), content_type: 'text/calendar; method=REQUEST' }]
      : undefined

    const { data, error } = await resend.emails.send({
      from,
      to: [msg.to],
      ...(replyTo ? { replyTo } : {}),
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
      ...(resendAttachments ? { attachments: resendAttachments } : {}),
      ...(msg.resendTags ? { tags: msg.resendTags } : {}),
    }, msg.idempotencyKey ? { idempotencyKey: msg.idempotencyKey } : undefined)

    if (error) {
      logError(msg.errorCategory, {
        provider: 'resend',
        error_message: error.message,
      })
      throw new Error(error.message)
    }
    return { providerMessageId: data?.id ?? null }
  }

  // 3. No provider configured — dev/test fallback
  console.info(`[Reqcore] ${msg.logFallback}`)
  return { providerMessageId: null }
}

/**
 * Send a recruiter notification email. Routes through the shared `sendEmail`
 * transport (SMTP → Resend → console), tagging it `category: notification` so
 * the Resend delivery webhook can map events back to the outbox, and passing the
 * outbox row id as the Resend idempotency key to make retried sends safe.
 * Returns the provider message id for the worker to persist.
 */
export async function sendNotificationEmail(msg: {
  to: string
  subject: string
  html: string
  text: string
  organizationId: string
  /** Resend `type` tag — an event type, or `digest` for the daily roll-up. */
  type: NotificationType | 'digest'
  idempotencyKey: string
}): Promise<SendEmailResult> {
  return sendEmail({
    to: msg.to,
    subject: msg.subject,
    html: msg.html,
    text: msg.text,
    idempotencyKey: msg.idempotencyKey,
    resendTags: [
      { name: 'category', value: 'notification' },
      { name: 'organization', value: msg.organizationId },
      { name: 'type', value: msg.type },
    ],
    logFallback: `Notification email (${msg.type}) → ${msg.to} | ${msg.subject}`,
    errorCategory: 'email.notification_send_failed',
  })
}

export interface CandidateMessageEmailResult {
  id: string
  from: string
}

function safeEmailDisplayName(value: string): string {
  return value.replace(/[\r\n<>"]/g, ' ').replace(/\s+/g, ' ').trim()
}

export function formatCandidateMessageSender(senderName: string, configuredFrom: string): string {
  const mailbox = configuredFrom.match(/<([^<>]+)>/)?.[1] ?? configuredFrom
  const name = safeEmailDisplayName(senderName) || 'Recruiter'
  return `${name} <${mailbox.trim()}>`
}

export function candidateMessageReplyHint(senderName: string, language?: ContentLanguage | null): string {
  const s = candidateEmailStrings(language).candidateMessage
  const name = safeEmailDisplayName(senderName)
  return name ? s.replyTo(name) : s.replyGeneric
}

/**
 * Candidate conversations are deliberately Resend-only. Arbitrary SMTP cannot
 * provide the inbound routing, signed events, and provider identities required
 * to make a two-way inbox dependable.
 */
export async function sendCandidateMessageEmail(params: {
  to: string
  subject: string
  text: string
  replyTo: string
  senderName: string
  idempotencyKey: string
  inReplyTo?: string | null
  references?: string[] | null
  organizationId: string
  conversationId: string
  messageId: string
  actionLinks?: Array<{ label: string, url: string, emphasis?: boolean }>
  attachments?: Array<{ filename: string, content: string, contentType: string }>
  /**
   * The org's content language. Only the reply hint is ours to translate here —
   * `subject`, `text` and the action labels are the recruiter's own words and
   * are passed through untouched.
   */
  language?: ContentLanguage | null
}): Promise<CandidateMessageEmailResult> {
  const resend = getResendClient()
  if (!resend) throw new Error('Candidate messaging requires RESEND_API_KEY')

  const headers: Record<string, string> = {}
  if (params.inReplyTo) headers['In-Reply-To'] = params.inReplyTo
  if (params.references?.length) headers.References = params.references.join(' ')

  const from = formatCandidateMessageSender(params.senderName, env.RESEND_CANDIDATE_FROM_EMAIL)
  const replyHint = candidateMessageReplyHint(params.senderName, params.language)
  const actionsHtml = params.actionLinks?.length
    ? `<div style="margin:0 0 20px;text-align:left">${params.actionLinks.map(action => (
        `<a href="${escapeHtml(action.url)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin:0 8px 0 0;padding:12px 20px;border-radius:6px;text-decoration:none;font-family:Arial,sans-serif;font-size:14px;line-height:1.2;font-weight:600;${action.emphasis ? 'background:#2563eb;color:#fff' : 'border:1px solid #d4d4d8;color:#27272a'}">${escapeHtml(action.label)}</a>`
      )).join('')}</div>`
    : ''
  const actionsText = params.actionLinks?.length
    ? params.actionLinks.map(action => `${action.label}: ${action.url}`).join('\n')
    : ''
  const { data, error } = await resend.emails.send({
    from,
    to: [params.to],
    subject: params.subject,
    text: [actionsText, params.text, replyHint].filter(Boolean).join('\n\n'),
    html: [
      actionsHtml,
      `<div style="white-space:pre-wrap;font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:#18181b">${escapeHtml(params.text)}</div>`,
      `<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #e4e4e7;font-family:Arial,sans-serif;font-size:13px;line-height:1.5;color:#71717a">${escapeHtml(replyHint)}</p>`,
    ].join(''),
    replyTo: params.replyTo,
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
    ...(params.attachments?.length ? { attachments: params.attachments } : {}),
    tags: [
      { name: 'category', value: 'candidate-message' },
      { name: 'organization', value: params.organizationId },
      { name: 'conversation', value: params.conversationId },
      { name: 'message', value: params.messageId },
    ],
  }, { idempotencyKey: params.idempotencyKey })

  if (error || !data?.id) {
    throw new Error(error?.message ?? 'Resend did not return a message ID')
  }

  return { id: data.id, from }
}

// ─── Public send functions ────────────────────────────────────────────────────

/**
 * Send an email verification link.
 * Called by Better Auth after signup and for user-requested resends.
 * Not awaited by the caller (fire-and-forget) to prevent timing attacks.
 */
export async function sendVerificationEmail(data: {
  user: { email: string; name: string }
  url: string
  token: string
}): Promise<void> {
  try {
    await sendEmail({
      to: data.user.email,
      subject: 'Verify your email address — Reqcore',
      html: buildVerificationHtml({ url: data.url }),
      text: buildVerificationText({ url: data.url }),
      resendTags: [{ name: 'category', value: 'verification' }],
      logFallback: 'Verification email suppressed — no email provider configured (set SMTP_HOST or RESEND_API_KEY)',
      errorCategory: 'email.verification_send_failed',
    })
  }
  catch {
    // fire-and-forget — error already logged inside sendEmail
  }
}

/**
 * Send a password reset link.
 * Called by Better Auth when sendResetPassword is configured.
 * Not awaited by the caller (fire-and-forget) to prevent timing attacks.
 */
export async function sendPasswordResetEmail(data: {
  user: { email: string; name: string }
  url: string
  token: string
}): Promise<void> {
  try {
    await sendEmail({
      to: data.user.email,
      subject: 'Reset your password — Reqcore',
      html: buildPasswordResetHtml({ url: data.url }),
      text: buildPasswordResetText({ url: data.url }),
      resendTags: [{ name: 'category', value: 'password-reset' }],
      logFallback: 'Password reset email suppressed — no email provider configured (set SMTP_HOST or RESEND_API_KEY)',
      errorCategory: 'email.password_reset_send_failed',
    })
  }
  catch {
    // fire-and-forget — error already logged inside sendEmail
  }
}

/**
 * Send an organization invitation email.
 * Falls back to console.info when no email provider is configured.
 */
export async function sendOrgInvitationEmail(data: {
  id: string
  email: string
  inviter: { user: { name: string; email: string } }
  organization: { name: string }
  role: string
}, inviteLink: string, context?: InviteEmailContext): Promise<void> {
  const copy = context
    ? inviteContextCopy({
        resourceType: context.resourceType,
        inviterName: data.inviter.user.name,
        organizationName: data.organization.name,
        label: context.label,
        jobTitle: context.jobTitle,
        when: context.when,
      })
    : null
  const contextual = copy ? { sentence: copy.sentence, note: context?.note ?? null, cta: copy.cta } : null

  await sendEmail({
    to: data.email,
    subject: copy?.subject ?? `You're invited to join ${data.organization.name} on Reqcore`,
    html: buildInvitationHtml({
      inviteeName: data.email,
      inviterName: data.inviter.user.name,
      inviterEmail: data.inviter.user.email,
      organizationName: data.organization.name,
      role: data.role,
      inviteLink,
      context: contextual,
    }),
    text: buildInvitationText({
      inviterName: data.inviter.user.name,
      organizationName: data.organization.name,
      role: data.role,
      inviteLink,
      context: contextual,
    }),
    resendTags: [
      { name: 'category', value: 'invitation' },
      { name: 'organization', value: data.organization.name.slice(0, 256).replace(/[^a-zA-Z0-9_-]/g, '_') },
    ],
    logFallback:
      `Invitation email → ${data.email} | ` +
      `Invited by ${data.inviter.user.name} (${data.inviter.user.email}) | ` +
      `Org: ${data.organization.name} | ` +
      `Role: ${data.role} | ` +
      (context ? `About: ${context.resourceType} "${context.label}" | ` : '') +
      `Link: ${inviteLink}`,
    errorCategory: 'email.invitation_send_failed',
  })
}

// ─────────────────────────────────────────────
// Employee referrals
// ─────────────────────────────────────────────

/**
 * Send an employee the standing link to their referral portal.
 *
 * Not a notification: it is the credential itself, so it deliberately avoids
 * the outbox and its digest batching — an employee who asked for their link
 * needs it now, not in tomorrow's roll-up.
 */
export async function sendReferrerPortalEmail(params: {
  to: string
  referrerName: string
  organizationName: string
  portalUrl: string
  rewardLine: string | null
  /** The org's content language. Omitted falls back to English. */
  language?: ContentLanguage | null
}): Promise<SendEmailResult> {
  const { to, referrerName, organizationName, portalUrl, rewardLine, language } = params
  const firstName = referrerName.split(' ')[0] || referrerName
  const s = candidateEmailStrings(language).referralPortal

  return sendEmail({
    to,
    subject: s.subject(organizationName),
    html: renderNotificationLayout({
      lang: candidateEmailLocale(language),
      footer: candidateEmailStrings(language).layoutFooter,
      title: s.subject(organizationName),
      heading: s.heading,
      bodyHtml:
        `<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#3f3f46;">`
        + `${escapeHtml(s.greeting(firstName, organizationName))}</p>`
        + `<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#3f3f46;">`
        + `${escapeHtml(s.body)}</p>`
        + (rewardLine
          ? `<p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#3f3f46;">${escapeHtml(rewardLine)}</p>`
          : ''),
      cta: { label: s.cta, url: portalUrl },
      note: s.note,
    }),
    text: [
      s.heading,
      '',
      s.greeting(firstName, organizationName),
      s.body,
      ...(rewardLine ? ['', rewardLine] : []),
      '',
      portalUrl,
      '',
      s.noteShort,
      '',
      candidateEmailStrings(language).signOff,
    ].join('\n'),
    resendTags: [{ name: 'category', value: 'referral_portal' }],
    logFallback: `Referral portal email → ${to} | Org: ${organizationName} | Link: ${portalUrl}`,
    errorCategory: 'email.referral_portal_send_failed',
  })
}

/**
 * Tell someone they've been referred, and invite them to apply themselves.
 *
 * This email is the whole reason the referral flow does not create a candidate
 * record on submit. The employee hands over a name and an address; the person
 * decides whether to become an applicant. It also discharges the Art. 14 duty
 * at the only moment it can be discharged usefully — before the organization
 * holds anything more than an email address.
 */
export async function sendReferralInviteEmail(params: {
  to: string
  candidateName: string
  referrerName: string
  organizationName: string
  jobTitle: string | null
  applyUrl: string
  note: string | null
  /** The org's content language. Omitted falls back to English. */
  language?: ContentLanguage | null
}): Promise<SendEmailResult> {
  const { to, candidateName, referrerName, organizationName, jobTitle, applyUrl, note, language } = params
  const firstName = candidateName.split(' ')[0] || candidateName
  const s = candidateEmailStrings(language).referralInvite

  // The role clause is composed per language rather than concatenated in the
  // caller: word order around it differs (English "referred you *for the X role
  // at Y*", Norwegian "tipset om deg *til stillingen X hos Y*"), so it has to
  // come out of the same catalogue as the sentence it sits in.
  const roleLineText = jobTitle ? s.forRole(jobTitle, organizationName) : s.forOrg(organizationName)

  return sendEmail({
    to,
    subject: jobTitle
      ? s.subjectWithRole(referrerName, jobTitle)
      : s.subjectNoRole(referrerName, organizationName),
    html: renderNotificationLayout({
      lang: candidateEmailLocale(language),
      footer: candidateEmailStrings(language).layoutFooter,
      title: s.title(referrerName),
      heading: s.heading,
      bodyHtml:
        // Not marked up mid-sentence: emphasis would have to be re-placed for
        // every language's word order, and getting that wrong on the art. 14
        // notice costs more than the bold type is worth.
        `<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#3f3f46;">`
        + `${escapeHtml(s.referredYou(firstName, referrerName, roleLineText))}</p>`
        + (note
          ? `<p style="margin:0 0 16px;padding:12px 16px;border-left:3px solid #d4d4d8;font-size:14px;line-height:1.6;color:#52525b;">`
            + `${escapeHtml(note)}</p>`
          : '')
        + `<p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#3f3f46;">`
        + `${escapeHtml(s.nothingSubmitted(organizationName))}</p>`,
      cta: { label: jobTitle ? s.ctaWithRole : s.ctaNoRole, url: applyUrl },
      note: s.note,
    }),
    text: [
      s.referredYou(firstName, referrerName, roleLineText),
      ...(note ? ['', `"${note}"`] : []),
      '',
      s.nothingSubmitted(organizationName),
      applyUrl,
      '',
      s.note,
      '',
      candidateEmailStrings(language).signOff,
    ].join('\n'),
    resendTags: [{ name: 'category', value: 'referral_invite' }],
    logFallback: `Referral invite email → ${to} | Referred by ${referrerName} | Org: ${organizationName} | Link: ${applyUrl}`,
    errorCategory: 'email.referral_invite_send_failed',
  })
}

// ─────────────────────────────────────────────
// Email templates
// ─────────────────────────────────────────────

/** The contextual line and note of an invitation sent from a job, candidate or interview. */
interface InvitationContextCopy {
  sentence: string
  note: string | null
  cta: string
}

function buildInvitationHtml(params: {
  inviteeName: string
  inviterName: string
  inviterEmail: string
  organizationName: string
  role: string
  inviteLink: string
  context?: InvitationContextCopy | null
}): string {
  const { inviterName, organizationName, role, inviteLink, context } = params

  const paragraph = (html: string) =>
    `<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#3f3f46;">${html}</p>`

  const lead = context
    ? paragraph(escapeHtml(context.sentence))
      + (context.note
        ? `<blockquote style="margin:0 0 16px;padding:10px 14px;border-left:3px solid #d4d4d8;font-size:14px;line-height:1.6;color:#3f3f46;white-space:pre-wrap;">${escapeHtml(context.note)}</blockquote>`
        : '')
      + paragraph(`Accepting makes you a <strong>${escapeHtml(role)}</strong> at <strong>${escapeHtml(organizationName)}</strong> and opens it straight away.`)
    : paragraph(`<strong>${escapeHtml(inviterName)}</strong> has invited you to join `
      + `<strong>${escapeHtml(organizationName)}</strong> as a <strong>${escapeHtml(role)}</strong>.`)

  return renderNotificationLayout({
    title: context ? `${inviterName} invited you to ${organizationName}` : `You're invited to ${organizationName}`,
    heading: "You've been invited",
    bodyHtml:
      lead
      + `<p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#3f3f46;">`
      + `Click the button below to accept the invitation. You'll need to sign in or create an account first.</p>`,
    cta: { label: context?.cta ?? 'Accept Invitation', url: inviteLink },
    note: "This invitation expires in 48 hours. If you didn't expect this email, you can safely ignore it.",
  })
}

function buildInvitationText(params: {
  inviterName: string
  organizationName: string
  role: string
  inviteLink: string
  context?: InvitationContextCopy | null
}): string {
  const { context } = params
  const lead = context
    ? [
        context.sentence,
        ...(context.note ? ['', `"${context.note}"`] : []),
        '',
        `Accepting makes you a ${params.role} at ${params.organizationName} and opens it straight away.`,
      ]
    : [`${params.inviterName} has invited you to join ${params.organizationName} as a ${params.role}.`]

  return [
    context ? `${params.inviterName} invited you to ${params.organizationName}` : `You've been invited to join ${params.organizationName}`,
    '',
    ...lead,
    '',
    'Accept the invitation by visiting the link below:',
    params.inviteLink,
    '',
    'This invitation expires in 48 hours.',
    'If you didn\'t expect this email, you can safely ignore it.',
    '',
    '— Reqcore',
  ].join('\n')
}

// ─────────────────────────────────────────────
// Email verification & password reset templates
// ─────────────────────────────────────────────

function buildVerificationHtml(params: { url: string }): string {
  return renderNotificationLayout({
    title: 'Verify your email',
    heading: 'Verify your email',
    bodyHtml:
      `<p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#3f3f46;">`
      + `Click the button below to verify your email address and activate your account.</p>`,
    cta: { label: 'Verify Email', url: params.url },
    note: "If you didn't create an account, you can safely ignore this email.",
  })
}

function buildVerificationText(params: { url: string }): string {
  return [
    'Verify your email address',
    '',
    'Click the link below to verify your email and activate your Reqcore account:',
    params.url,
    '',
    'If you didn\'t create an account, you can safely ignore this email.',
    '',
    '— Reqcore',
  ].join('\n')
}

function buildPasswordResetHtml(params: { url: string }): string {
  return renderNotificationLayout({
    title: 'Reset your password',
    heading: 'Reset your password',
    bodyHtml:
      `<p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#3f3f46;">`
      + `Click the button below to reset your password. This link will expire shortly.</p>`,
    cta: { label: 'Reset Password', url: params.url },
    note: "If you didn't request a password reset, you can safely ignore this email.",
  })
}

function buildPasswordResetText(params: { url: string }): string {
  return [
    'Reset your password',
    '',
    'Click the link below to reset your Reqcore password:',
    params.url,
    '',
    'If you didn\'t request this, you can safely ignore this email.',
    '',
    '— Reqcore',
  ].join('\n')
}

// ─────────────────────────────────────────────
// Interview invitation emails
// ─────────────────────────────────────────────

export interface InterviewEmailData {
  candidateName: string
  candidateFirstName: string
  candidateLastName: string
  candidateEmail: string
  jobTitle: string
  interviewTitle: string
  interviewDate: string
  interviewTime: string
  interviewDuration: number
  interviewType: string
  interviewLocation: string | null
  interviewers: string[] | null
  organizationName: string
  /** Candidate response URL (omitted = no response link) */
  responseUrl?: string
  /** iCalendar (.ics) file content to attach */
  icsContent?: string
}

/**
 * Replace {{variable}} placeholders in a template string with actual values.
 * Only replaces known variables to prevent injection of unexpected content.
 */
export function renderTemplate(template: string, data: InterviewEmailData, language?: ContentLanguage | null): string {
  // The two placeholder fallbacks are ours, not the org's — they land inside a
  // recruiter-written template and would otherwise put an English phrase in the
  // middle of a Norwegian sentence.
  const tbc = candidateEmailStrings(language).interviewInvitation.toBeConfirmed
  const variables: Record<string, string> = {
    candidateName: data.candidateName,
    candidateFirstName: data.candidateFirstName,
    candidateLastName: data.candidateLastName,
    candidateEmail: data.candidateEmail,
    jobTitle: data.jobTitle,
    interviewTitle: data.interviewTitle,
    interviewDate: data.interviewDate,
    interviewTime: data.interviewTime,
    interviewDuration: String(data.interviewDuration),
    interviewType: data.interviewType,
    interviewLocation: data.interviewLocation ?? tbc,
    interviewers: data.interviewers?.join(', ') ?? tbc,
    organizationName: data.organizationName,
  }

  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
    return key in variables ? variables[key]! : match
  })
}

/**
 * Send an interview invitation email to a candidate.
 * Includes an .ics calendar attachment and response links when provided.
 * Falls back to console.info when no email provider is configured.
 */
export async function sendInterviewInvitationEmail(params: {
  subject: string
  body: string
  data: InterviewEmailData
  /** The org's content language. Omitted falls back to English. */
  language?: ContentLanguage | null
}): Promise<void> {
  const { language } = params
  const renderedSubject = renderTemplate(params.subject, params.data, language)
  const renderedBody = renderTemplate(params.body, params.data, language)

  const icsBuffer = params.data.icsContent ? Buffer.from(params.data.icsContent) : undefined

  await sendEmail({
    to: params.data.candidateEmail,
    subject: renderedSubject,
    html: buildInterviewInvitationHtml(renderedSubject, renderedBody, params.data, language),
    text: buildInterviewInvitationText(renderedBody, params.data.responseUrl, language),
    icsAttachment: icsBuffer,
    resendTags: [
      { name: 'category', value: 'interview-invitation' },
      { name: 'interview', value: params.data.interviewTitle.slice(0, 256).replace(/[^a-zA-Z0-9_-]/g, '_') },
    ],
    logFallback:
      `Interview invitation email → ${params.data.candidateEmail} | ` +
      `Subject: ${renderedSubject} | ` +
      `Interview: ${params.data.interviewTitle} | ` +
      `Date: ${params.data.interviewDate} at ${params.data.interviewTime}` +
      (params.data.icsContent ? ' | .ics attached' : '') +
      (params.data.responseUrl ? ' | response link included' : ''),
    errorCategory: 'email.interview_invitation_send_failed',
  })
}

function buildInterviewInvitationHtml(
  subject: string,
  bodyText: string,
  data: InterviewEmailData,
  language?: ContentLanguage | null,
): string {
  const s = candidateEmailStrings(language).interviewInvitation
  const bodyHtml = escapeHtml(bodyText).replace(/\n/g, '<br />')

  // Build response buttons HTML when URLs are available
  const responseButtonsHtml = data.responseUrl
    ? `
          <!-- Response Buttons -->
          <tr>
            <td style="padding:0 32px 32px;">
              <div style="border-top:1px solid #e4e4e7;padding-top:24px;">
                <p style="margin:0 0 16px;font-size:14px;font-weight:600;color:#09090b;text-align:center;">
                  ${escapeHtml(s.respondPrompt)}
                </p>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                  <tr>
                    <td align="center">
                      <table role="presentation" cellpadding="0" cellspacing="0">
                        <tr>
                          <td style="padding:0 4px;">
                            <a href="${escapeHtml(data.responseUrl)}" target="_blank" rel="noopener noreferrer"
                               style="display:inline-block;padding:11px 20px;background-color:#2563eb;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;border-radius:6px;line-height:1;">
                              ${escapeHtml(s.respondCta)}
                            </a>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>
              </div>
            </td>
          </tr>`
    : ''

  return `<!DOCTYPE html>
<html lang="${escapeHtml(candidateEmailLocale(language))}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5;padding:40px 20px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e4e4e7;">
          <!-- Header -->
          <tr>
            <td style="padding:32px 32px 24px;text-align:center;border-bottom:1px solid #f4f4f5;">
              <h1 style="margin:0;font-size:20px;font-weight:600;color:#09090b;">${escapeHtml(data.organizationName)}</h1>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="padding:32px;">
              <div style="font-size:14px;line-height:1.7;color:#3f3f46;">
                ${bodyHtml}
              </div>
            </td>
          </tr>${responseButtonsHtml}
          <!-- Footer -->
          <tr>
            <td style="padding:16px 32px;text-align:center;border-top:1px solid #f4f4f5;background-color:#fafafa;">
              <p style="margin:0;font-size:12px;color:#a1a1aa;">
                ${escapeHtml(s.sentVia(data.organizationName))}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

/**
 * Build plain-text email body with response links appended.
 */
function buildInterviewInvitationText(
  renderedBody: string,
  responseUrl?: InterviewEmailData['responseUrl'],
  language?: ContentLanguage | null,
): string {
  if (!responseUrl) return renderedBody

  return [
    renderedBody,
    '',
    '─────────────────────────────',
    `${candidateEmailStrings(language).interviewInvitation.respondTextLabel}: ${responseUrl}`,
    '',
    '─────────────────────────────',
  ].join('\n')
}

// ─────────────────────────────────────────────
// Talent bank — candidate-facing consent emails
// ─────────────────────────────────────────────

/**
 * Sent right after an applicant ticks "keep me on file". Like the referral
 * portal mail this bypasses the notification outbox: the withdraw link inside
 * is the candidate's only way to take the consent back without writing to the
 * org, so it has to reach them and it has to be theirs.
 */
export async function sendTalentBankConfirmationEmail(params: {
  to: string
  candidateName: string
  organizationName: string
  jobTitle: string
  expiresAt: Date
  manageUrl: string
  /** The org's content language. Omitted falls back to English. */
  language?: ContentLanguage | null
}): Promise<SendEmailResult> {
  const { to, candidateName, organizationName, jobTitle, expiresAt, manageUrl, language } = params
  const firstName = candidateName.split(' ')[0] || candidateName
  const until = formatEmailDate(expiresAt, language)
  const s = candidateEmailStrings(language).talentBankConfirmation

  return sendEmail({
    to,
    subject: s.subject(organizationName),
    html: renderNotificationLayout({
      lang: candidateEmailLocale(language),
      footer: candidateEmailStrings(language).layoutFooter,
      title: s.title,
      heading: s.heading,
      bodyHtml:
        `<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#3f3f46;">`
        + `${escapeHtml(s.youAsked(firstName, jobTitle, organizationName))}</p>`
        + `<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#3f3f46;">`
        + `${escapeHtml(s.keptUntil(until))}</p>`
        + `<p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#3f3f46;">`
        + `${escapeHtml(s.withdrawAnyTime)}</p>`,
      cta: { label: s.cta, url: manageUrl },
      note: s.note,
    }),
    text: [
      s.youAsked(firstName, jobTitle, organizationName),
      '',
      s.keptUntil(until),
      '',
      s.withdrawAnyTime,
      manageUrl,
      '',
      s.note,
      '',
      candidateEmailStrings(language).signOff,
    ].join('\n'),
    resendTags: [{ name: 'category', value: 'talent_bank_confirmation' }],
    logFallback: `Talent bank confirmation → ${to} | Org: ${organizationName} | Until: ${until} | Link: ${manageUrl}`,
    errorCategory: 'email.talent_bank_confirmation_send_failed',
  })
}

/** Sent once, shortly before the on-file period runs out. */
export async function sendTalentBankRenewalReminderEmail(params: {
  to: string
  candidateName: string
  organizationName: string
  expiresAt: Date
  renewMonths: number
  manageUrl: string
  /** The org's content language. Omitted falls back to English. */
  language?: ContentLanguage | null
}): Promise<SendEmailResult> {
  const { to, candidateName, organizationName, expiresAt, renewMonths, manageUrl, language } = params
  const firstName = candidateName.split(' ')[0] || candidateName
  const until = formatEmailDate(expiresAt, language)
  const s = candidateEmailStrings(language).talentBankReminder

  return sendEmail({
    to,
    subject: s.subject(organizationName),
    html: renderNotificationLayout({
      lang: candidateEmailLocale(language),
      footer: candidateEmailStrings(language).layoutFooter,
      title: s.title,
      heading: s.heading(organizationName),
      bodyHtml:
        `<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#3f3f46;">`
        + `${escapeHtml(s.periodEnds(firstName, organizationName, until))}</p>`
        + `<p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#3f3f46;">`
        + `${escapeHtml(s.renewOrLapse(renewMonths))}</p>`,
      cta: { label: s.cta(renewMonths), url: manageUrl },
      note: s.note,
    }),
    text: [
      s.periodEnds(firstName, organizationName, until),
      '',
      s.renewOrLapse(renewMonths),
      manageUrl,
      '',
      s.note,
      '',
      candidateEmailStrings(language).signOff,
    ].join('\n'),
    resendTags: [{ name: 'category', value: 'talent_bank_reminder' }],
    logFallback: `Talent bank reminder → ${to} | Org: ${organizationName} | Ends: ${until} | Link: ${manageUrl}`,
    errorCategory: 'email.talent_bank_reminder_send_failed',
  })
}

// `formatDateForEmail` is now `formatEmailDate` in ./emails/candidate-strings —
// a retention date is only unambiguous if it is written in the language the rest
// of the email is in.

// ─────────────────────────────────────────────
// Open applications — candidate-facing emails
// ─────────────────────────────────────────────

/**
 * Turn a recruiter-authored plain-text body into the paragraphs the HTML
 * layout expects. Deliberately not Markdown: this text is written in a
 * textarea in the settings page by someone who is writing an email, not
 * authoring a document, and a stray asterisk should stay an asterisk.
 */
function textBodyToParagraphs(body: string): string {
  return body
    .split(/\n{2,}/)
    .map(block => block.trim())
    .filter(Boolean)
    .map(block =>
      `<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#3f3f46;">`
      + escapeHtml(block).replace(/\n/g, '<br />')
      + `</p>`)
    .join('')
}

/**
 * The automatic reply to an open application.
 *
 * Sent within seconds of the submission and before any human has looked at it,
 * because an open application lands in a pipeline with no closing date: absent
 * this, the candidate cannot tell their CV from one shouted into a drawer, and
 * the employer has bought the problem they were trying to leave behind.
 *
 * Subject and body are the organization's own words (see
 * OPEN_APPLICATION_ACK_DEFAULT for what they start as), already
 * placeholder-substituted by the caller.
 */
export async function sendOpenApplicationAckEmail(params: {
  to: string
  subject: string
  body: string
  organizationName: string
}): Promise<SendEmailResult> {
  const { to, subject, body, organizationName } = params

  return sendEmail({
    to,
    subject,
    html: renderNotificationLayout({
      title: subject,
      heading: `Thanks for your open application`,
      bodyHtml: textBodyToParagraphs(body),
    }),
    text: `${body}\n\n— ${organizationName}`,
    resendTags: [{ name: 'category', value: 'open_application_ack' }],
    logFallback: `Open application ack → ${to} | Org: ${organizationName} | ${subject}`,
    errorCategory: 'email.open_application_ack_send_failed',
  })
}

/**
 * "A role opened in an area you asked about."
 *
 * The payoff for the consent the candidate gave, and the only reason an open
 * application beats a job alert: they are already known to the employer, their
 * CV is already on file, and this arrives when the role opens rather than when
 * a board gets round to indexing it.
 *
 * Carries the withdraw link for the same reason the talent-bank mails do —
 * every message sent on the strength of a consent has to show the way out of
 * it, or the consent stops being freely revocable in practice.
 */
export async function sendOpenApplicationRoleAlertEmail(params: {
  to: string
  candidateName: string
  organizationName: string
  jobTitle: string
  jobLocation: string | null
  jobUrl: string
  matchedAreas: string[]
  manageUrl: string
}): Promise<SendEmailResult> {
  const { to, candidateName, organizationName, jobTitle, jobLocation, jobUrl, matchedAreas, manageUrl } = params
  const firstName = candidateName.split(' ')[0] || candidateName
  const where = jobLocation?.trim() ? ` in ${jobLocation.trim()}` : ''
  const areas = matchedAreas.join(', ')

  return sendEmail({
    to,
    subject: `New role at ${organizationName}: ${jobTitle}`,
    html: renderNotificationLayout({
      title: `New role at ${organizationName}`,
      heading: escapeHtml(jobTitle),
      bodyHtml:
        `<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#3f3f46;">`
        + `Hi ${escapeHtml(firstName)} — <strong>${escapeHtml(organizationName)}</strong> has just opened `
        + `<strong>${escapeHtml(jobTitle)}</strong>${escapeHtml(where)}.</p>`
        + `<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#3f3f46;">`
        + `You are hearing about it because your open application asked about <strong>${escapeHtml(areas)}</strong>. `
        + `Your details are already on file with them, so applying takes a moment.</p>`,
      cta: { label: 'See the role', url: jobUrl },
      note: 'You are on file with this employer because you asked to be. Use the link below to change that at any time.',
      footer: `Manage or withdraw: ${manageUrl}`,
    }),
    text: [
      `Hi ${firstName} — ${organizationName} has just opened ${jobTitle}${where}.`,
      '',
      `You are hearing about it because your open application asked about ${areas}.`,
      'Your details are already on file with them, so applying takes a moment.',
      '',
      jobUrl,
      '',
      'You are on file with this employer because you asked to be.',
      'To stop these emails or remove your details:',
      manageUrl,
      '',
      '— Reqcore',
    ].join('\n'),
    resendTags: [{ name: 'category', value: 'open_application_alert' }],
    logFallback: `Open application alert → ${to} | Org: ${organizationName} | Job: ${jobTitle} | Link: ${jobUrl}`,
    errorCategory: 'email.open_application_alert_send_failed',
  })
}

// ─────────────────────────────────────────────
// Living application — receipt and manage links
// ─────────────────────────────────────────────

/**
 * Sent right after someone applies: confirms the application arrived and gives
 * them the link to view or update it. Bypasses the notification outbox like the
 * talent-bank mails — the link is the applicant's only way back in, so it has
 * to reach them and it has to be theirs.
 */
export async function sendApplicationReceivedEmail(params: {
  to: string
  candidateName: string
  organizationName: string
  jobTitle: string
  manageUrl: string
  /** The org's content language. Omitted falls back to English. */
  language?: ContentLanguage | null
  /** A grants workspace's applicant reads grant wording. */
  workspaceMode?: 'recruiting' | 'grants'
}): Promise<SendEmailResult> {
  const { to, candidateName, organizationName, jobTitle, manageUrl, language } = params
  const firstName = candidateName.split(' ')[0] || candidateName
  const strings = candidateEmailStrings(language)
  const s = strings.applicationReceived
  const canUpdate = params.workspaceMode === 'grants' ? (s.canUpdateGrants ?? s.canUpdate) : s.canUpdate

  return sendEmail({
    to,
    subject: s.subject(jobTitle, organizationName),
    html: renderNotificationLayout({
      lang: candidateEmailLocale(language),
      footer: strings.layoutFooter,
      title: s.title,
      heading: s.heading,
      bodyHtml:
        `<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#3f3f46;">`
        + `${escapeHtml(s.received(firstName, jobTitle, organizationName))}</p>`
        + `<p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#3f3f46;">`
        + `${escapeHtml(canUpdate)}</p>`,
      cta: { label: s.cta, url: manageUrl },
      note: s.note,
    }),
    text: [
      s.received(firstName, jobTitle, organizationName),
      '',
      canUpdate,
      manageUrl,
      '',
      s.note,
      '',
      strings.signOff,
    ].join('\n'),
    resendTags: [{ name: 'category', value: 'application_received' }],
    logFallback: `Application received → ${to} | Org: ${organizationName} | Job: ${jobTitle} | Link: ${manageUrl}`,
    errorCategory: 'email.application_received_send_failed',
  })
}

/**
 * Answer to "find my application": one email with a fresh link for each
 * application the address can still update. Written in the language of the
 * first application's organization — a single applicant rarely spans orgs in
 * different languages, and splitting the mail per org would multiply it.
 */
export async function sendApplicationLinksEmail(params: {
  to: string
  candidateName: string
  applications: { jobTitle: string, organizationName: string, manageUrl: string }[]
  language?: ContentLanguage | null
}): Promise<SendEmailResult> {
  const { to, candidateName, applications, language } = params
  const firstName = candidateName.split(' ')[0] || candidateName
  const strings = candidateEmailStrings(language)
  const s = strings.applicationLinks

  const itemsHtml = applications.map(app =>
    `<tr><td style="padding:12px 0;border-top:1px solid #e4e4e7;">`
    + `<p style="margin:0 0 8px;font-size:14px;font-weight:600;color:#18181b;">${escapeHtml(s.item(app.jobTitle, app.organizationName))}</p>`
    + `<a href="${escapeHtml(app.manageUrl)}" style="display:inline-block;padding:8px 14px;border-radius:8px;background:#4f46e5;color:#ffffff;font-size:13px;font-weight:600;text-decoration:none;">${escapeHtml(s.cta)}</a>`
    + `</td></tr>`,
  ).join('')

  return sendEmail({
    to,
    subject: s.subject,
    html: renderNotificationLayout({
      lang: candidateEmailLocale(language),
      footer: strings.layoutFooter,
      title: s.title,
      heading: s.heading,
      bodyHtml:
        `<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#3f3f46;">${escapeHtml(s.intro(firstName))}</p>`
        + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;">${itemsHtml}</table>`,
      note: s.note,
    }),
    text: [
      s.intro(firstName),
      '',
      ...applications.flatMap(app => [s.item(app.jobTitle, app.organizationName), app.manageUrl, '']),
      s.note,
      '',
      strings.signOff,
    ].join('\n'),
    resendTags: [{ name: 'category', value: 'application_links' }],
    logFallback: `Application links → ${to} | ${applications.length} application(s)`,
    errorCategory: 'email.application_links_send_failed',
  })
}

// ─── Awards ────────────────────────────────────────────────────────

/** What an award email to the recipient needs to know about its sender and reader. */
interface AwardMailParty {
  to: string
  /** From awardGreetingName: the contact's name, the applicant's first name, or null for "Hello,". */
  greetingName: string | null
  organizationName: string
  /** The organization's own address, so a grantee's reply reaches a person. */
  replyTo?: string | null
  workspaceMode: import('../../shared/awards').WorkspaceMode
  language?: ContentLanguage | null
}

export interface AwardMailMessage {
  fromName: string
  replyTo: string | null
  subject: string
  html: string
  text: string
}

/**
 * Award mail is written to land as a personal, transactional message rather
 * than a newsletter: the organization's name in From and in the header, a
 * reply-to that reaches it, one link, a full plain-text part, no images and no
 * tracking. Pure, so the greeting and sender rules are unit-tested.
 */
function buildAwardMessage(party: AwardMailParty, content: {
  subject: string
  heading: string
  body: string
  quote?: string | null
  cta: string
  url: string
}): AwardMailMessage {
  const s = awardStrings(party)
  const greeting = s.greeting(party.greetingName)
  const paragraph = `${greeting} ${content.body}`
  const quote = content.quote?.trim()
  const org = party.organizationName.trim() || 'Reqcore'
  return {
    fromName: awardSenderName(party.organizationName),
    replyTo: party.replyTo?.trim() || null,
    subject: content.subject,
    html: renderNotificationLayout({
      lang: awardEmailLocale(party.language),
      brand: org,
      footer: escapeHtml(s.signOff(org)),
      title: content.heading,
      heading: content.heading,
      bodyHtml:
        `<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#3f3f46;">${escapeHtml(paragraph)}</p>`
        + (quote
          ? `<blockquote style="margin:0 0 24px;padding:12px 16px;border-left:3px solid #a1a1aa;background:#f4f4f5;font-size:14px;line-height:1.6;color:#3f3f46;white-space:pre-wrap;">${escapeHtml(quote)}</blockquote>`
          : ''),
      cta: { label: content.cta, url: content.url },
      note: s.note,
    }),
    text: [
      content.heading,
      '',
      paragraph,
      '',
      ...(quote ? [quote, ''] : []),
      `${content.cta}: ${content.url}`,
      '',
      s.note,
      '',
      '—',
      s.signOff(org),
    ].join('\n'),
  }
}

function awardStrings(party: Pick<AwardMailParty, 'language' | 'workspaceMode'>) {
  return awardEmailStrings(party.language, party.workspaceMode)
}

/**
 * A link to the recipient's award portal: an agreement to sign, changes
 * requested on a report, or just the page itself. Written in the org's
 * content language and the workspace's vocabulary (see emails/award-strings.ts).
 */
export function buildAwardPortalMessage(params: AwardMailParty & {
  awardTitle: string
  portalUrl: string
  reason: AwardPortalReason
  /** Staff note shown under the intro (e.g. what to change). */
  note?: string | null
}): AwardMailMessage {
  const s = awardStrings(params)
  return buildAwardMessage(params, {
    subject: s.portal.subject(params.reason, params.awardTitle, params.organizationName),
    heading: s.portal.heading(params.reason),
    body: s.portal.intro(params.reason, params.awardTitle, params.organizationName),
    quote: params.note,
    cta: s.portal.cta(params.reason),
    url: params.portalUrl,
  })
}

/** A report reminder to the recipient, with a fresh portal link. */
export function buildAwardReminderMessage(params: AwardMailParty & {
  awardTitle: string
  reportTitle: string
  dueDateLabel: string
  state: AwardReminderState
  portalUrl: string
}): AwardMailMessage {
  const s = awardStrings(params)
  return buildAwardMessage(params, {
    subject: s.reminder.subject(params.state, params.reportTitle, params.organizationName),
    heading: s.reminder.heading(params.state),
    body: s.reminder.body(params.state, params.reportTitle, params.dueDateLabel, params.awardTitle),
    cta: s.reminder.cta,
    url: params.portalUrl,
  })
}

export async function sendAwardPortalEmail(params: Parameters<typeof buildAwardPortalMessage>[0]): Promise<SendEmailResult> {
  const message = buildAwardPortalMessage(params)
  return sendEmail({
    to: params.to,
    ...message,
    resendTags: [{ name: 'category', value: 'award_portal' }],
    logFallback: `Award portal (${params.reason}) → ${params.to} | From: ${message.fromName} | Reply-To: ${message.replyTo ?? '—'} | ${params.portalUrl}`,
    errorCategory: 'email.award_portal_send_failed',
  })
}

export async function sendAwardReportReminderEmail(params: Parameters<typeof buildAwardReminderMessage>[0] & {
  idempotencyKey: string
}): Promise<SendEmailResult> {
  const message = buildAwardReminderMessage(params)
  return sendEmail({
    to: params.to,
    ...message,
    idempotencyKey: params.idempotencyKey,
    resendTags: [{ name: 'category', value: 'award_report_reminder' }],
    logFallback: `Award report reminder (${params.state}) → ${params.to} | From: ${message.fromName} | ${params.reportTitle} | ${params.portalUrl}`,
    errorCategory: 'email.award_reminder_send_failed',
  })
}

/**
 * Tell the team something happened on an award (agreement signed, report
 * submitted). Recruiter-facing, so English like the other team notifications.
 */
export async function sendAwardTeamAlertEmail(params: {
  to: string
  subject: string
  heading: string
  body: string
  url: string
  cta: string
}): Promise<SendEmailResult> {
  return sendEmail({
    to: params.to,
    subject: params.subject,
    html: renderNotificationLayout({
      title: params.heading,
      heading: params.heading,
      bodyHtml: `<p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#3f3f46;">${escapeHtml(params.body)}</p>`,
      cta: { label: params.cta, url: params.url },
    }),
    text: [params.body, '', params.url].join('\n'),
    resendTags: [{ name: 'category', value: 'award_team_alert' }],
    logFallback: `Award team alert → ${params.to} | ${params.subject}`,
    errorCategory: 'email.award_team_alert_send_failed',
  })
}

/**
 * "Save and continue later": the private link back to a saved draft, or the
 * one reminder before the deadline (`reminderDeadline` set). Written in the
 * organization's language.
 */
export async function sendApplicationDraftEmail(params: {
  to: string
  organizationName: string
  jobTitle: string
  resumeUrl: string
  language?: ContentLanguage | null
  /** Set for the deadline reminder; absent for the link itself. */
  reminderDeadline?: Date | null
}): Promise<SendEmailResult> {
  const { to, organizationName, jobTitle, resumeUrl, language, reminderDeadline } = params
  const strings = candidateEmailStrings(language)
  const s = strings.applicationDraft
  const paragraph = (text: string, last = false) =>
    `<p style="margin:0 0 ${last ? 24 : 16}px;font-size:14px;line-height:1.6;color:#3f3f46;">${escapeHtml(text)}</p>`
  const lines = reminderDeadline
    ? [s.reminderBody(jobTitle, organizationName, formatEmailDate(reminderDeadline, language))]
    : [s.saved(jobTitle, organizationName), s.howToContinue]

  return sendEmail({
    to,
    subject: reminderDeadline ? s.reminderSubject(jobTitle) : s.subject(jobTitle),
    html: renderNotificationLayout({
      lang: candidateEmailLocale(language),
      footer: strings.layoutFooter,
      title: s.title,
      heading: reminderDeadline ? s.reminderHeading : s.heading,
      bodyHtml: lines.map((line, i) => paragraph(line, i === lines.length - 1)).join(''),
      cta: { label: s.cta, url: resumeUrl },
      note: s.note,
    }),
    text: [...lines, '', resumeUrl, '', s.note, '', strings.signOff].join('\n'),
    resendTags: [{ name: 'category', value: reminderDeadline ? 'application_draft_reminder' : 'application_draft_link' }],
    logFallback: `Application draft ${reminderDeadline ? 'reminder' : 'link'} → ${to} | Org: ${organizationName} | Job: ${jobTitle} | Link: ${resumeUrl}`,
    errorCategory: reminderDeadline ? 'email.application_draft_reminder_failed' : 'email.application_draft_link_failed',
  })
}
