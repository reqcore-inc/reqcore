<script setup lang="ts">
import { X, ImageUp, Loader2, Trash2, Check, Crop, AlertTriangle } from 'lucide-vue-next'
import type { CareerLibraryAsset } from '~/composables/useCareerPage'
import type { ImageEditorOptions } from '~/composables/useImageEditor'
import { CAREER_LIMITS } from '~~/shared/career-site'

const { t } = useI18n()

/**
 * Media library modal. Lists the org's uploaded images, accepts new uploads
 * (click or drop), and returns the chosen asset id.
 */
const props = defineProps<{
  open: boolean
  assets: CareerLibraryAsset[]
  selectedIds?: string[]
  upload: (file: File) => Promise<CareerLibraryAsset>
  remove: (id: string) => Promise<void>
  /**
   * Save alt text on an image. `''` marks it decorative; `null` clears it back
   * to the filename fallback.
   */
  setAlt: (id: string, alt: string | null) => Promise<void>
  disabled?: boolean
}>()

const emit = defineEmits<{
  close: []
  select: [id: string]
}>()

const ACCEPT = 'image/png,image/jpeg,image/webp'
const MAX_BYTES = 15 * 1024 * 1024

const input = ref<HTMLInputElement | null>(null)
const uploading = ref(false)
const dragging = ref(false)
const error = ref('')
const removing = ref<string | null>(null)
const editingId = ref<string | null>(null)
const {
  open: editorOpen, bindings: editorBindings, edit: editImage, editUrl: editImageUrl,
  apply: applyEdit, cancel: cancelEdit,
} = useImageEditor()

const atLimit = computed(() => props.assets.length >= CAREER_LIMITS.maxAssets)

/** Why a file cannot be used, or '' when it can. */
function rejectReason(file: File) {
  if (!ACCEPT.split(',').includes(file.type)) return 'Use PNG, JPEG, or WebP images.'
  if (file.size > MAX_BYTES) return t('dashboard.careerBuilder.media.errTooLarge')
  return ''
}

async function uploadFile(file: File, select: boolean) {
  uploading.value = true
  try {
    const created = await props.upload(file)
    if (select) emit('select', created.id)
  } finally {
    uploading.value = false
  }
}

/**
 * Crop, rotate, mirror or knock out the background before the image lands in
 * the library. Leaving the shape on "Original" and applying keeps the whole
 * picture, so the editor is also just a confirmation step.
 */
function editorOptions(applyLabel: string): ImageEditorOptions {
  return {
    title: t('dashboard.careerBuilder.media.editTitle'),
    description: t('dashboard.careerBuilder.media.editBody'),
    aspects: [IMAGE_ASPECTS.original, IMAGE_ASPECTS.landscape, IMAGE_ASPECTS.widescreen, IMAGE_ASPECTS.square, IMAGE_ASPECTS.portrait],
    outputMaxPx: 2400,
    outputMaxBytes: MAX_BYTES,
    applyLabel,
  }
}

async function handleFiles(files: FileList | File[] | null) {
  if (!files || props.disabled) return
  error.value = ''
  const list = Array.from(files)

  // A single pick is almost always "use this one" — open the editor on it, and
  // select it once it is stored. A multi-file drop goes straight to the library.
  const single = list.length === 1 ? list[0] : undefined
  if (single) {
    const reason = rejectReason(single)
    if (reason) { error.value = reason; return }
    await editImage(single, {
      ...editorOptions(t('dashboard.careerBuilder.media.saveToLibrary')),
      submit: (edited) => uploadFile(edited, true),
    })
    return
  }

  for (const file of list) {
    const reason = rejectReason(file)
    if (reason) { error.value = reason; continue }
    try {
      await uploadFile(file, false)
    } catch (err: unknown) {
      const fetchErr = err as { data?: { statusMessage?: string }; message?: string }
      error.value = fetchErr.data?.statusMessage ?? fetchErr.message ?? t('dashboard.careerBuilder.media.errUpload')
    }
  }
}

/**
 * Re-edit a stored image. Uploads never overwrite, so this saves a new image
 * and selects it — the original stays until it is deleted.
 */
async function onEditAsset(asset: CareerLibraryAsset) {
  if (props.disabled || atLimit.value || editingId.value) return
  error.value = ''
  editingId.value = asset.id
  try {
    await editImageUrl(asset.url, {
      ...editorOptions(t('dashboard.careerBuilder.media.saveAsNew')),
      description: t('dashboard.careerBuilder.media.saveAsNewBody'),
      fileName: asset.fileName,
      submit: (edited) => uploadFile(edited, true),
    })
  } catch (err: unknown) {
    error.value = err instanceof Error ? err.message : t('dashboard.careerBuilder.media.errOpen')
  } finally {
    editingId.value = null
  }
}

function onInput(e: Event) {
  const el = e.target as HTMLInputElement
  handleFiles(el.files)
  el.value = ''
}
function onDrop(e: DragEvent) {
  dragging.value = false
  handleFiles(e.dataTransfer?.files ?? null)
}

