<script setup lang="ts">
import type { StatsData } from '~~/shared/career-site'

const props = defineProps<{ data: StatsData }>()

/**
 * Count-up animation for the stat figures.
 *
 * Values are free-form strings ("50+", "99%", "1,200", "4,9"), so each one is
 * parsed into a numeric core plus the decoration around it. Anything without a
 * single clean numeric run ("24/7", "—") simply renders statically.
 */
interface ParsedStat {
  prefix: string
  suffix: string
  target: number
  decimals: number
  grouping: ',' | '.' | ' ' | null
  decimalSep: string
}

function parseStatValue(raw: string): ParsedStat | null {
  const match = raw.match(/^([^\d]*)([\d.,\s ]*\d)([^\d]*)$/)
  if (!match) return null
  const prefix = match[1] ?? ''
  const numRaw = match[2] ?? ''
  const suffix = match[3] ?? ''
  const stat: ParsedStat = { prefix, suffix, target: 0, decimals: 0, grouping: null, decimalSep: '.' }
  let normalized = numRaw

  // Thousands separators: "1,234.5", "1.234,5", "1 234".
  const grouped = numRaw.match(/^(\d{1,3})([.,\s ]\d{3})+([.,]\d+)?$/)
  const groupSep = grouped?.[2]?.[0]
  if (grouped && groupSep) {
    stat.grouping = groupSep as ParsedStat['grouping']
    const decPart = grouped[3]
    if (decPart) {
      stat.decimalSep = decPart[0] ?? '.'
      stat.decimals = decPart.length - 1
    }
    normalized = numRaw.replaceAll(groupSep, '').replace(stat.decimalSep, '.')
  } else {
    // A lone decimal separator: "4.9" or "4,9".
    const decimal = numRaw.match(/^(\d+)([.,])(\d+)$/)
    if (decimal) {
      stat.decimalSep = decimal[2] ?? '.'
      stat.decimals = (decimal[3] ?? '').length
      normalized = `${decimal[1]}.${decimal[3]}`
    }
  }

  stat.target = Number(normalized)
  return Number.isFinite(stat.target) ? stat : null
}

function formatStatValue(stat: ParsedStat, value: number): string {
  const parts = value.toFixed(stat.decimals).split('.')
  const int = parts[0] ?? '0'
  const frac = parts[1]
  const groupedInt = stat.grouping ? int.replace(/\B(?=(\d{3})+(?!\d))/g, stat.grouping) : int
  return stat.prefix + groupedInt + (frac ? stat.decimalSep + frac : '') + stat.suffix
}

const gridEl = ref<HTMLElement | null>(null)
const display = ref<(string | null)[]>([])
let observer: IntersectionObserver | null = null
const timers: ReturnType<typeof setTimeout>[] = []
let generation = 0

function stop() {
  generation++
  observer?.disconnect()
  observer = null
  for (const timer of timers) clearTimeout(timer)
  timers.length = 0
  display.value = []
}

onMounted(() => {
  if (!gridEl.value) return
  // Years ("2005 — Founded") already read as years, so counting them up from
  // zero would look wrong; they render statically.
  const looksLikeYear = (stat: ParsedStat) => stat.target >= 1900 && stat.target <= 2100 && Number.isInteger(stat.target)
  const stats = props.data.items.map((item) => {
    const parsed = item.value ? parseStatValue(item.value) : null
    return parsed && !looksLikeYear(parsed) ? parsed : null
  })
  if (!stats.some(Boolean)) return
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

  // Swap in "0"-style figures up front so the real values are never seen before
  // the count-up runs (the template falls back to `item.value` on null).
  display.value = stats.map((stat) => (stat ? formatStatValue(stat, 0) : null))

  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        entry.target.classList.add('is-visible')
        observer?.disconnect()
        observer = null
        const token = generation
        stats.forEach((stat, index) => {
          if (stat) timers.push(setTimeout(() => countUp(stat, index, token), index * 120))
        })
        break
      }
    },
    { threshold: 0.15, rootMargin: '0px 0px -40px 0px' },
  )
  observer.observe(gridEl.value)
})

function countUp(stat: ParsedStat, index: number, token: number) {
  const duration = 1500
  const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t))
  const start = performance.now()

  const tick = (now: number) => {
    if (token !== generation) return
    const progress = Math.min((now - start) / duration, 1)
    if (progress < 1) {
      display.value[index] = formatStatValue(stat, stat.target * easeOutExpo(progress))
      requestAnimationFrame(tick)
    } else {
      // Hand back the untouched original so the DOM matches SSR exactly.
      display.value[index] = null
    }
  }

  requestAnimationFrame(tick)
}

// Live edits in the builder preview cancel the run and fall back to static values.
watch(
  () => props.data.items.map((item) => item.value).join(' '),
  () => stop(),
)

onUnmounted(stop)
</script>

<template>
  <div class="mx-auto max-w-6xl px-6 @md:px-10">
    <CareerSiteSectionHeading :title="data.title" :intro="data.intro" align="center" />
    <div
      v-if="data.items.length"
      ref="gridEl"
      class="scroll-fade cs-stats grid gap-px overflow-hidden rounded-[calc(var(--cs-radius)*1.5)] border border-[var(--cs-border)] bg-[var(--cs-border)]"
      :style="{ '--cs-stat-cols': data.items.length }"
    >
      <div
        v-for="(item, index) in data.items"
        :key="item.id"
        class="stagger-child bg-[var(--cs-surface)] px-6 py-10 text-center @md:py-14"
      >
        <p
          class="tabular-nums text-4xl text-[var(--cs-accent)] @md:text-5xl"
          :style="{ fontFamily: 'var(--cs-font-heading)', fontWeight: 'var(--cs-heading-weight)', letterSpacing: 'var(--cs-heading-tracking)' }"
        >
          {{ display[index] ?? (item.value || '—') }}
        </p>
        <p class="mt-3 text-sm font-medium uppercase tracking-wider text-[var(--cs-muted)]">{{ item.label }}</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.cs-stats {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
/* An odd last figure spans the row instead of leaving a hole beside it. */
.cs-stats > :last-child:nth-child(odd) {
  grid-column: span 2;
}
@container (min-width: 48rem) {
  .cs-stats {
    grid-template-columns: repeat(var(--cs-stat-cols, 3), minmax(0, 1fr));
  }
  .cs-stats > :last-child:nth-child(odd) {
    grid-column: auto;
  }
}
</style>
