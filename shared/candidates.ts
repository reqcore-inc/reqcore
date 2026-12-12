import type { AnonymousMarkers } from './anonymous-screening'
import type { PropertyEntry } from './properties'
import type { TalentBankStatus } from './talent-bank'

/**
 * Extends {@link AnonymousMarkers}: while blind first-pass screening is on and
 * none of this candidate's applications have been shortlisted, `anonymized` is
 * true and the identifying fields below carry the alias rather than the person
 * — `firstName` is `#P4K7Q`, `lastName` is empty, `email` is empty, and
 * `gender`/`dateOfBirth`/`phone` are null. See shared/anonymous-screening.ts.
 */
export interface CandidateDetail extends AnonymousMarkers {
  id: string
  firstName: string
  lastName: string
  displayName: string | null
  email: string
  phone: string | null
  gender: 'male' | 'female' | 'other' | 'prefer_not_to_say' | null
  dateOfBirth: string | null
  quickNotes: string | null
  createdAt: string
  updatedAt: string
  applications: Array<{
    id: string
    /** Pipeline stage key — see shared/pipeline-stages.ts. */
    status: string
    createdAt: string
    job: { id: string; title: string }
  }>
  documents: Array<{
    id: string
    type: 'resume' | 'cover_letter' | 'other'
    originalFilename: string
    mimeType: string
    createdAt: string
    parsed: boolean
  }>
  properties: PropertyEntry[]
  talentBank: {
    status: TalentBankStatus
    expiresAt: string | null
  }
  retention:
    | { enabled: false }
    | {
        enabled: true
        status: 'active' | 'expiring' | 'expired' | 'exempt'
        expiresAt: string
        quarantinedAt: string | null
        scheduledPurgeAt: string | null
      }
}