// ─────────────────────────────────────────────
// Alt text
// ─────────────────────────────────────────────
//
// Stored per image rather than per placement: the same photo means the same
// thing wherever it is used, and asking once is the difference between getting
// a description and getting the filename. Without one the public page falls
// back to "IMG 4821", which satisfies the attribute and nothing else — WCAG
// 1.1.1 (Level A), binding here via forskrift om universell utforming av
// IKT-løsninger § 4.

/** Which image's alt field is open, and the in-progress value. */
const altEditing = ref<string | null>(null)
const altDraft = ref('')
const altSaving = ref(false)

/** True when the image has no author-supplied alt, so the grid can flag it. */
function needsAlt(a: CareerLibraryAsset) {
  return a.altText === null
}

function openAlt(a: CareerLibraryAsset) {
  if (props.disabled) return
  altEditing.value = a.id
  // `?? ''` rather than the resolved `alt`, so the field starts empty instead
  // of pre-filled with a filename the author would have to delete first.
  altDraft.value = a.altText ?? ''
}

function cancelAlt() {
  altEditing.value = null
  altDraft.value = ''
}

async function saveAlt(id: string) {
  altSaving.value = true
  error.value = ''
  try {
    await props.setAlt(id, altDraft.value.trim())
    cancelAlt()
  } catch (err: unknown) {
    const fetchErr = err as { data?: { statusMessage?: string }; message?: string }
    error.value = fetchErr.data?.statusMessage ?? fetchErr.message ?? t('dashboard.careerBuilder.media.errAlt')
  } finally {
    altSaving.value = false
  }
}

async function onRemove(id: string) {
  if (props.disabled) return
  removing.value = id
  error.value = ''
  try {
    await props.remove(id)
  } catch (err: unknown) {
    const fetchErr = err as { data?: { statusMessage?: string }; message?: string }
    error.value = fetchErr.data?.statusMessage ?? fetchErr.message ?? t('dashboard.careerBuilder.media.errRemove')
  } finally {
    removing.value = null
  }
}

