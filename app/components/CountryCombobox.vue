<script setup lang="ts">
/**
 * Country picker for the ISO alpha-2 country stored on the user
 * (shared/user-country.ts).
 *
 * A 250-entry native <select> is a scroll hunt, so this is a filter-as-you-type
 * combobox instead. Two rules make it behave: typing never commits a value —
 * only picking a row does, so the model is always a real alpha-2 code — and the
 * `pinned` countries sit above the alphabet when the list is unfiltered, which
 * is what puts Norway one keystroke-free click away for the market we sell to.
 * While a query is active, relevance wins and `pinned` only breaks ties.
 */
import { Check, ChevronDown, Search, X } from 'lucide-vue-next'
import { COUNTRIES, countryName, foldPlaceName } from '~~/shared/job-location'

const { t } = useI18n()

const props = withDefaults(defineProps<{
  id?: string
  /** Renders the error border/ring treatment used by the surrounding forms. */
  invalid?: boolean
  disabled?: boolean
  placeholder?: string
  /** Alpha-2 codes floated to the top of the unfiltered list. */
  pinned?: readonly string[]
}>(), {
  id: 'country',
  invalid: false,
  disabled: false,
  placeholder: undefined,
  pinned: () => ['NO'],
})

/** ISO 3166-1 alpha-2, or '' when the user has not answered. */
const model = defineModel<string>({ default: '' })

interface CountryOption {
  code: string
  name: string
  folded: string
  pinned: boolean
}

const query = ref('')
const isOpen = ref(false)
const activeIndex = ref(-1)
const rootRef = ref<HTMLElement | null>(null)
const inputRef = ref<HTMLInputElement | null>(null)
const listRef = ref<HTMLElement | null>(null)
const dropUp = ref(false)

const selectedLabel = computed(() => (model.value ? countryName(model.value) : ''))

/** Regional-indicator pair — every code in countries.json is two ASCII letters. */
function flagEmoji(code: string): string {
  return String.fromCodePoint(
    ...[...code.toUpperCase()].map(char => 0x1F1E6 + char.charCodeAt(0) - 65),
  )
}

const options = computed<CountryOption[]>(() => {
  const pinnedSet = new Set(props.pinned.map(code => code.toUpperCase()))
  return COUNTRIES.map(c => ({
    code: c.code,
    name: c.name,
    folded: foldPlaceName(c.name),
    pinned: pinnedSet.has(c.code),
  }))
})

/** Unfiltered order: pinned first, then the source list's alphabetical order. */
const orderedOptions = computed(() => [
  ...options.value.filter(o => o.pinned),
  ...options.value.filter(o => !o.pinned),
])

/** Lower is better. -1 means the country does not match at all. */
function matchRank(option: CountryOption, folded: string, upper: string): number {
  if (option.code === upper) return 0
  if (option.folded.startsWith(folded)) return 1
  if (option.folded.split(/[\s\-(,]+/).some(word => word.startsWith(folded))) return 2
  return option.folded.includes(folded) ? 3 : -1
}

/**
 * The query is only a filter once it differs from what the selected country
 * already reads as — focusing a filled field should show the whole list, not
 * the single row the user picked last time.
 */
const activeQuery = computed(() => {
  const trimmed = query.value.trim()
  return trimmed && trimmed !== selectedLabel.value ? trimmed : ''
})

const results = computed<CountryOption[]>(() => {
  const q = activeQuery.value
  if (!q) return orderedOptions.value
  const folded = foldPlaceName(q)
  const upper = q.toUpperCase()
  return options.value
    .map(option => ({ option, rank: matchRank(option, folded, upper) }))
    .filter(entry => entry.rank >= 0)
    .sort((a, b) =>
      a.rank - b.rank
      || Number(b.option.pinned) - Number(a.option.pinned)
      || a.option.name.localeCompare(b.option.name))
    .map(entry => entry.option)
})

/** Where the pinned block ends, so the list can rule a line under it. */
const pinnedCount = computed(() =>
  activeQuery.value ? 0 : results.value.filter(o => o.pinned).length)

watch(results, (list) => {
  if (!isOpen.value) return
  const selected = list.findIndex(o => o.code === model.value)
  activeIndex.value = selected >= 0 ? selected : (list.length ? 0 : -1)
})

/**
 * Open upwards when the field sits low in the viewport — the sign-up form is
 * long enough that a downward list would be clipped on short screens.
 */
function updatePlacement() {
  if (!import.meta.client || !rootRef.value) return
  const rect = rootRef.value.getBoundingClientRect()
  dropUp.value = window.innerHeight - rect.bottom < 280 && rect.top > 280
}

function scrollActiveIntoView() {
  nextTick(() => {
    listRef.value?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
  })
}

function open() {
  if (props.disabled || isOpen.value) return
  isOpen.value = true
  updatePlacement()
  const selected = results.value.findIndex(o => o.code === model.value)
  activeIndex.value = selected >= 0 ? selected : (results.value.length ? 0 : -1)
  scrollActiveIntoView()
}

/** Discard whatever was typed and fall back to the committed selection. */
function close() {
  isOpen.value = false
  activeIndex.value = -1
  query.value = selectedLabel.value
}

function select(option: CountryOption) {
  model.value = option.code
  query.value = option.name
  isOpen.value = false
  activeIndex.value = -1
}

function clear() {
  model.value = ''
  query.value = ''
  activeIndex.value = results.value.length ? 0 : -1
  inputRef.value?.focus()
  open()
}

function moveActive(delta: number) {
  if (!results.value.length) return
  const next = activeIndex.value + delta
  activeIndex.value = (next + results.value.length) % results.value.length
  scrollActiveIntoView()
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    if (!isOpen.value) return open()
    return moveActive(event.key === 'ArrowDown' ? 1 : -1)
  }
  if (event.key === 'Enter') {
    const option = results.value[activeIndex.value]
    if (isOpen.value && option) {
      // Only swallow Enter when it actually picks something, so it still
      // submits the surrounding form otherwise.
      event.preventDefault()
      select(option)
    }
    return
  }
  if (event.key === 'Escape' && isOpen.value) {
    event.preventDefault()
    close()
  }
  if (event.key === 'Tab' && isOpen.value) close()
}

