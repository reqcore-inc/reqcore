/**
 * Extract structured "sources" from a chatbot tool result.
 *
 * The Sources panel surfaces the concrete jobs, candidates, applications,
 * documents, attachments and web pages the assistant looked at during a turn.
 * We rely on the well-defined output shapes of `buildChatbotTools` and
 * `buildGeneralTools` (server/utils/ai/) — when those tools change, this
 * extractor needs to keep up.
 *
 * Provider-hosted web search is the exception: it reports url citations as
 * `source` stream parts rather than tool results, so those are turned into
 * sources inline in chat.post.ts, not here.
 *
 * Defensive: anything we don't recognise returns []. Never throws.
 */
import type { ChatbotSource } from '../../shared/chatbot'

function asString(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined
}

function asObject(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
}

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : []
}

/** A bare hostname, as opposed to a human-written page title. */
const HOSTNAME_LIKE = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i

/**
 * Build the Sources-panel entry for one web page.
 *
 * The two lines are label (what to credit) and detail (where it came from), and
 * keeping them honest takes a little care with search citations. Providers that
 * proxy their results — Google's grounding redirector is the one we see through
 * OpenRouter — hand back a URL on *their* host and put the real publisher in the
 * title. Showing the URL's hostname as the detail there would credit the search
 * vendor for someone else's page, so a title that is itself a hostname becomes
 * the whole entry and the proxy host is dropped.
 */
export function webSource(url: string, title?: string): ChatbotSource {
  let host = url
  try {
    host = new URL(url).hostname.replace(/^www\./, '')
  }
  catch { /* a URL we cannot parse still deserves a panel entry */ }

  const label = title || host
  return {
    id: `web:${url}`,
    kind: 'web',
    label,
    // Omitted when it would restate the label or name a redirector rather than
    // the publisher.
    ...(label === host || HOSTNAME_LIKE.test(label) ? {} : { detail: host }),
    entityId: url,
  }
}

export function extractChatbotSources(toolName: string, output: unknown): ChatbotSource[] {
  try {
    const out = asObject(output)
    if (!out) return []

    switch (toolName) {
      case 'list_jobs': {
        return asArray(out.jobs).map((row): ChatbotSource | null => {
          const j = asObject(row)
          if (!j) return null
          const id = asString(j.id)
          const title = asString(j.title)
          if (!id || !title) return null
          const status = asString(j.status)
          return {
            id: `job:${id}`,
            kind: 'job',
            label: title,
            detail: status ? `Job · ${status}` : 'Job',
            entityId: id,
          }
        }).filter((s): s is ChatbotSource => s !== null)
      }

      case 'get_job': {
        const j = asObject(out.job)
        if (!j) return []
        const id = asString(j.id)
        const title = asString(j.title)
        if (!id || !title) return []
        const location = asString(j.location)
        const status = asString(j.status)
        return [{
          id: `job:${id}`,
          kind: 'job',
          label: title,
          detail: [status, location].filter(Boolean).join(' · ') || 'Job',
          entityId: id,
        }]
      }

      case 'list_applications': {
        return asArray(out.applications).map((row): ChatbotSource | null => {
          const a = asObject(row)
          if (!a) return null
          const id = asString(a.id)
          const candidateName = asString(a.candidateName)
          if (!id) return null
          const status = asString(a.status)
          return {
            id: `application:${id}`,
            kind: 'application',
            label: candidateName ?? 'Application',
            detail: status ? `Application · ${status}` : 'Application',
            entityId: id,
          }
        }).filter((s): s is ChatbotSource => s !== null)
      }

      case 'search_candidates': {
        return asArray(out.candidates).map((row): ChatbotSource | null => {
          const c = asObject(row)
          if (!c) return null
          const id = asString(c.id)
          const name = asString(c.name)
          if (!id || !name) return null
          return {
            id: `candidate:${id}`,
            kind: 'candidate',
            label: name,
            detail: 'Candidate',
            entityId: id,
          }
        }).filter((s): s is ChatbotSource => s !== null)
      }

      case 'get_candidate': {
        const c = asObject(out.candidate)
        if (!c) return []
        const id = asString(c.id)
        const name = asString(c.name)
        if (!id || !name) return []
        return [{
          id: `candidate:${id}`,
          kind: 'candidate',
          label: name,
          detail: 'Candidate',
          entityId: id,
        }]
      }

      case 'read_resume': {
        const id = asString(out.documentId) ?? asString(out.id)
        const filename = asString(out.filename) ?? 'Resume'
        if (!id) return []
        return [{
          id: `document:${id}`,
          kind: 'document',
          label: filename,
          detail: 'Resume',
          entityId: id,
        }]
      }

      case 'get_application_scores': {
        const id = asString(out.applicationId)
        if (!id) return []
        const candidateName = asString(out.candidateName)
        return [{
          id: `application:${id}`,
          kind: 'application',
          label: candidateName ?? 'Application',
          detail: 'Scores',
          entityId: id,
        }]
      }

      case 'fetch_url': {
        const url = asString(out.url)
        if (!url) return []
        return [webSource(url, asString(out.title))]
      }

      case 'read_attachment': {
        const id = asString(out.id) ?? asString(out.attachmentId)
        const filename = asString(out.filename) ?? 'Attachment'
        if (!id) return []
        return [{
          id: `attachment:${id}`,
          kind: 'attachment',
          label: filename,
          detail: 'Uploaded file',
          entityId: id,
        }]
      }

      default:
        return []
    }
  } catch {
    // Never let source extraction break the stream.
    return []
  }
}
