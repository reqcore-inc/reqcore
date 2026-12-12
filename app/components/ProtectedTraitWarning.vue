<script setup lang="ts">
import { AlertTriangle, Info } from 'lucide-vue-next'
import type { ProtectedTraitCategory } from '~~/shared/protected-traits'

/**
 * Tells a recruiter that something they are writing looks like it asks about a
 * protected trait, and leaves the decision with them.
 *
 * Deliberately not an error and never attached to a disabled save button: what
 * an employer may ask turns on the role (a politiattest the law requires, a
 * question about tilrettelegging, a religious employer's own purpose), and a
 * gate that blocks the lawful cases gets routed around by putting the question
 * somewhere the checker cannot see it.
 *
 * `context` picks how loudly to say it. A question on the form is something a
 * human will read; a rule that rejects on the answer is a decision no human
 * sees, which is the case worth interrupting.
 */
const props = defineProps<{
  categories: ProtectedTraitCategory[]
  context: 'question' | 'rule' | 'ruleReject'
  /** Named when the warning is about a question other than the one in view. */
  questionLabel?: string
}>()

const { t } = useI18n()

const severe = computed(() => props.context === 'ruleReject')

const categoryLabels = computed(() =>
  props.categories.map(category => t(`compliance.protectedTrait.categories.${category}`)),
)
</script>

<template>
  <div
    class="rounded-lg border p-3 text-xs"
    :class="severe
      ? 'border-danger-300 dark:border-danger-800 bg-danger-50 dark:bg-danger-950/40'
      : 'border-warning-300 dark:border-warning-800 bg-warning-50 dark:bg-warning-950/40'"
  >
    <div class="flex gap-2">
      <component
        :is="severe ? AlertTriangle : Info"
        class="size-4 shrink-0 mt-px"
        :class="severe
          ? 'text-danger-600 dark:text-danger-400'
          : 'text-warning-600 dark:text-warning-400'"
      />
      <div class="space-y-1">
        <p
          class="font-medium"
          :class="severe
            ? 'text-danger-800 dark:text-danger-200'
            : 'text-warning-800 dark:text-warning-200'"
        >
          {{ $t(`compliance.protectedTrait.${context}.title`) }}
        </p>

        <p
          v-if="questionLabel"
          class="font-medium italic"
          :class="severe
            ? 'text-danger-700 dark:text-danger-300'
            : 'text-warning-700 dark:text-warning-300'"
        >
          “{{ questionLabel }}”
        </p>

        <p
          v-if="categoryLabels.length > 0"
          :class="severe
            ? 'text-danger-700 dark:text-danger-300'
            : 'text-warning-700 dark:text-warning-300'"
        >
          {{ $t('compliance.protectedTrait.categoriesLabel') }} {{ categoryLabels.join(', ') }}
        </p>

        <p
          :class="severe
            ? 'text-danger-700 dark:text-danger-300'
            : 'text-warning-700 dark:text-warning-300'"
        >
          {{ $t(`compliance.protectedTrait.${context}.body`) }}
        </p>

        <p
          class="opacity-80"
          :class="severe
            ? 'text-danger-700 dark:text-danger-300'
            : 'text-warning-700 dark:text-warning-300'"
        >
          {{ $t('compliance.protectedTrait.lawNote') }}
        </p>
      </div>
    </div>
  </div>
</template>
