/**
 * HTML → markdown, for job descriptions imported from another job board.
 *
 * Descriptions are authored and stored as markdown (see
 * `shared/job-description.ts`), but an ad imported from somewhere else arrives
 * as HTML. Flattening it to plain text is the cheap answer and the wrong one:
 * the headings and bullet lists are most of what makes an ad readable, and a
 * recruiter who imports their ad and gets back a wall of prose has been handed
 * a worse copy of what they already had.
 *
 * Hand-rolled for the same reasons `markdownToFeedHtml` is. The tag set a job
 * ad actually uses is eight tags wide, the output goes into a field rendered as
 * markdown so no source markup may survive into it, and a general-purpose
 * converter would be a dependency carried for `<table>` handling that job ads
 * do not need.
 *
 * Anything outside the handled set keeps its text and loses its markup.
 */

/** Named entities worth knowing. Everything else numeric is decoded generically. */
const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: '\'',
  nbsp: ' ',
  ensp: ' ',
  emsp: ' ',
  thinsp: ' ',
  shy: '',
  hellip: '…',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  bull: '•',
  middot: '·',
  laquo: '«',
  raquo: '»',
  deg: '°',
  euro: '€',
  pound: '£',
  aring: 'å',
  Aring: 'Å',
  oslash: 'ø',
  Oslash: 'Ø',
  aelig: 'æ',
  AElig: 'Æ',
}

export function decodeHtmlEntities(value: string): string {
  return value.replace(/&(#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]{1,31});/g, (match, entity: string) => {
    if (entity.startsWith('#')) {
      const code = entity[1] === 'x' || entity[1] === 'X'
        ? Number.parseInt(entity.slice(2), 16)
        : Number.parseInt(entity.slice(1), 10)
      // Surrogates and out-of-range code points are not text; leaving the raw
      // entity in place is more honest than emitting a replacement character.
      if (!Number.isFinite(code) || code <= 0 || code > 0x10FFFF) return match
      if (code >= 0xD800 && code <= 0xDFFF) return match
      return String.fromCodePoint(code)
    }
    return NAMED_ENTITIES[entity] ?? match
  })
}

/**
 * Characters that would be read as markup once this text is rendered as
 * markdown.
 *
 * Deliberately narrow. `_` is left alone: intra-word underscores are not
 * emphasis in CommonMark and are common in the emails and URLs job ads carry,
 * so escaping them would put visible backslashes into ordinary text to fix a
 * problem that does not occur.
 */
