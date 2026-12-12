import { z } from 'zod'
import { FOUNDER_PLAN_TIERS, MAX_PILOT_DAYS } from '../founder-workspaces'

const email = z.string().trim().toLowerCase().pipe(z.email().max(254))

/** null = open-ended plan; a number = pilot length in days. */
const pilotDays = z.number().int().min(1).max(MAX_PILOT_DAYS).nullable()

export const founderPlanSchema = z.object({
  tier: z.enum(FOUNDER_PLAN_TIERS),
  pilotDays,
})

export const founderInviteSchema = z.object({
  email,
  role: z.enum(['admin', 'member']).default('admin'),
  resend: z.boolean().default(false),
})

export const founderHandoverSchema = z.object({
  email,
})

export const founderCreateWorkspaceSchema = z.object({
  name: z.string().trim().min(2).max(100),
  slug: z.string().trim().toLowerCase().min(2).max(60).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and dashes'),
  tier: z.enum(FOUNDER_PLAN_TIERS).default('solo'),
  pilotDays: pilotDays.default(30),
  inviteEmail: email.optional(),
})
