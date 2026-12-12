import { z } from 'zod'
import { TALENT_BANK_MONTHS_MAX, TALENT_BANK_MONTHS_MIN } from '../../../shared/talent-bank'
import { JOB_VISIBILITY_MODES } from '../../../shared/access'
import { MAX_UPLOAD_LIMIT_MB, MIN_UPLOAD_LIMIT_MB } from '../../../shared/upload-limits'
import { AWARD_LIMITS, CURRENCY_PATTERN, WORKSPACE_MODES } from '../../../shared/awards'

// ─────────────────────────────────────────────
// Org settings validation schemas
// ─────────────────────────────────────────────

const integerFormField = (schema: z.ZodNumber) => z.preprocess(
  value => typeof value === 'string' && value.trim() !== '' ? Number(value) : value,
  schema,
)

export const updateOrgSettingsSchema = z.object({
  nameDisplayFormat: z.enum(['first_last', 'last_first']).optional(),
  dateFormat: z.enum(['mdy', 'dmy', 'ymd']).optional(),
  // ── GDPR retention policy ──
  retentionEnabled: z.boolean().optional(),
  retentionMonths: integerFormField(z.number().int().min(1).max(120)).optional(),
  quarantineDays: integerFormField(z.number().int().min(0).max(365)).optional(),
  // ── Application-form privacy notice ──
  privacyPolicyUrl: z.string().url().max(2000).nullish().or(z.literal('')),
  privacyPolicyText: z.string().max(5000).nullish(),
  privacyContactEmail: z.string().email().max(255).nullish().or(z.literal('')),
  // ── Anonymous first-pass screening ──
  anonymousScreeningEnabled: z.boolean().optional(),
  /** Stage key where names are revealed; null/'' = after the inbox (default). */
  anonymousRevealStageKey: z.string().max(64).nullish().or(z.literal('')),
  // ── Talent bank ──
  talentBankEnabled: z.boolean().optional(),
  talentBankMonths: integerFormField(
    z.number().int().min(TALENT_BANK_MONTHS_MIN).max(TALENT_BANK_MONTHS_MAX),
  ).optional(),
  // ── Job visibility (see shared/access.ts) ──
  jobVisibility: z.enum(JOB_VISIBILITY_MODES).optional(),
  // ── AI-Free mode (see shared/ai-features.ts) ──
  aiFreeMode: z.boolean().optional(),
  livingApplicationsEnabled: z.boolean().optional(),
  // ── Applicant upload limit (see shared/upload-limits.ts); null resets to the default ──
  maxUploadSizeMb: integerFormField(
    z.number().int().min(MIN_UPLOAD_LIMIT_MB).max(MAX_UPLOAD_LIMIT_MB),
  ).nullish(),
  // ── Awards (see shared/awards.ts) ──
  awardsEnabled: z.boolean().optional(),
  workspaceMode: z.enum(WORKSPACE_MODES).optional(),
  awardAgreementTemplate: z.string().max(AWARD_LIMITS.agreementBodyMax).nullish(),
  awardDefaultCurrency: z.string().trim().toUpperCase().regex(CURRENCY_PATTERN).optional(),
})
