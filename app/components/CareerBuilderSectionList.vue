<script setup lang="ts">
import {
  GripVertical, Eye, EyeOff, Trash2, Plus, ChevronUp, ChevronDown, Lock, LayoutTemplate,
  Image as ImageIcon, Quote, BarChart3, Gift, Heart, Briefcase, Megaphone, Info, Video,
  FileText, Building2, ClipboardList, Inbox, UsersRound, Network,
} from 'lucide-vue-next'
import {
  CAREER_LIMITS, createSection, sectionTypesForScope,
  type CareerSection, type CareerSectionType,
} from '~~/shared/career-site'
import CareerBuilderSectionLayoutPreview from './CareerBuilderSectionLayoutPreview.vue'

const { t } = useI18n()
const { sectionMeta } = useCareerBuilderLabels()

/**
 * Left rail of the builder: the ordered section outline. Supports drag reorder
 * (HTML5 DnD, same pattern as ApplicationBuilder), keyboard-friendly up/down
 * buttons, visibility toggles, removal and an "add section" menu.
 *
 * Shared by both builders. The career page pins its hero to the top; the job
 * page pins its description to the top and its application form to the bottom,
 * which is the only thing that differs between them.
 *
 * Mutates `sections` in place — the parent owns the reactive content object.
 */
const props = withDefaults(defineProps<{
  sections: CareerSection[]
  selectedId: string | null
  orgName: string
  disabled?: boolean
  /** Which builder this rail is for — decides the addable types. */
  scope?: 'career' | 'job'
  /** Type locked to the top of the list. */
  pinnedFirstType?: CareerSectionType
  /** Type locked to the bottom, if the page has one. */
  pinnedLastType?: CareerSectionType | null
  /** New sections land just above this type, when it is present. */
  insertBeforeType?: CareerSectionType | null
  showTemplates?: boolean
}>(), {
  disabled: false,
  scope: 'career',
  pinnedFirstType: 'hero',
  pinnedLastType: null,
  insertBeforeType: 'jobs',
  showTemplates: true,
})

const emit = defineEmits<{
  select: [id: string]
  changed: []
  templates: []
}>()

const ICONS: Record<CareerSectionType, unknown> = {
  hero: LayoutTemplate, about: Info, values: Heart, stats: BarChart3, perks: Gift,
  gallery: ImageIcon, video: Video, testimonials: Quote, jobs: Briefcase, cta: Megaphone,
  open_application: Inbox, team: UsersRound, departments: Network,
  description: FileText, company: Building2, form: ClipboardList,
}

const addOpen = ref(false)
const previewType = ref<CareerSectionType | null>(null)
const addable = computed(() => sectionTypesForScope(props.scope).filter((t) => {
  const meta = sectionMeta.value[t]
  if (meta.fixed) return false
  if (meta.single && props.sections.some((s) => s.type === t)) return false
  return true
}))
const atLimit = computed(() => props.sections.length >= CAREER_LIMITS.maxSections)

/** Sections locked to an end of the list: never dragged, hidden or removed. */
function isPinned(s: CareerSection) {
  return s.type === props.pinnedFirstType || (!!props.pinnedLastType && s.type === props.pinnedLastType)
}
function isFixed(s: CareerSection) {
  return !!sectionMeta.value[s.type].fixed
}
/** Highest index a free section may occupy — above a pinned tail, if there is one. */
const lastFreeIndex = computed(() =>
  props.sections.length - (props.pinnedLastType && props.sections.some((s) => s.type === props.pinnedLastType) ? 2 : 1))

function canMove(index: number, dir: -1 | 1) {
  const section = props.sections[index]
  if (!section || isPinned(section)) return false
  const target = index + dir
  return target >= 1 && target <= lastFreeIndex.value
}
function move(index: number, dir: -1 | 1) {
  if (props.disabled || !canMove(index, dir)) return
  const list = props.sections
  const [item] = list.splice(index, 1)
  if (!item) return
  list.splice(index + dir, 0, item)
  emit('changed')
}
function toggleVisible(s: CareerSection) {
  if (props.disabled || isPinned(s)) return
  s.visible = !s.visible
  emit('changed')
}
function remove(index: number) {
  if (props.disabled) return
  const s = props.sections[index]
  if (!s || isFixed(s)) return
  props.sections.splice(index, 1)
  emit('changed')
  const next = props.sections[Math.min(index, props.sections.length - 1)]
  if (next) emit('select', next.id)
}
function add(type: CareerSectionType) {
  if (props.disabled || atLimit.value) return
  const section = createSection(type, props.orgName)
  // New sections land just above the page's closing block — the roles list on
  // a career page, the application form on a job page — because that is where
  // a visitor reads them. A closing CTA goes after it instead.
  const anchor = props.insertBeforeType
  const anchorIndex = anchor ? props.sections.findIndex((s) => s.type === anchor) : -1
  const insertAt = anchorIndex > 0 && type !== 'cta' ? anchorIndex : lastFreeIndex.value + 1
  props.sections.splice(insertAt, 0, section)
  addOpen.value = false
  previewType.value = null
  emit('changed')
  emit('select', section.id)
}

