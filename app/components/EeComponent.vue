<script setup lang="ts">
/**
 * Renders an Enterprise Edition component by name, or nothing when this build
 * has no Enterprise layer. The AGPL core must not import from `ee/`, so a core
 * screen that embeds an Enterprise panel goes through this instead of naming
 * the component in its template. Props and listeners pass straight through.
 *
 *   <EeComponent name="AwardPanel" :application-id="id" />
 *
 * Works because ee/nuxt.config.ts registers its components globally.
 */
import { getCurrentInstance, computed } from 'vue'

defineOptions({ inheritAttrs: false })

const props = defineProps<{ name: string }>()
const components = getCurrentInstance()?.appContext.components ?? {}
const resolved = computed(() => components[props.name] ?? null)
</script>

<template>
  <component :is="resolved" v-if="resolved" v-bind="$attrs">
    <template v-for="(_, slot) in $slots" #[slot]="scope">
      <slot :name="slot" v-bind="scope ?? {}" />
    </template>
  </component>
</template>
