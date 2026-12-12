/**
 * Which edition this build is: `ee` with the Enterprise Edition layer (the
 * hosted product and licensed self-hosting), `ce` for the public Community
 * Edition, which is this repository without `ee/`. Fixed at build time by
 * nuxt.config.ts. Use it to hide links to Enterprise screens that don't exist
 * in a Community build; the server enforces nothing with it.
 */
export type Edition = 'ee' | 'ce'

export function useEdition() {
  const edition = (useRuntimeConfig().public.edition === 'ee' ? 'ee' : 'ce') as Edition
  const router = useRouter()

  /**
   * Whether this build has a page at `to`. Enterprise pages are simply absent
   * from a Community build's router, so navigation that links to them filters
   * on this instead of keeping its own list of Enterprise routes.
   */
  const hasPage = (to: string) => router.resolve(to).matched.length > 0

  return { edition, isEnterprise: edition === 'ee', hasPage }
}
