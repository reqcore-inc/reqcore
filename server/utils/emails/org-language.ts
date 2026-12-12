import { eq } from 'drizzle-orm'
import { careerPage } from '../../database/schema'
import { DEFAULT_CONTENT_LANGUAGE, type ContentLanguage } from '../../../shared/content-language'

/**
 * The language an organization writes to candidates in.
 *
 * Read from the career page rather than passed down from the request: these
 * emails go out from cron jobs (the talent-bank reminder) and from public
 * endpoints hit by someone other than the recipient (the referral invite), so
 * the request locale — where there is one at all — belongs to the wrong person.
 *
 * Falls back to English when the org has never chosen one, which is what these
 * emails did unconditionally before this existed.
 */
export async function orgContentLanguage(organizationId: string): Promise<ContentLanguage> {
  return (await chosenOrgContentLanguage(organizationId)) ?? DEFAULT_CONTENT_LANGUAGE
}

/**
 * The same value, but `null` when the organization has never chosen one.
 *
 * The column is nullable and no row is created until someone touches the
 * career page, so "unset" is the common state for a young workspace — and a
 * caller that is seeding candidate-facing prose (the open application's form
 * and auto-reply) wants to know the difference. English-because-unset is a
 * guess, and there is usually a better one to hand: the language of the
 * dashboard the admin is clicking the button in.
 */
export async function chosenOrgContentLanguage(organizationId: string): Promise<ContentLanguage | null> {
  const row = await db.query.careerPage.findFirst({
    where: eq(careerPage.organizationId, organizationId),
    columns: { contentLanguage: true },
  })
  return row?.contentLanguage ?? null
}
