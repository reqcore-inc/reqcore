<script setup lang="ts">
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-vue-next'
import { isCompleteRanking, moveRankingItem } from '~~/shared/ranking'

/**
 * A priority ranking answer: the applicant puts every item in order, most
 * important at the top.
 *
 * Three ways to move an item, all ending in the same `move()`:
 *  - drag the grip (pointer events, so it works with touch as well as a mouse);
 *  - the up and down buttons on each row (keyboard and screen readers);
 *  - nothing else — no hidden shortcut a sighted keyboard user would not find.
 *
 * Until the applicant moves something (or confirms the order as shown), the
 * question is unanswered: an untouched list in the recruiter's own order is not
 * the applicant's ranking, and counting it as one would make "required"
 * meaningless. Every move announces the new position in a polite live region,
 * and focus stays on the item that moved.
 */

const props = defineProps<{
  questionId: string
  items: string[]
  required?: boolean
  error?: string
  describedBy?: string
}>()

const model = defineModel<string | string[] | number | boolean | undefined>()

const { t } = useI18n()

const ranked = computed(() => isCompleteRanking(model.value, props.items))

/** What the list shows: the applicant's ranking once given, else the items as authored. */
const order = ref<string[]>([])
function sync() {
  order.value = ranked.value ? [...(model.value as string[])] : [...props.items]
}
sync()
watch(() => [model.value, props.items], () => {
  const current = ranked.value ? (model.value as string[]) : props.items
  if (current.join('\u0000') !== order.value.join('\u0000')) sync()
}, { deep: true })

const announcement = ref('')
const listRef = ref<HTMLOListElement | null>(null)

function commit(next: string[]) {
  order.value = next
  model.value = [...next]
}

async function move(from: number, to: number, focus?: 'up' | 'down') {
  if (to < 0 || to >= order.value.length || from === to) return
  const item = order.value[from]!
  commit(moveRankingItem(order.value, from, to))
  announcement.value = t('jobs.question.rankingMoved', { item, position: to + 1, total: order.value.length })
  if (!focus) return
  // Keep focus on the item that moved. At the top or bottom the button it was
  // on is disabled, so hand focus to the other one rather than losing it.
  await nextTick()
  const atEdge = (focus === 'up' && to === 0) || (focus === 'down' && to === order.value.length - 1)
  const which = atEdge ? (focus === 'up' ? 'down' : 'up') : focus
  listRef.value?.querySelector<HTMLButtonElement>(`[data-rank-index="${to}"][data-rank-dir="${which}"]`)?.focus()
}

function keepOrder() {
  commit([...order.value])
  announcement.value = t('jobs.question.rankingConfirmed')
}

function clearRanking() {
  model.value = undefined
  order.value = [...props.items]
  announcement.value = t('jobs.question.rankingCleared')
}

// ── Dragging (pointer events: mouse, pen and touch alike) ──
//
// Move and up are heard on the window, not the grip: reordering moves the
// grip's row in the DOM, which drops pointer capture, and a grip-bound
// `pointerup` would then never arrive and the new order never be saved.
const dragIndex = ref<number | null>(null)

function onPointerDown(event: PointerEvent, index: number) {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  event.preventDefault()
  dragIndex.value = index
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
}

function onPointerMove(event: PointerEvent) {
  if (dragIndex.value === null || !listRef.value) return
  const rows = [...listRef.value.children] as HTMLElement[]
  let target = dragIndex.value
  for (let i = 0; i < rows.length; i++) {
    const rect = rows[i]!.getBoundingClientRect()
    if (event.clientY < rect.top + rect.height / 2) { target = i; break }
    target = i
  }
  if (target !== dragIndex.value) {
    order.value = moveRankingItem(order.value, dragIndex.value, target)
    dragIndex.value = target
  }
}

function stopListening() {
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
  window.removeEventListener('pointercancel', onPointerUp)
}

function onPointerUp() {
  stopListening()
  if (dragIndex.value === null) return
  const index = dragIndex.value
  dragIndex.value = null
  commit([...order.value])
  announcement.value = t('jobs.question.rankingMoved', { item: order.value[index], position: index + 1, total: order.value.length })
}

onBeforeUnmount(stopListening)
</script>

<template>
  <div
    role="group"
    :aria-labelledby="`q-${questionId}-label`"
    :aria-describedby="[`q-${questionId}-ranking-help`, describedBy].filter(Boolean).join(' ')"
    class="mt-1"
  >
    <p :id="`q-${questionId}-ranking-help`" class="mb-2 text-xs text-surface-500 dark:text-surface-400">
      {{ t('jobs.question.rankingHint') }}
    </p>

    <ol ref="listRef" class="space-y-1.5" :aria-label="t('jobs.question.rankingListLabel')">
      <li
        v-for="(item, index) in order"
        :key="item"
        class="flex items-center gap-2 rounded-lg border bg-white px-2 py-1.5 text-sm transition-shadow dark:bg-surface-900"
        :class="[
          dragIndex === index ? 'border-brand-400 shadow-md dark:border-brand-600' : (error ? 'border-danger-300 dark:border-danger-700' : 'border-surface-300 dark:border-surface-700'),
        ]"
      >
        <span
          class="flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
          :class="ranked ? 'bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300' : 'bg-surface-100 text-surface-500 dark:bg-surface-800 dark:text-surface-400'"
          aria-hidden="true"
        >{{ index + 1 }}</span>
        <span class="sr-only">{{ t('jobs.question.rankingPosition', { position: index + 1, total: order.length }) }}</span>
        <span class="min-w-0 flex-1 break-words text-surface-800 dark:text-surface-200">{{ item }}</span>

        <button
          type="button"
          class="btn btn-ghost btn-sm size-9 shrink-0 p-0"
          :data-rank-index="index"
          data-rank-dir="up"
          :disabled="index === 0"
          :aria-label="t('jobs.question.rankingMoveUp', { item })"
          @click="move(index, index - 1, 'up')"
        >
          <ArrowUp class="size-4" />
        </button>
        <button
          type="button"
          class="btn btn-ghost btn-sm size-9 shrink-0 p-0"
          :data-rank-index="index"
          data-rank-dir="down"
          :disabled="index === order.length - 1"
          :aria-label="t('jobs.question.rankingMoveDown', { item })"
          @click="move(index, index + 1, 'down')"
        >
          <ArrowDown class="size-4" />
        </button>
        <!-- Pointer-only affordance: keyboard and screen-reader users have the
             buttons, so the grip stays out of the tab order and the a11y tree. -->
        <span
          class="flex size-9 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded-lg text-surface-400 hover:bg-surface-100 active:cursor-grabbing dark:hover:bg-surface-800"
          aria-hidden="true"
          :title="t('jobs.question.rankingDrag')"
          @pointerdown="onPointerDown($event, index)"
        >
          <GripVertical class="size-4" />
        </span>
      </li>
    </ol>

    <div class="mt-2 flex flex-wrap items-center gap-2">
      <button v-if="!ranked" type="button" class="btn btn-secondary btn-sm" @click="keepOrder">
        {{ t('jobs.question.rankingKeepOrder') }}
      </button>
      <span v-else class="text-xs text-success-600 dark:text-success-400">{{ t('jobs.question.rankingDone') }}</span>
      <button v-if="ranked && !required" type="button" class="btn btn-ghost btn-sm" @click="clearRanking">
        {{ t('jobs.question.rankingClear') }}
      </button>
    </div>

    <p class="sr-only" aria-live="polite" aria-atomic="true">{{ announcement }}</p>
  </div>
</template>
