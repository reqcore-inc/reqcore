/**
 * Import a job from a FINN.no ad.
 *
 * A recruiter pastes the link to the ad they already published on FINN and the
 * create-job wizard fills itself in. This is the fetch-and-map half; the link
 * half lives in `shared/finn-import.ts`.
 *
 * The mapping is deliberately not an AI call. FINN embeds a schema.org
 * `JobPosting` in every ad page, which already carries the title, the full
 * description, the employment type, the address and the deadline as structured
 * fields. Handing well-formed structured data to a model to have it read back
 * out would be slower, cost money, spend the org's AI budget, and be wrong
 * some of the time — for no gain over reading the fields. The AI in this flow
 * is the screening questions and scoring criteria the wizard already writes
 * from the description this produces.
 *
 * Four things have no structured source and are read off the rendered page:
 * FINN's "Ansettelsesform" and "Heltid/Deltid" chips (which are far more
 * specific than schema.org's employment type — see `mapNorwegianJobType`),
 * "Hjemmekontor", "Antall stillinger", and the advertiser's logo. All four are
 * best-effort by construction: when FINN's markup moves, those fields come back
 * empty, the employment type falls back to the JSON-LD, and everything else
 * still imports.
 *
 * ## On fetching FINN
 *
 * FINN's robots.txt and terms prohibit automated *crawling* and systematic use.
 * This is neither: one page, fetched only when a signed-in recruiter pastes its
 * link, in the normal case the ad that recruiter published themselves. The
 * request identifies itself honestly as Reqcore rather than impersonating a
 * browser, and the endpoint is rate limited. If FINN ever wants this stopped,
 * the honest user agent is what lets them find us and block us.
 */
import { finnAdUrl, isFinnHostname, isFinnImageHostname } from '../../shared/finn-import'
import { normalizeDescriptionMarkdown } from '../../shared/job-description'
import { OPENINGS_MAX, SALARY_UNITS, type JobType, type SalaryUnit } from '../../shared/job-types'
import { decodeHtmlEntities, htmlToMarkdown } from './htmlToMarkdown'
import { resolvePlaceInCountry } from './geo/search'

const FETCH_TIMEOUT_MS = 12_000

/** Ad pages measure ~360 KB. The cap is headroom, not a target. */
const MAX_RESPONSE_BYTES = 4_000_000

/**
 * FINN redirects its legacy ad URLs. The canonical one we build should not, but
 * a small budget means a future redirect does not break the feature.
 */
const MAX_REDIRECTS = 3

const USER_AGENT = 'ReqcoreJobImport/1.0 (+https://reqcore.com; one job ad, fetched when a Reqcore user pastes its link)'

/** Why an import could not produce a job. Mapped to a status code at the route. */
export type FinnImportFailure = 'not_found' | 'unavailable' | 'not_a_job_ad'

export class FinnImportError extends Error {
  constructor(readonly reason: FinnImportFailure, message: string) {
    super(message)
    this.name = 'FinnImportError'
  }
}

/**
 * What an ad turns into. Every field is nullable — an ad that states less
 * simply fills in less, and a null means "the ad did not say", which the caller
 * reads as "leave whatever is there alone" rather than "clear it".
 */
export interface FinnJobDraft {
  title: string
  description: string
  locationCity: string | null
  locationRegion: string | null
  locationCountry: string | null
  locationPostalCode: string | null
  type: JobType
  remoteStatus: 'remote' | 'hybrid' | 'onsite' | null
  salaryMin: number | null
  salaryMax: number | null
  salaryCurrency: string | null
  salaryUnit: SalaryUnit | null
  /** The ad's application deadline, ISO `YYYY-MM-DD`, or null. */
  validThrough: string | null
  /** How many people the ad is hiring. Null when it does not say. */
  openings: number | null
  /** For the "imported from" line in the wizard. Not a job field. */
  companyName: string | null
  /**
   * The advertiser's logo on FINN's CDN, or null. Not a job field either — the
   * import route uses it to fill an empty career-page logo slot.
   */
  companyLogoUrl: string | null
}

// ─────────────────────────────────────────────
// Fetching
// ─────────────────────────────────────────────

/**
 * Read a response body with a hard size ceiling.
 *
 * `response.text()` would buy the whole body on the sender's word. That matters
 * more here than on most fetches because the thing on the other end is not
 * ours, and a runaway response would sit in this server's heap.
 */
