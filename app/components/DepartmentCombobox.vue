<script setup lang="ts">
/**
 * Department picker for the job form — the front door to departments.
 *
 * Settings → Departments is a tree builder: the right tool for the few
 * organisations that nest teams, and the wrong first surface for everyone
 * else. So the first department gets made here. Type a name that does not
 * exist yet and the last row offers to create it; picking that row POSTs to
 * /api/departments through `create` and then selects the new row, so the job
 * being written lands in it without a detour through settings.
 *
 * Two rules carry over from CountryCombobox: typing never commits a value —
 * only picking a row does, so the model is always a real department id or
 * null — and closing the list discards the query. Whether the create row
 * exists at all is the parent's call (`canCreate`): the plan must include
 * departments and the role must hold `department: ['create']`. The server
 * checks both again.
 */
import { Check, ChevronDown, Loader2, Plus, X } from 'lucide-vue-next'
import { DEPARTMENT_NAME_MAX_LENGTH } from '~~/shared/access'
import { departmentComboboxRows, type DepartmentOption } from '~/utils/departmentCombobox'

const { t } = useI18n()

const props = withDefaults(defineProps<{
  id?: string
  /** The org tree in path order; see `toDepartmentOptions`. */
  options: readonly DepartmentOption[]
  /** Offer a create row for names that match nothing. Needs `create` too. */
  canCreate?: boolean
  /** Creates a top-level department and resolves once `options` include it. */
  create?: (name: string) => Promise<{ id: string }>
  /** Renders the error border/ring treatment used by the surrounding forms. */
  invalid?: boolean
  disabled?: boolean
  placeholder?: string
  /** Vertical padding and background of the surrounding form's inputs. */
  inputClass?: string
}>(), {
  id: 'department',
  canCreate: false,
  create: undefined,
  invalid: false,
  disabled: false,
  placeholder: undefined,
  inputClass: 'py-2 bg-white dark:bg-surface-800',
})

/** Department id, or null for none. */
const model = defineModel<string | null>({ default: null })

const query = ref('')
const isOpen = ref(false)
const activeIndex = ref(-1)
const creating = ref(false)
const createError = ref('')
const rootRef = ref<HTMLElement | null>(null)
const inputRef = ref<HTMLInputElement | null>(null)
const listRef = ref<HTMLElement | null>(null)
const dropUp = ref(false)

const selectedLabel = computed(() => props.options.find(o => o.id === model.value)?.name ?? '')

/**
 * The query is only a filter once it differs from what the picked department
 * already reads as — focusing a filled field shows the whole tree, not the
 * single row picked last time.
 */
const activeQuery = computed(() => {
  const trimmed = query.value.trim()
  return trimmed && trimmed !== selectedLabel.value ? trimmed : ''
})

const rows = computed(() => departmentComboboxRows({
  options: props.options,
  query: activeQuery.value,
  canCreate: props.canCreate && !!props.create,
  selectedId: model.value,
}))

/** Index of the create row, which sits after every match; -1 when there is none. */
const createIndex = computed(() => (rows.value.createName ? rows.value.matches.length : -1))
const rowCount = computed(() => rows.value.matches.length + (rows.value.createName ? 1 : 0))

watch(rows, (next) => {
  if (isOpen.value) activeIndex.value = next.activeIndex
})

/** Open upwards when the field sits low in the viewport, so the list is not clipped. */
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
  if (props.disabled || creating.value || isOpen.value) return
  isOpen.value = true
  updatePlacement()
  activeIndex.value = rows.value.activeIndex
  scrollActiveIntoView()
}

/** Discard whatever was typed and fall back to the committed selection. */
function close() {
  isOpen.value = false
  activeIndex.value = -1
  query.value = selectedLabel.value
}

function select(option: DepartmentOption) {
  model.value = option.id
  query.value = option.name
  createError.value = ''
  isOpen.value = false
  activeIndex.value = -1
}

function clear() {
  model.value = null
  query.value = ''
  createError.value = ''
  inputRef.value?.focus()
  open()
}

function errorMessageOf(err: unknown): string {
  const fetchErr = err as { data?: { statusMessage?: string } }
  return fetchErr?.data?.statusMessage ?? t('dashboard.departmentCombobox.errCreate')
}

/**
 * Create the typed name and pick it. The list stays open on failure with the
 * message under the field, so a clash with a name the list had not caught up
 * with can be resolved by picking the row that now shows.
 */
async function createFromQuery() {
  const name = rows.value.createName
  if (!name || !props.create || creating.value) return
  creating.value = true
  createError.value = ''
  try {
    const row = await props.create(name)
    model.value = row.id
    query.value = name
    isOpen.value = false
    activeIndex.value = -1
  }
  catch (err) {
    createError.value = errorMessageOf(err)
  }
  finally {
    creating.value = false
    inputRef.value?.focus()
  }
}

