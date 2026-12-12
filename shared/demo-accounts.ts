export const DEFAULT_DEMO_ACCOUNT_EMAIL = 'demo@reqcore.com'
export const DEFAULT_DEMO_ORG_SLUG = 'reqcore-demo'
export const NORWEGIAN_DEMO_ACCOUNT_EMAIL = 'demokonto@reqcore.com'
export const NORWEGIAN_DEMO_ORG_SLUG = 'demoorganisasjonen'

export const NORWEGIAN_DEMO_DISPLAY_MEMBER_EMAILS = [
  'demo.hr@reqcore.com',
  'demo.rekrutterer@reqcore.com',
  'demo.ansettendeleder@reqcore.com',
] as const

const BUILT_IN_DEMO_ORG_SLUGS_BY_EMAIL: Readonly<Record<string, readonly string[]>> = {
  [DEFAULT_DEMO_ACCOUNT_EMAIL]: [DEFAULT_DEMO_ORG_SLUG],
  [NORWEGIAN_DEMO_ACCOUNT_EMAIL]: [NORWEGIAN_DEMO_ORG_SLUG],
  ...Object.fromEntries(
    NORWEGIAN_DEMO_DISPLAY_MEMBER_EMAILS.map(email => [email, [NORWEGIAN_DEMO_ORG_SLUG]]),
  ),
}

function normalizeEmail(email: string | null | undefined): string {
  return email?.trim().toLowerCase() ?? ''
}

/**
 * Identifies read-only showcase accounts in one place for both client and
 * server behavior. The configured live-demo email remains supported for
 * self-hosted and preview environments.
 */
export function isDemoAccountEmail(
  email: string | null | undefined,
  configuredDemoEmail?: string | null,
): boolean {
  const normalizedEmail = normalizeEmail(email)
  if (!normalizedEmail) return false

  return Object.prototype.hasOwnProperty.call(BUILT_IN_DEMO_ORG_SLUGS_BY_EMAIL, normalizedEmail)
    || normalizedEmail === normalizeEmail(configuredDemoEmail)
}

export function getBuiltInDemoAccountSlugs(email: string | null | undefined): string[] {
  return [...(BUILT_IN_DEMO_ORG_SLUGS_BY_EMAIL[normalizeEmail(email)] ?? [])]
}

/** Every built-in showcase workspace, independent of runtime configuration. */
export function getBuiltInDemoOrgSlugs(): string[] {
  return [...new Set(Object.values(BUILT_IN_DEMO_ORG_SLUGS_BY_EMAIL).flat())]
}

export function isNorwegianDemoAccountEmail(email: string | null | undefined): boolean {
  return normalizeEmail(email) === NORWEGIAN_DEMO_ACCOUNT_EMAIL
}

const READ_ONLY_DEMO_ACCOUNT_EMAILS: readonly string[] = [
  NORWEGIAN_DEMO_ACCOUNT_EMAIL,
  ...NORWEGIAN_DEMO_DISPLAY_MEMBER_EMAILS,
]

/**
 * Logins that may never write, in any environment.
 *
 * The Norwegian demo workspace is shown to prospects and its password is handed
 * out, so nobody signed in as one of its identities may change the data — or
 * the credentials — that the next demo depends on.
 *
 * The English `demo@reqcore.com` login is deliberately *not* here: it doubles
 * as the seeded local development account, and stays governed by DEMO_ORG_SLUG
 * the way it always has.
 */
export function isReadOnlyDemoAccountEmail(email: string | null | undefined): boolean {
  return READ_ONLY_DEMO_ACCOUNT_EMAILS.includes(normalizeEmail(email))
}
