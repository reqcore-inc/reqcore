import { describe, expect, it } from 'vitest'
import {
  FEED_JOB_TYPE,
  JOB_TYPES,
  JOB_TYPE_LABELS,
  SCHEMA_ORG_EMPLOYMENT_TYPE,
  feedJobType,
  isJobType,
  schemaOrgEmploymentType,
} from '../../shared/job-types'

// Google's documented employmentType vocabulary.
const GOOGLE_EMPLOYMENT_TYPES = new Set(['FULL_TIME', 'PART_TIME', 'CONTRACTOR', 'TEMPORARY', 'INTERN', 'VOLUNTEER', 'PER_DIEM', 'OTHER'])
// The <jobtype> values the XML aggregators sort on.
const FEED_TYPES = new Set(['fulltime', 'parttime', 'contract', 'temporary', 'internship'])

describe('job types', () => {
  it('gives every type a label and both board mappings', () => {
    for (const type of JOB_TYPES) {
      expect(JOB_TYPE_LABELS[type]).toBeTruthy()
      expect(GOOGLE_EMPLOYMENT_TYPES.has(SCHEMA_ORG_EMPLOYMENT_TYPE[type])).toBe(true)
      expect(FEED_TYPES.has(FEED_JOB_TYPE[type])).toBe(true)
    }
  })

  it('never sends OTHER to Google for a type we define', () => {
    // OTHER is "unknown" to Google, which buries the listing. Every type we
    // let a recruiter pick has a real category.
    for (const type of JOB_TYPES) {
      expect(schemaOrgEmploymentType(type)).not.toBe('OTHER')
    }
  })

  it('folds the specialised types into the nearest board category', () => {
    expect(schemaOrgEmploymentType('seasonal')).toBe('TEMPORARY')
    expect(schemaOrgEmploymentType('freelance')).toBe('CONTRACTOR')
    expect(schemaOrgEmploymentType('apprenticeship')).toBe('INTERN')
    expect(feedJobType('seasonal')).toBe('temporary')
    expect(feedJobType('per_diem')).toBe('parttime')
  })

  it('degrades safely for a value it does not know', () => {
    // A row written by an older or newer build must still produce a listing.
    expect(schemaOrgEmploymentType('gig')).toBe('OTHER')
    expect(feedJobType('gig')).toBe('fulltime')
    expect(isJobType('gig')).toBe(false)
    expect(isJobType('apprenticeship')).toBe(true)
  })
})
