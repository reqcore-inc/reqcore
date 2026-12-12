/**
 * ─────────────────────────────────────────────
 * Open applications ("åpen søknad") — single source of truth
 * ─────────────────────────────────────────────
 *
 * An open application is a permanently open, unadvertised way onto an
 * organization's career page: "we are not posting a role you fit right now,
 * but tell us what you do and we will come back to you when we are." In
 * Norway this is the *åpen søknad*, and it is the one thing Finn structurally
 * cannot offer — a posting nobody paid for does not exist there.
 *
 * The whole feature is modelled as a special JOB rather than a parallel
 * candidate intake. Everything a recruiter needs already hangs off an
 * application plus a job: the form and its questions, automation rules, the
 * Art. 13 privacy notice, the talent-bank consent, documents, source
 * attribution, the pipeline, AI runs, messaging. A second path for
 * "candidates without a job" would have to re-earn every one of those. So the
 * open application is `job.kind = 'open_application'`: one per organization,
 * always open, no closing date, its own form and its own pipeline.
 *
 * What makes it different from a role is what it must be kept OUT of:
 *
 *  - the public board, the career page's roles list, the sitemap and the
 *    aggregator feed — it is not a vacancy, and
 *  - the JobPosting structured data, because Google rejects JobPosting markup
 *    for anything that is not a specific opening. Structured-data penalties
 *    are judged per domain, so one bad posting would cost the indexing of
 *    every real role on it.
 *
 * And what makes it different legally: a normal application is processed to
 * take pre-contractual steps at the candidate's own request (Art. 6(1)(b)).
 * An open application has no recruitment behind it, so that basis is not
 * available and consent (Art. 6(1)(a)) is the only one left. That is why the
 * talent-bank opt-in, optional everywhere else, is REQUIRED here: without it
 * there would be no lawful basis for holding the CV at all. Retention then
 * anchors on consent expiry and the existing renewal reminder carries it.
 */

import type { ContentLanguage } from './content-language'

// ─── Job kind ────────────────────────────────────────────────────

/**
 * What a `job` row is for.
 *
 *  - `role`: an actual vacancy. Everything the product has always done.
 *  - `open_application`: the org's always-open speculative application.
 */
export const JOB_KINDS = ['role', 'open_application'] as const
export type JobKind = (typeof JOB_KINDS)[number]

export function isOpenApplicationJob(job: { kind?: JobKind | string | null } | null | undefined): boolean {
  return job?.kind === 'open_application'
}

/**
 * Whether a job belongs on candidate-facing listing surfaces: the public
 * board, the career page's roles list, the sitemap, the aggregator feed.
 *
 * An open application is reachable — it has a page and an apply form, that is
 * the point — but it is never *listed*, because a list of vacancies that
 * contains a non-vacancy is wrong on every surface that reads it.
 */
export function isListableJobKind(job: { kind?: JobKind | string | null }): boolean {
  return !isOpenApplicationJob(job)
}

// ─── The provisioned job ─────────────────────────────────────────

/** Slug suffix for the org's open-application job, e.g. `acme-open-application`. */
export const OPEN_APPLICATION_SLUG_SUFFIX = 'open-application'

/**
 * Default copy for a freshly provisioned open application, per content
 * language.
 *
 * Written for the candidate, not the recruiter — it is what someone reads on
 * the apply page before deciding to hand over a CV, and the organization can
 * rewrite every word of it afterwards in the normal job editor.
 *
 * Translated rather than left in English with a note to change it. What this
 * button provisions is candidate-facing prose: a job title, a form, the areas
 * on it and the reply that goes back. Seeding a Norwegian care home's career
 * page with "Operations / Customer service / Skilled trades" and an English
 * auto-reply does not read as a default waiting to be edited, it reads as a
 * product that is not for them — and the auto-reply goes out to real people
 * before anyone notices.
 *
 * Which language is asked of the organization, not of the browser: see
 * shared/content-language.ts for why those are different questions.
 */
