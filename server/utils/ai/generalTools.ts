/**
 * Tools for the assistant's general mode (`scope.kind === 'general'`).
 *
 * The set is deliberately tiny and contains **no database access of any kind**:
 * reading a web page and reading the files the user attached to this very
 * message. General mode is the only scope allowed to reach the public internet,
 * and it is exactly the scope with no route to a candidate, application, job or
 * document — see the note on `ChatbotScopeKind` in shared/chatbot.ts for why the
 * two properties are tied together rather than configured separately.
 *
 * Web *search* is not a tool here. On the platform engine it is served by
 * OpenRouter's `web` plugin (see `createLanguageModel`), which runs the search
 * upstream and returns url citations as source parts, so no local tool is
 * involved. `fetch_url` is what makes a specific page readable, and it is the
 * only web capability a BYOK org on a non-OpenRouter provider gets.
 */
import { tool } from 'ai'
import { z } from 'zod'
import { buildAttachmentTools } from './chatTools'
import { fetchPublicPage, WebFetchError } from './webFetch'
import {
  CHATBOT_MAX_FETCHED_PAGE_CHARS,
  type ChatbotAttachment,
} from '../../../shared/chatbot'

export interface GeneralToolContext {
  /** Attachments uploaded with the current user message. */
  attachments: Array<ChatbotAttachment & { text: string }>
}

/** Pages read within a single turn. Bounds both latency and token spend. */
const MAX_FETCHES_PER_TURN = 6

export function buildGeneralTools(ctx: GeneralToolContext) {
  // Per-turn, not per-conversation: the budget exists to stop one runaway turn,
  // and a fresh `buildGeneralTools` call per request resets it naturally.
  let fetchesUsed = 0

  return {
    fetch_url: tool({
      description:
        'Read a public web page and return its text. Use this whenever the user gives you a URL, '
        + 'or when a search result looks worth reading in full — search snippets are summaries, not sources. '
        + 'Only https:// addresses work, and only pages that render as text (HTML, plain text, JSON, XML); '
        + 'PDFs and other binaries cannot be read this way. '
        + `At most ${MAX_FETCHES_PER_TURN} pages per turn, so pick the ones that actually answer the question.`,
      inputSchema: z.object({
        url: z.string().min(1).describe('Absolute https:// URL of the page to read.'),
      }),
      execute: async ({ url }) => {
        if (fetchesUsed >= MAX_FETCHES_PER_TURN) {
          throw new Error(
            `Page-read limit of ${MAX_FETCHES_PER_TURN} reached for this turn. `
            + 'Answer from what you have read and say which pages you did not open.',
          )
        }
        fetchesUsed++

        try {
          const page = await fetchPublicPage(url, CHATBOT_MAX_FETCHED_PAGE_CHARS)
          return {
            url: page.url,
            title: page.title,
            contentType: page.contentType,
            truncated: page.truncated,
            text: page.text,
          }
        }
        catch (err) {
          // A refused fetch is ordinary information for the model — it should
          // say the page could not be read, not treat the turn as broken.
          if (err instanceof WebFetchError) throw new Error(err.message)
          throw new Error('The page could not be read.')
        }
      },
    }),

    ...buildAttachmentTools(ctx),
  }
}

export type GeneralToolSet = ReturnType<typeof buildGeneralTools>
