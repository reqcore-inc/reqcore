/**
 * Premium job page content model.
 *
 * The `premium` design (see shared/job-page-design.ts) used to be a fixed
 * sequence — photo hero, description, the org's company story, the application
 * form. This turns everything below the hero into an ordered, editable section
 * list, built from the same typed sections as the career page so one renderer,
 * one inspector and one set of schemas serve both builders.
 *
 * Two sections are the page's anchors and are always present:
 *
 *  - `description` — the role's own description, pinned first. Its text is not
 *    edited here; it belongs to the job.
 *  - `form` — the application form, pinned last. A candidate who scrolls to the
 *    bottom must always land on it.
 *
 * Anything between them is free and opt-in: the career page's "about" story
 * (`company`), text and photos (`about`), a gallery, a video, values, numbers,
 * benefits, team voices, a closing call to action.
 *
 * Isomorphic — read by the Nitro API (validation, the public payload), the
 * public page and the builder — so it stays free of framework imports.
 */

import {
  CAREER_LIMITS,
  CAREER_SECTION_META,
  createSection,
  sectionTypesForScope,
  type CareerSection,
  type CareerSectionOf,
  type CareerSectionType,
} from './career-site'

/** Section types the job page builder offers. */
export const JOB_PAGE_SECTION_TYPES: CareerSectionType[] = sectionTypesForScope('job')

/** Pinned first: the role's description sits directly under the hero. */
export const JOB_PAGE_FIRST_SECTION: CareerSectionType = 'description'
/** Pinned last: the form is what the page is for. */
export const JOB_PAGE_LAST_SECTION: CareerSectionType = 'form'

/** Sections a job page may hold, including the three anchors. */
export const JOB_PAGE_MAX_SECTIONS = CAREER_LIMITS.maxSections

/**
 * A section the page gets without anyone having placed it, under a fixed id.
 *
 * `createSection` mints a random id, which is right in the builder but wrong
 * here: a job that has never been through the builder is resolved on the
 * server for the HTML and again for the client payload (localized routes load
 * a separate `_payload.json`), and two different ids for the same section made
 * Vue report a hydration mismatch on every /nb/jobs/... page. The anchors are
 * single per page, so the type alone identifies them.
 */
function defaultSection<K extends CareerSectionType>(type: K, orgName: string): CareerSectionOf<K> {
  return { ...createSection(type, orgName), id: `job-default-${type}` }
}

/**
 * What a job page shows before anyone opens the builder: the role and the way
 * to apply, nothing else. The company story is one click away in the builder,
 * but a job page that has never been edited should not lead with an "about us"
 * the org has not written for this role.
 */
export function buildDefaultJobPageSections(orgName = ''): CareerSection[] {
  return [
    defaultSection('description', orgName),
    defaultSection('form', orgName),
  ]
}

/**
 * Structural rules the builder enforces, mirrored by the server schema:
 * career-only sections dropped, exactly one description (first), exactly one
 * form (last), one company block at most, and the form always visible.
 *
 * Also backfills fields added after a section was first saved — stored JSON
 * from before the change lacks them and the editor binds to them directly.
 */
export function normalizeJobPageSections(input: CareerSection[], orgName = ''): CareerSection[] {
  const sections = input.filter((s) => (CAREER_SECTION_META[s.type].scope ?? 'both') !== 'career')

  for (const s of sections) {
    if ((s.type === 'stats' || s.type === 'testimonials') && typeof s.data.intro !== 'string') {
      s.data.intro = ''
    }
    if (s.type === 'about' && s.data.align !== 'center') {
      s.data.align = 'left'
    }
    if (s.type === 'form' && typeof s.data.buttonLabel !== 'string') {
      s.data.buttonLabel = ''
    }
  }

  const takeOne = (type: CareerSectionType) => {
    const found = sections.filter((s) => s.type === type)
    return found[0] ?? defaultSection(type, orgName)
  }

  const description = takeOne('description')
  const form = takeOne('form')
  // The form is the page's purpose — hiding it would leave a job nobody can apply to.
  form.visible = true

  const seen = new Set<CareerSectionType>()
  const middle = sections.filter((s) => {
    if (s.type === 'description' || s.type === 'form') return false
    // `company` is single; a duplicate would render the same story twice.
    if (CAREER_SECTION_META[s.type].single) {
      if (seen.has(s.type)) return false
      seen.add(s.type)
    }
    return true
  })

  return [description, ...middle, form].slice(0, JOB_PAGE_MAX_SECTIONS)
}

/**
 * The sections to render: what the builder saved, or the default sequence for
 * a job that has never been customized.
 */
export function resolveJobPageSections(
  stored: CareerSection[] | null | undefined,
  orgName = '',
): CareerSection[] {
  if (stored && stored.length) return normalizeJobPageSections(stored, orgName)
  return buildDefaultJobPageSections(orgName)
}

/** True when a section can be dragged, hidden or removed in the job builder. */
export function isJobPageAnchor(type: CareerSectionType): boolean {
  return type === JOB_PAGE_FIRST_SECTION || type === JOB_PAGE_LAST_SECTION
}
