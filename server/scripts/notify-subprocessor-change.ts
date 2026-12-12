/**
 * Sends and records the DPA's 30-day sub-processor notice.
 *
 * Dry run:
 * npm run subprocessor:notify -- --provider "Example Inc" --effective 2026-11-01 \
 *   --summary "Purpose and data affected" --url "https://reqcore.com/legal/changes/example"
 *
 * Send (requires configured SMTP or Resend and at least 30 days' lead time):
 * npm run subprocessor:notify -- --apply ...same options...
 */
import { drizzle } from 'drizzle-orm/postgres-js'
import { and, eq, inArray } from 'drizzle-orm'
import postgres from 'postgres'
import nodemailer from 'nodemailer'
import { Resend } from 'resend'
import * as schema from '../database/schema'
import { CURRENT_LEGAL_VERSION } from '../../shared/legal'

const processWithLoadEnv = process as NodeJS.Process & { loadEnvFile?: (path?: string) => void }
if (typeof processWithLoadEnv.loadEnvFile === 'function') {
  try { processWithLoadEnv.loadEnvFile('.env') } catch {}
}

function option(name: string): string {
  const index = process.argv.indexOf(name)
  const value = index >= 0 ? process.argv[index + 1]?.trim() : ''
  if (!value) throw new Error(`Missing required option ${name}`)
  return value
}

const provider = option('--provider')
const summary = option('--summary')
const changeUrl = option('--url')
const effectiveAt = new Date(option('--effective'))
const apply = process.argv.includes('--apply')
if (Number.isNaN(effectiveAt.getTime())) throw new Error('--effective must be an ISO date')
if (effectiveAt.getTime() - Date.now() < 30 * 24 * 60 * 60 * 1000) {
  throw new Error('Effective date must be at least 30 full days in the future')
}

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL is required')
const client = postgres(databaseUrl, { max: 1 })
const database = drizzle(client, { schema })

/** Escapes operator-supplied text for both element bodies and quoted attributes.
 * The previous `[<>&]` strip silently mangled the copy and left `"` free to
 * break out of href="...". */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

async function deliver(to: string, subject: string, text: string, html: string): Promise<string | null> {
  if (process.env.SMTP_HOST) {
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT ?? 587),
      secure: process.env.SMTP_SECURE === 'true',
      ...(process.env.SMTP_USER && process.env.SMTP_PASS
        ? { auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } }
        : {}),
    })
    const result = await transport.sendMail({ from: process.env.SMTP_FROM, to, subject, text, html })
    return result.messageId ?? null
  }
  if (process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL) {
    const resend = new Resend(process.env.RESEND_API_KEY)
    const result = await resend.emails.send({ from: process.env.RESEND_FROM_EMAIL, to: [to], subject, text, html })
    if (result.error) throw new Error(result.error.message)
    return result.data?.id ?? null
  }
  throw new Error('Configure SMTP or Resend before using --apply')
}

async function main() {
  const contacts = await database
    .select({
      organizationId: schema.organization.id,
      organizationName: schema.organization.name,
      ownerEmail: schema.user.email,
      privacyEmail: schema.orgSettings.privacyContactEmail,
    })
    .from(schema.organization)
    .innerJoin(schema.member, and(
      eq(schema.member.organizationId, schema.organization.id),
      inArray(schema.member.role, ['owner', 'admin']),
    ))
    .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
    .leftJoin(schema.orgSettings, eq(schema.orgSettings.organizationId, schema.organization.id))

  const recipients = new Map<string, { organizationId: string; organizationName: string; email: string }>()
  for (const contact of contacts) {
    for (const email of [contact.ownerEmail, contact.privacyEmail]) {
      const normalized = email?.trim().toLowerCase()
      if (normalized) recipients.set(`${contact.organizationId}:${normalized}`, {
        organizationId: contact.organizationId,
        organizationName: contact.organizationName,
        email: normalized,
      })
    }
  }

  console.info(`${apply ? 'Sending' : 'Dry run for'} ${recipients.size} organisation contacts; ${provider} effective ${effectiveAt.toISOString()}`)
  if (!apply) return

  for (const recipient of recipients.values()) {
    const existing = await database.query.subprocessorNoticeDelivery.findFirst({
      where: and(
        eq(schema.subprocessorNoticeDelivery.organizationId, recipient.organizationId),
        eq(schema.subprocessorNoticeDelivery.provider, provider),
        eq(schema.subprocessorNoticeDelivery.effectiveAt, effectiveAt),
        eq(schema.subprocessorNoticeDelivery.recipientEmail, recipient.email),
        eq(schema.subprocessorNoticeDelivery.status, 'sent'),
      ),
      columns: { id: true },
    })
    if (existing) continue

    const subject = `30-day notice: Reqcore sub-processor change — ${provider}`
    const text = `Hello ${recipient.organizationName},\n\nAPPLIRANK SOFTWARE AS, trading as Reqcore, plans to add or replace ${provider} as a sub-processor on ${effectiveAt.toISOString().slice(0, 10)}.\n\n${summary}\n\nDetails and updated documents: ${changeUrl}\n\nYou may object on reasonable data-protection grounds before the effective date by emailing privacy@reqcore.com.\n\nAPPLIRANK SOFTWARE AS · Org. no. 936 253 458`
    const html = `<p>Hello ${escapeHtml(recipient.organizationName)},</p><p>APPLIRANK SOFTWARE AS, trading as Reqcore, plans to add or replace <strong>${escapeHtml(provider)}</strong> as a sub-processor on <strong>${effectiveAt.toISOString().slice(0, 10)}</strong>.</p><p>${escapeHtml(summary)}</p><p><a href="${escapeHtml(changeUrl)}">Details and updated documents</a></p><p>You may object on reasonable data-protection grounds before the effective date by emailing privacy@reqcore.com.</p><p>APPLIRANK SOFTWARE AS · Org. no. 936 253 458</p>`

    // Deliver first, record second. Keeping the write outside the send's catch
    // stops a failed insert from being misfiled as a delivery failure.
    let messageId: string | null = null
    let sendError: unknown = null
    try {
      messageId = await deliver(recipient.email, subject, text, html)
    } catch (error) {
      sendError = error
      console.error(`Failed ${recipient.email}:`, error)
    }

    // The unique index has no status column, so a failed attempt already owns
    // this key. Upsert over it: without this the retry re-sends the email, the
    // insert conflicts, and the proof of delivery is never recorded. Any row we
    // overwrite here is a 'failed' one — a 'sent' row short-circuits above.
    await database.insert(schema.subprocessorNoticeDelivery).values({
      organizationId: recipient.organizationId, provider, legalVersion: CURRENT_LEGAL_VERSION,
      recipientEmail: recipient.email, effectiveAt,
      status: sendError ? 'failed' : 'sent',
      providerMessageId: messageId,
      errorMessage: sendError ? (sendError instanceof Error ? sendError.message : String(sendError)) : null,
    }).onConflictDoUpdate({
      target: [
        schema.subprocessorNoticeDelivery.organizationId,
        schema.subprocessorNoticeDelivery.provider,
        schema.subprocessorNoticeDelivery.effectiveAt,
        schema.subprocessorNoticeDelivery.recipientEmail,
      ],
      set: {
        legalVersion: CURRENT_LEGAL_VERSION,
        status: sendError ? 'failed' : 'sent',
        providerMessageId: messageId,
        errorMessage: sendError ? (sendError instanceof Error ? sendError.message : String(sendError)) : null,
        sentAt: new Date(),
      },
    })
  }
}

main().finally(() => client.end())
