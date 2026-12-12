/**
 * Guards for the shared design system in app/assets/css/main.css.
 *
 * The app drifted because every file styled its own buttons, inputs and small
 * text. These checks keep the named tokens and shared classes from quietly
 * being re-invented one hand-written class string at a time.
 */
import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { inThisEdition } from '../edition'

const root = join(__dirname, '../..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

function sourceFiles(dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true, recursive: true })
    .filter(e => e.isFile() && /\.(vue|ts)$/.test(e.name))
    .map(e => relative(root, join(e.parentPath, e.name)))
}

const files = inThisEdition(['app', 'ee/app', 'shared']).flatMap(sourceFiles)

describe('small type uses the named tokens', () => {
  it('has no text-[10px] / text-[11px] left (use text-3xs / text-2xs)', () => {
    const offenders = files.filter(f => /text-\[1[01]px\]/.test(read(f)))
    expect(offenders).toEqual([])
  })
})

describe('shared UI primitives', () => {
  const css = read('app/assets/css/main.css')

  it('defines the tokens and classes the app relies on', () => {
    for (const token of ['--text-2xs', '--text-3xs']) expect(css).toContain(token)
    for (const cls of ['btn', 'btn-sm', 'btn-primary', 'btn-secondary', 'btn-ghost', 'btn-danger', 'input', 'field-label', 'card']) {
      expect(css).toMatch(new RegExp(`\\.${cls} \\{`))
    }
  })

  it('keeps the primitives in the components layer so utilities can override them', () => {
    const layer = css.indexOf('@layer components')
    expect(layer).toBeGreaterThan(-1)
    expect(css.indexOf('.btn {')).toBeGreaterThan(layer)
  })
})
