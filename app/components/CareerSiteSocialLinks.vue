<script setup lang="ts">
import type { Component } from 'vue'
import { Github, Globe, Instagram, Linkedin, Twitter } from 'lucide-vue-next'
import { MEMBER_PROFILE_LINK_META, type MemberProfileLink, type MemberProfileLinkType } from '~~/shared/member-profile'

/**
 * A row of a colleague's social links, as icon buttons in the career theme.
 *
 *  - `subtle`: quiet round icons for a card, where the name is the headline.
 *  - `pill`:   labelled pills for the profile hero, where the links are the
 *              page's own call to action.
 *
 * Links open in a new tab with `rel="me"`, the microformat that ties a
 * profile page to the accounts it lists.
 */
const props = withDefaults(defineProps<{
  links: MemberProfileLink[]
  variant?: 'subtle' | 'pill'
  /** Preview mode: the links render but do not navigate. */
  inert?: boolean
}>(), { variant: 'subtle', inert: false })

const ICONS: Record<MemberProfileLinkType, Component> = {
  linkedin: Linkedin,
  github: Github,
  x: Twitter,
  instagram: Instagram,
  website: Globe,
}

function label(link: MemberProfileLink): string {
  if (link.type !== 'website') return MEMBER_PROFILE_LINK_META[link.type].label
  try {
    return new URL(link.url).hostname.replace(/^www\./, '')
  } catch {
    return MEMBER_PROFILE_LINK_META.website.label
  }
}

const visible = computed(() => props.links.filter((l) => l.url))
</script>

<template>
  <ul v-if="visible.length" class="flex flex-wrap items-center gap-2" :aria-label="$t('career.team.links')">
    <li v-for="link in visible" :key="link.type">
      <a
        :href="link.url"
        target="_blank"
        rel="me noopener noreferrer"
        :aria-label="label(link)"
        :title="label(link)"
        class="inline-flex items-center gap-1.5 no-underline transition"
        :class="variant === 'pill'
          ? 'h-9 rounded-full border border-[var(--cs-border)] bg-[var(--cs-surface)] px-3.5 text-sm font-medium text-[var(--cs-text)] hover:border-[var(--cs-accent)] hover:text-[var(--cs-accent)]'
          : 'size-8 justify-center rounded-full text-[var(--cs-muted)] hover:bg-[var(--cs-accent-soft)] hover:text-[var(--cs-accent)]'"
        @click="inert && $event.preventDefault()"
      >
        <component :is="ICONS[link.type]" class="size-4" />
        <span v-if="variant === 'pill'">{{ label(link) }}</span>
      </a>
    </li>
  </ul>
</template>
