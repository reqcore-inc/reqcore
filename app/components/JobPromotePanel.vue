<script setup lang="ts">
import {
  Globe2, Link2, Copy, Check, ExternalLink, Loader2, Plus, Building2,
  BarChart3, Sparkles, RefreshCw, AlertCircle, Rss,
  Linkedin, Facebook, MessageCircle, Hash, Mail, Languages, Lock } from 'lucide-vue-next'
import { SHARE_LANGUAGES, SHARE_LANGUAGE_AUTO } from '~~/shared/share-languages'

// Tracking links and source analytics are Enterprise Edition features.
const { hasPage, isEnterprise } = useEdition()

const { t } = useI18n()

/**
 * The permanent home for "how do I get applicants for this job?".
 *
 * Rendered both by the create-job wizard's success screen and by the Promote
 * tab. Previously this lived only inside the wizard's local state, so the whole
 * distribution surface vanished the moment the page was refreshed.
 */
const props = defineProps<{
  jobId: string
  /** The wizard renders inside its own card; the tab supplies page chrome. */
  compact?: boolean
}>()

const toast = useToast()
const { track } = useTrack()
const { handlePreviewReadOnlyError } = usePreviewReadOnly()
const localePath = useLocalePath()
const requestUrl = useRequestURL()
const origin = `${requestUrl.protocol}//${requestUrl.host}`

const { data, status, refresh } = await useFetch(`/api/jobs/${props.jobId}/promote`, {
  key: `job-promote-${props.jobId}`,
})

const applicationUrl = computed(() =>
  data.value ? `${origin}/jobs/${data.value.job.slug}` : '',
)
/** An internal role has nothing to promote — no page, no link, no boards. */
const isInternal = computed(() => data.value?.job.visibility === 'internal')
const careerPageUrl = computed(() =>
  data.value?.careerPageSlug ? `${origin}/career/${data.value.careerPageSlug}` : '',
)

/**
 * Whether a candidate following any link on this screen reaches an apply page.
 *
 * Mirrors the public job route: open and not past its deadline. Anything else
 * 404s for the candidate, so the panel leads with that instead of handing out
 * links that go nowhere.
 */
const isLive = computed(() => {
  const j = data.value?.job
  if (!j || j.status !== 'open') return false
  return !j.validThrough || new Date(j.validThrough).getTime() > Date.now()
})

/** The links a recruiter pastes by hand, most specific first. */
const shareLinks = computed(() => {
  const rows = [{
    key: 'direct',
    label: t('dashboard.jobPromote.applicationLink'),
    hint: t('dashboard.jobPromote.applicationLinkHint'),
    url: applicationUrl.value,
    icon: Link2,
    primary: true,
  }]
  if (careerPageUrl.value) {
    rows.push({
      key: 'career',
      label: t('dashboard.jobPromote.yourCareerPage'),
      hint: t('dashboard.jobPromote.oneLink'),
      url: careerPageUrl.value,
      icon: Building2,
      primary: false,
    })
  }
  return rows
})

const BADGE = {
  live: 'bg-success-50 text-success-700 ring-success-600/20 dark:bg-success-950/60 dark:text-success-400 dark:ring-success-500/30',
  warn: 'bg-warning-50 text-warning-800 ring-warning-600/20 dark:bg-warning-950/60 dark:text-warning-400 dark:ring-warning-500/30',
  off: 'bg-surface-100 text-surface-600 ring-surface-500/20 dark:bg-surface-800 dark:text-surface-400 dark:ring-surface-600/40',
}

/** One word for the boards row, so its state reads without parsing a sentence. */
const boardsBadge = computed(() => {
  if (data.value?.feed.eligible) {
    return { text: t('dashboard.jobPromote.statusLive'), class: BADGE.live, dot: 'bg-success-500' }
  }
  if (data.value?.job.distributeToBoards) {
    return { text: t('dashboard.jobPromote.statusNotYet'), class: BADGE.warn, dot: 'bg-warning-500' }
  }
  return { text: t('dashboard.jobPromote.statusOff'), class: BADGE.off, dot: 'bg-surface-400' }
})

/**
 * Links minted here are named "<job title> — <channel>" so they stay readable
 * on the org-wide Source Tracking page. On this job's own tab the title is
 * noise, so it is dropped.
 */
function linkDisplayName(name: string) {
  const prefix = `${data.value?.job.title} — `
  return name.startsWith(prefix) ? name.slice(prefix.length) : name
}

// ─────────────────────────────────────────────
// Job board syndication
// ─────────────────────────────────────────────

/**
 * Syndication is a job-level preference, so it belongs next to the row that
 * reports its status rather than buried in job settings — this is the only
 * screen that tells you the role is on the boards, and it has to be the screen
 * that lets you take it off them.
 *
 * A test role is the one case with no switch to offer: it is barred from every
 * public surface by what it is, so a control implying otherwise would lie. The
 * same is true of a preview or local deployment (`non_production`), which has
 * no feed to put anything into — the reason on the row is the whole answer.
 */
