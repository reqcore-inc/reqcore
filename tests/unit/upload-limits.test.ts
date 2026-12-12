import { describe, expect, it } from 'vitest'
import {
  DEFAULT_UPLOAD_LIMIT_MB,
  MAX_UPLOAD_LIMIT_MB,
  effectiveUploadLimitMb,
} from '../../shared/upload-limits'
import { tierHasFeature } from '../../shared/billing'

describe('effectiveUploadLimitMb', () => {
  it('holds Free to the default whatever is stored', () => {
    expect(effectiveUploadLimitMb('free', 100)).toBe(DEFAULT_UPLOAD_LIMIT_MB)
    expect(effectiveUploadLimitMb('free', null)).toBe(DEFAULT_UPLOAD_LIMIT_MB)
  })

  it('honours the setting on paid plans', () => {
    expect(effectiveUploadLimitMb('solo', 50)).toBe(50)
    expect(effectiveUploadLimitMb('team', 100)).toBe(100)
    expect(effectiveUploadLimitMb('agency', 5)).toBe(5)
  })

  it('falls back to the default when nothing is stored', () => {
    expect(effectiveUploadLimitMb('team', null)).toBe(DEFAULT_UPLOAD_LIMIT_MB)
  })

  it('never exceeds the ceiling', () => {
    expect(effectiveUploadLimitMb('agency', 5000)).toBe(MAX_UPLOAD_LIMIT_MB)
  })

  it('applies the setting on a billing-disabled (self-hosted) install', () => {
    expect(effectiveUploadLimitMb('free', 80, true)).toBe(80)
  })

  it('is a paid feature', () => {
    expect(tierHasFeature('free', 'customUploadLimit')).toBe(false)
    expect(tierHasFeature('solo', 'customUploadLimit')).toBe(true)
  })
})