// ── Drag & drop ─────────────────────────────────────────────
const draggedId = ref<string | null>(null)
function onDragStart(e: DragEvent, s: CareerSection) {
  if (props.disabled || isPinned(s)) { e.preventDefault(); return }
  draggedId.value = s.id
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', s.id)
  }
}
function onDragOver(e: DragEvent, target: CareerSection) {
  if (!draggedId.value || draggedId.value === target.id || isPinned(target)) return
  e.preventDefault()
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
}
function onDrop(e: DragEvent, target: CareerSection) {
  e.preventDefault()
  const sourceId = draggedId.value ?? e.dataTransfer?.getData('text/plain')
  draggedId.value = null
  if (!sourceId || sourceId === target.id || isPinned(target)) return
  const list = props.sections
  const from = list.findIndex((s) => s.id === sourceId)
  if (from < 0) return
  const [moved] = list.splice(from, 1)
  if (!moved) return
  const to = list.findIndex((s) => s.id === target.id)
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const after = e.clientY > rect.top + rect.height / 2
  // Clamped inside the free range so a drop can never land above the pinned
  // head or below the pinned tail.
  list.splice(Math.min(Math.max(1, after ? to + 1 : to), lastFreeIndex.value), 0, moved)
  emit('changed')
}
function onDragEnd() {
  draggedId.value = null
}
</script>