const { allowed: canUpdateJob } = usePermission({ job: ['update'] })

const canToggleDistribution = computed(() =>
  Boolean(data.value)
  && !data.value?.job.isTest
  && data.value?.feed.code !== 'non_production'
  && canUpdateJob.value,
)

const isTogglingDistribution = ref(false)

async function setDistributeToBoards(next: boolean) {
  if (isTogglingDistribution.value) return
  isTogglingDistribution.value = true
  try {
    await $fetch(`/api/jobs/${props.jobId}`, {
      method: 'PATCH',
      body: { distributeToBoards: next },
    })
    // Refresh rather than patch locally: eligibility is the server's verdict,
    // and turning syndication back on can surface a different blocker.
    await refresh()
    await refreshNuxtData(`job-${props.jobId}`)
    track('job_distribution_toggled', { job_id: props.jobId, enabled: next })
    toast.success(
      next ? t('dashboard.jobPromote.toastSent') : t('dashboard.jobPromote.toastRemoved'),
      next
        ? t('dashboard.jobPromote.toastSentBody')
        : t('dashboard.jobPromote.toastRemovedBody'),
    )
  } catch (err: any) {
    if (handlePreviewReadOnlyError(err)) return
    toast.error(t('dashboard.jobPromote.errDistribution'), {
      message: err?.data?.statusMessage,
      statusCode: err?.data?.statusCode,
    })
  } finally {
    isTogglingDistribution.value = false
  }
}

// ─────────────────────────────────────────────
// Per-board delivery
// ─────────────────────────────────────────────

/**
 * How each board's row reads.
 *
 * Every label is a statement about the feed, never about the board's site —
 * "collected" is the strongest thing a pull-based feed can evidence, and a
 * board decides on its own schedule what to do with what it collected. Saying
 * "live on Adzuna" here would be the same unbacked claim this panel used to
 * make for all seven at once.
 */
const DELIVERY_LABELS: Record<string, { text: string; dot: string; tone: string }> = {
  delivered: {
    text: t('dashboard.jobPromote.collected'),
    dot: 'bg-success-500',
    tone: 'text-surface-600 dark:text-surface-400',
  },
  pending: {
    text: t('dashboard.jobPromote.nextPull'),
    dot: 'bg-brand-500',
    tone: 'text-surface-500 dark:text-surface-400',
  },
  dropped: {
    text: t('dashboard.jobPromote.notInLastPull'),
    dot: 'bg-warning-500',
    tone: 'text-warning-700 dark:text-warning-400',
  },
  never_fetched: {
    text: t('dashboard.jobPromote.noPullRecorded'),
    dot: 'bg-surface-300 dark:bg-surface-600',
    tone: 'text-surface-400 dark:text-surface-500',
  },
}

const deliveredCount = computed(() =>
  data.value?.feed.deliveries.filter(d => d.state === 'delivered').length ?? 0,
)

/** Coarse on purpose: the exact minute a crawler called is noise to a recruiter. */
function since(value: string | Date | null): string | null {
  if (!value) return null
  const then = new Date(value).getTime()
  const minutes = Math.floor((Date.now() - then) / 60_000)
  if (minutes < 1) return t('dashboard.jobPromote.justNow')
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return days === 1 ? 'yesterday' : `${days}d ago`
}

// ─────────────────────────────────────────────
// Clipboard
// ─────────────────────────────────────────────

const copiedKey = ref<string | null>(null)

async function copy(key: string, value: string) {
  if (!value) return
  try {
    await navigator.clipboard.writeText(value)
    copiedKey.value = key
    setTimeout(() => {
      if (copiedKey.value === key) copiedKey.value = null
    }, 2500)
  } catch {
    // Clipboard is blocked in some embedded browsers — surface the value so
    // the user can still select it by hand rather than silently failing.
    toast.info(value)
  }
}

// ─────────────────────────────────────────────
// Tracking links — reuse an existing one per channel, mint on first use
// ─────────────────────────────────────────────

const mintingChannel = ref<string | null>(null)

function trackedUrl(code: string) {
  return `${origin}/api/public/track/${encodeURIComponent(code)}`
}

async function ensureLink(channel: string, label: string): Promise<string> {
  // A Community build has no tracking links: share the plain application URL.
  if (!isEnterprise) return applicationUrl.value
  const existing = data.value?.trackingLinks?.find(l => l.channel === channel && l.isActive)
  if (existing) return trackedUrl(existing.code)

  mintingChannel.value = channel
  try {
    const created = await $fetch<{ id: string; code: string }>('/api/tracking-links', {
      method: 'POST',
      body: { jobId: props.jobId, channel, name: `${data.value?.job.title} — ${label}` },
    })
    await refresh()
    track('tracking_link_created', { channel, source: 'promote_panel' })
    return trackedUrl(created.code)
  } finally {
    mintingChannel.value = null
  }
}

// ─────────────────────────────────────────────
// Share pack
// ─────────────────────────────────────────────