export interface OpenApplicationCopy {
  /** The job row's title and description. */
  jobTitle: string
  jobDescription: string
  /** Starter areas of interest. */
  areas: readonly string[]
  /** Labels for the three provisioned form questions. */
  questions: Record<
    keyof typeof OPEN_APPLICATION_QUESTION_KEYS,
    { label: string, description: string }
  >
  /** The auto-acknowledgement, used whenever the org has not written its own. */
  ack: { subject: string, body: string }
  /** Name of the generated routing rule, e.g. `Route: Sales`. */
  routeRuleName: (area: string) => string
}

const enCopy: OpenApplicationCopy = {
  jobTitle: 'Open application',
  jobDescription: `Not seeing a role that fits? We would still like to hear from you.

Tell us what kind of work you are looking for and leave your CV. We keep it on file, and when we open a role in that area we look here first — you hear from us before the job goes anywhere else.

**What happens next**
- We read every open application.
- If there is something for you now, we get in touch.
- If not, you stay on file and we contact you when a matching role opens.
- You can withdraw at any time using the link in the email we send you.`,
  areas: [
    'Operations',
    'Customer service',
    'Sales',
    'Administration',
    'Skilled trades',
    'Logistics and transport',
    'Healthcare and care',
  ],
  questions: {
    areas: {
      label: 'What kind of work are you looking for?',
      description: 'Choose everything that fits. We use this to tell you when a matching role opens.',
    },
    location: {
      label: 'Where can you work?',
      description: 'A town or region is enough.',
    },
    startDate: {
      label: 'Earliest start date',
      description: 'Leave blank if you are flexible.',
    },
  },
  ack: {
    subject: 'We have your open application, {{candidateFirstName}}',
    body: `Hi {{candidateFirstName}},

Thank you for your open application to {{organizationName}}. We have it, and a person will read it.

You told us you are interested in: {{areas}}

Here is what happens now. We review open applications and come back to you within {{responseDays}} days, whether or not we have something for you at the moment. If we do not, we keep your application on file for {{retentionMonths}} months and contact you as soon as a role opens in one of the areas you chose — usually before it is advertised anywhere else.

You can ask us to remove your details at any time using the link in the separate email confirming what we keep and for how long.

Best regards,
{{organizationName}}`,
  },
  routeRuleName: area => `Route: ${area}`,
}

const nbCopy: OpenApplicationCopy = {
  jobTitle: 'Åpen søknad',
  jobDescription: `Finner du ingen stilling som passer? Vi vil gjerne høre fra deg likevel.

Fortell oss hva slags arbeid du ser etter, og legg ved CV-en din. Vi tar vare på den, og når vi lyser ut noe innenfor det området, ser vi her først — du hører fra oss før stillingen går ut noe annet sted.

**Slik går det videre**
- Vi leser hver eneste åpne søknad.
- Passer noe hos oss nå, tar vi kontakt.
- Gjør det ikke det, blir du liggende hos oss, og vi kontakter deg når vi lyser ut noe som passer.
- Du kan trekke søknaden når som helst med lenken i e-posten vi sender deg.`,
  areas: [
    'Drift',
    'Kundeservice',
    'Salg',
    'Administrasjon',
    'Fag og håndverk',
    'Logistikk og transport',
    'Helse og omsorg',
  ],
  questions: {
    areas: {
      label: 'Hva slags arbeid ser du etter?',
      description: 'Velg alt som passer. Vi bruker dette til å si fra når vi lyser ut noe som passer for deg.',
    },
    location: {
      label: 'Hvor kan du jobbe?',
      description: 'Et sted eller en region holder.',
    },
    startDate: {
      label: 'Tidligste oppstart',
      description: 'La stå tomt hvis du er fleksibel.',
    },
  },
  ack: {
    subject: 'Vi har fått den åpne søknaden din, {{candidateFirstName}}',
    body: `Hei {{candidateFirstName}},

Takk for den åpne søknaden din til {{organizationName}}. Vi har mottatt den, og et menneske kommer til å lese den.

Du oppga at du er interessert i: {{areas}}

Slik går det videre. Vi går gjennom åpne søknader og kommer tilbake til deg innen {{responseDays}} dager, uansett om vi har noe til deg akkurat nå. Har vi ikke det, oppbevarer vi søknaden i {{retentionMonths}} måneder og tar kontakt så snart vi lyser ut noe innenfor et av områdene du valgte — som regel før stillingen er annonsert noe annet sted.

Du kan når som helst be oss slette opplysningene dine med lenken i den separate e-posten som bekrefter hva vi lagrer og hvor lenge.

Med vennlig hilsen
{{organizationName}}`,
  },
  routeRuleName: area => `Ruting: ${area}`,
}

