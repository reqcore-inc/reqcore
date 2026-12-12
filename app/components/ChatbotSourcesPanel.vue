<script setup lang="ts">
/**
 * ChatbotSourcesPanel
 *
 * Right rail of the chatbot page. Lists every entity the assistant cited
 * during the current conversation, grouped by kind, with deep links into
 * the dashboard. Sources come from the shared composable's `sources` array,
 * which is populated by `source` SSE events from /api/chatbot/chat.
 *
 * The panel intentionally stays purely presentational — it never mutates
 * the source list, and silently disappears when there are no citations.
 *
 * Below `lg` it is an overlay drawer rather than a third column: at phone
 * widths a 20rem rail would leave the conversation unreadable.
 */
import { Briefcase, User, FileText, ClipboardList, Globe, X, BookOpen } from 'lucide-vue-next'
import type { ChatbotSource, ChatbotSourceKind } from '~~/shared/chatbot'

const { t } = useI18n()

defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()

const { sources } = useChatbot()

const KIND_META: Record<ChatbotSourceKind, { label: string; icon: unknown }> = {
  job: { label: 'Jobs', icon: Briefcase },
  candidate: { label: 'Candidates', icon: User },
  application: { label: 'Applications', icon: ClipboardList },
  document: { label: 'Documents', icon: FileText },
  attachment: { label: 'Attachments', icon: FileText },
  web: { label: 'Web pages', icon: Globe },
}

const grouped = computed(() => {
  const out: Record<ChatbotSourceKind, ChatbotSource[]> = {
    job: [], candidate: [], application: [], document: [], attachment: [], web: [],
  }
  for (const s of sources.value) out[s.kind].push(s)
  return out
})

function hrefFor(s: ChatbotSource): string | null {
  switch (s.kind) {
    case 'job': return `/dashboard/jobs/${s.entityId}`
    case 'candidate': return `/dashboard/candidates/${s.entityId}`
    case 'application': return `/dashboard/applications/${s.entityId}`
    // Web sources link off-site, so they are rendered as a plain anchor below
    // rather than through NuxtLink's in-app routing.
    case 'web': return null
    case 'document': return null
    case 'attachment': return null
  }
}

/** Absolute URL of a web source, once it is confirmed to be a safe https link. */
function externalHrefFor(s: ChatbotSource): string | null {
  if (s.kind !== 'web') return null
  try {
    const url = new URL(s.entityId)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null
  }
  catch {
    return null
  }
}
</script>

<template>
  <aside
    v-if="open"
    class="absolute inset-y-0 right-0 z-40 flex h-full w-80 max-w-[85vw] shrink-0 flex-col border-l border-surface-200 dark:border-surface-800 bg-surface-50/60 dark:bg-surface-950/40 shadow-2xl max-lg:bg-surface-50 max-lg:dark:bg-surface-950 lg:static lg:z-auto lg:max-w-none lg:shadow-none"
  >
    <div class="flex h-14 shrink-0 items-center justify-between border-b border-surface-200 dark:border-surface-800 px-4">
      <div class="flex items-center gap-2">
        <BookOpen class="size-4 text-brand-500" />
        <h2 class="text-sm font-semibold text-surface-800 dark:text-surface-100">
          {{ $t('dashboard.chatbotSources.sources') }}
        </h2>
        <span
          v-if="sources.length"
          class="rounded-full bg-brand-100 dark:bg-brand-900/40 px-1.5 py-0.5 text-3xs font-semibold text-brand-700 dark:text-brand-300"
        >
          {{ sources.length }}
        </span>
      </div>
      <button
        class="inline-flex size-9 shrink-0 items-center justify-center rounded text-surface-500 hover:bg-surface-200 dark:hover:bg-surface-800 border-0 bg-transparent lg:size-7"
        :aria-label="$t('dashboard.chatbotSources.close')"
        @click="emit('close')"
      >
        <X class="size-4" />
      </button>
    </div>

    <div class="flex-1 min-h-0 overflow-y-auto p-3 space-y-4">
      <div v-if="sources.length === 0" class="text-xs italic text-surface-500 px-2 py-4 text-center">
        {{ $t('dashboard.chatbotSources.empty') }}
      </div>

      <template v-for="(items, kind) in grouped" :key="kind">
        <div v-if="items.length > 0">
          <div class="mb-2 flex items-center gap-1.5 px-1 text-2xs font-semibold uppercase tracking-wider text-surface-500">
            <component :is="KIND_META[kind].icon" class="size-3" />
            {{ KIND_META[kind].label }}
            <span class="ml-auto rounded-full bg-surface-200 dark:bg-surface-800 px-1.5 text-3xs text-surface-600 dark:text-surface-300">
              {{ items.length }}
            </span>
          </div>
          <ul class="space-y-1">
            <li v-for="s in items" :key="s.id">
              <NuxtLink
                v-if="hrefFor(s)"
                :to="hrefFor(s)!"
                class="flex items-start gap-2 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 px-2.5 py-2 text-sm hover:border-brand-300 dark:hover:border-brand-700 hover:bg-brand-50/40 dark:hover:bg-brand-950/20 transition-colors cursor-pointer"
              >
                <component :is="KIND_META[kind].icon" class="size-3.5 mt-0.5 shrink-0 text-brand-500" />
                <div class="min-w-0 flex-1">
                  <div class="truncate font-medium text-surface-800 dark:text-surface-100">
                    {{ s.label }}
                  </div>
                  <div v-if="s.detail" class="truncate text-xs text-surface-500 dark:text-surface-400">
                    {{ s.detail }}
                  </div>
                </div>
              </NuxtLink>
              <a
                v-else-if="externalHrefFor(s)"
                :href="externalHrefFor(s)!"
                target="_blank"
                rel="noopener noreferrer nofollow"
                class="flex items-start gap-2 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 px-2.5 py-2 text-sm hover:border-brand-300 dark:hover:border-brand-700 hover:bg-brand-50/40 dark:hover:bg-brand-950/20 transition-colors"
              >
                <component :is="KIND_META[kind].icon" class="size-3.5 mt-0.5 shrink-0 text-brand-500" />
                <div class="min-w-0 flex-1">
                  <div class="truncate font-medium text-surface-800 dark:text-surface-100">
                    {{ s.label }}
                  </div>
                  <div v-if="s.detail" class="truncate text-xs text-surface-500 dark:text-surface-400">
                    {{ s.detail }}
                  </div>
                </div>
              </a>
              <div
                v-else
                class="flex items-start gap-2 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 px-2.5 py-2 text-sm"
              >
                <component :is="KIND_META[kind].icon" class="size-3.5 mt-0.5 shrink-0 text-brand-500" />
                <div class="min-w-0 flex-1">
                  <div class="truncate font-medium text-surface-800 dark:text-surface-100">
                    {{ s.label }}
                  </div>
                  <div v-if="s.detail" class="truncate text-xs text-surface-500 dark:text-surface-400">
                    {{ s.detail }}
                  </div>
                </div>
              </div>
            </li>
          </ul>
        </div>
      </template>
    </div>
  </aside>
</template>