/**
 * Per-channel share targets.
 *
 * `prefillsText` records whether the platform actually accepts post text via
 * URL. LinkedIn and Facebook do not reliably honour it, so those channels get
 * a "copy, then paste" flow instead of a promise the composer won't keep.
 *
 * `build` takes the finished post — copy, apply line and link already joined —
 * so no channel can end up shipping the text without the call to apply.
 */
const shareChannels = [
  {
    key: 'linkedin',
    label: 'LinkedIn',
    icon: Linkedin,
    prefillsText: false,
    build: (_post: string, url: string) =>
      `https://www.linkedin.com/feed/?shareActive=true&shareUrl=${encodeURIComponent(url)}`,
  },
  {
    key: 'twitter',
    label: 'X',
    icon: Hash,
    prefillsText: true,
    build: (post: string) =>
      `https://x.com/intent/post?text=${encodeURIComponent(post)}`,
  },
  {
    key: 'facebook',
    label: 'Facebook',
    icon: Facebook,
    prefillsText: false,
    build: (_post: string, url: string) =>
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
  },
  {
    key: 'whatsapp',
    label: 'WhatsApp',
    icon: MessageCircle,
    prefillsText: true,
    build: (post: string) =>
      `https://wa.me/?text=${encodeURIComponent(post)}`,
  },
  {
    key: 'reddit',
    label: 'Reddit',
    icon: MessageCircle,
    prefillsText: true,
    build: (post: string) =>
      `https://www.reddit.com/submit?title=${encodeURIComponent(data.value?.job.title ?? 'We are hiring')}&text=${encodeURIComponent(post)}`,
  },
  {
    key: 'email',
    label: t('dashboard.jobPromote.emailTeam'),
    icon: Mail,
    prefillsText: true,
    build: (post: string) =>
      `mailto:?subject=${encodeURIComponent(`We're hiring: ${data.value?.job.title ?? ''}`)}&body=${encodeURIComponent(post)}`,
  },
] as const

/** Channel key → the tracking-link channel it should be attributed to. */
const SHARE_CHANNEL_SOURCE: Record<string, string> = {
  linkedin: 'linkedin',
  twitter: 'twitter',
  facebook: 'facebook',
  whatsapp: 'whatsapp',
  reddit: 'reddit',
  email: 'email',
}

const { aiFeature } = useAiFeatures()
const shareCopy = ref<Record<string, string> | null>(null)
const shareCopyGeneratedAt = ref<string | null>(null)
const isGenerating = ref(false)
const shareError = ref<string | null>(null)

/**
 * Language the posts are written in.
 *
 * Seeded from whatever the server has cached rather than from the UI locale —
 * the dashboard's language says nothing about the market being hired into, and
 * resetting the picker on every visit would invite an accidental rewrite.
 */
const shareLanguageCode = ref<string>(SHARE_LANGUAGE_AUTO)

/**
 * Whether the picker holds a real choice or just its default.
 *
 * Until someone touches it, the first generation asks for no language at all,
 * so a job that already has posts cached in Norwegian comes back in Norwegian
 * instead of being rewritten — and re-billed — into the picker's default.
 */
const shareLanguageChosen = ref(false)

async function loadShareCopy(regenerate = false, language?: string, auto = false) {
  isGenerating.value = true
  shareError.value = null
  try {
    const result = await $fetch<{
      channels: Record<string, string>
      generatedAt: string
      language?: string
      source: 'cache' | 'generated'
    }>(`/api/jobs/${props.jobId}/share-copy`, {
      method: 'POST',
      body: { regenerate, language },
    })
    shareCopy.value = result.channels
    shareCopyGeneratedAt.value = result.generatedAt
    shareLanguageCode.value = result.language ?? SHARE_LANGUAGE_AUTO
    track('share_copy_generated', {
      job_id: props.jobId,
      source: result.source,
      language: shareLanguageCode.value,
      auto,
    })
  } catch (err: any) {
    shareError.value = err?.data?.statusMessage ?? t('dashboard.jobPromote.errWritePosts')
  } finally {
    isGenerating.value = false
  }
}

/**
 * Picking a language rewrites the pack in it — a generation the user asked for,
 * so it runs on select rather than hiding behind a second confirm. The picker
 * snaps back if the rewrite fails, so it never claims a language that isn't in
 * the posts on screen.
 */
async function changeShareLanguage(code: string) {
  if (code === shareLanguageCode.value) return
  const previous = shareLanguageCode.value
  shareLanguageCode.value = code
  shareLanguageChosen.value = true
  await loadShareCopy(true, code)
  if (shareError.value) shareLanguageCode.value = previous
}

/**
 * The link that will be attached to this channel's post.
 *
 * The copy is written without a URL, so the link has to come from here — and
 * the card has to show it, otherwise the post reads as if it forgot to tell
 * anyone where to apply. Before a channel has been shared once there is no
 * tracked link to show yet, so the plain application link stands in: same
 * destination, and minting six links just to render the panel would be waste.
 */
function attachedUrl(channelKey: string) {
  const source = SHARE_CHANNEL_SOURCE[channelKey] ?? 'other'
  const existing = data.value?.trackingLinks?.find(l => l.channel === source && l.isActive)
  return existing ? trackedUrl(existing.code) : applicationUrl.value
}