/**
 * Every language this feature can be provisioned in.
 *
 * Partial on purpose, and the same shape the candidate email catalogue uses:
 * a language with no entry falls back to English rather than being refused,
 * so adding a UI locale never breaks provisioning.
 */
export const OPEN_APPLICATION_COPY: Partial<Record<ContentLanguage, OpenApplicationCopy>> = {
  en: enCopy,
  nb: nbCopy,
}

/** Provisioning copy for a content language, falling back to English. */
export function openApplicationCopy(language: ContentLanguage | null | undefined): OpenApplicationCopy {
  return (language && OPEN_APPLICATION_COPY[language]) || enCopy
}

/**
 * English provisioning copy, kept as a named export because it is also the
 * fallback every other language resolves to.
 */
export const OPEN_APPLICATION_DEFAULTS = {
  title: enCopy.jobTitle,
  description: enCopy.jobDescription,
} as const

/**
 * The three questions an open application asks beyond name, email and CV.
 *
 * Short on purpose. There is no vacancy to screen against, so every extra
 * field is friction bought with nothing: the only things a recruiter can
 * actually act on months later are *what work do you want*, *where can you do
 * it* and *when could you start*. Everything else is in the CV.
 *
 * They are provisioned as ordinary `job_question` rows, which is what makes
 * the rest of the product work on them for free — the form renderer, the
 * response storage, the automation-rule builder (an area question is a
 * `multi_select`, so `includes_any` is already there) and the candidate
 * detail view. `key` marks them as system-provisioned so this module can find
 * them again; the recruiter still edits their labels and options normally.
 */
export const OPEN_APPLICATION_QUESTION_KEYS = {
  areas: 'open_application_areas',
  location: 'open_application_location',
  startDate: 'open_application_start_date',
} as const

export type OpenApplicationQuestionKey =
  (typeof OPEN_APPLICATION_QUESTION_KEYS)[keyof typeof OPEN_APPLICATION_QUESTION_KEYS]

/**
 * Starter areas of interest, in the org's own language. Generic enough to be
 * recognisable to a care home, a haulier, a workshop and a shop chain — the
 * businesses that hire the same handful of roles over and over and are the
 * natural buyers here. The organization replaces them with its own role
 * families on the settings page; these exist so the feature is usable the
 * minute it is switched on rather than after a configuration exercise.
 */
export const DEFAULT_OPEN_APPLICATION_AREAS = enCopy.areas

export const OPEN_APPLICATION_LIMITS = {
  /** Areas are a picker, not a taxonomy: past this nobody reads the list. */
  maxAreas: 24,
  areaLength: 60,
  /** Days-until-reply promise shown to the candidate. */
  responseDaysMin: 1,
  responseDaysMax: 180,
  ackSubject: 200,
  ackBody: 4000,
  /** How many open applicants one publish may alert. A cap, not a page. */
  maxAlertsPerJob: 500,
} as const

/** Default "we will get back to you within N days" promise. */
export const OPEN_APPLICATION_DEFAULT_RESPONSE_DAYS = 14

