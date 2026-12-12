import { and, eq, inArray, sql } from 'drizzle-orm'
import { jobMember, member, user } from '../database/schema'

/**
 * Put org members on a job's hiring team as `interviewer` if they hold no
 * standing there yet. Called when an interview panel is saved, so a panellist
 * can open the candidate they are about to meet without an admin adding them
 * by hand. Never downgrades an existing row; external (non-member) emails are
 * skipped.
 */
export async function ensureInterviewerGrants(input: {
  organizationId: string
  jobId: string
  emails: readonly string[]
  createdById: string | null
}): Promise<void> {
  const emails = [...new Set(input.emails.map(e => e.trim().toLowerCase()).filter(Boolean))]
  if (!emails.length) return

  const members = await db
    .select({ userId: member.userId })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(and(
      eq(member.organizationId, input.organizationId),
      inArray(sql`lower(${user.email})`, emails),
    ))
  if (!members.length) return

  await db
    .insert(jobMember)
    .values(members.map(m => ({
      organizationId: input.organizationId,
      jobId: input.jobId,
      userId: m.userId,
      role: 'interviewer' as const,
      createdById: input.createdById,
    })))
    .onConflictDoNothing({ target: [jobMember.jobId, jobMember.userId], where: sql`user_id is not null` })
}