/**
 * The apply line that introduces the link.
 *
 * Written by the model so it lands in the post's own language — the copy
 * follows the job description, which is often not the language of the UI.
 * Older cached posts predate the field, hence the fallback.
 */
const applyCta = computed(() => shareCopy.value?.applyCta?.trim() || 'Apply here:')

/** The post exactly as it should land in the composer: copy, apply line, link. */
function postWithLink(text: string, url: string) {
  const cta = `${applyCta.value} ${url}`
  return text ? `${text}\n\n${cta}` : cta
}

async function copyPost(channel: typeof shareChannels[number]) {
  const text = shareCopy.value?.[channel.key] ?? ''
  // Copying the post without a link is the one outcome this panel must never
  // produce, so a failed mint falls back to the untracked application link.
  const url = await ensureLink(SHARE_CHANNEL_SOURCE[channel.key] ?? 'other', channel.label)
    .catch(() => applicationUrl.value)
  await copy(`copy-${channel.key}`, postWithLink(text, url))
}

async function openComposer(channel: typeof shareChannels[number]) {
  const text = shareCopy.value?.[channel.key] ?? ''
  // If the link can't be minted, share the untracked link rather than nothing:
  // losing attribution costs a statistic, losing the share costs a candidate.
  const url = await ensureLink(SHARE_CHANNEL_SOURCE[channel.key] ?? 'other', channel.label)
    .catch(() => applicationUrl.value)
  const post = postWithLink(text, url)

  // Platforms that ignore prefilled text still need the post on the clipboard,
  // otherwise the composer opens empty and the user is back to a blank box.
  if (!channel.prefillsText) {
    await copy(channel.key, post)
    toast.info(t('dashboard.jobPromote.postCopied'), t('dashboard.jobPromote.postCopiedBody'))
  }

  track('share_composer_opened', { job_id: props.jobId, channel: channel.key })
  window.open(channel.build(post, url), '_blank', 'noopener,noreferrer')
}

// ─────────────────────────────────────────────
// Custom job board
// ─────────────────────────────────────────────

const customBoardName = ref('')
const isCreatingCustomBoard = ref(false)

async function createCustomBoardLink() {
  const name = customBoardName.value.trim()
  if (!name) return
  isCreatingCustomBoard.value = true
  try {
    await $fetch('/api/tracking-links', {
      method: 'POST',
      body: { jobId: props.jobId, channel: 'custom', name: `${data.value?.job.title} — ${name}` },
    })
    customBoardName.value = ''
    await refresh()
    track('tracking_link_created', { channel: 'custom', source: 'promote_panel' })
  } catch {
    toast.error(t('dashboard.jobPromote.errCreateLink', { name }))
  } finally {
    isCreatingCustomBoard.value = false
  }
}

/**
 * On the wizard's success screen the pack writes itself.
 *
 * "Write my posts" asks someone to opt into a thing they cannot see yet, at the
 * one moment they are most likely to actually share the role. Six finished
 * posts on screen make the case the button was only describing.
 *
 * Only on that screen: the Promote tab is also where people come just to grab
 * the link, and generating for every job anyone ever opens would bill the whole
 * back catalogue for posts nobody wanted. The tab keeps its button.
 */
async function autoWriteShareCopy() {
  if (shareCopy.value || isGenerating.value) return
  if (!aiFeature('shareCopy')) return
  // A test role is barred from every public surface, so its posts have nowhere
  // to go.
  if (!data.value || data.value.job.isTest) return
  // No explicit language: the copy follows the description, and a picker default
  // guessed on the user's behalf would only earn a billed rewrite.
  await loadShareCopy(false, undefined, true)
  // Nobody asked for this, so a failure — no description, budget spent, provider
  // down — must not put a red line under "Your job is live!". Clearing the error
  // leaves the empty state, which offers the same thing as a button.
  shareError.value = null
}

onMounted(() => {
  track('promote_tab_viewed', { job_id: props.jobId })
  if (props.compact) autoWriteShareCopy()
})

</script>

