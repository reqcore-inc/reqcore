import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = process.cwd()
const read = (path: string) => readFileSync(resolve(root, path), 'utf8')

describe('demo account organization isolation', () => {
  it('forces server API auth helpers to reject non-demo active organizations', () => {
    expect(read('server/utils/demoOrg.ts')).toMatch(/export async function assertDemoAccountCanUseOrg/)
    expect(read('server/utils/requireAuth.ts')).toMatch(/assertDemoAccountCanUseOrg\(session\.user\.email,\s*activeOrganizationId\)/)
    expect(read('server/utils/requirePermission.ts')).toMatch(/assertDemoAccountCanUseOrg\(session\.user\.email,\s*activeOrganizationId\)/)
  })

  it('guards Better Auth organization routes for the shared demo identity', () => {
    const authRoute = read('server/api/auth/[...all].ts')

    expect(authRoute).toMatch(/normalizeDemoActiveOrganization/)
    expect(authRoute).toMatch(/filterDemoOrganizationResponse/)
    expect(authRoute).toMatch(/authPath !== '\/organization\/set-active'/)
    expect(authRoute).toMatch(/authPath !== '\/organization\/list'/)
    expect(authRoute).toMatch(/The demo account cannot modify organization memberships or settings/)
  })

  it('keeps the handed-out Norwegian demo login read-only, whatever it has open', () => {
    const shared = read('shared/demo-accounts.ts')
    const guard = read('server/middleware/demo-guard.ts')

    expect(shared).toMatch(/export function isReadOnlyDemoAccountEmail/)
    expect(shared).toMatch(/NORWEGIAN_DEMO_ACCOUNT_EMAIL,\n  \.\.\.NORWEGIAN_DEMO_DISPLAY_MEMBER_EMAILS,/)
    // demo@reqcore.com is the seeded local development login as well, so it
    // must stay out of the always-on list and keep following DEMO_ORG_SLUG.
    expect(shared).not.toMatch(/READ_ONLY_DEMO_ACCOUNT_EMAILS[^]*DEFAULT_DEMO_ACCOUNT_EMAIL/)
    // The guard blocks by identity, not only by configured org slug, so the
    // Norwegian demo stays read-only without DEMO_ORG_SLUG being set.
    expect(guard).toMatch(/isReadOnlyDemoAccountEmail\(session\.user\.email\)/)
    expect(guard).toMatch(/if \(!WRITE_METHODS\.has\(event\.method\)\) return/)
    expect(read('server/utils/demoOrg.ts')).toMatch(/getBuiltInDemoAccountSlugs/)
  })

  it('refuses demo-account auth mutations outside sign-in, sign-out and set-active', () => {
    const authRoute = read('server/api/auth/[...all].ts')

    expect(authRoute).toMatch(/DEMO_ALLOWED_AUTH_MUTATIONS/)
    expect(authRoute).toMatch(/isReadOnlyDemoAccountEmail\(session\.user\.email\)/)
    expect(authRoute).toMatch(/!DEMO_ALLOWED_AUTH_MUTATIONS\.has\(authPath\)/)
    // Password and profile changes must stay out of the allowlist: the demo
    // credentials are public, so anyone could lock everyone else out.
    expect(authRoute).not.toMatch(/'\/change-password'/)
    expect(authRoute).not.toMatch(/'\/update-user'/)
  })

  it('resolves demo workspaces per account so the Norwegian demo keeps its org', () => {
    const demoOrg = read('server/utils/demoOrg.ts')
    const authRoute = read('server/api/auth/[...all].ts')

    expect(demoOrg).toMatch(/export function getDemoAccountSlugs\(email\?: string \| null\)/)
    expect(demoOrg).toMatch(/export async function getDemoAccountOrgIds\(email\?: string \| null\)/)
    expect(authRoute).toMatch(/getDemoAccountOrgIds\(session\.user\.email\)/)
  })

  it('blocks demo users from discovering or joining real organizations', () => {
    expect(read('server/api/org-search/index.get.ts')).toMatch(/isDemoAccountEmail\(session\.user\.email\)/)
    expect(read('server/api/invite-links/accept.post.ts')).toMatch(/The demo account cannot join other organizations/)
    expect(read('server/api/join-requests/index.post.ts')).toMatch(/The demo account cannot request access/)
  })

  it('suppresses the onboarding survey (and its re-prompt banner) for the demo account', () => {
    const surveyGet = read('server/api/onboarding-survey/index.get.ts')

    expect(surveyGet).toMatch(/isDemoAccountEmail\(session\.user\.email\)/)
    expect(surveyGet).toMatch(/return \{ completed: true, required: false \}/)
  })

  it('keeps demo account email notification preferences disabled', () => {
    const seed = read('server/scripts/seed.ts')

    expect(seed).toMatch(/disableDemoEmailNotifications\(userId, existingOrg\.id\)/)
    expect(seed).toMatch(/disableDemoEmailNotifications\(userId, orgId\)/)
    expect(seed).toMatch(/set: \{ channelMode: "off", updatedAt: now \}/)
    expect(read('server/api/notification-preferences/index.get.ts')).toMatch(/isDemoAccountEmail\(session\.user\.email\)/)
    expect(read('server/api/notification-preferences/index.patch.ts')).toMatch(/isDemoAccountEmail\(session\.user\.email\)/)
  })

  it('opens the account upsell before the demo account can write in chat', () => {
    const chatPage = read('app/pages/dashboard/chatbot/[[id]].vue')

    expect(chatPage).toMatch(/@beforeinput="handleDemoChatAttempt"/)
    expect(chatPage).toMatch(/if \(handleDemoChatAttempt\(\)\) return/)
    // The copy itself lives in the locale files now — assert both the wiring
    // and the English source string so neither can be dropped silently.
    expect(chatPage).toMatch(/dashboard\.chatbot\.demoReadOnly/)
    expect(read('i18n/locales/en.json')).toMatch(/Create your own account to start a private workspace/)
  })

  it('directs read-only demo users to create an account instead of self-hosting', () => {
    const previewError = read('server/utils/previewReadOnly.ts')

    expect(previewError).toMatch(/Create your own account/)
    expect(previewError).not.toMatch(/self-host/i)
  })
})
