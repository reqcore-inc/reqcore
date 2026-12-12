/**
 * A career page is not live until the org publishes it.
 *
 * It used to be live from the moment the org existed: `enabled` defaulted to
 * true and every read fell back to true when no `career_page` row had been
 * written yet, so a brand-new org had a public page — its name, its logo, and
 * any role it opened — before anyone had opened the builder. Signing up is not
 * the same as publishing, so the default is off and the publish endpoint is
 * what turns the page on.
 *
 * The fallbacks are the fragile half: `config?.enabled ?? true` reads as
 * harmless defaulting, and one of them left anywhere puts an unpublished page
 * back online. Hence the sweep.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '../..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

/** Every place that resolves "is this page live" from a possibly-missing row. */
const FALLBACK_SITES = [
  'server/utils/careerPage.ts',
  'server/api/career-page/index.get.ts',
  'server/api/career-page/index.put.ts',
  'server/api/public/jobs/[slug].get.ts',
  'server/api/public/career-page/[slug]/team/[handle]/avatar.get.ts',
  'server/api/jobs/[id]/promote.get.ts',
  'server/api/member-profile/index.get.ts',
  'app/composables/useCareerPage.ts',
  'app/pages/dashboard/settings/career-page.vue',
]

describe('career page is off until published', () => {
  it('defaults the column to false', () => {
    expect(read('server/database/schema/app.ts'))
      .toMatch(/enabled: boolean\('enabled'\)\.notNull\(\)\.default\(false\)/)
  })

  it('never treats a missing row as live', () => {
    for (const file of FALLBACK_SITES) {
      expect(read(file), `${file} falls back to live`).not.toMatch(/enabled\s*\?\?\s*true/)
      expect(read(file), `${file} falls back to live`).not.toMatch(/enabled === false/)
    }
  })

  it('publishing is what puts the page online', () => {
    const publish = read('server/api/career-page/publish.post.ts')
    expect(publish).toMatch(/enabled: true/)
    // Only the first publish flips the switch: an org that took its page down
    // on purpose keeps it down while it edits and republishes.
    expect(publish).toMatch(/case when .*publishedAt.* is null then true else/)
  })

  it('saving settings does not silently publish', () => {
    // The row is also created by a slug edit, a logo upload or an autosaved
    // draft. None of those are a decision to go live.
    expect(read('server/api/career-page/index.put.ts')).toMatch(/enabled: body\.enabled \?\? false/)
  })

  it('keeps the pages that are already live, live', () => {
    // Flipping the fallback without this backfill takes down every org that
    // never touched its career page — they were being served one implicitly.
    const migration = read('server/database/migrations/0098_career_page_off_by_default.sql')
    expect(migration).toMatch(/INSERT INTO "career_page"/)
    expect(migration).toMatch(/WHERE NOT EXISTS/)
    expect(migration).toMatch(/ALTER COLUMN "enabled" SET DEFAULT false/)
  })
})
