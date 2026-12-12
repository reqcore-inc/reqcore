<script setup lang="ts">
import { ArrowRight } from 'lucide-vue-next'
import { memberInitials, type PublicTeamMember } from '~~/shared/member-profile'

/**
 * One colleague, in the career theme.
 *
 *  - `card`:    portrait on top, name, title and links below — the team grid.
 *  - `compact`: a small row for "also at …" lists on a profile page.
 *
 * The whole card is clickable through a stretched link on the name, so the
 * social icons can stay real links of their own without nesting anchors.
 */
const props = withDefaults(defineProps<{
  member: PublicTeamMember
  /** Where the profile page lives, or null when there is no page to go to. */
  to?: string | null
  variant?: 'card' | 'compact'
  /** Preview mode: nothing navigates. */
  inert?: boolean
}>(), { to: null, variant: 'card', inert: false })

const initials = computed(() => memberInitials(props.member.name))
const linkable = computed(() => !!props.to && !props.inert)
</script>

<template>
  <!-- ── Compact row ─────────────────────────────────────── -->
  <article
    v-if="variant === 'compact'"
    class="group relative flex items-center gap-3 rounded-[var(--cs-radius)] border border-[var(--cs-border)] bg-[var(--cs-surface)] p-3 transition hover:border-[var(--cs-accent)]"
  >
    <div class="size-12 shrink-0 overflow-hidden rounded-full bg-[var(--cs-bg-alt)]">
      <img v-if="member.avatar" :src="member.avatar" :alt="member.name" class="size-full object-cover" loading="lazy">
      <div v-else class="flex size-full items-center justify-center text-sm font-semibold" style="background: var(--cs-accent-soft); color: var(--cs-accent)">
        {{ initials }}
      </div>
    </div>
    <div class="min-w-0 flex-1">
      <p class="truncate font-semibold leading-tight text-[var(--cs-text)]">
        <NuxtLink v-if="linkable" :to="to!" class="no-underline after:absolute after:inset-0 after:rounded-[var(--cs-radius)]">{{ member.name }}</NuxtLink>
        <span v-else>{{ member.name }}</span>
      </p>
      <p v-if="member.title" class="truncate text-sm text-[var(--cs-muted)]">{{ member.title }}</p>
    </div>
    <ArrowRight class="size-4 shrink-0 text-[var(--cs-muted)] transition group-hover:translate-x-0.5 group-hover:text-[var(--cs-accent)]" />
  </article>

  <!-- ── Full card ───────────────────────────────────────── -->
  <article
    v-else
    class="group relative flex flex-col overflow-hidden rounded-[calc(var(--cs-radius)*1.25)] border border-[var(--cs-border)] bg-[var(--cs-surface)] transition duration-300 hover:-translate-y-1 hover:shadow-xl"
  >
    <div class="aspect-square overflow-hidden bg-[var(--cs-bg-alt)]">
      <img
        v-if="member.avatar"
        :src="member.avatar"
        :alt="member.name"
        loading="lazy"
        class="size-full object-cover transition duration-500 group-hover:scale-[1.04]"
      >
      <div
        v-else
        class="flex size-full items-center justify-center text-5xl font-semibold tracking-tight"
        :style="{ background: 'linear-gradient(135deg, var(--cs-accent-soft) 0%, var(--cs-bg-alt) 100%)', color: 'var(--cs-accent)', fontFamily: 'var(--cs-font-heading)' }"
      >
        {{ initials }}
      </div>
    </div>

    <div class="flex flex-1 flex-col p-5">
      <h3
        class="text-lg leading-snug text-[var(--cs-text)]"
        :style="{ fontFamily: 'var(--cs-font-heading)', fontWeight: 'var(--cs-heading-weight)', letterSpacing: 'var(--cs-heading-tracking)' }"
      >
        <NuxtLink
          v-if="linkable"
          :to="to!"
          class="no-underline after:absolute after:inset-0 after:rounded-[calc(var(--cs-radius)*1.25)] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-[var(--cs-accent)]"
        >
          {{ member.name }}
        </NuxtLink>
        <span v-else>{{ member.name }}</span>
      </h3>
      <p v-if="member.title" class="mt-0.5 text-sm text-[var(--cs-muted)]">{{ member.title }}</p>

      <div class="mt-4 flex items-center justify-between gap-3">
        <!-- Wrapped: the links row renders nothing for a member without links,
             and a class on a component that renders a comment cannot be inherited. -->
        <div class="relative z-10">
          <CareerSiteSocialLinks :links="member.links" :inert="inert" />
        </div>
        <span
          v-if="to"
          class="ml-auto inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[var(--cs-accent)] transition group-hover:gap-1.5"
        >
          {{ $t('career.team.viewProfile') }}
          <ArrowRight class="size-3.5" />
        </span>
      </div>
    </div>
  </article>
</template>
