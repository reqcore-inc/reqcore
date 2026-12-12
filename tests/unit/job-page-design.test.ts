import { describe, expect, it } from 'vitest'
import {
  DEFAULT_JOB_PAGE_DESIGN,
  JOB_PAGE_DESIGNS,
  JOB_HERO_TITLE_WIDTH,
  clampHeroPosition,
  clampHeroTitleWidth,
  resolveJobHeroImage,
} from '../../shared/job-page-design'
import { createJobSchema, updateJobSchema } from '../../server/utils/schemas/job'

describe('job page design', () => {
  it('defaults to the classic layout every existing job already has', () => {
    expect(DEFAULT_JOB_PAGE_DESIGN).toBe('classic')
    expect(JOB_PAGE_DESIGNS).toEqual(['classic', 'premium'])
  })

  it('prefers the job photo, then the career banner, then nothing', () => {
    const jobHero = { url: '/job.webp', position: 20 }
    const siteBanner = { url: '/banner.webp', position: 70 }

    expect(resolveJobHeroImage({ jobHero, siteBanner })).toEqual({ url: '/job.webp', position: 20, source: 'job' })
    expect(resolveJobHeroImage({ jobHero: null, siteBanner })).toEqual({ url: '/banner.webp', position: 70, source: 'site' })
    expect(resolveJobHeroImage({ jobHero: undefined, siteBanner: null })).toBeNull()
  })

  it('clamps the focal point into the 0–100 range the CSS expects', () => {
    expect(clampHeroPosition(undefined)).toBe(50)
    expect(clampHeroPosition(Number.NaN)).toBe(50)
    expect(clampHeroPosition(-10)).toBe(0)
    expect(clampHeroPosition(140)).toBe(100)
    expect(clampHeroPosition(33.6)).toBe(34)
    expect(resolveJobHeroImage({ jobHero: { url: '/x', position: 500 }, siteBanner: null })?.position).toBe(100)
  })

  it('validates the design fields on a job PATCH', () => {
    expect(updateJobSchema.parse({ pageDesign: 'premium' }).pageDesign).toBe('premium')
    expect(updateJobSchema.parse({ heroAssetId: null }).heroAssetId).toBeNull()
    expect(updateJobSchema.parse({ heroAssetId: '2d6b6a2e-8a54-4a0d-9d3c-7b0f4a1a1f10' }).heroAssetId)
      .toBe('2d6b6a2e-8a54-4a0d-9d3c-7b0f4a1a1f10')
    expect(updateJobSchema.parse({ heroPosition: 0 }).heroPosition).toBe(0)

    expect(updateJobSchema.safeParse({ pageDesign: 'fancy' }).success).toBe(false)
    expect(updateJobSchema.safeParse({ heroAssetId: 'not-a-uuid' }).success).toBe(false)
    expect(updateJobSchema.safeParse({ heroPosition: 101 }).success).toBe(false)
    expect(updateJobSchema.safeParse({ heroPosition: 12.5 }).success).toBe(false)
  })

  it('accepts a page design when creating a job and defaults to classic', () => {
    expect(createJobSchema.parse({ title: 'Designer', pageDesign: 'premium' }).pageDesign).toBe('premium')
    expect(createJobSchema.parse({ title: 'Designer' }).pageDesign).toBe('classic')
    expect(createJobSchema.safeParse({ title: 'Designer', pageDesign: 'fancy' }).success).toBe(false)
  })
})

describe('clampHeroTitleWidth', () => {
  it('defaults wide, so a long programme name is not squeezed', () => {
    expect(clampHeroTitleWidth(null)).toBe(JOB_HERO_TITLE_WIDTH.default)
    expect(clampHeroTitleWidth(undefined)).toBe(JOB_HERO_TITLE_WIDTH.default)
    expect(JOB_HERO_TITLE_WIDTH.default).toBeGreaterThan(48) // wider than the old max-w-3xl
  })

  it('keeps a stored value inside the slider range', () => {
    expect(clampHeroTitleWidth(5)).toBe(JOB_HERO_TITLE_WIDTH.min)
    expect(clampHeroTitleWidth(500)).toBe(JOB_HERO_TITLE_WIDTH.max)
    expect(clampHeroTitleWidth(44.4)).toBe(44)
  })
})