function pick(index: number) {
  if (index === createIndex.value) return createFromQuery()
  const option = rows.value.matches[index]
  if (option) select(option)
}

function moveActive(delta: number) {
  if (!rowCount.value) return
  const next = activeIndex.value + delta
  activeIndex.value = (next + rowCount.value) % rowCount.value
  scrollActiveIntoView()
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    if (!isOpen.value) return open()
    return moveActive(event.key === 'ArrowDown' ? 1 : -1)
  }
  if (event.key === 'Enter') {
    if (isOpen.value && activeIndex.value >= 0) {
      // Only swallow Enter when it actually picks or creates something, so it
      // still submits the surrounding form otherwise.
      event.preventDefault()
      pick(activeIndex.value)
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
  // Select-all so the first keystroke replaces the department already in the box.
  inputRef.value?.select()
}

function onClickOutside(event: MouseEvent) {
  if (rootRef.value && !rootRef.value.contains(event.target as Node)) close()
}

// Keep the input in step with the model when a parent hydrates it: the job
// settings page fills the form in once the job has loaded, and the new-job
// page restores a draft.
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
        :disabled="disabled || creating"
        :maxlength="DEPARTMENT_NAME_MAX_LENGTH"
        :placeholder="placeholder ?? t(canCreate ? 'dashboard.departmentCombobox.phSearch' : 'dashboard.departmentCombobox.phSearchOnly')"
        class="w-full rounded-lg border pl-3 pr-9 text-sm text-surface-900 dark:text-surface-100 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors disabled:opacity-60"
        :class="[inputClass, invalid || createError ? 'border-danger-300 ring-1 ring-danger-100' : 'border-surface-300 dark:border-surface-700']"
        @focus="onFocus"
        @input="open"
        @keydown="onKeydown"
      >
      <Loader2
        v-if="creating"
        class="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-surface-400"
      />
      <button
        v-else-if="model && !disabled"
        type="button"
        :aria-label="t('dashboard.departmentCombobox.clearSelection')"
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
        v-for="(option, index) in rows.matches"
        :id="optionId(index)"
        :key="option.id"
        role="option"
        :aria-selected="index === activeIndex"
        :data-active="index === activeIndex"
        class="flex cursor-pointer items-center gap-2 py-2 pr-3 text-sm text-surface-800 dark:text-surface-200"
        :class="index === activeIndex ? 'bg-surface-100 dark:bg-surface-800' : ''"
        :style="{ paddingLeft: `${0.75 + (activeQuery ? 0 : option.depth)}rem` }"
        @mouseenter="activeIndex = index"
        @mousedown.prevent="select(option)"
      >
        <span class="truncate">{{ option.name }}</span>
        <span
          v-if="activeQuery && option.ancestors.length"
          class="truncate text-xs text-surface-400 dark:text-surface-500"
        >{{ option.ancestors.join(' › ') }}</span>
        <Check v-if="option.id === model" class="ml-auto size-4 shrink-0 text-brand-500" />
      </li>
      <li
        v-if="rows.createName"
        :id="optionId(createIndex)"
        role="option"
        :aria-selected="activeIndex === createIndex"
        :data-active="activeIndex === createIndex"
        class="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm font-medium text-brand-700 dark:text-brand-300"
        :class="[
          activeIndex === createIndex ? 'bg-surface-100 dark:bg-surface-800' : '',
          rows.matches.length ? 'mt-1 border-t border-surface-200 pt-2 dark:border-surface-700' : '',
        ]"
        @mouseenter="activeIndex = createIndex"
        @mousedown.prevent="createFromQuery"
      >
        <Loader2 v-if="creating" class="size-4 shrink-0 animate-spin" />
        <Plus v-else class="size-4 shrink-0" />
        <span class="truncate">
          {{ creating ? t('dashboard.departmentCombobox.creating') : t('dashboard.departmentCombobox.create', { name: rows.createName }) }}
        </span>
      </li>
      <li v-if="!rowCount" class="px-3 py-2 text-sm text-surface-500 dark:text-surface-400">
        {{ activeQuery
          ? t('dashboard.departmentCombobox.noMatch', { query: activeQuery })
          : t(canCreate ? 'dashboard.departmentCombobox.empty' : 'dashboard.departmentCombobox.emptyReadOnly') }}
      </li>
    </ul>

    <p v-if="createError" class="mt-1.5 text-xs font-medium text-danger-600 dark:text-danger-400">
      {{ createError }}
    </p>
  </div>
</template>