async function readCapped(response: Response): Promise<string> {
  const body = response.body
  if (!body) return ''

  const reader = body.getReader()
  const decoder = new TextDecoder('utf-8')
  const chunks: string[] = []
  let bytes = 0

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > MAX_RESPONSE_BYTES) {
        throw new FinnImportError('unavailable', 'The FINN page was larger than we will read.')
      }
      chunks.push(decoder.decode(value, { stream: true }))
    }
  }
  finally {
    reader.cancel().catch(() => {})
  }

  chunks.push(decoder.decode())
  return chunks.join('')
}

/**
 * Fetch one FINN ad page.
 *
 * The URL is built from a validated ad id rather than taken from the user, so
 * the destination is always `www.finn.no` — there is no user-controlled host
 * here to point at anything internal. Redirects are followed by hand so that
 * stays true across every hop.
 */
async function fetchAdPage(adId: string): Promise<string> {
  let url = finnAdUrl(adId)

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const response = await fetch(url, {
      redirect: 'manual',
      headers: {
        'User-Agent': USER_AGENT,
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'nb-NO,nb;q=0.9,en;q=0.8',
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    }).catch(() => {
      throw new FinnImportError('unavailable', 'Could not reach FINN.')
    })

    if (response.status >= 300 && response.status < 400) {
      response.body?.cancel().catch(() => {})
      const location = response.headers.get('location')
      if (!location) throw new FinnImportError('unavailable', 'FINN redirected us nowhere.')

      const next = new URL(location, url)
      // A redirect off FINN is not an ad page, whatever else it is.
      if (!isFinnHostname(next.hostname) || !/^https?:$/.test(next.protocol)) {
        throw new FinnImportError('not_found', 'That FINN link does not lead to a job ad.')
      }
      url = next.toString()
      continue
    }

    if (response.status === 404 || response.status === 410) {
      response.body?.cancel().catch(() => {})
      throw new FinnImportError('not_found', 'That ad is no longer on FINN.')
    }
    if (!response.ok) {
      response.body?.cancel().catch(() => {})
      throw new FinnImportError('unavailable', `FINN answered ${response.status}.`)
    }

    return await readCapped(response)
  }

  throw new FinnImportError('unavailable', 'FINN redirected too many times.')
}

/** `readCapped`, for a body that is bytes rather than text. */
async function readCappedBytes(response: Response, maxBytes: number): Promise<Buffer | null> {
  const body = response.body
  if (!body) return null

  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let bytes = 0

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      // Bigger than we would have accepted as an upload. Give up rather than
      // spend the memory finding out how much bigger.
      if (bytes > maxBytes) return null
      chunks.push(value)
    }
  }
  finally {
    reader.cancel().catch(() => {})
  }

  return Buffer.concat(chunks)
}

/**
 * Download one image from FINN's CDN.
 *
 * Best-effort throughout: every failure is a `null`, because the only caller
 * wants a logo if one is going for free and has no business failing a job
 * import over it. The URL comes from `finnImageUrl`, so the host is already on
 * the allowlist; redirects are followed by hand to keep it that way, which is
 * what stops a redirect from turning this into a fetch of somewhere internal.
 */
export async function fetchFinnImage(imageUrl: string, maxBytes: number): Promise<Buffer | null> {
  let url = finnImageUrl(imageUrl)
  if (!url) return null

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const response = await fetch(url, {
      redirect: 'manual',
      headers: { 'User-Agent': USER_AGENT, 'Accept': 'image/*' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    }).catch(() => null)
    if (!response) return null

    if (response.status >= 300 && response.status < 400) {
      response.body?.cancel().catch(() => {})
      const next = finnImageUrl(response.headers.get('location') ?? '', url)
      if (!next) return null
      url = next
      continue
    }

    if (!response.ok) {
      response.body?.cancel().catch(() => {})
      return null
    }

    return await readCappedBytes(response, maxBytes).catch(() => null)
  }

  return null
}

// ─────────────────────────────────────────────
// Reading the page
// ─────────────────────────────────────────────

