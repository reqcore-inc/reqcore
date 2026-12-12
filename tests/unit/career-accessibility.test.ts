/**
 * Guards for the two Level-A failures the career pages shipped with.
 *
 * WCAG 2.1 AA is legally binding for Norwegian public-facing web solutions
 * through forskrift om universell utforming av IKT-løsninger § 4, and Tilsynet
 * for universell utforming av ikt can order rectification with tvangsmulkt, so
 * these are regressions worth failing a build over rather than style notes.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { altFromFileName, resolveAssetAlt } from '../../server/utils/careerPage'
import { careerAssetUpdateSchema } from '../../server/utils/schemas/careerPage'
import { CAREER_LIMITS } from '../../shared/career-site'

const root = join(__dirname, '../..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('WCAG 1.1.1 — image alt text', () => {
  it('prefers the author’s description over the filename', () => {
    expect(resolveAssetAlt('Two engineers pairing at a whiteboard', 'IMG_4821.jpg'))
      .toBe('Two engineers pairing at a whiteboard')
  })

  it('treats an empty string as "decorative", not as "unset"', () => {
    // The distinction is the whole point: `||` here would read "IMG 4821" aloud
    // to the very user who asked for the image to be skipped.
    expect(resolveAssetAlt('', 'IMG_4821.jpg')).toBe('')
    expect(resolveAssetAlt(null, 'IMG_4821.jpg')).toBe('IMG 4821')
  })

  it('still derives something from the filename when nothing was written', () => {
    expect(altFromFileName('team-offsite_2026.webp')).toBe('team offsite 2026')
  })

  it('accepts a description, an empty string, and an explicit clear', () => {
    expect(careerAssetUpdateSchema.parse({ alt: 'A description' }).alt).toBe('A description')
    expect(careerAssetUpdateSchema.parse({ alt: '' }).alt).toBe('')
    expect(careerAssetUpdateSchema.parse({ alt: null }).alt).toBeNull()
    // Trimmed, so a cleared field cannot become a " " that announces a blank.
    expect(careerAssetUpdateSchema.parse({ alt: '   ' }).alt).toBe('')
    expect(() => careerAssetUpdateSchema.parse({ alt: 'x'.repeat(CAREER_LIMITS.alt + 1) })).toThrow()
  })

  it('stores alt on the asset so one description covers every placement', () => {
    // Per-asset rather than per-section: the same photo means the same thing in
    // the gallery, the about block and a testimonial, and asking three times is
    // how you end up with three filenames.
    expect(read('server/database/schema/app.ts')).toMatch(/alt: text\('alt'\)/)
    expect(read('server/utils/careerPage.ts')).toMatch(/alt: resolveAssetAlt\(r\.alt, r\.fileName\)/)
  })

  it('no longer derives public alt text from the filename alone', () => {
    for (const file of [
      'server/utils/careerPage.ts',
      'server/api/career-page/index.get.ts',
    ]) {
      expect(read(file), `${file} still uses the filename as alt`)
        .not.toMatch(/alt: altFromFileName\(/)
    }
  })

  it('surfaces missing alt text in the media library', () => {
    const picker = read('app/components/CareerBuilderMediaPicker.vue')
    expect(picker).toMatch(/function needsAlt/)
    expect(picker).toMatch(/altMissing/)
  })
})

describe('WCAG 3.1.1 — page language', () => {
  it('serves the org’s content language, not the UI locale, on candidate pages', () => {
    // `/career/x` renders under the default locale and `/es/career/x` under a
    // prefix, but both serve the same recruiter-authored text.
    for (const page of [
      'app/pages/career/[slug]/index.vue',
      'app/pages/jobs/[slug]/index.vue',
      'app/pages/jobs/[slug]/apply.vue',
      'app/pages/jobs/[slug]/privacy.vue',
      'app/pages/jobs/[slug]/confirmation.vue',
    ]) {
      expect(read(page), `${page} does not declare a content language`)
        .toMatch(/useContentLanguage\(/)
    }
  })

  it('leaves the locale-derived lang in place when the org never chose one', () => {
    // No regression for orgs that have not answered: a wrong guess is itself a
    // 3.1.1 failure, so an unset value must not assert anything.
    const composable = read('app/composables/useContentLanguage.ts')
    expect(composable).toMatch(/value \? \{ htmlAttrs: \{ lang: value \} \} : \{\}/)
  })

  it('emits the tag from the API rather than letting the client guess', () => {
    // The career page and the member profile pages share one identity helper,
    // so the tag is derived in exactly one place and both endpoints spread it.
    expect(read('server/utils/careerPage.ts'))
      .toMatch(/contentLanguageTag\(config\.contentLanguage\)/)
    expect(read('server/api/public/career-page/[slug].get.ts'))
      .toMatch(/resolvePublicCareerIdentity\(resolved\)/)
    expect(read('server/api/public/career-page/[slug]/team/[handle].get.ts'))
      .toMatch(/resolvePublicCareerIdentity\(resolved\)/)
    expect(read('server/api/public/jobs/[slug].get.ts'))
      .toMatch(/contentLanguageTag\(cp\.contentLanguage\)/)
  })

  it('lets an org set the language from the builder', () => {
    expect(read('app/components/CareerBuilderDesignPanel.vue')).toMatch(/onSetContentLanguage/)
    expect(read('server/utils/schemas/careerPage.ts')).toMatch(/contentLanguage: z\.enum\(CONTENT_LANGUAGES\)/)
    expect(read('server/api/career-page/index.put.ts')).toMatch(/contentLanguage: body\.contentLanguage/)
  })
})
