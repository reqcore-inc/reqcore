import { z } from 'zod'
import { listFounderWorkspaces } from '../../../utils/founder-workspaces'

const querySchema = z.object({
  q: z.string().trim().max(200).optional(),
})

/**
 * GET /api/founder/workspaces?q=
 * Every workspace on the instance with owner, plan, pilot and usage.
 */
export default defineEventHandler(async (event) => {
  const session = await requireFounder(event)
  const { q } = await getValidatedQuery(event, querySchema.parse)
  return await listFounderWorkspaces({ founderUserId: session.user.id, search: q })
})
