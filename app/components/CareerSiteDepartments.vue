<script setup lang="ts">
import { ArrowRight } from 'lucide-vue-next'
import type { DepartmentsData } from '~~/shared/career-site'
import { groupRolesByDepartment } from '~~/shared/career-site'
import type { CareerSiteJob } from '~/components/CareerSiteJobs.vue'

/**
 * The departments block: the teams that are hiring, each card carrying its
 * open-role count and dropping the reader into that part of the roles list.
 *
 * The directory is folded out of the same open roles the list below renders
 * (`groupRolesByDepartment`), never out of the org tree — so a department with
 * nothing open is not advertised, the counts cannot drift from the list, and a
 * rename in Settings → Departments shows up without republishing the page.
 *
 * Renders nothing when no open role names a department. Like the team block it
 * ships in a template, so it has to disappear cleanly for the orgs that never
 * set departments up; the builder preview shows stand-ins instead.
 */
const props = withDefaults(defineProps<{
  data: DepartmentsData
  jobs?: CareerSiteJob[] | null
  /**
   * Whether the roles list is grouped by department. Only then does a card
   * have its own anchor to land on; otherwise every card scrolls to the list.
   */
  grouped?: boolean
  preview?: boolean
}>(), { jobs: null, grouped: false, preview: false })

const SAMPLE_DEPARTMENTS = [
  { key: 'sample-eng', name: 'Engineering', count: 4 },
  { key: 'sample-cs', name: 'Customer Success', count: 2 },
  { key: 'sample-fin', name: 'Finance', count: 1 },
  { key: 'sample-ops', name: 'Operations', count: 1 },
]

const departments = computed(() => {
  // Departments only — the roles that belong to none of them are the roles
  // list's business, not something to give a card to.
  const groups = groupRolesByDepartment(props.jobs ?? [])
    .filter((g) => g.name)
    .map((g) => ({ key: g.key, name: g.name as string, count: g.roles.length, anchor: g.anchor }))
  if (groups.length) return groups
  return props.preview
    ? SAMPLE_DEPARTMENTS.map((d) => ({ ...d, anchor: '' }))
    : []
})

/** Sample cards, and cards in the editor, have nowhere to go. */
function hrefFor(anchor: string): string | null {
  if (props.preview) return null
  return props.grouped && anchor ? `#${anchor}` : '#jobs'
}

const gridClass = computed(() => {
  const n = departments.value.length
  if (n === 1) return 'mx-auto max-w-sm'
  if (n === 2) return 'mx-auto max-w-3xl @sm:grid-cols-2'
  if (n === 3) return 'mx-auto max-w-5xl @sm:grid-cols-2 @lg:grid-cols-3'
  return '@sm:grid-cols-2 @lg:grid-cols-3 @xl:grid-cols-4'
})
</script>

<template>
  <div v-if="departments.length" class="mx-auto max-w-6xl px-6 @md:px-10">
    <CareerSiteSectionHeading :title="data.title" :intro="data.intro" align="center" />
    <div class="grid gap-4 @md:gap-5" :class="gridClass">
      <component
        :is="hrefFor(dep.anchor) ? 'a' : 'div'"
        v-for="dep in departments"
        :key="dep.key"
        :href="hrefFor(dep.anchor) ?? undefined"
        class="group flex items-center justify-between gap-3 rounded-[var(--cs-radius)] border border-[var(--cs-border)] bg-[var(--cs-surface)] px-5 py-4 no-underline transition-all hover:-translate-y-0.5 hover:border-[var(--cs-accent)] hover:shadow-md"
      >
        <div class="min-w-0">
          <h3
            class="truncate text-base font-semibold text-[var(--cs-text)] transition-colors group-hover:text-[var(--cs-accent)]"
            :style="{ fontFamily: 'var(--cs-font-heading)' }"
          >
            {{ dep.name }}
          </h3>
          <p v-if="data.showCounts" class="mt-1 text-sm text-[var(--cs-muted)]">
            {{ $t('career.openRolesCount', { count: dep.count }, dep.count) }}
          </p>
        </div>
        <ArrowRight class="size-4 shrink-0 text-[var(--cs-muted)] transition-colors group-hover:text-[var(--cs-accent)]" />
      </component>
    </div>
  </div>
</template>