function fmtSize(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`
}

function onKey(e: KeyboardEvent) {
  // The editor stacks on top of this modal and closes itself on Escape.
  if (e.key === 'Escape' && !editorOpen.value) emit('close')
}
watch(() => props.open, (o) => {
  if (import.meta.client) {
    if (o) window.addEventListener('keydown', onKey)
    else window.removeEventListener('keydown', onKey)
  }
})
onBeforeUnmount(() => { if (import.meta.client) window.removeEventListener('keydown', onKey) })
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" :aria-label="$t('dashboard.careerBuilder.media.title')">
      <div class="absolute inset-0 bg-surface-950/60 backdrop-blur-sm" @click="emit('close')" />
      <div class="relative flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 shadow-2xl">
        <div class="flex items-center justify-between border-b border-surface-200 dark:border-surface-800 px-5 py-3.5">
          <div>
            <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.careerBuilder.media.title') }}</h2>
            <p class="text-xs text-surface-500 dark:text-surface-400">{{ assets.length }} of {{ CAREER_LIMITS.maxAssets }} images · PNG, JPEG or WebP · optimized automatically</p>
          </div>
          <button type="button" class="rounded-lg p-1.5 text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800 hover:text-surface-700" :aria-label="$t('dashboard.careerBuilder.media.close')" @click="emit('close')">
            <X class="size-4" />
          </button>
        </div>

        <div class="flex-1 overflow-y-auto p-5">
          <!-- Drop zone -->
          <div
            class="mb-5 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors"
            :class="[
              dragging ? 'border-brand-500 bg-brand-50 dark:bg-brand-950/30' : 'border-surface-300 dark:border-surface-700 hover:border-brand-400',
              (disabled || atLimit) && 'pointer-events-none opacity-50',
            ]"
            @click="input?.click()"
            @dragover.prevent="dragging = true"
            @dragleave="dragging = false"
            @drop.prevent="onDrop"
          >
            <Loader2 v-if="uploading" class="size-6 animate-spin text-brand-500" />
            <ImageUp v-else class="size-6 text-surface-400" />
            <p class="text-sm font-medium text-surface-700 dark:text-surface-200">
              {{ uploading ? $t('dashboard.actions.uploading') : atLimit ? $t('dashboard.careerBuilder.media.libraryFullShort') : $t('dashboard.careerBuilder.media.dropImages') }}
            </p>
            <p class="text-xs text-surface-400">{{ $t('dashboard.careerBuilder.media.hint') }}</p>
            <input ref="input" type="file" :accept="ACCEPT" multiple class="hidden" :disabled="disabled || atLimit" @change="onInput">
          </div>

          <p v-if="error" class="mb-4 rounded-lg border border-danger-200 dark:border-danger-900 bg-danger-50 dark:bg-danger-950/30 px-3 py-2 text-xs text-danger-700 dark:text-danger-300">{{ error }}</p>

          <div v-if="assets.length" class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            <div
              v-for="a in assets"
              :key="a.id"
              class="group relative overflow-hidden rounded-xl border bg-surface-100 dark:bg-surface-800"
              :class="selectedIds?.includes(a.id) ? 'border-brand-500 ring-2 ring-brand-500/40' : 'border-surface-200 dark:border-surface-700'"
            >
              <button type="button" class="block aspect-[4/3] w-full" :title="a.fileName" @click="emit('select', a.id)">
                <img :src="a.url" :alt="a.alt" class="size-full object-cover" loading="lazy">
              </button>
              <span v-if="selectedIds?.includes(a.id)" class="absolute left-2 top-2 inline-flex size-5 items-center justify-center rounded-full bg-brand-600 text-white">
                <Check class="size-3" />
              </span>
              <div class="flex items-center justify-between gap-2 px-2 py-1.5 text-3xs text-surface-500">
                <span class="truncate">{{ a.width && a.height ? `${a.width}×${a.height}` : '' }} · {{ fmtSize(a.sizeBytes) }}</span>
                <span class="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    class="rounded p-0.5 text-surface-400 hover:text-brand-600 disabled:opacity-40"
                    :disabled="disabled || atLimit || !!editingId"
                    :title="atLimit ? $t('dashboard.careerBuilder.media.libraryFull') : $t('dashboard.careerBuilder.media.cropCopy')"
                    @click.stop="onEditAsset(a)"
                  >
                    <Loader2 v-if="editingId === a.id" class="size-3 animate-spin" />
                    <Crop v-else class="size-3" />
                  </button>
                  <button
                    type="button"
                    class="rounded p-0.5 text-surface-400 hover:text-danger-600 disabled:opacity-40"
                    :disabled="disabled || removing === a.id"
                    :title="$t('dashboard.careerBuilder.media.deleteImage')"
                    @click.stop="onRemove(a.id)"
                  >
                    <Loader2 v-if="removing === a.id" class="size-3 animate-spin" />
                    <Trash2 v-else class="size-3" />
                  </button>
                </span>
              </div>

              <!-- Alt text. Shown on every card rather than behind a menu: an
                   image without a description is the default state, and a
                   control nobody finds does not get used. -->
              <div class="border-t border-surface-200 dark:border-surface-700 px-2 py-1.5">
                <form v-if="altEditing === a.id" @submit.prevent="saveAlt(a.id)">
                  <label :for="`alt-${a.id}`" class="sr-only">{{ $t('dashboard.careerBuilder.media.altLabel') }}</label>
                  <input
                    :id="`alt-${a.id}`"
                    v-model="altDraft"
                    type="text"
                    :maxlength="CAREER_LIMITS.alt"
                    :placeholder="$t('dashboard.careerBuilder.media.altPlaceholder')"
                    class="w-full rounded border border-surface-300 dark:border-surface-600 bg-white dark:bg-surface-900 px-1.5 py-1 text-2xs text-surface-900 dark:text-surface-100"
                    @click.stop
                    @keydown.esc.stop="cancelAlt"
                  >
                  <p class="mt-1 text-3xs leading-snug text-surface-400">{{ $t('dashboard.careerBuilder.media.altHint') }}</p>
                  <div class="mt-1 flex items-center gap-1">
                    <button type="submit" class="rounded bg-brand-600 px-1.5 py-0.5 text-3xs font-medium text-white disabled:opacity-40" :disabled="altSaving">
                      {{ altSaving ? $t('dashboard.actions.saving') : $t('dashboard.actions.save') }}
                    </button>
                    <button type="button" class="rounded px-1.5 py-0.5 text-3xs text-surface-500" @click.stop="cancelAlt">
                      {{ $t('dashboard.actions.cancel') }}
                    </button>
                  </div>
                </form>
                <button
                  v-else
                  type="button"
                  class="flex w-full items-center gap-1 text-left text-3xs disabled:opacity-40"
                  :class="needsAlt(a) ? 'text-warning-600 dark:text-warning-400' : 'text-surface-500'"
                  :disabled="disabled"
                  :title="$t('dashboard.careerBuilder.media.altHint')"
                  @click.stop="openAlt(a)"
                >
                  <AlertTriangle v-if="needsAlt(a)" class="size-3 shrink-0" />
                  <span class="truncate">
                    {{ needsAlt(a)
                      ? $t('dashboard.careerBuilder.media.altMissing')
                      : (a.altText || $t('dashboard.careerBuilder.media.altDecorative')) }}
                  </span>
                </button>
              </div>
            </div>
          </div>
          <p v-else class="py-6 text-center text-sm text-surface-400">{{ $t('dashboard.careerBuilder.media.empty') }}</p>
        </div>
      </div>
    </div>

    <ImageEditor v-bind="editorBindings" @close="cancelEdit" @apply="applyEdit" />
  </Teleport>
</template>