// ─── Areas ───────────────────────────────────────────────────────

/**
 * Normalize an area list: trimmed, deduplicated case-insensitively, empties
 * dropped, capped. Used on both sides of the wire so the settings form and
 * the endpoint agree on what the org actually configured.
 */
export function normalizeAreas(input: readonly string[] | null | undefined): string[] {
  if (!input) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of input) {
    const value = String(raw ?? '').trim().slice(0, OPEN_APPLICATION_LIMITS.areaLength)
    if (!value) continue
    const fold = value.toLowerCase()
    if (seen.has(fold)) continue
    seen.add(fold)
    out.push(value)
    if (out.length >= OPEN_APPLICATION_LIMITS.maxAreas) break
  }
  return out
}

/**
 * Whether a role belongs to an area an open applicant asked about.
 *
 * Two ways to be true, and the order matters:
 *
 *  1. The recruiter tagged the role with an area (`job.areaOfInterest`). That
 *     is an explicit statement and nothing should second-guess it.
 *  2. Nobody tagged it, so fall back to looking for the area's significant
 *     words in the role's title and department. This is what keeps the
 *     feature working for an org that never fills the new field in: "Logistikk
 *     og transport" matches "Lagermedarbeider logistikk".
 *
 * The fallback is a substring match, so it only fires when the areas and the
 * job titles are written in the same language — which is the normal case,
 * since both are the same organization's words. An org that names its areas in
 * English and posts in Norwegian gets no fallback matches and should tag its
 * roles. That is the right failure: matching nothing costs a recruiter one
 * dropdown, while matching loosely across languages would email every open
 * applicant about every role, which is how a consented audience learns to
 * ignore you.
 */
export function jobMatchesArea(
  job: { areaOfInterest?: string | null, title?: string | null, department?: string | null },
  area: string,
): boolean {
  const target = area.trim().toLowerCase()
  if (!target) return false

  const tagged = job.areaOfInterest?.trim().toLowerCase()
  if (tagged) return tagged === target

  const haystack = ` ${(job.title ?? '').toLowerCase()} ${(job.department ?? '').toLowerCase()} `
  // Match on the area's significant words rather than the whole label, so
  // "Logistics and transport" is not required to appear verbatim.
  const words = target.split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 4)
  if (!words.length) return haystack.includes(target)
  return words.some(word => haystack.includes(word))
}

/** The areas of a candidate's open application that this job matches. */
export function matchingAreas(
  job: { areaOfInterest?: string | null, title?: string | null, department?: string | null },
  candidateAreas: readonly string[],
): string[] {
  return candidateAreas.filter(area => jobMatchesArea(job, area))
}

// ─── Auto-acknowledgement ────────────────────────────────────────

/**
 * The reply an open applicant gets within seconds of submitting.
 *
 * This is not a nicety. An open application goes into a pipeline with no
 * closing date and no scheduled decision, so without a reply the candidate
 * has no idea whether anyone received it, and the organization has quietly
 * recreated the CV-in-an-inbox problem it bought this to fix. The default
 * text therefore commits to two specifics the recruiter can be held to and
 * the candidate can act on: when they will hear back, and how long the data
 * is kept.
 *
 * Placeholders are the same `{{...}}` convention the interview templates use.
 */
export const OPEN_APPLICATION_ACK_PLACEHOLDERS = [
  'candidateFirstName',
  'candidateName',
  'organizationName',
  'areas',
  'responseDays',
  'retentionMonths',
] as const

export const OPEN_APPLICATION_ACK_DEFAULT = enCopy.ack

/** Fill `{{placeholder}}` slots. Unknown placeholders are left alone. */
export function renderAckTemplate(
  template: string,
  values: Partial<Record<(typeof OPEN_APPLICATION_ACK_PLACEHOLDERS)[number], string>>,
): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, name: string) => {
    const value = (values as Record<string, string | undefined>)[name]
    return value === undefined ? match : value
  })
}