interface JsonLdJobPosting {
  title?: unknown
  description?: unknown
  employmentType?: unknown
  validThrough?: unknown
  hiringOrganization?: unknown
  jobLocation?: unknown
  baseSalary?: unknown
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

/** Markup out, one line of text back. */
function textOf(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Every object in a JSON-LD document, flattened.
 *
 * FINN wraps its block in an extra `{"script:ld+json": …}` layer, and
 * schema.org allows `@graph` and bare arrays. Walking the whole tree for
 * `@type: JobPosting` costs nothing and survives all three.
 */
function* walkJson(value: unknown): Generator<Record<string, unknown>> {
  if (Array.isArray(value)) {
    for (const item of value) yield* walkJson(item)
    return
  }
  const record = asRecord(value)
  if (!record) return
  yield record
  for (const child of Object.values(record)) yield* walkJson(child)
}

/** The schema.org JobPosting embedded in an ad page, if there is one. */
export function extractJobPostingJsonLd(html: string): JsonLdJobPosting | null {
  const blocks = html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)

  for (const block of blocks) {
    let parsed: unknown
    try {
      parsed = JSON.parse(block[1]!)
    }
    catch {
      // One malformed block does not condemn the page.
      continue
    }

    for (const node of walkJson(parsed)) {
      const type = node['@type']
      const types = Array.isArray(type) ? type : [type]
      if (types.includes('JobPosting')) return node as JsonLdJobPosting
    }
  }

  return null
}

/**
 * One of the labelled facts FINN prints beside and below an ad.
 *
 * The same fact appears in two different shapes on the page — the summary block
 * next to the title and the detail list under the description — and which one
 * an ad uses varies, so both are tried. Best-effort: a null here costs one
 * optional field, never the import.
 */
export function extractFinnFact(html: string, label: string): string | null {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const patterns = [
    // Summary block: <span>Label</span> <strong class="key-info-text">Value</strong>
    new RegExp(`>\\s*${escaped}\\s*</span>\\s*<strong[^>]*>([\\s\\S]{0,160}?)</strong>`, 'i'),
    // Detail list: <li><span class="font-bold">Label<!-- -->:</span> Value</li>
    new RegExp(`>\\s*${escaped}\\s*(?:<!--[^>]*-->)?\\s*:\\s*</span>([\\s\\S]{0,240}?)</li>`, 'i'),
  ]

  for (const pattern of patterns) {
    const value = textOf(html.match(pattern)?.[1] ?? '')
    if (value) return value
  }

  return null
}

/**
 * FINN's employment chips: "Fast stilling ∙ Heltid ∙ Kirkenes".
 *
 * Anchored to the nearest preceding `</h2>` — the ad's own title — so it cannot
 * drift onto some other bulleted line elsewhere on the page.
 */
export function extractFinnEmploymentChips(html: string): { form: string | null, extent: string | null } {
  const notHeading = '(?:(?!</h2>)[\\s\\S])'
  const match = html.match(new RegExp(`</h2>(${notHeading}{0,600}?)∙(${notHeading}{0,200}?)∙`))

  return {
    form: textOf(match?.[1] ?? '') || null,
    extent: textOf(match?.[2] ?? '') || null,
  }
}

/**
 * The width FINN's CDN is asked to render a logo at.
 *
 * Ad pages link the logo at `/dynamic/default/…`, which is whatever the
 * advertiser uploaded — in the sample ads that is a 3000px-wide image for a
 * mark drawn at 56. FINN's own markup builds narrower variants by swapping that
 * one path segment, so asking for one costs nothing and turns a megabyte into
 * about 20 KB. 640 is comfortably above what any of our surfaces draw a logo at.
 */
const LOGO_IMAGE_WIDTH = 640

/**
 * A URL found on an ad page → an image URL this server will fetch, or null.
 *
 * The allowlist is the point: everything else here reads an ad, but a logo has
 * to be downloaded, and the URL comes out of someone else's markup. Only https
 * and only FINN's own hosts get through, so a doctored ad page cannot aim the
 * fetch at an internal address.
 */
export function finnImageUrl(raw: string | null | undefined, base = 'https://www.finn.no'): string | null {
  const value = raw?.trim()
  if (!value) return null

  let url: URL
  try {
    url = new URL(value, base)
  }
  catch {
    return null
  }

  if (url.protocol !== 'https:' || !isFinnImageHostname(url.hostname)) return null

  url.pathname = url.pathname.replace(/^\/dynamic\/(?:default|\d{2,4}w)\//, `/dynamic/${LOGO_IMAGE_WIDTH}w/`)
  return url.toString()
}

/** One attribute off one tag, entity-decoded. */
function attributeOf(tag: string, name: string): string | null {
  const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'))
  const value = match?.[1] ?? match?.[2]
  return value ? decodeHtmlEntities(value).trim() : null
}

/** Whitespace and case folded away, so two alt texts compare as text. */
function foldedText(value: string | null): string | null {
  return value ? value.toLowerCase().replace(/\s+/g, ' ').trim() : null
}

/**
 * The advertiser's own logo on an ad page.
 *
 * Anchored to `alt="<company name> logo"`, which is the alt text FINN writes
 * for the mark beside the ad's title. The anchor has to be that specific
 * because the same markup — `alt="… logo"`, an `images.finncdn.no` src —
 * repeats a dozen times further down the page for the *recommended ads* rail,
 * and every one of those is a different employer. Taking the first logo-shaped
 * image on the page would, for any ad whose advertiser never uploaded a logo,
 * quietly brand the recruiter's career page with a stranger's.
 *
 * Best-effort like the rest of the page scraping: when FINN's markup moves this
 * returns null and the import is exactly what it is today.
 */
export function extractFinnCompanyLogoUrl(html: string, companyName: string | null): string | null {
  const wanted = foldedText(companyName ? `${companyName} logo` : null)
  if (!wanted) return null

  for (const match of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0]
    if (foldedText(attributeOf(tag, 'alt')) !== wanted) continue
    const src = finnImageUrl(attributeOf(tag, 'src'))
    if (src) return src
  }

  return null
}

/**
 * FINN's remote wording → the workplace field.
 *
 * Order is load-bearing: "Ingen hjemmekontor" contains "hjemmekontor", so the
 * negative has to be tested first or every on-site role imports as remote.
 */
export function mapRemoteOption(value: string | null): 'remote' | 'hybrid' | 'onsite' | null {
  if (!value) return null
  const text = value.toLowerCase()

  if (/\bingen\b|\bikke\b/.test(text)) return 'onsite'
  if (/delvis|hybrid|noe\s/.test(text)) return 'hybrid'
  if (/hjemmekontor|hjemmefra|fjernarbeid|remote/.test(text)) return 'remote'
  return null
}

/**
 * FINN's "Ansettelsesform" → a Reqcore job type.
 *
 * This is why the chips are scraped at all. FINN's schema.org `employmentType`
 * flattens every one of these into FULL_TIME / PART_TIME / TEMPORARY, but the
 * Norwegian labour vocabulary FINN prints on the page maps almost one-to-one
 * onto the type list — a vikariat is a `temporary`, a lærlingplass is an
 * `apprenticeship`, a ringevikar is `per_diem` — and getting that right is the
 * difference between a listing that reaches the right searches and one that
 * says "full-time" about a summer job.
 *
 * `Fast` is the only form that carries no information of its own, so it is
 * where the Heltid/Deltid extent decides. Anywhere else the form wins: a
 * part-time vikariat is more usefully `temporary` than `part_time`.
 */
export function mapNorwegianJobType(form: string | null, extent: string | null): JobType | null {
  const text = `${form ?? ''}`.toLowerCase()
  const partTime = /deltid/.test(`${extent ?? ''}`.toLowerCase())

  if (/lærling|laerling|opplæringsstilling/.test(text)) return 'apprenticeship'
  if (/trainee|praktikant|internship|hospitant|lærekandidat/.test(text)) return 'internship'
  if (/frivillig|dugnad/.test(text)) return 'volunteer'
  if (/selvstendig|næringsdrivende|naeringsdrivende|frilans|freelance|oppdragstaker/.test(text)) return 'freelance'
  if (/ringevikar|tilkalling|ekstrahjelp|tilkallingsvikar/.test(text)) return 'per_diem'
  if (/sesong|feriejobb|sommerjobb|sommer/.test(text)) return 'seasonal'
  if (/vikariat|midlertidig/.test(text)) return 'temporary'
  if (/engasjement|prosjekt|åremål|aremal|kontrakt/.test(text)) return 'contract'
  if (/fast/.test(text)) return partTime ? 'part_time' : 'full_time'

  // No recognisable form. The extent alone is still worth something.
  if (partTime) return 'part_time'
  return null
}

/**
 * schema.org `employmentType` → a Reqcore job type. The fallback for when the
 * page's own chips could not be read.
 */
export function mapSchemaEmploymentType(value: unknown): JobType {
  const entries = (Array.isArray(value) ? value : [value])
    .map(entry => asString(entry)?.toUpperCase().replace(/[\s-]/g, '_'))
    .filter((entry): entry is string => !!entry)

  if (entries.some(entry => entry === 'INTERN' || entry === 'INTERNSHIP')) return 'internship'
  if (entries.includes('VOLUNTEER')) return 'volunteer'
  if (entries.includes('PER_DIEM')) return 'per_diem'
  if (entries.includes('CONTRACTOR')) return 'freelance'
  if (entries.includes('TEMPORARY')) return 'temporary'
  if (entries.includes('PART_TIME')) return 'part_time'
  return 'full_time'
}

/** `YYYY-MM-DD` from an ISO date or datetime, or null for anything else. */
function isoDate(value: unknown): string | null {
  const raw = asString(value)
  if (!raw) return null
  const parsed = new Date(raw)
  if (Number.isNaN(parsed.getTime())) return null
  return parsed.toISOString().slice(0, 10)
}

/**
 * How FINN says "there is no deadline, apply now".
 *
 * `løpende` also catches `fortløpende`, and the accentless spellings are there
 * because the phrase reaches us through whatever the advertiser typed.
 */
const NO_FIXED_DEADLINE = /snarest|l(ø|o)pende|ingen frist|snart som mulig|asap/i

/**
 * A Norwegian date as FINN prints it: `20.09.2026`, or `7.9.2026` unpadded.
 *
 * Day-first, which is why this is parsed by hand rather than handed to `Date` —
 * `new Date('7.9.2026')` reads it as 9 July in an American locale. The
 * round-trip check rejects the dates that do not exist: `Date` would silently
 * roll `31.02.2026` over into March.
 */
export function parseNorwegianDate(value: string | null | undefined): string | null {
  const match = value?.match(/\b(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})\b/)
  if (!match) return null

