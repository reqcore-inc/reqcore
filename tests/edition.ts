import { existsSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..')

/** Whether this checkout has the Enterprise Edition layer (the private repo does; the public Community Edition doesn't). */
export const hasEnterpriseLayer = existsSync(join(root, 'ee', 'nuxt.config.ts'))

/**
 * Drop `ee/` paths when the Enterprise layer is absent, so a source-level test
 * that covers core and Enterprise files alike also runs in the Community
 * Edition, where it checks the core files only.
 */
export function inThisEdition(paths: readonly string[]): string[] {
  return paths.filter(path => hasEnterpriseLayer || !path.startsWith('ee/'))
}
