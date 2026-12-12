import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { htmlToText } from '../../server/utils/ai/webFetch'
import { extractChatbotSources, webSource } from '../../server/utils/chatbotSources'
import { computeCostUsdMicros, WEB_SEARCH_USD_MICROS_PER_RESULT } from '../../server/utils/ai/pricing'
import { buildGeneralTools } from '../../server/utils/ai/generalTools'
import { isEntitySourceKind, scopeReadsAtsData } from '../../shared/chatbot'

describe('general scope boundaries', () => {
  it('is the only scope that does not read hiring data', () => {
    expect(scopeReadsAtsData({ kind: 'organization' })).toBe(true)
    expect(scopeReadsAtsData({ kind: 'job', jobId: 'job-1' })).toBe(true)
    expect(scopeReadsAtsData({ kind: 'general' })).toBe(false)
  })

  it('exposes no hiring tools — only the web and the current message attachments', () => {
    const tools = buildGeneralTools({ attachments: [] })
    expect(Object.keys(tools).sort()).toEqual(['fetch_url', 'list_attachments', 'read_attachment'])
  })
})

describe('web sources', () => {
  it('turns a fetch_url result into a web source labelled by title and host', () => {
    const sources = extractChatbotSources('fetch_url', {
      url: 'https://www.altinn.no/en/start-and-run-business/',
      title: 'Start and run a business',
      text: '…',
    })
    expect(sources).toEqual([{
      id: 'web:https://www.altinn.no/en/start-and-run-business/',
      kind: 'web',
      label: 'Start and run a business',
      detail: 'altinn.no',
      entityId: 'https://www.altinn.no/en/start-and-run-business/',
    }])
  })

  it('falls back to the host when the page has no title, without restating it', () => {
    const [source] = extractChatbotSources('fetch_url', { url: 'https://example.com/a/b' })
    expect(source?.label).toBe('example.com')
    expect(source?.detail).toBeUndefined()
  })

  it('credits the publisher, not the search redirector, when the title is a hostname', () => {
    // What OpenRouter returns when it routes search through Google grounding:
    // the URL is on the redirector, the real publisher is in the title.
    const source = webSource(
      'https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQ',
      'amestoaccounthouse.no',
    )
    expect(source.label).toBe('amestoaccounthouse.no')
    expect(source.detail).toBeUndefined()
  })

  it('keeps the host as the detail line for an ordinary page title', () => {
    const source = webSource('https://www.altinn.no/en/a', 'Start and run a business')
    expect(source).toMatchObject({ label: 'Start and run a business', detail: 'altinn.no' })
  })

  it('is never written to the GDPR erasure reference table', () => {
    expect(isEntitySourceKind('web')).toBe(false)
    for (const kind of ['job', 'candidate', 'application', 'document', 'attachment'] as const) {
      expect(isEntitySourceKind(kind)).toBe(true)
    }
  })
})

describe('hosted web search billing', () => {
  it('charges per returned result on top of the token cost', () => {
    const tokensOnly = computeCostUsdMicros('gpt-5.4-mini', 10_000, 1_000, 0)
    const withSearch = computeCostUsdMicros('gpt-5.4-mini', 10_000, 1_000, 5)
    expect(tokensOnly).not.toBeNull()
    expect(withSearch! - tokensOnly!).toBe(5 * WEB_SEARCH_USD_MICROS_PER_RESULT)
  })

  it('leaves turns without search priced exactly as before', () => {
    expect(computeCostUsdMicros('gpt-5.4-mini', 10_000, 1_000))
      .toBe(computeCostUsdMicros('gpt-5.4-mini', 10_000, 1_000, 0))
  })
})

describe('htmlToText', () => {
  it('keeps prose and drops scripts, styles and markup', () => {
    const { title, text } = htmlToText(`
      <html><head><title>Hiring &amp; you</title><style>.a{color:red}</style></head>
      <body><script>alert('x')</script><h1>Heading</h1><p>First&nbsp;line.</p><p>Second line.</p></body></html>
    `)
    expect(title).toBe('Hiring & you')
    expect(text).toContain('Heading')
    expect(text).toContain('First line.')
    expect(text).toContain('Second line.')
    expect(text).not.toContain('alert')
    expect(text).not.toContain('color:red')
    expect(text).not.toContain('<')
  })

  it('decodes numeric entities', () => {
    expect(htmlToText('<p>caf&#233; &#x2014; open</p>').text).toBe('café — open')
  })
})

describe('fetch_url guard', () => {
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    globalThis.fetch = vi.fn(async () => new Response('nope')) as unknown as typeof fetch
  })
  afterEach(() => {
    globalThis.fetch = originalFetch
    vi.restoreAllMocks()
  })

  const call = (url: string) => {
    const tool = buildGeneralTools({ attachments: [] }).fetch_url
    // The AI SDK's execute signature carries call metadata we don't use here.
    return (tool.execute as (input: { url: string }, options: unknown) => Promise<unknown>)(
      { url },
      {},
    )
  }

  it('refuses a loopback address without touching the network', async () => {
    await expect(call('https://127.0.0.1/admin')).rejects.toThrow(/not a publicly reachable/)
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it('refuses the cloud metadata endpoint', async () => {
    await expect(call('https://169.254.169.254/latest/meta-data/')).rejects.toThrow(/not a publicly reachable/)
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it('refuses a private range reached by IPv6 literal', async () => {
    await expect(call('https://[fd00::1]/')).rejects.toThrow(/not a publicly reachable/)
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it('refuses plain http', async () => {
    await expect(call('http://example.com/')).rejects.toThrow(/Only https/)
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it('refuses a non-URL argument', async () => {
    await expect(call('example.com')).rejects.toThrow(/not a valid absolute URL/)
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })
})
