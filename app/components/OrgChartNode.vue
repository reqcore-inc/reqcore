<script setup lang="ts">
/**
 * One box in the org chart, plus its subtree. Recursive: the connectors are
 * drawn by OrgChart.vue's scoped CSS on the `ul`/`li` skeleton, so this
 * component only renders the card and the list of children.
 */
import { Building2, ChevronDown, ChevronUp, Crown, Network, ShieldCheck, Users } from 'lucide-vue-next'
import type { OrgChartNode as OrgChartNodeData, OrgChartPerson } from '~~/shared/org-chart'

const props = defineProps<{
  node: OrgChartNodeData
  selectedId: string | null
  currentUserId: string | null
  /** Ids whose children are hidden. */
  collapsed: ReadonlySet<string>
}>()

const emit = defineEmits<{
  select: [id: string]
  toggle: [id: string]
}>()

const MAX_AVATARS = 5

const isSelected = computed(() => props.selectedId === props.node.id)
const isCollapsed = computed(() => props.collapsed.has(props.node.id))
const hasChildren = computed(() => props.node.children.length > 0)
const containsMe = computed(() => !!props.currentUserId && props.node.people.some(p => p.userId === props.currentUserId))

const shownPeople = computed(() => props.node.people.slice(0, MAX_AVATARS))
const overflow = computed(() => Math.max(0, props.node.people.length - MAX_AVATARS))

const icon = computed(() => {
  switch (props.node.kind) {
    case 'org': return Building2
    case 'department': return Network
    default: return Users
  }
})

function initials(person: OrgChartPerson): string {
  const parts = person.name.split(' ').filter(Boolean)
  if (parts.length >= 2) return `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase()
  return (person.name[0] ?? person.email[0] ?? '?').toUpperCase()
}
</script>

<template>
  <li class="org-chart-li">
    <button
      type="button"
      class="org-chart-card group relative w-52 rounded-xl border bg-white dark:bg-surface-900 p-3 text-left transition-all shadow-sm"
      :class="[
        isSelected
          ? 'border-brand-500 ring-2 ring-brand-500/30'
          : 'border-surface-200 dark:border-surface-800 hover:border-brand-300 dark:hover:border-brand-700',
        node.kind === 'org' && 'bg-gradient-to-b from-brand-50/60 to-white dark:from-brand-950/40 dark:to-surface-900',
      ]"
      :aria-pressed="isSelected"
      @click="emit('select', node.id)"
    >
      <span
        v-if="containsMe"
        class="absolute -top-2 right-3 rounded-full bg-brand-600 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wide text-white"
      >
        {{ $t('dashboard.organization.chart.you') }}
      </span>

      <div class="flex items-start gap-2.5">
        <div
          class="flex size-8 shrink-0 items-center justify-center rounded-lg"
          :class="node.kind === 'org'
            ? 'bg-brand-100 dark:bg-brand-900/50 text-brand-600 dark:text-brand-400'
            : 'bg-surface-100 dark:bg-surface-800 text-surface-500 dark:text-surface-400'"
        >
          <component :is="icon" class="size-4" />
        </div>
        <div class="min-w-0 flex-1">
          <div class="truncate text-sm font-semibold text-surface-900 dark:text-surface-100">
            {{ node.name }}
          </div>
          <div class="mt-0.5 text-2xs text-surface-500 dark:text-surface-400">
            <template v-if="node.kind === 'org'">
              {{ $t('dashboard.organization.chart.leadership', { count: node.people.length }) }}
            </template>
            <template v-else>
              {{ $t('dashboard.organization.chart.people', { count: node.people.length }, node.people.length) }}
              <template v-if="node.kind === 'department'">
                · {{ $t('dashboard.organization.chart.openRoles', { count: node.openJobCount }, node.openJobCount) }}
              </template>
            </template>
          </div>
        </div>
      </div>

      <!-- Department heads -->
      <div v-if="node.heads.length" class="mt-2.5 space-y-1">
        <div
          v-for="head in node.heads.slice(0, 2)"
          :key="head.key"
          class="flex items-center gap-1.5 text-xs text-surface-700 dark:text-surface-300"
        >
          <Crown class="size-3 shrink-0 text-warning-500" />
          <span class="truncate">{{ head.name }}</span>
        </div>
      </div>

      <!-- Avatars -->
      <div v-if="node.people.length" class="mt-2.5 flex items-center">
        <div class="flex -space-x-1.5">
          <span
            v-for="person in shownPeople"
            :key="person.key"
            class="relative inline-flex size-6 items-center justify-center overflow-hidden rounded-full border-2 border-white dark:border-surface-900 bg-surface-200 dark:bg-surface-700 text-[9px] font-semibold text-surface-700 dark:text-surface-200"
            :class="person.pending && 'opacity-60'"
            :title="person.name"
          >
            <img v-if="person.image" :src="person.image" :alt="person.name" class="size-full object-cover" />
            <template v-else>{{ initials(person) }}</template>
            <ShieldCheck
              v-if="person.orgRole === 'owner' || person.orgRole === 'admin'"
              class="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full bg-white dark:bg-surface-900 text-brand-600 dark:text-brand-400"
            />
          </span>
        </div>
        <span v-if="overflow" class="ml-2 text-2xs text-surface-500 dark:text-surface-400">+{{ overflow }}</span>
      </div>
      <p v-else-if="node.kind === 'department'" class="mt-2.5 text-2xs italic text-surface-400 dark:text-surface-500">
        {{ $t('dashboard.organization.chart.nobodyYet') }}
      </p>

      <!-- Collapse toggle -->
      <span
        v-if="hasChildren"
        role="button"
        tabindex="0"
        class="absolute -bottom-3 left-1/2 flex size-6 -translate-x-1/2 items-center justify-center rounded-full border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 text-surface-500 shadow-sm transition-colors hover:text-surface-900 dark:hover:text-surface-100"
        :aria-label="isCollapsed ? $t('dashboard.organization.chart.expand') : $t('dashboard.organization.chart.collapse')"
        @click.stop="emit('toggle', node.id)"
        @keydown.enter.stop.prevent="emit('toggle', node.id)"
        @keydown.space.stop.prevent="emit('toggle', node.id)"
      >
        <ChevronUp v-if="!isCollapsed" class="size-3.5" />
        <ChevronDown v-else class="size-3.5" />
      </span>
    </button>

    <ul v-if="hasChildren && !isCollapsed" class="org-chart-ul">
      <OrgChartNode
        v-for="child in node.children"
        :key="child.id"
        :node="child"
        :selected-id="selectedId"
        :current-user-id="currentUserId"
        :collapsed="collapsed"
        @select="emit('select', $event)"
        @toggle="emit('toggle', $event)"
      />
    </ul>
  </li>
</template>