  const [, day, month, year] = match
  const iso = `${year}-${month!.padStart(2, '0')}-${day!.padStart(2, '0')}`
  const parsed = new Date(`${iso}T00:00:00Z`)

  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso ? iso : null
}

/**
 * The ad's søknadsfrist, or null when it does not set one.
 *
 * "Snarest" is a deadline field with no deadline in it, and it is what a large
 * share of Norwegian ads say. Importing it as anything other than empty would
 * invent a date the advertiser deliberately did not give — so the page's own
 * wording gets a veto here, ahead of the structured data. In practice FINN
 * already leaves `validThrough` null for those ads, but that is FINN's
 * behaviour rather than a promise, and this file should not depend on it.
 *
 * Beyond the veto the structured date wins, because it needs no locale guess.
 * The page date is only a fallback for an ad that prints a frist without
 * publishing one.
 */
export function resolveApplicationDeadline(
  html: string,
  jsonLdValidThrough: unknown,
  now: Date,
): string | null {
  const printed = extractFinnFact(html, 'Søknadsfrist')
  if (printed && NO_FIXED_DEADLINE.test(printed)) return null

  const deadline = isoDate(jsonLdValidThrough) ?? parseNorwegianDate(printed)
  if (!deadline) return null

  // A deadline that has already passed belongs to the ad's first run, not to
  // the role being opened now — and carrying it over would block publishing
  // with an error pointing at a field the recruiter never filled in.
  //
  // Compared at the end of the day, not the start: "apply by 18 September" is
  // still open on 18 September, which is the same reading the wizard applies.
  return new Date(`${deadline}T23:59:59.999Z`).getTime() > now.getTime() ? deadline : null
}