<template>
  <div v-if="status === 'pending' && !data" class="flex items-center justify-center py-12">
    <Loader2 class="size-5 animate-spin text-surface-400" />
  </div>

  <div v-else-if="data" :class="compact ? 'space-y-6' : 'space-y-8'">
    <!-- ── Not accepting applicants yet ──
         Every link below 404s for a candidate until the role is open, so the
         first thing on the page has to say so — otherwise the recruiter shares
         a dead link and blames the channel. -->
    <div
      v-if="!isInternal && !isLive"
      class="flex items-start gap-3 rounded-xl border border-warning-200 dark:border-warning-900 bg-warning-50 dark:bg-warning-950/40 p-4"
    >
      <AlertCircle class="mt-0.5 size-4 shrink-0 text-warning-600 dark:text-warning-400" />
      <div class="min-w-0 text-sm">
        <p class="font-semibold text-warning-800 dark:text-warning-300">
          {{ data.job.status === 'draft' ? $t('dashboard.jobPromote.notLiveDraft') : $t('dashboard.jobPromote.notLiveClosed') }}
        </p>
        <p class="mt-0.5 text-warning-700 dark:text-warning-400">
          {{ data.job.status === 'draft' ? $t('dashboard.jobPromote.notLiveDraftBody') : $t('dashboard.jobPromote.notLiveClosedBody') }}
        </p>
      </div>
    </div>

    <!-- ── Internal role: nothing to promote ── -->
    <section v-if="isInternal" class="card flex items-start gap-4 p-6">
      <div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-surface-100 dark:bg-surface-800">
        <Lock class="size-5 text-surface-500 dark:text-surface-400" />
      </div>
      <div class="min-w-0 flex-1">
        <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobPromote.internalTitle') }}</h2>
        <p class="mt-1 text-sm text-surface-500 dark:text-surface-400">{{ $t('dashboard.jobPromote.internalBody') }}</p>
        <NuxtLink
          v-if="!compact"
          :to="localePath(`/dashboard/jobs/${jobId}/settings`)"
          class="btn btn-secondary btn-sm mt-4 no-underline"
        >
          {{ $t('dashboard.jobPromote.openSettings') }}
        </NuxtLink>
      </div>
    </section>

    <!-- ── Links to share — the reason most people open this tab ── -->
    <section v-else class="card p-6">
      <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobPromote.linksTitle') }}</h2>
      <p class="mt-1 text-sm text-surface-500 dark:text-surface-400">{{ $t('dashboard.jobPromote.linksBody') }}</p>

      <div class="mt-5 space-y-5">
        <div v-for="row in shareLinks" :key="row.key">
          <label :for="`promote-link-${row.key}`" class="field-label flex items-center gap-1.5">
            <component :is="row.icon" class="size-3.5 text-surface-400" />
            {{ row.label }}
          </label>
          <div class="flex flex-col gap-2 sm:flex-row">
            <input
              :id="`promote-link-${row.key}`"
              type="text"
              readonly
              :value="row.url"
              class="input min-w-0 flex-1 font-mono text-surface-600 dark:text-surface-300"
              @focus="($event.target as HTMLInputElement).select()"
            >
            <div class="flex gap-2">
              <button
                type="button"
                class="btn flex-1 sm:w-28 sm:flex-none"
                :class="row.primary ? 'btn-primary' : 'btn-secondary'"
                @click="copy(row.key, row.url)"
              >
                <Check v-if="copiedKey === row.key" class="size-4" />
                <Copy v-else class="size-4" />
                {{ copiedKey === row.key ? $t('dashboard.actions.copied') : $t('dashboard.actions.copy') }}
              </button>
              <a
                :href="row.url"
                target="_blank"
                rel="noopener"
                class="btn btn-secondary px-3 no-underline"
                :title="$t('dashboard.jobPromote.openInNewTab')"
                :aria-label="$t('dashboard.jobPromote.openInNewTab')"
              >
                <ExternalLink class="size-4" />
              </a>
            </div>
          </div>
          <p class="mt-1.5 text-xs text-surface-500 dark:text-surface-400">{{ row.hint }}</p>
        </div>
      </div>
    </section>

    <!-- ── Where this job is live ── -->
    <section class="card overflow-hidden">
      <div class="px-6 pt-6 pb-4">
        <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobPromote.title') }}</h2>
        <p class="mt-1 text-sm text-surface-500 dark:text-surface-400">{{ $t('dashboard.jobPromote.subtitle') }}</p>
      </div>

      <ul class="divide-y divide-surface-100 border-t border-surface-100 dark:divide-surface-800 dark:border-surface-800">
        <li v-if="!isInternal" class="flex items-center gap-4 px-6 py-4">
          <div class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-100 dark:bg-surface-800">
            <Globe2 class="size-4 text-surface-600 dark:text-surface-300" />
          </div>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <p class="text-sm font-medium text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobPromote.reqcoreBoard') }}</p>
              <span class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset" :class="isLive ? BADGE.live : BADGE.off">
                <span class="size-1.5 rounded-full" :class="isLive ? 'bg-success-500' : 'bg-surface-400'" />
                {{ isLive ? $t('dashboard.jobPromote.statusLive') : $t('dashboard.jobPromote.statusNotPublished') }}
              </span>
            </div>
            <p class="mt-0.5 text-xs text-surface-500 dark:text-surface-400">{{ $t('dashboard.jobPromote.reqcoreBoardBody') }}</p>
          </div>
        </li>

        <li v-if="careerPageUrl && !isInternal" class="flex items-center gap-4 px-6 py-4">
          <div class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-100 dark:bg-surface-800">
            <Building2 class="size-4 text-surface-600 dark:text-surface-300" />
          </div>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <p class="text-sm font-medium text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobPromote.careerPage') }}</p>
              <span class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset" :class="isLive ? BADGE.live : BADGE.off">
                <span class="size-1.5 rounded-full" :class="isLive ? 'bg-success-500' : 'bg-surface-400'" />
                {{ isLive ? $t('dashboard.jobPromote.statusLive') : $t('dashboard.jobPromote.statusNotPublished') }}
              </span>
            </div>
            <p class="mt-0.5 text-xs text-surface-500 dark:text-surface-400">{{ $t('dashboard.jobPromote.oneLink') }}</p>
          </div>
        </li>

        <!-- Job board syndication -->
        <li class="px-6 py-4">
          <div class="flex items-start gap-4">
            <div class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-100 dark:bg-surface-800">
              <Rss class="size-4 text-surface-600 dark:text-surface-300" />
            </div>
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <p class="text-sm font-medium text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobPromote.externalBoardsName') }}</p>
                <span class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset" :class="boardsBadge.class">
                  <span class="size-1.5 rounded-full" :class="boardsBadge.dot" />
                  {{ boardsBadge.text }}
                </span>
              </div>
              <p v-if="data.feed.eligible" class="mt-0.5 text-xs text-surface-500 dark:text-surface-400">
                {{ deliveredCount
                  ? $t('dashboard.jobPromote.collectedBy', { count: deliveredCount, total: data.feed.deliveries.length })
                  : $t('dashboard.jobPromote.waitingForBoards') }}
                {{ $t('dashboard.jobPromote.ownSchedule') }}
              </p>
              <p
                v-else
                class="mt-0.5 text-xs"
                :class="data.job.distributeToBoards
                  ? 'text-warning-700 dark:text-warning-400'
                  : 'text-surface-500 dark:text-surface-400'"
              >
                {{ data.feed.reason }}
              </p>
              <!-- Opting out is not something job settings can fix — the switch
                   on this row is the fix, so sending them away would be a
                   round trip to a page with no such control. -->
              <NuxtLink
                v-if="!data.feed.eligible && data.feed.fixable && data.feed.code !== 'opted_out'"
                :to="localePath(`/dashboard/jobs/${jobId}/settings`)"
                class="btn btn-secondary btn-sm mt-3 no-underline"
              >
                {{ $t('dashboard.jobPromote.fixInSettings') }}
              </NuxtLink>
            </div>

            <button
              v-if="canToggleDistribution"
              type="button"
              role="switch"
              :aria-checked="data.job.distributeToBoards"
              :aria-label="data.job.distributeToBoards ? $t('dashboard.jobPromote.ariaStopBoards') : $t('dashboard.jobPromote.ariaSendBoards')"
              :disabled="isTogglingDistribution"
              class="relative mt-1 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:opacity-50 dark:focus-visible:ring-offset-surface-900"
              :class="data.job.distributeToBoards ? 'bg-brand-600' : 'bg-surface-300 dark:bg-surface-700'"
              @click="setDistributeToBoards(!data.job.distributeToBoards)"
            >
              <span
                class="inline-block size-3.5 rounded-full bg-white shadow transition-transform"
                :class="data.job.distributeToBoards ? 'translate-x-[1.125rem]' : 'translate-x-[0.1875rem]'"
              />
            </button>
          </div>

          <!-- One row per board. Present only while the job is eligible:
               when it isn't, the reason above is the whole answer and
               delivery history would read as a claim about a role that is
               no longer going anywhere. -->
          <ul
            v-if="data.feed.eligible && data.feed.deliveries.length"
            class="mt-4 grid grid-cols-1 gap-2 sm:ml-13 sm:grid-cols-2"
          >
            <li
              v-for="d in data.feed.deliveries"
              :key="d.board"
              class="flex items-center gap-2.5 rounded-lg border border-surface-100 dark:border-surface-800 px-3 py-2 text-xs"
            >
              <span class="size-1.5 shrink-0 rounded-full" :class="DELIVERY_LABELS[d.state]?.dot" />
              <span class="min-w-0 flex-1 truncate font-medium text-surface-700 dark:text-surface-300">{{ d.label }}</span>
              <span class="shrink-0 tabular-nums" :class="DELIVERY_LABELS[d.state]?.tone">
                {{ DELIVERY_LABELS[d.state]?.text }}
                <template v-if="d.state === 'delivered' && since(d.lastFetchedAt)">
                  · {{ since(d.lastFetchedAt) }}
                </template>
              </span>
            </li>
          </ul>
        </li>
      </ul>
    </section>

    <!-- ── Tracked links (Enterprise Edition) ── -->
    <section v-if="!isInternal && isEnterprise" class="card overflow-hidden">
      <div class="flex items-start justify-between gap-4 px-6 pt-6 pb-4">
        <div class="min-w-0">
          <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobPromote.trackedLinks') }}</h2>
          <p class="mt-1 text-sm text-surface-500 dark:text-surface-400">{{ $t('dashboard.jobPromote.trackedLinksBody') }}</p>
        </div>
        <NuxtLink
          v-if="hasPage(`/dashboard/jobs/${jobId}/source-tracking`)"
          :to="localePath(`/dashboard/jobs/${jobId}/source-tracking`)"
          class="btn btn-ghost btn-sm shrink-0 no-underline"
        >
          <BarChart3 class="size-3.5" />
          {{ $t('dashboard.jobPromote.viewAnalytics') }}
        </NuxtLink>
      </div>

      <div class="border-t border-surface-100 dark:border-surface-800">
        <div
          v-if="data.trackingLinks.length"
          class="hidden grid-cols-[1fr_5rem_6rem_6rem] gap-4 bg-surface-50 dark:bg-surface-800/40 px-6 py-2 text-2xs font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400 sm:grid"
        >
          <span>{{ $t('dashboard.jobPromote.colLink') }}</span>
          <span class="text-right">{{ $t('dashboard.jobPromote.colClicks') }}</span>
          <span class="text-right">{{ $t('dashboard.jobPromote.colApplications') }}</span>
          <span />
        </div>
        <ul v-if="data.trackingLinks.length" class="divide-y divide-surface-100 dark:divide-surface-800">
          <li
            v-for="link in data.trackingLinks"
            :key="link.id"
            class="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-6 py-3 sm:grid-cols-[1fr_5rem_6rem_6rem]"
          >
            <div class="min-w-0">
              <p class="truncate text-sm font-medium text-surface-800 dark:text-surface-200">{{ linkDisplayName(link.name) }}</p>
              <p class="truncate font-mono text-2xs text-surface-400">{{ trackedUrl(link.code) }}</p>
            </div>
            <span class="hidden text-right text-sm tabular-nums text-surface-700 dark:text-surface-300 sm:block">{{ link.clickCount }}</span>
            <span class="hidden text-right text-sm tabular-nums text-surface-700 dark:text-surface-300 sm:block">{{ link.applicationCount }}</span>
            <div class="flex justify-end">
              <button
                type="button"
                class="btn btn-secondary btn-sm w-24"
                @click="copy(`link-${link.id}`, trackedUrl(link.code))"
              >
                <Check v-if="copiedKey === `link-${link.id}`" class="size-3.5" />
                <Copy v-else class="size-3.5" />
                {{ copiedKey === `link-${link.id}` ? $t('dashboard.actions.copied') : $t('dashboard.jobPromote.copy') }}
              </button>
            </div>
            <p class="col-span-2 text-xs tabular-nums text-surface-500 sm:hidden">
              {{ link.clickCount }} {{ $t('dashboard.jobPromote.colClicks').toLowerCase() }} · {{ link.applicationCount }} {{ $t('dashboard.jobPromote.colApplications').toLowerCase() }}
            </p>
          </li>
        </ul>
        <div v-else class="flex flex-col items-center px-6 py-8 text-center">
          <Link2 class="mb-2 size-5 text-surface-300 dark:text-surface-600" />
          <p class="max-w-sm text-sm text-surface-500 dark:text-surface-400">{{ $t('dashboard.jobPromote.noTrackedLinks') }}</p>
        </div>
      </div>

      <!-- Custom destination -->
      <form
        class="border-t border-surface-100 dark:border-surface-800 bg-surface-50/60 dark:bg-surface-800/20 px-6 py-5"
        @submit.prevent="createCustomBoardLink"
      >
        <label for="promote-custom-destination" class="field-label">{{ $t('dashboard.jobPromote.addDestination') }}</label>
        <div class="flex flex-col gap-2 sm:flex-row">
          <input
            id="promote-custom-destination"
            v-model="customBoardName"
            type="text"
            :placeholder="$t('dashboard.jobPromote.phDestination')"
            class="input min-w-0 flex-1"
          >
          <button
            type="submit"
            class="btn btn-secondary shrink-0"
            :disabled="!customBoardName.trim() || isCreatingCustomBoard"
          >
            <Loader2 v-if="isCreatingCustomBoard" class="size-4 animate-spin" />
            <Plus v-else class="size-4" />
            {{ $t('dashboard.jobPromote.createLink') }}
          </button>
        </div>
      </form>
    </section>

    <!-- ── Share pack (AI-written; hidden in AI-Free mode) ── -->
    <section v-if="aiFeature('shareCopy') && !isInternal" class="card overflow-hidden">
      <div class="flex flex-col gap-4 px-6 pt-6 pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div class="min-w-0">
          <h2 class="flex items-center gap-2 text-base font-semibold text-surface-900 dark:text-surface-100">
            {{ $t('dashboard.jobPromote.shareYourself') }}
            <span class="inline-flex items-center gap-1 rounded-full bg-brand-50 dark:bg-brand-950/50 px-2 py-0.5 text-2xs font-medium text-brand-700 dark:text-brand-300">
              <Sparkles class="size-3" />
              AI
            </span>
          </h2>
          <p class="mt-1 text-sm text-surface-500 dark:text-surface-400">{{ $t('dashboard.jobPromote.shareYourselfBody') }}</p>
        </div>
        <div v-if="shareCopy" class="flex shrink-0 items-center gap-2">
          <label class="relative flex items-center">
            <Languages class="pointer-events-none absolute left-2.5 size-3.5 text-surface-400" />
            <span class="sr-only">{{ $t('dashboard.jobPromote.postLanguage') }}</span>
            <select
              :value="shareLanguageCode"
              :disabled="isGenerating"
              class="input w-auto py-1.5 pl-8 pr-8 text-sm"
              @change="changeShareLanguage(($event.target as HTMLSelectElement).value)"
            >
              <option v-for="lang in SHARE_LANGUAGES" :key="lang.code" :value="lang.code">
                {{ lang.label }}
              </option>
            </select>
          </label>
          <button
            type="button"
            :disabled="isGenerating"
            class="btn btn-secondary btn-sm"
            @click="loadShareCopy(true, shareLanguageCode)"
          >
            <RefreshCw class="size-3.5" :class="isGenerating ? 'animate-spin' : ''" />
            {{ $t('dashboard.jobPromote.rewrite') }}
          </button>
        </div>
      </div>

      <div class="border-t border-surface-100 dark:border-surface-800 p-6">
        <!-- Empty state -->
        <div v-if="!shareCopy && !isGenerating" class="flex flex-col items-center py-4 text-center">
          <div class="mb-3 flex size-10 items-center justify-center rounded-lg bg-brand-50 dark:bg-brand-950/50">
            <Sparkles class="size-5 text-brand-600 dark:text-brand-400" />
          </div>
          <p class="max-w-sm text-sm text-surface-500 dark:text-surface-400">
            {{ $t('dashboard.jobPromote.writePostsBody') }}
          </p>
          <div class="mt-4 flex flex-wrap items-center justify-center gap-2">
            <label class="relative flex items-center">
              <Languages class="pointer-events-none absolute left-3 size-4 text-surface-400" />
              <span class="sr-only">{{ $t('dashboard.jobPromote.postLanguage') }}</span>
              <select
                v-model="shareLanguageCode"
                class="input w-auto pl-9 pr-8"
                @change="shareLanguageChosen = true"
              >
                <option v-for="lang in SHARE_LANGUAGES" :key="lang.code" :value="lang.code">
                  {{ lang.label }}
                </option>
              </select>
            </label>
            <button
              type="button"
              class="btn btn-primary"
              @click="loadShareCopy(false, shareLanguageChosen ? shareLanguageCode : undefined)"
            >
              <Sparkles class="size-4" />
              {{ $t('dashboard.jobPromote.writePosts') }}
            </button>
          </div>
          <p v-if="shareError" class="mt-3 text-xs text-danger-600 dark:text-danger-400">
            {{ shareError }}
          </p>
        </div>

        <div v-else-if="isGenerating && !shareCopy" class="flex items-center justify-center gap-2 py-8">
          <Loader2 class="size-4 animate-spin text-brand-600" />
          <span class="text-sm text-surface-500">{{ $t('dashboard.jobPromote.writingPosts') }}</span>
        </div>

        <!-- Channel cards -->
        <div v-else-if="shareCopy" class="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div
            v-for="ch in shareChannels"
            :key="ch.key"
            class="flex flex-col rounded-xl border border-surface-200 dark:border-surface-800 p-4"
          >
            <div class="mb-3 flex items-center gap-2.5">
              <div class="flex size-7 items-center justify-center rounded-lg bg-surface-100 dark:bg-surface-800">
                <component :is="ch.icon" class="size-3.5 text-surface-600 dark:text-surface-300" />
              </div>
              <span class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ ch.label }}</span>
            </div>

            <p class="flex-1 whitespace-pre-line text-sm leading-relaxed text-surface-600 dark:text-surface-400">{{ shareCopy[ch.key] }}</p>

            <p class="mt-3 truncate text-xs text-surface-500 dark:text-surface-400" :title="attachedUrl(ch.key)">
              {{ applyCta }}
              <span class="font-mono text-brand-600 dark:text-brand-400">{{ attachedUrl(ch.key) }}</span>
            </p>

            <div class="mt-4 flex items-center gap-2 border-t border-surface-100 dark:border-surface-800 pt-4">
              <button
                type="button"
                class="btn btn-primary btn-sm flex-1"
                :disabled="mintingChannel === SHARE_CHANNEL_SOURCE[ch.key]"
                @click="openComposer(ch)"
              >
                <Loader2 v-if="mintingChannel === SHARE_CHANNEL_SOURCE[ch.key]" class="size-3.5 animate-spin" />
                <ExternalLink v-else class="size-3.5" />
                {{ ch.key === 'email' ? $t('dashboard.jobPromote.openEmail') : $t('dashboard.jobPromote.openChannel', { channel: ch.label }) }}
              </button>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                :disabled="mintingChannel === SHARE_CHANNEL_SOURCE[ch.key]"
                :aria-label="$t('dashboard.jobPromote.ariaCopyPost', { channel: ch.label })"
                @click="copyPost(ch)"
              >
                <Check v-if="copiedKey === `copy-${ch.key}`" class="size-3.5" />
                <Copy v-else class="size-3.5" />
                {{ copiedKey === `copy-${ch.key}` ? $t('dashboard.actions.copied') : $t('dashboard.actions.copy') }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
