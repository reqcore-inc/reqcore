import { sourceChannelLabel } from '~~/shared/source-channels'

/**
 * Source-channel labels for the dashboard.
 *
 * Most channels are product names (LinkedIn, Indeed, Jooble…) and stay as they
 * are in every locale. Only the generic ones below are real words that need
 * translating; anything else falls back to `sourceChannelLabel`.
 */
const TRANSLATED_CHANNELS = new Set([
  'referral',
  'career_site',
  'email',
  'event',
  'agency',
  'direct',
  'other',
  'custom',
])

export function useSourceChannelLabels() {
  const { t } = useI18n()

  function channelLabel(channel: string): string {
    if (TRANSLATED_CHANNELS.has(channel)) return t(`dashboard.sourceChannels.${channel}`)
    return sourceChannelLabel(channel)
  }

  return { channelLabel }
}