/** "2 stillinger" → 2. */
function parseOpenings(value: string | null): number | null {
  const digits = value?.match(/\d{1,5}/)?.[0]
  if (!digits) return null
  const openings = Number(digits)
  return openings >= 1 && openings <= OPENINGS_MAX ? openings : null
}

/**
 * The ad's pay range, when it states one.
 *
 * Norwegian ads rarely do, so this is written to give up quietly rather than to
 * squeeze a number out of every posting. An unsupported period drops the whole
 * range: a rate relabelled to the wrong unit is a worse listing than one with
 * no pay on it at all.
 */
function mapSalary(value: unknown): Pick<FinnJobDraft, 'salaryMin' | 'salaryMax' | 'salaryCurrency' | 'salaryUnit'> {
  const empty = { salaryMin: null, salaryMax: null, salaryCurrency: null, salaryUnit: null }

  const salary = asRecord(value)
  if (!salary) return empty

  const amount = asRecord(salary.value)
  const currency = asString(salary.currency)?.toUpperCase()
  const unit = asString(amount?.unitText)?.toUpperCase()

  if (!amount || !currency || !/^[A-Z]{3}$/.test(currency)) return empty
  if (!unit || !(SALARY_UNITS as readonly string[]).includes(unit)) return empty

  const toAmount = (raw: unknown): number | null => {
    const parsed = typeof raw === 'number' ? raw : Number(asString(raw))
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null
  }

  const single = toAmount(amount.value)
  const min = toAmount(amount.minValue) ?? single
  const max = toAmount(amount.maxValue) ?? single
  if (min === null && max === null) return empty

  return { salaryMin: min, salaryMax: max, salaryCurrency: currency, salaryUnit: unit as SalaryUnit }
}

