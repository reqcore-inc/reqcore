import { z } from 'zod'
import {
  REFERRAL_ATTRIBUTION_DAYS_MAX,
  REFERRAL_ATTRIBUTION_DAYS_MIN,
  REFERRAL_REWARD_DELAY_DAYS_MAX,
  REFERRAL_REWARD_DELAY_DAYS_MIN,
  REFERRAL_REWARD_STATUSES,
  REFERRAL_STATUSES,
} from '~~/shared/referrals'

// ─────────────────────────────────────────────
// Employee referral validation schemas
// ─────────────────────────────────────────────

const emailSchema = z.string().trim().toLowerCase().email('A valid email address is required').max(320)

export const referralIdParamSchema = z.object({ id: z.string().min(1) })

/** Enrolling an employee in the programme */
export const createReferrerSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(200),
  email: emailSchema,
  department: z.string().trim().max(120).optional(),
  /** Mail them their portal link straight away */
  sendInvite: z.boolean().default(true),
})

export const updateReferrerSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  department: z.string().trim().max(120).nullable().optional(),
  isActive: z.boolean().optional(),
  /**
   * Invalidate every portal link previously mailed to this person. The offboarding
   * switch — separate from `isActive` so an employee can be paused and resumed
   * without their link changing.
   */
  rotateToken: z.boolean().optional(),
}).refine(
  value => Object.keys(value).length > 0,
  { message: 'Nothing to update' },
)

export const referrerQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  search: z.string().trim().max(200).optional(),
  isActive: z.enum(['true', 'false']).optional().transform(v => v === undefined ? undefined : v === 'true'),
})

export const referralQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  status: z.enum(REFERRAL_STATUSES).optional(),
  rewardStatus: z.enum(REFERRAL_REWARD_STATUSES).optional(),
  referrerId: z.string().min(1).optional(),
  jobId: z.string().min(1).optional(),
})

/**
 * Recruiter-side edits. Status is intentionally absent: it is derived from the
 * application's pipeline stage (server/utils/referrals.ts), and letting it be
 * set by hand would let the employee-facing view disagree with the pipeline.
 */
export const updateReferralSchema = z.object({
  rewardStatus: z.enum(REFERRAL_REWARD_STATUSES).optional(),
  rewardAmount: z.number().int().min(0).max(100_000_000).nullable().optional(),
  rewardCurrency: z.string().trim().length(3).toUpperCase().nullable().optional(),
  rewardNote: z.string().trim().max(2000).nullable().optional(),
}).refine(
  value => Object.keys(value).length > 0,
  { message: 'Nothing to update' },
)

export const referralSettingsSchema = z.object({
  enabled: z.boolean().optional(),
  attributionDays: z.number().int().min(REFERRAL_ATTRIBUTION_DAYS_MIN).max(REFERRAL_ATTRIBUTION_DAYS_MAX).optional(),
  rewardDelayDays: z.number().int().min(REFERRAL_REWARD_DELAY_DAYS_MIN).max(REFERRAL_REWARD_DELAY_DAYS_MAX).optional(),
  rewardAmount: z.number().int().min(0).max(100_000_000).nullable().optional(),
  rewardCurrency: z.string().trim().length(3).toUpperCase().nullable().optional(),
  terms: z.string().trim().max(5000).nullable().optional(),
})

// ── Public portal ────────────────────────────

export const portalTokenQuerySchema = z.object({
  token: z.string().min(1, 'Missing token').max(2000),
})

/**
 * A referral submitted from the portal.
 *
 * Deliberately small. No CV upload, no free-form fields beyond the pitch: the
 * employee hands over enough to send one email, and the referred person decides
 * for themselves whether to become an applicant.
 */
export const submitReferralSchema = z.object({
  token: z.string().min(1).max(2000),
  jobId: z.string().min(1).optional(),
  firstName: z.string().trim().min(1, 'First name is required').max(100),
  lastName: z.string().trim().min(1, 'Last name is required').max(100),
  email: emailSchema,
  phone: z.string().trim().max(50).optional(),
  relationship: z.string().trim().max(200).optional(),
  note: z.string().trim().max(2000).optional(),
})
