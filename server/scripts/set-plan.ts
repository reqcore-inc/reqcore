/**
 * Put an organization on a billing tier from the terminal — the scripted twin
 * of the dev plan switcher on the billing page (server/utils/billing/plan-switcher.ts).
 * Useful for seeding a tier before an e2e run, or when the org you want to move
 * isn't the one you're signed into.
 *
 * Usage:
 *   npm run plan:set -- <org-slug-or-id> <free|solo|team|scale|grandfathered|agency>
 *   npm run plan:set -- reqcore-demo team
 *   npm run plan:set -- reqcore-demo solo --packs=1
 *
 * `--packs=N` provisions N role packs on top of the tier's cap — the add-on sold
 * to a customer who needs a fourth (or thirteenth) open role but not the tier
 * above. Sizes are per tier (+3 on Start, +6 on Team) and two packs is the
 * ceiling; see ROLE_PACK_SIZE in shared/billing.ts.
 *
 * Runs against DATABASE_URL. A non-local database is a deliberate act (a Railway
 * PR environment's proxy host, say), so it must be confirmed with --yes.
 */
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { and, eq, isNull, or } from 'drizzle-orm'
import * as schema from '../database/schema'
import {
  ACTIVE_ROLE_LIMITS,
  activeRoleLimitForTier,
  MAX_ROLE_PACKS,
  ROLE_PACK_SIZE,
  type BillingTier,
} from '../../shared/billing'

const processWithLoadEnv = process as NodeJS.Process & { loadEnvFile?: (path?: string) => void }
if (!process.env.DATABASE_URL && typeof processWithLoadEnv.loadEnvFile === 'function') {
  try { processWithLoadEnv.loadEnvFile('.env') } catch {}
}

const TIERS = Object.keys(ACTIVE_ROLE_LIMITS) as BillingTier[]
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', 'postgres', 'db'])

const args = process.argv.slice(2)
const confirmed = args.includes('--yes')
const [orgRef, tierArg] = args.filter(arg => !arg.startsWith('--'))

const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL) {
  console.error('DATABASE_URL is required.')
  process.exit(1)
}

if (!orgRef || !tierArg || !TIERS.includes(tierArg as BillingTier)) {
  console.error(`Usage: npm run plan:set -- <org-slug-or-id> <${TIERS.join('|')}> [--packs=N] [--yes]`)
  process.exit(1)
}
const tier = tierArg as BillingTier

const packsArg = args.find(arg => arg.startsWith('--packs='))?.split('=')[1]
const packs = packsArg === undefined ? 0 : Number(packsArg)
if (!Number.isInteger(packs) || packs < 0 || packs > MAX_ROLE_PACKS) {
  console.error(`--packs must be a whole number between 0 and ${MAX_ROLE_PACKS}.`)
  process.exit(1)
}
const packSize = ROLE_PACK_SIZE[tier] ?? 0
if (packs > 0 && packSize === 0) {
  console.error(
    `"${tier}" does not sell role packs. Packs exist to bridge Start → Team and Team → Enterprise; `
    + 'Free converts by upgrading and Enterprise is already unlimited.',
  )
  process.exit(1)
}
const extraRoleSlots = packs * packSize

const host = new URL(DATABASE_URL).hostname
if (!LOCAL_HOSTS.has(host) && !confirmed) {
  console.error(
    `Refusing to change plans on a non-local database (${host}).\n`
    + 'Re-run with --yes if that is really where you want to write. Never point this at production.',
  )
  process.exit(1)
}

const client = postgres(DATABASE_URL, { max: 1 })
const db = drizzle(client, { schema })

async function main() {
  const [org] = await db
    .select({ id: schema.organization.id, name: schema.organization.name })
    .from(schema.organization)
    .where(or(eq(schema.organization.slug, orgRef!), eq(schema.organization.id, orgRef!)))
    .limit(1)

  if (!org) {
    console.error(`No organization matched "${orgRef}" (tried slug and id).`)
    process.exit(1)
  }

  // Replace every non-Stripe entitlement row, exactly like setOrgDevPlan: a
  // leftover row would make the resolved tier depend on row order.
  await db
    .delete(schema.subscription)
    .where(and(
      eq(schema.subscription.referenceId, org.id),
      isNull(schema.subscription.stripeSubscriptionId),
    ))

  if (tier !== 'free') {
    const now = new Date()
    await db.insert(schema.subscription).values({
      id: `devplan_${org.id}`,
      plan: tier,
      referenceId: org.id,
      status: 'active',
      periodStart: now,
      periodEnd: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
      cancelAtPeriodEnd: false,
      billingInterval: 'month',
      extraRoleSlots,
    })
  }

  const roleLimit = activeRoleLimitForTier(tier, extraRoleSlots)
  const packNote = extraRoleSlots > 0
    ? ` with ${packs} role pack${packs === 1 ? '' : 's'} (+${extraRoleSlots})`
    : ''
  console.log(`${org.name} is now on "${tier}"${packNote} — ${roleLimit} open roles at a time.`)
}

main()
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
  .finally(() => client.end())
