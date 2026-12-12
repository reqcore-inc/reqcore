<script setup lang="ts">
/**
 * A priority ranking answer, read back as the numbered list it is: 1 is what
 * the applicant put first. Used everywhere an answer is shown.
 */
defineProps<{ items: readonly string[] }>()
</script>

<template>
  <ol class="list-decimal space-y-0.5 pl-5 marker:text-surface-400 marker:font-medium">
    <li v-for="(item, index) in items" :key="`${index}-${item}`">{{ item }}</li>
  </ol>
</template>