/**
 * The ad's address → the structured location the job board feed indexes on.
 *
 * The city is looked up in the bundled GeoNames dataset so it comes back with
 * its region and the canonical spelling the location picker would have given.
 * Without that step an imported role and a hand-picked one would place
 * differently in the career page's location filter, which groups on the derived
 * display string. An unknown city keeps the ad's own text: it is still the
 * right city, it just carries no region.
 */
function mapLocation(value: unknown): Pick<FinnJobDraft, 'locationCity' | 'locationRegion' | 'locationCountry' | 'locationPostalCode'> {
  const empty = { locationCity: null, locationRegion: null, locationCountry: null, locationPostalCode: null }

  const place = Array.isArray(value) ? value[0] : value
  const address = asRecord(asRecord(place)?.address)
  if (!address) return empty

  const rawCountry = asString(address.addressCountry)
    ?? asString(asRecord(address.addressCountry)?.name)
  const country = rawCountry && /^[A-Za-z]{2}$/.test(rawCountry) ? rawCountry.toUpperCase() : null
  // Without a country the parts are unplaceable, and a postal code on its own
  // only mis-pins the listing — the same rule the create endpoint applies.
  if (!country) return empty

  const city = asString(address.addressLocality)
  const resolved = city ? resolvePlaceInCountry(city, country) : null

  return {
    locationCity: (resolved?.city ?? city)?.slice(0, 120) ?? null,
    locationRegion: (resolved?.region ?? asString(address.addressRegion))?.slice(0, 120) ?? null,
    locationCountry: country,
    locationPostalCode: asString(address.postalCode)?.slice(0, 12) ?? null,
  }
}

/**
 * An ad page → the job fields it fills.
 *
 * Exported separately from the fetch so it can be tested against saved pages
 * without going near the network.
 */
export function parseFinnAdPage(html: string, now: Date = new Date()): FinnJobDraft {
  const posting = extractJobPostingJsonLd(html)
  if (!posting) {
    throw new FinnImportError('not_a_job_ad', 'That FINN page is not a job ad we can read.')
  }

  const title = asString(posting.title)
  if (!title) {
    throw new FinnImportError('not_a_job_ad', 'That FINN ad has no job title.')
  }

  const chips = extractFinnEmploymentChips(html)
  const companyName = asString(asRecord(posting.hiringOrganization)?.name)

  return {
    title: title.slice(0, 200),
    description: normalizeDescriptionMarkdown(htmlToMarkdown(asString(posting.description))).slice(0, 100_000),
    ...mapLocation(posting.jobLocation),
    type: mapNorwegianJobType(chips.form, chips.extent) ?? mapSchemaEmploymentType(posting.employmentType),
    remoteStatus: mapRemoteOption(
      extractFinnFact(html, 'Hjemmekontor') ?? extractFinnFact(html, 'Mulighet for hjemmekontor'),
    ),
    ...mapSalary(posting.baseSalary),
    validThrough: resolveApplicationDeadline(html, posting.validThrough, now),
    openings: parseOpenings(extractFinnFact(html, 'Antall stillinger')),
    companyName,
    companyLogoUrl: extractFinnCompanyLogoUrl(html, companyName),
  }
}

/** Fetch a FINN ad and map it to job fields. */
export async function importFinnJobAd(adId: string): Promise<FinnJobDraft> {
  return parseFinnAdPage(await fetchAdPage(adId))
}