function escapeMarkdownInline(value: string): string {
  return value.replace(/([\\`*[\]])/g, '\\$1')
}

/** Stops a paragraph's first characters from being read as a block marker. */
function escapeLeadingBlockMarker(line: string): string {
  return line.replace(/^(#{1,6}\s|[-+]\s|>\s?|\d{1,9}[.)]\s)/, '\\$1')
}

interface InlineRun {
  text: string
  bold: boolean
  italic: boolean
  href: string | null
}

/** A finished line, and whether it is a list item — which decides its spacing. */
interface Block {
  text: string
  isListItem: boolean
}

/**
 * Only links a recruiter could have clicked in the source. Anything else —
 * `javascript:`, `data:`, a relative path that means nothing outside the
 * original site — is dropped and the link renders as its label.
 */
function safeHref(value: string | undefined): string | null {
  if (!value) return null
  const href = decodeHtmlEntities(value.trim())
  if (!/^(https?:|mailto:)/i.test(href)) return null
  // A URL containing markdown link syntax would break out of the `](…)`.
  return /[\s()<>]/.test(href) ? null : href
}

function attributeValue(attributes: string, name: string): string | undefined {
  const match = attributes.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i'))
  return match?.[2] ?? match?.[3] ?? match?.[4]
}

/**
 * Merge adjacent runs carrying the same marks, then render each one with its
 * markers hugging the text — `**bold** next`, never `**bold ** next`, which
 * CommonMark does not read as emphasis at all.
 */
function renderRuns(runs: InlineRun[]): string {
  const merged: InlineRun[] = []
  for (const run of runs) {
    const previous = merged.at(-1)
    if (previous && previous.bold === run.bold && previous.italic === run.italic && previous.href === run.href) {
      previous.text += run.text
    }
    else {
      merged.push({ ...run })
    }
  }

  const rendered = merged.map((run) => {
    const leading = run.text.match(/^\s*/)![0]
    const trailing = run.text.slice(leading.length).match(/\s*$/)![0]
    const core = run.text.slice(leading.length, run.text.length - trailing.length)
    if (!core) return run.text

    let text = escapeMarkdownInline(core)
    if (run.href) text = `[${text}](${run.href})`
    if (run.bold) text = `**${text}**`
    if (run.italic) text = `*${text}*`
    return `${leading}${text}${trailing}`
  }).join('')

  return rendered.replace(/[^\S\n]+/g, ' ').trim()
}

/** Tags that end the line being built, whether or not they open anything new. */
const BLOCK_TAGS = new Set([
  'address', 'article', 'aside', 'blockquote', 'br', 'dd', 'div', 'dl', 'dt', 'fieldset',
  'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header',
  'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'tbody', 'td', 'tfoot',
  'th', 'thead', 'tr', 'ul',
])

const TAG = /<\/?([a-zA-Z][a-zA-Z0-9]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g

export function htmlToMarkdown(html?: string | null): string {
  if (!html) return ''

  const source = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')

  const blocks: Block[] = []
  const lists: { ordered: boolean, index: number }[] = []
  let runs: InlineRun[] = []
  let prefix = ''
  let isListItem = false
  let bold = 0
  let italic = 0
  let href: string | null = null

  /** Drop a pending bullet or heading marker that never found any text. */
  const clearPrefix = () => {
    prefix = ''
    isListItem = false
  }

  /**
   * End the line being built.
   *
   * A pending prefix survives a flush that emits nothing, because the editors
   * these ads come out of wrap list content in its own block — `<li><p>Do the
   * thing</p></li>` is the normal shape, and the `<p>` flushes between the
   * bullet marker and the words it belongs to. The marker is cleared by the
   * `</li>` or `</h_>` that actually closes it.
   */
  const flush = () => {
    const text = renderRuns(runs)
    runs = []
    if (!text) return

    blocks.push({
      text: prefix + (prefix ? text : escapeLeadingBlockMarker(text)),
      isListItem,
    })
    clearPrefix()
  }

  const pushText = (raw: string) => {
    if (!raw) return
    const text = decodeHtmlEntities(raw).replace(/\s+/g, ' ')
    if (!text) return
    // Whitespace that only separates two block elements is not content.
    if (!text.trim() && runs.length === 0) return
    runs.push({ text, bold: bold > 0, italic: italic > 0, href })
  }

  let cursor = 0
  TAG.lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = TAG.exec(source)) !== null) {
    pushText(source.slice(cursor, match.index))
    cursor = TAG.lastIndex

    const [raw, rawName = '', attributes = ''] = match
    const name = rawName.toLowerCase()
    const closing = raw.startsWith('</')

    if (BLOCK_TAGS.has(name)) flush()

    switch (name) {
      case 'strong':
      case 'b':
        if (closing) bold = Math.max(0, bold - 1)
        else bold += 1
        break
      case 'em':
      case 'i':
        if (closing) italic = Math.max(0, italic - 1)
        else italic += 1
        break
      case 'a':
        href = closing ? null : safeHref(attributeValue(attributes, 'href'))
        break
      case 'ul':
      case 'ol':
        if (closing) {
          lists.pop()
          clearPrefix()
        }
        else {
          lists.push({ ordered: name === 'ol', index: 0 })
        }
        break
      case 'li': {
        if (closing) {
          clearPrefix()
          break
        }
        const list = lists.at(-1)
        // A stray `<li>` outside any list still reads as a bullet.
        const depth = Math.max(lists.length - 1, 0)
        const marker = list?.ordered ? `${(list.index += 1)}. ` : '- '
        prefix = ' '.repeat(depth * 2) + marker
        isListItem = true
        break
      }
      case 'h1':
      case 'h2':
      case 'h3':
      case 'h4':
      case 'h5':
      case 'h6':
        // Clamped to h2/h3: the public job page supplies the H1, and the
        // description's own outline sits underneath it.
        if (closing) clearPrefix()
        else prefix = Number(name[1]) <= 2 ? '## ' : '### '
        break
      case 'hr':
        if (!closing) blocks.push({ text: '---', isListItem: false })
        break
    }
  }

  pushText(source.slice(cursor))
  flush()

  // List items are separated by a single newline so they stay one tight list;
  // everything else gets a blank line, which is what makes it its own block.
  return blocks.reduce((markdown, block, index) => {
    if (index === 0) return block.text
    const previous = blocks[index - 1]!
    const separator = previous.isListItem && block.isListItem ? '\n' : '\n\n'
    return markdown + separator + block.text
  }, '')
}