<template>
  <div class="flex h-full flex-col">
    <div class="flex items-center justify-between px-4 py-3">
      <h2 class="text-xs font-semibold uppercase tracking-wide text-surface-500 dark:text-surface-400">{{ $t('dashboard.careerBuilder.sectionList.title') }}</h2>
      <span class="text-3xs tabular-nums text-surface-400">{{ sections.length }}/{{ CAREER_LIMITS.maxSections }}</span>
    </div>

    <ol class="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-2">
      <li
        v-for="(s, index) in sections"
        :key="s.id"
        :draggable="!disabled && !isPinned(s)"
        class="group flex items-center gap-1 rounded-lg border px-1.5 py-1.5 text-sm transition-colors"
        :class="[
          selectedId === s.id
            ? 'border-brand-300 dark:border-brand-700 bg-brand-50 dark:bg-brand-950/40'
            : 'border-transparent hover:bg-surface-100 dark:hover:bg-surface-800',
          draggedId === s.id && 'opacity-40',
          !s.visible && 'text-surface-400',
        ]"
        @dragstart="onDragStart($event, s)"
        @dragover="onDragOver($event, s)"
        @drop="onDrop($event, s)"
        @dragend="onDragEnd"
      >
        <span
          class="shrink-0 text-surface-300 dark:text-surface-600"
          :class="isPinned(s) ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'"
          :title="isPinned(s) ? $t('dashboard.careerBuilder.sectionList.staysInPlace', { name: sectionMeta[s.type].label }) : $t('dashboard.careerBuilder.sectionList.dragToReorder')"
        >
          <Lock v-if="isPinned(s)" class="size-3.5" />
          <GripVertical v-else class="size-4" />
        </span>
        <button
          type="button"
          class="flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-0.5 text-left"
          @click="emit('select', s.id)"
        >
          <component :is="ICONS[s.type]" class="size-4 shrink-0" :class="selectedId === s.id ? 'text-brand-600 dark:text-brand-400' : 'text-surface-400'" />
          <span class="truncate font-medium" :class="selectedId === s.id ? 'text-brand-700 dark:text-brand-300' : 'text-surface-700 dark:text-surface-200'">
            {{ sectionMeta[s.type].label }}
          </span>
        </button>
        <!-- Always shown on touch: without hover, reorder/hide/remove would be
             unreachable, and tapping a row jumps to the content tab. -->
        <span class="flex shrink-0 items-center transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100" :class="selectedId === s.id && 'lg:opacity-100'">
          <button type="button" class="rounded p-1 text-surface-400 hover:text-surface-700 dark:hover:text-surface-200 disabled:opacity-30" :disabled="disabled || !canMove(index, -1)" :title="$t('dashboard.careerBuilder.sectionList.moveUp')" @click="move(index, -1)">
            <ChevronUp class="size-3.5" />
          </button>
          <button type="button" class="rounded p-1 text-surface-400 hover:text-surface-700 dark:hover:text-surface-200 disabled:opacity-30" :disabled="disabled || !canMove(index, 1)" :title="$t('dashboard.careerBuilder.sectionList.moveDown')" @click="move(index, 1)">
            <ChevronDown class="size-3.5" />
          </button>
          <button
            v-if="!isPinned(s)"
            type="button"
            class="rounded p-1 text-surface-400 hover:text-surface-700 dark:hover:text-surface-200 disabled:opacity-30"
            :disabled="disabled"
            :title="s.visible ? $t('dashboard.careerBuilder.sectionList.hideSection') : $t('dashboard.careerBuilder.sectionList.showSection')"
            @click="toggleVisible(s)"
          >
            <Eye v-if="s.visible" class="size-3.5" />
            <EyeOff v-else class="size-3.5" />
          </button>
          <button
            v-if="!isFixed(s)"
            type="button"
            class="rounded p-1 text-surface-400 hover:text-danger-600 dark:hover:text-danger-400 disabled:opacity-30"
            :disabled="disabled"
            :title="$t('dashboard.careerBuilder.sectionList.removeSection')"
            @click="remove(index)"
          >
            <Trash2 class="size-3.5" />
          </button>
        </span>
      </li>
    </ol>

    <!-- Add section -->
    <div class="relative shrink-0 border-t border-surface-200 dark:border-surface-800 p-2">
      <button
        type="button"
        :disabled="disabled || atLimit"
        class="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-surface-300 dark:border-surface-700 px-3 py-2 text-xs font-medium text-surface-600 dark:text-surface-300 hover:border-brand-400 hover:text-brand-600 dark:hover:text-brand-400 disabled:opacity-50 transition-colors"
        @click="addOpen = !addOpen"
      >
        <Plus class="size-3.5" />
        {{ atLimit ? $t('dashboard.careerBuilder.sectionList.limitReached') : $t('dashboard.careerBuilder.sectionList.addSection') }}
      </button>
      <div
        v-if="addOpen && !atLimit"
        class="mt-2 max-h-[45vh] space-y-0.5 overflow-y-auto rounded-lg border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 p-1 shadow-lg lg:max-h-none lg:overflow-visible"
        @mouseleave="previewType = null"
      >
        <button
          v-for="t in addable"
          :key="t"
          type="button"
          class="flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
          :aria-describedby="previewType === t ? 'career-section-layout-preview' : undefined"
          @mouseenter="previewType = t"
          @focus="previewType = t"
          @blur="previewType = null"
          @click="add(t)"
        >
          <component :is="ICONS[t]" class="mt-0.5 size-4 shrink-0 text-surface-400" />
          <span class="min-w-0">
            <span class="block text-xs font-semibold text-surface-800 dark:text-surface-100">{{ sectionMeta[t].label }}</span>
            <span class="block text-2xs leading-snug text-surface-500 dark:text-surface-400">{{ sectionMeta[t].description }}</span>
          </span>
        </button>

        <div
          v-if="previewType"
          id="career-section-layout-preview"
          role="tooltip"
          class="pointer-events-none absolute bottom-full right-2 z-30 mb-2 w-56 overflow-hidden rounded-xl border border-surface-200 bg-white shadow-xl dark:border-surface-700 dark:bg-surface-900 lg:bottom-0 lg:left-full lg:right-auto lg:mb-0 lg:ml-3"
        >
          <div class="border-b border-surface-100 px-3 py-2 dark:border-surface-800">
            <p class="text-3xs font-semibold uppercase tracking-wide text-surface-400">{{ $t('dashboard.careerBuilder.sectionList.layoutPreview') }}</p>
            <p class="mt-0.5 text-xs font-semibold text-surface-800 dark:text-surface-100">{{ sectionMeta[previewType].label }}</p>
          </div>
          <div class="p-2.5">
            <CareerBuilderSectionLayoutPreview :type="previewType" />
          </div>
        </div>
      </div>
      <button
        v-if="showTemplates"
        type="button"
        :disabled="disabled"
        class="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-2xs font-medium text-surface-500 hover:text-surface-800 dark:hover:text-surface-200 disabled:opacity-50 transition-colors"
        @click="emit('templates')"
      >
        <LayoutTemplate class="size-3.5" />
        {{ $t('dashboard.careerBuilder.sectionList.startFromTemplate') }}
      </button>
    </div>
  </div>
</template>
