<script setup lang="ts">
defineProps<{
  title?: string
  intro?: string
  align?: 'left' | 'center'
}>()
</script>

<template>
  <div v-if="title?.trim() || intro?.trim()" class="mb-12" :class="align === 'center' ? 'mx-auto max-w-2xl text-center' : 'max-w-2xl'">
    <h2
      v-if="title?.trim()"
      class="text-3xl leading-tight text-[var(--cs-text)] @md:text-4xl"
      :style="{ fontFamily: 'var(--cs-font-heading)', fontWeight: 'var(--cs-heading-weight)', letterSpacing: 'var(--cs-heading-tracking)' }"
    >
      {{ title }}
    </h2>
    <p v-if="intro?.trim()" class="mt-4 text-lg leading-relaxed text-[var(--cs-muted)]">
      {{ intro }}
    </p>
  </div>
</template>
