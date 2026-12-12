import { describe, expect, it } from 'vitest'
import { maskedStageKeys, isRevealStageCandidate, type RevealStageLike } from '../../shared/anonymous-screening'
import {
  acceptAttribute, extensionAllowed, extensionList, formatsForKinds, isAllowedMime, normalizeFileKinds,
  UPLOAD_CHUNK_BYTES, UPLOAD_MAX_CHUNKS,
} from '../../shared/applicant-file-kinds'
import { detectApplicantFileMime } from '../../server/utils/applicant-uploads'
import { DEFAULT_AGREEMENT_TEMPLATE, renderAgreementTemplate, type AgreementMergeValues } from '../../shared/awards'

// The grants pipeline as seeded: inbox, three in-progress stages, the two outcomes.
const stages: RevealStageLike[] = [
  { key: 'new', category: 'new', displayOrder: 0 },
  { key: 'screening', category: 'in_progress', displayOrder: 1 },
  { key: 'interview', category: 'in_progress', displayOrder: 2 },
  { key: 'offer', category: 'in_progress', displayOrder: 3 },
  { key: 'hired', category: 'hired', displayOrder: 4 },
  { key: 'rejected', category: 'rejected', displayOrder: 5 },
]

describe('anonymous screening: choosing where names are revealed', () => {
  it('keeps the original inbox-only rule when no reveal stage is chosen', () => {
    expect(maskedStageKeys(stages, null)).toEqual(['new'])
  })

  it('keeps every review stage blind until the chosen stage (Shortlisted)', () => {
    expect(maskedStageKeys(stages, 'offer')).toEqual(['new', 'screening', 'interview', 'rejected'])
  })

  it('can reveal only at the award', () => {
    expect(maskedStageKeys(stages, 'hired')).toEqual(['new', 'screening', 'interview', 'offer', 'rejected'])
  })

  it('fails closed when the chosen stage no longer exists', () => {
    expect(maskedStageKeys(stages, 'deleted-stage')).toEqual(['new', 'screening', 'interview', 'offer', 'rejected'])
  })

  it('only offers stages on the shared pipeline that lead to a decision', () => {
    expect(isRevealStageCandidate({ category: 'in_progress', jobId: null })).toBe(true)
    expect(isRevealStageCandidate({ category: 'hired', jobId: null })).toBe(true)
    expect(isRevealStageCandidate({ category: 'new', jobId: null })).toBe(false)
    expect(isRevealStageCandidate({ category: 'rejected', jobId: null })).toBe(false)
    expect(isRevealStageCandidate({ category: 'in_progress', jobId: 'job-1' })).toBe(false)
  })
})

describe('file kinds per question', () => {
  it('keeps PDF and Word only when a question never chose', () => {
    expect(extensionList(null)).toBe('PDF, DOC, DOCX')
    expect(acceptAttribute(undefined)).toBe('.pdf,.doc,.docx')
  })

  it('normalizes and orders the chosen kinds', () => {
    expect(normalizeFileKinds(['video', 'bogus', 'images', 'video'])).toEqual(['images', 'video'])
    expect(normalizeFileKinds([])).toBeNull()
  })

  it('accepts what each kind promises', () => {
    expect(isAllowedMime('video/mp4', ['video'])).toBe(true)
    expect(isAllowedMime('video/mp4', ['documents'])).toBe(false)
    expect(isAllowedMime('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ['spreadsheets'])).toBe(true)
    expect(isAllowedMime('audio/mpeg', ['audio'])).toBe(true)
    expect(isAllowedMime('image/png', ['images'])).toBe(true)
    expect(formatsForKinds(['images']).map(f => f.ext)).toContain('jpg')
  })

  it('checks the extension before uploading, aliases included', () => {
    expect(extensionAllowed('photo.JPEG', ['images'])).toBe(true)
    expect(extensionAllowed('pitch.mov', ['documents'])).toBe(false)
  })

  it('fits a 100 MB file into the chunk limits', () => {
    expect(Math.ceil((100 * 1024 * 1024) / UPLOAD_CHUNK_BYTES)).toBeLessThanOrEqual(UPLOAD_MAX_CHUNKS)
    expect(UPLOAD_CHUNK_BYTES).toBeGreaterThanOrEqual(5 * 1024 * 1024) // S3's minimum part size
  })
})

describe('applicant file type detection', () => {
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypisom'), Buffer.from([0, 0, 2, 0]), Buffer.from('isomiso2avc1mp41'), Buffer.alloc(64)])
  const pdf = Buffer.from('%PDF-1.7\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\n')

  it('reads the type from the bytes, not the name', async () => {
    expect(await detectApplicantFileMime(mp4, 'pitch.mp4', ['video'])).toBe('video/mp4')
    expect(await detectApplicantFileMime(mp4, 'pitch.pdf', ['documents'])).toBeNull()
    expect(await detectApplicantFileMime(pdf, 'budget.mp4', ['video'])).toBeNull()
  })

  it('keeps the original rule for questions that never chose', async () => {
    expect(await detectApplicantFileMime(pdf, 'proposal.pdf', null)).toBe('application/pdf')
    expect(await detectApplicantFileMime(mp4, 'pitch.mp4', null)).toBeNull()
  })

  it('accepts plain text formats only when the bytes are text and the extension matches', async () => {
    expect(await detectApplicantFileMime(Buffer.from('item,amount\nlaptops,1200\n'), 'budget.csv', ['spreadsheets'])).toBe('text/csv')
    expect(await detectApplicantFileMime(Buffer.from([0, 1, 2, 3, 0, 5]), 'budget.csv', ['spreadsheets'])).toBeNull()
    expect(await detectApplicantFileMime(Buffer.from('notes'), 'notes.txt', ['spreadsheets'])).toBeNull()
  })
})

describe('grant agreement wording', () => {
  const values = (org: string, name: string): AgreementMergeValues => ({
    recipient_name: name,
    recipient_organization: org,
    organization_name: 'The Calyx Institute',
    program_name: 'Digital Freedom Fund',
    award_title: 'Award',
    amount: '$1,000.00',
    start_date: '', end_date: '', payment_schedule: '', reporting_schedule: '', today: 'today',
  })

  it('names a person applying on their own once, not "X, represented by X"', () => {
    const body = renderAgreementTemplate(DEFAULT_AGREEMENT_TEMPLATE, values('Ada Okafor', 'Ada Okafor'))
    expect(body).toContain('between The Calyx Institute ("the Funder") and Ada Okafor ("the Recipient")')
    expect(body.match(/Ada Okafor/g)).toHaveLength(1)
  })

  it('still names the organization and its representative', () => {
    const body = renderAgreementTemplate(DEFAULT_AGREEMENT_TEMPLATE, values('Open Mesh Bronx Inc.', 'Ada Okafor'))
    expect(body).toContain('Open Mesh Bronx Inc., represented by Ada Okafor')
  })
})
