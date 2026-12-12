import { eq } from 'drizzle-orm'
import { orgSettings } from '../database/schema'
import { organization } from '../database/schema/auth'

/**
 * The name an applicant sees in the From line of a message sent from the
 * inbox, single or bulk.
 *
 * A recruiting team writes as a person ("Kari at Acme"), so the sender's own
 * name stays. A grants workspace writes as the funder: an applicant who gets
 * "Joachim Kolle" in their inbox about a grant has no idea who that is, and
 * the reply hint would ask them to answer a stranger. So in grants mode the
 * organization's name is the sender, exactly as award emails already are.
 */
export async function candidateMessageSenderName(
  organizationId: string,
  sender: { name?: string | null, email: string },
): Promise<string> {
  const personal = sender.name?.trim() || sender.email
  const [row] = await db
    .select({ mode: orgSettings.workspaceMode, orgName: organization.name })
    .from(organization)
    .leftJoin(orgSettings, eq(orgSettings.organizationId, organization.id))
    .where(eq(organization.id, organizationId))
    .limit(1)
  if (row?.mode === 'grants' && row.orgName?.trim()) return row.orgName.trim()
  return personal
}

/** Whether the organization runs a grants workspace (grant wording, no job boards, no interviews). */
export async function isGrantsWorkspace(organizationId: string): Promise<boolean> {
  const row = await db.query.orgSettings.findFirst({
    where: eq(orgSettings.organizationId, organizationId),
    columns: { workspaceMode: true },
  })
  return row?.workspaceMode === 'grants'
}
