<script setup lang="ts">
import type { TeamData } from '~~/shared/career-site'
import { SAMPLE_TEAM_MEMBERS, type PublicTeamMember } from '~~/shared/member-profile'

/**
 * The team block on a career page: a grid of colleagues built from their
 * own profiles, each card opening the person's page under the career site.
 *
 * Renders nothing without members. The block ships in the default templates,
 * so a page can carry it before anyone has filled in a profile — and an empty
 * "Meet the team" heading over nothing is worse than no heading. The builder
 * preview shows stand-ins instead so the layout is visible while editing.
 */
const props = withDefaults(defineProps<{
  data: TeamData
  members?: PublicTeamMember[] | null
  /** `/career/:slug/team` — profile links are `${basePath}/${handle}`. Null disables them. */
  basePath?: string | null
  preview?: boolean
}>(), { members: null, basePath: null, preview: false })

const list = computed<PublicTeamMember[]>(() => {
  if (props.members?.length) return props.members
  return props.preview ? SAMPLE_TEAM_MEMBERS : []
})

/** Stand-ins have nowhere to go; real members link when the page knows its base path. */
function profileTo(member: PublicTeamMember): string | null {
  if (!props.basePath || !props.members?.length) return null
  return `${props.basePath}/${member.handle}`
}

const gridClass = computed(() => {
  const n = list.value.length
  if (n === 1) return 'mx-auto max-w-xs'
  if (n === 2) return 'mx-auto max-w-2xl @sm:grid-cols-2'
  if (n === 3) return 'mx-auto max-w-4xl @sm:grid-cols-2 @lg:grid-cols-3'
  return '@sm:grid-cols-2 @lg:grid-cols-3 @xl:grid-cols-4'
})
</script>

<template>
  <div v-if="list.length" class="mx-auto max-w-6xl px-6 @md:px-10">
    <CareerSiteSectionHeading :title="data.title" :intro="data.intro" align="center" />
    <div class="grid gap-5 @md:gap-6" :class="gridClass">
      <CareerSiteTeamMemberCard
        v-for="member in list"
        :key="member.handle"
        :member="member"
        :to="profileTo(member)"
        :inert="preview"
      />
    </div>
  </div>
</template>
