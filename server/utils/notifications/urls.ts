import { appBaseUrl } from '../appUrl'

/**
 * Dashboard deep-link helpers for notification emails.
 *
 * Base-URL resolution lives in server/utils/appUrl.ts and is shared with every
 * other outbound-link builder, so there is exactly one answer to "what is this
 * instance's URL" — and no `reqcore.com` fallback for a self-hosted deployment
 * to fall into.
 *
 * Producers persist only ids in the outbox payload; the worker builds the full
 * URL at send time so links stay correct even if the deployment domain changes.
 */

export function applicationUrl(applicationId: string): string {
  return `${appBaseUrl()}/dashboard/applications/${applicationId}`
}

export function interviewUrl(interviewId: string): string {
  return `${appBaseUrl()}/dashboard/interviews/${interviewId}`
}

export function dashboardUrl(): string {
  return `${appBaseUrl()}/dashboard`
}

export function inboxConversationUrl(conversationId: string): string {
  const url = new URL('/dashboard/inbox', appBaseUrl())
  url.searchParams.set('conversation', conversationId)
  return url.toString()
}
