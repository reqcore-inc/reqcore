import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The AGPL core must build without the Enterprise layer: the public Community
 * Edition is this repository minus ee/. A core file that imports from ee/
 * compiles here and breaks there, so this fails first. (CI also builds the
 * real Community tree — see the community-edition job in pr-validation.yml.)
 */
const root = join(__dirname, '..', '..')
const CORE_DIRS = ['app', 'server', 'shared']
const IMPORT_FROM_EE = /(?:from\s+|import\s*\(\s*)['"](?:[^'"]*\/)?ee\/[^'"]*['"]/

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.(?:ts|vue|mjs|js)$/.test(name) ? [path] : []
  })
}

describe('edition boundary', () => {
  it('no core file imports from ee/', () => {
    const offenders = CORE_DIRS
      .flatMap(dir => sourceFiles(join(root, dir)))
      .filter(file => IMPORT_FROM_EE.test(readFileSync(file, 'utf8')))
      .map(file => relative(root, file))
    expect(offenders).toEqual([])
  })

  it('pulls in the Enterprise layer only when it is present', () => {
    const config = readFileSync(join(root, 'nuxt.config.ts'), 'utf8')
    expect(config).toMatch(/extends:\s*hasEnterpriseEdition\s*\?\s*\["\.\/ee"\]\s*:\s*\[\]/)
  })
})
