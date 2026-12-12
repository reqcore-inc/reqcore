import { describe, expect, it } from 'vitest'
import {
  MAX_BUCKETS,
  bucketKey,
  bucketKeys,
  bucketUnit,
  percentChange,
  rangeWindow,
  startOfBucket,
  zeroFilledBuckets,
} from '../../shared/application-analytics'

const utc = (iso: string) => new Date(iso)

describe('bucketUnit', () => {
  it('keeps every range between roughly 7 and 30 columns', () => {
    expect(bucketUnit('7d')).toBe('day')
    expect(bucketUnit('30d')).toBe('day')
    expect(bucketUnit('90d')).toBe('week')
    expect(bucketUnit('all')).toBe('month')
  })
})

describe('startOfBucket', () => {
  it('truncates to UTC midnight for days', () => {
    expect(startOfBucket(utc('2026-09-06T23:45:00Z'), 'day').toISOString())
      .toBe('2026-09-06T00:00:00.000Z')
  })

  it('starts weeks on Monday, like date_trunc', () => {
    // 2026-09-06 is a Sunday: it belongs to the week that opened on Monday the 31st.
    expect(bucketKey(utc('2026-09-06T12:00:00Z'), 'week')).toBe('2026-08-31')
    expect(bucketKey(utc('2026-08-31T00:00:00Z'), 'week')).toBe('2026-08-31')
    expect(bucketKey(utc('2026-09-07T00:00:00Z'), 'week')).toBe('2026-09-07')
  })

  it('truncates to the first of the month', () => {
    expect(bucketKey(utc('2026-09-30T22:00:00Z'), 'month')).toBe('2026-09-01')
  })

  it('does not shift a late-evening timestamp into the next day', () => {
    // The failure this guards: reading a UTC timestamp in a local zone moves
    // rows near midnight into the neighbouring bucket.
    expect(bucketKey(utc('2026-09-06T23:59:59Z'), 'day')).toBe('2026-09-06')
    expect(bucketKey(utc('2026-09-07T00:00:01Z'), 'day')).toBe('2026-09-07')
  })
})

describe('bucketKeys', () => {
  it('returns a gap-free daily series, both ends inclusive', () => {
    expect(bucketKeys(utc('2026-09-01T09:00:00Z'), utc('2026-09-04T18:00:00Z'), 'day'))
      .toEqual(['2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04'])
  })

  it('steps weeks by seven days from the Monday of the first week', () => {
    expect(bucketKeys(utc('2026-09-02T00:00:00Z'), utc('2026-09-20T00:00:00Z'), 'week'))
      .toEqual(['2026-08-31', '2026-09-07', '2026-09-14'])
  })

  it('rolls over year boundaries by month', () => {
    expect(bucketKeys(utc('2026-11-15T00:00:00Z'), utc('2027-02-02T00:00:00Z'), 'month'))
      .toEqual(['2026-11-01', '2026-12-01', '2027-01-01', '2027-02-01'])
  })

  it('yields a single bucket when both ends fall in it', () => {
    expect(bucketKeys(utc('2026-09-06T01:00:00Z'), utc('2026-09-06T23:00:00Z'), 'day'))
      .toEqual(['2026-09-06'])
  })

  it('caps a long history and keeps the recent end', () => {
    const keys = bucketKeys(utc('1990-01-01T00:00:00Z'), utc('2026-09-06T00:00:00Z'), 'day')
    expect(keys).toHaveLength(MAX_BUCKETS)
    expect(keys.at(-1)).toBe('2026-09-06')
  })
})

describe('zeroFilledBuckets', () => {
  it('draws the empty buckets Postgres never returns', () => {
    expect(zeroFilledBuckets(['2026-09-01', '2026-09-02', '2026-09-03'], { '2026-09-01': 4, '2026-09-03': 2 }))
      .toEqual([
        { key: '2026-09-01', count: 4 },
        { key: '2026-09-02', count: 0 },
        { key: '2026-09-03', count: 2 },
      ])
  })

  it('coerces the strings a count column can come back as', () => {
    expect(zeroFilledBuckets(['2026-09-01'], { '2026-09-01': '7' as unknown as number }))
      .toEqual([{ key: '2026-09-01', count: 7 }])
  })
})

describe('rangeWindow', () => {
  it('puts the comparison window immediately before, at the same length', () => {
    const now = utc('2026-09-06T12:00:00Z')
    const { from, previousFrom } = rangeWindow('30d', now)
    expect(from?.toISOString()).toBe('2026-08-07T12:00:00.000Z')
    expect(previousFrom?.toISOString()).toBe('2026-07-08T12:00:00.000Z')
    expect(from!.getTime() - previousFrom!.getTime()).toBe(now.getTime() - from!.getTime())
  })

  it('has no window at all for the lifetime range', () => {
    expect(rangeWindow('all', utc('2026-09-06T12:00:00Z')))
      .toEqual({ from: null, previousFrom: null })
  })
})

describe('percentChange', () => {
  it('rounds to whole percent in both directions', () => {
    expect(percentChange(120, 100)).toBe(20)
    expect(percentChange(70, 100)).toBe(-30)
    expect(percentChange(1, 3)).toBe(-67)
  })

  it('reports no change rather than an infinite one when the period before was empty', () => {
    expect(percentChange(5, 0)).toBeNull()
    expect(percentChange(0, 0)).toBeNull()
  })
})
