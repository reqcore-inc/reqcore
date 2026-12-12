<script setup lang="ts">
import { Video } from 'lucide-vue-next'
import { parseCareerVideoUrl, type VideoData } from '~~/shared/career-site'

/**
 * Video section: a YouTube or Vimeo player, full width or beside the heading.
 * The iframe src is built by `parseCareerVideoUrl`, never from the raw input,
 * so only the two allow-listed player origins (also pinned by the CSP
 * `frame-src`) can ever be framed here.
 */
const props = defineProps<{
  data: VideoData
  /** Builder: show a placeholder when there is no link yet and keep clicks selectable. */
  preview?: boolean
}>()

const embed = computed(() => parseCareerVideoUrl(props.data.url))
const split = computed(() => props.data.layout === 'split')
const portrait = computed(() => embed.value?.aspect === '9 / 16')
const frameTitle = computed(() => props.data.title.trim() || 'Video')
</script>

<template>
  <div class="mx-auto max-w-6xl px-6 @md:px-10">
    <!-- Only render the section when there is something to show; hidden
         entirely on the public page when the link is missing or broken. -->
    <template v-if="embed || preview">
      <div :class="split ? 'grid items-center gap-12 @lg:grid-cols-12 @lg:gap-16' : ''">
        <div :class="split ? '@lg:col-span-5' : ''">
          <CareerSiteSectionHeading
            :title="data.title"
            :intro="data.intro"
            :align="split ? 'left' : 'center'"
            :class="split ? '@lg:mb-0' : ''"
          />
        </div>

        <figure
          class="m-0"
          :class="[
            split ? '@lg:col-span-7' : 'mx-auto',
            !split && portrait ? 'max-w-sm' : '',
            !split && !portrait ? 'max-w-4xl' : '',
          ]"
        >
          <div
            class="relative overflow-hidden rounded-[calc(var(--cs-radius)*1.5)] border border-[var(--cs-border)] bg-black shadow-xl"
            :class="portrait ? 'mx-auto max-w-sm' : ''"
            :style="{ aspectRatio: embed?.aspect ?? '16 / 9' }"
          >
            <iframe
              v-if="embed"
              :src="embed.embedUrl"
              :title="frameTitle"
              class="absolute inset-0 size-full border-0"
              loading="lazy"
              allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
              referrerpolicy="strict-origin-when-cross-origin"
              sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
            />
            <div
              v-else
              class="absolute inset-0 flex flex-col items-center justify-center gap-2 border border-dashed border-[var(--cs-border)] bg-[var(--cs-bg-alt)] text-[var(--cs-muted)]"
            >
              <Video class="size-8" />
              <p class="text-xs">Paste a YouTube or Vimeo link</p>
            </div>
            <!-- In the builder the iframe would swallow clicks, so a clear
                 overlay keeps the section selectable. -->
            <div v-if="preview && embed" class="absolute inset-0" aria-hidden="true" />
          </div>
          <figcaption v-if="data.caption.trim()" class="mt-4 text-center text-sm text-[var(--cs-muted)]" :class="split ? '@lg:text-left' : ''">
            {{ data.caption }}
          </figcaption>
        </figure>
      </div>
    </template>
  </div>
</template>