function onFocus() {
  open()
  // Select-all so the first keystroke replaces the country already in the box.
  inputRef.value?.select()
}

function onClickOutside(event: MouseEvent) {
  if (rootRef.value && !rootRef.value.contains(event.target as Node)) close()
}

// Keep the input in step with the model when a parent hydrates it — Account
// settings fills this in only once the session has loaded, and sign-up guesses
// it from the browser locale on mount.
watch(selectedLabel, (label) => {
  if (!isOpen.value) query.value = label
}, { immediate: true })

onMounted(() => {
  document.addEventListener('mousedown', onClickOutside)
  window.addEventListener('resize', updatePlacement)
})
onUnmounted(() => {
  document.removeEventListener('mousedown', onClickOutside)
  window.removeEventListener('resize', updatePlacement)
})

const listboxId = computed(() => `${props.id}-listbox`)
const optionId = (index: number) => `${props.id}-option-${index}`
</script>

<template>
  <div ref="rootRef" class="relative">
    <div class="relative">
      <span
        v-if="model && !activeQuery"
        class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base leading-none"
        aria-hidden="true"
      >{{ flagEmoji(model) }}</span>
      <Search v-else class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-surface-400" />
      <input
        :id="id"
        ref="inputRef"
        v-model="query"
        type="text"
        role="combobox"
        autocomplete="off"
        spellcheck="false"
        aria-haspopup="listbox"
        :aria-expanded="isOpen"
        :aria-controls="listboxId"
        :aria-activedescendant="activeIndex >= 0 ? optionId(activeIndex) : undefined"
        :disabled="disabled"
        :placeholder="placeholder ?? t('dashboard.countryCombobox.phSearch')"
        class="w-full rounded-lg border py-2 pl-9 pr-9 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800/80 shadow-xs placeholder:text-surface-400 outline-none transition-[border-color,box-shadow] focus:border-brand-500 dark:focus:border-brand-500 focus:ring-[3px] focus:ring-brand-500/10 disabled:opacity-60"
        :class="invalid ? 'border-danger-300 ring-1 ring-danger-100' : 'border-surface-200 hover:border-surface-300 dark:border-surface-700 dark:hover:border-surface-600'"
        @focus="onFocus"
        @input="open"
        @keydown="onKeydown"
      >
      <button
        v-if="model && !disabled"
        type="button"
        :aria-label="$t('dashboard.countryCombobox.clearSelection')"
        class="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-surface-400 transition-colors hover:text-surface-600 dark:hover:text-surface-200"
        @click="clear"
      >
        <X class="size-4" />
      </button>
      <ChevronDown
        v-else
        class="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-surface-400 transition-transform"
        :class="isOpen ? 'rotate-180' : ''"
      />
    </div>

    <ul
      v-if="isOpen"
      :id="listboxId"
      ref="listRef"
      role="listbox"
      class="absolute z-30 max-h-64 w-full overflow-y-auto rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 py-1 shadow-lg"
      :class="dropUp ? 'bottom-full mb-1' : 'top-full mt-1'"
    >
      <li
        v-for="(option, index) in results"
        :id="optionId(index)"
        :key="option.code"
        role="option"
        :aria-selected="index === activeIndex"
        :data-active="index === activeIndex"
        class="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm text-surface-800 dark:text-surface-200"
        :class="[
          index === activeIndex ? 'bg-surface-100 dark:bg-surface-800' : '',
          pinnedCount && index === pinnedCount - 1 ? 'mb-1 border-b border-surface-200 pb-2 dark:border-surface-700' : '',
        ]"
        @mouseenter="activeIndex = index"
        @mousedown.prevent="select(option)"
      >
        <span class="text-base leading-none" aria-hidden="true">{{ flagEmoji(option.code) }}</span>
        <span class="truncate">{{ option.name }}</span>
        <Check v-if="option.code === model" class="ml-auto size-4 shrink-0 text-brand-500" />
      </li>
      <li v-if="!results.length" class="px-3 py-2 text-sm text-surface-500 dark:text-surface-400">
        No country matches “{{ activeQuery }}”.
      </li>
    </ul>
  </div>
</template>
