<script setup lang="ts">
import { Check, Contrast, Eraser, FlipHorizontal2, Minus, Plus, RotateCcw, RotateCw, X } from 'lucide-vue-next'
import type { CropHandle, Rect } from '~/utils/imageEditing'
import type { ImageEditorAspect } from '~/composables/useImageEditor'

const { t } = useI18n()

/**
 * Reusable crop-and-adjust modal. The whole image sits on a stage the user can
 * pan and zoom; a crop rectangle on top of it is dragged by its edges and
 * corners. The image can also be rotated, mirrored and knocked free of its
 * background, and the crop is exported as a WebP File.
 *
 * Drive it with `useImageEditor()` rather than wiring the props by hand.
 */
const props = withDefaults(defineProps<{
  open: boolean
  file: File | null
  title?: string
  description?: string
  /** Crop shapes offered. A single entry locks the ratio and hides the row. */
  aspects?: ImageEditorAspect[]
  initialAspectId?: string
  /** Longest edge of the exported image, in pixels. */
  outputMaxPx?: number
  /** Re-encode at lower quality until the export fits this many bytes. */
  outputMaxBytes?: number
  applyLabel?: string
  /** A save is running: everything is disabled until it settles. */
  busy?: boolean
  /** Message from the caller's save step, shown next to the editor's own. */
  error?: string
}>(), {
  title: undefined,
  description: undefined,
  aspects: () => [IMAGE_ASPECTS.original, IMAGE_ASPECTS.square, IMAGE_ASPECTS.widescreen],
  outputMaxPx: 1600,
  outputMaxBytes: 2 * 1024 * 1024,
  applyLabel: undefined,
  busy: false,
  error: '',
})

const emit = defineEmits<{
  close: []
  apply: [file: File]
}>()

const ZOOM_MIN = 1
const ZOOM_MAX = 3
/** Cap on the working copy, so a 40-megapixel upload cannot blow up memory. */
const WORK_MAX_PX = 2600
/** Shortest crop side on screen, so a grip can always be grabbed back. */
const MIN_CROP_PX = 36

const stage = ref<HTMLElement | null>(null)
const canvasEl = ref<HTMLCanvasElement | null>(null)
const stageWidth = ref(0)
const stageHeight = ref(0)
/** Size of the working copy — the source after rotation, flip and downscale. */
const workWidth = ref(0)
const workHeight = ref(0)
const rotation = ref(0)
const flipped = ref(false)
const zoom = ref(1)
const offsetX = ref(0)
const offsetY = ref(0)
/** The crop rectangle, in stage pixels. */
const crop = ref<Rect>({ x: 0, y: 0, width: 0, height: 0 })
const aspectId = ref('')
const backgroundRemoved = ref(false)
const backgroundInverted = ref(false)
const backgroundTolerance = ref(40)
const backgroundWorking = ref(false)
const processing = ref(false)
const editorError = ref('')

/** The decoded upload. Not reactive: only its measurements drive rendering. */
let sourceImage: ImageBitmap | null = null
/** The working copy with rotation and flip baked in, before any masking. */
let baseCanvas: HTMLCanvasElement | null = null
let basePixels: ImageData | null = null
let maskCache: { tolerance: number; mask: Uint8Array } | null = null
let paintToken = 0
/** The user has shaped the crop by hand, so a re-measure must not undo it. */
let cropTouched = false
let resizeObserver: ResizeObserver | null = null
let drag: {
  pointerId: number
  mode: 'pan' | 'move' | 'resize'
  handle: CropHandle
  x: number
  y: number
  crop: Rect
  offsetX: number
  offsetY: number
} | null = null

const locked = computed(() => props.busy || processing.value || backgroundWorking.value)
const ready = computed(() => workWidth.value > 0 && workHeight.value > 0)
const activeAspect = computed(() => props.aspects.find((a) => a.id === aspectId.value) ?? props.aspects[0] ?? null)
/** null means the crop resizes freely — the shape follows what is dragged. */
const activeRatio = computed(() => activeAspect.value?.ratio ?? null)

/**
 * The stage roughly follows the image's own shape, within limits, so a very
 * tall or very wide picture neither leaves a sea of empty space nor pushes the
 * modal past the viewport.
 */
const stageStyle = computed(() => {
  const ratio = clamp(ready.value ? workWidth.value / workHeight.value : 1.5, 0.8, 2.2)
  return {
    aspectRatio: String(ratio),
    maxWidth: `${Math.round(Math.min(560, 380 * ratio))}px`,
  }
})

const renderedScale = computed(() =>
  containScale({ width: workWidth.value, height: workHeight.value }, { width: stageWidth.value, height: stageHeight.value }) * zoom.value)

/** Where the image is drawn on the stage. */
const imageRect = computed<Rect>(() => {
  const width = workWidth.value * renderedScale.value
  const height = workHeight.value * renderedScale.value
  return {
    x: (stageWidth.value - width) / 2 + offsetX.value,
    y: (stageHeight.value - height) / 2 + offsetY.value,
    width,
    height,
  }
})

/** The crop may only cover image that is actually on the stage. */
const cropBounds = computed(() => intersectRect(imageRect.value, { x: 0, y: 0, width: stageWidth.value, height: stageHeight.value }))

const canvasStyle = computed(() => ({
  width: `${imageRect.value.width}px`,
  height: `${imageRect.value.height}px`,
  left: `${imageRect.value.x}px`,
  top: `${imageRect.value.y}px`,
}))

const cropStyle = computed(() => ({
  left: `${crop.value.x}px`,
  top: `${crop.value.y}px`,
  width: `${crop.value.width}px`,
  height: `${crop.value.height}px`,
}))

/** The same rectangle, dimming everything the crop leaves out. */
const dimStyle = computed(() => ({ ...cropStyle.value, boxShadow: '0 0 0 9999px rgb(2 6 23 / 0.5)' }))

/** Crop size in source pixels — what the export will actually contain. */
const cropPixels = computed(() => {
  const region = cropToSourceRect({ crop: crop.value, image: imageRect.value, source: { width: workWidth.value, height: workHeight.value } })
  const scale = Math.min(1, props.outputMaxPx / Math.max(1, region.width, region.height))
  return { width: Math.round(region.width * scale), height: Math.round(region.height * scale) }
})

const cropMoved = computed(() => {
  const full = fitRectToAspect(cropBounds.value, activeRatio.value)
  return Math.abs(full.x - crop.value.x) > 1 || Math.abs(full.y - crop.value.y) > 1
    || Math.abs(full.width - crop.value.width) > 1 || Math.abs(full.height - crop.value.height) > 1
})

const adjusted = computed(() => rotation.value !== 0 || flipped.value || zoom.value !== 1
  || offsetX.value !== 0 || offsetY.value !== 0 || backgroundRemoved.value || cropMoved.value)

function measureStage() {
  if (!stage.value) return
  stageWidth.value = stage.value.clientWidth
  stageHeight.value = stage.value.clientHeight
  clampPan()
  if (cropTouched && crop.value.width >= 1) clampCrop()
  else resetCrop()
}

function clampPan() {
  const bounds = panBounds(
    { width: workWidth.value * renderedScale.value, height: workHeight.value * renderedScale.value },
    { width: stageWidth.value, height: stageHeight.value },
  )
  offsetX.value = clamp(offsetX.value, -bounds.x, bounds.x)
  offsetY.value = clamp(offsetY.value, -bounds.y, bounds.y)
}

function clampCrop() {
  crop.value = clampCropToBounds(crop.value, cropBounds.value, activeRatio.value)
}

/** Put the crop back to the largest rectangle of the current shape. */
function resetCrop() {
  crop.value = fitRectToAspect(cropBounds.value, activeRatio.value)
  cropTouched = false
}

function resetView() {
  zoom.value = 1
  offsetX.value = 0
  offsetY.value = 0
  nextTick(() => {
    measureStage()
    resetCrop()
  })
}

function resetAll() {
  rotation.value = 0
  flipped.value = false
  backgroundRemoved.value = false
  backgroundInverted.value = false
  renderWork()
  resetView()
}

function chooseAspect(id: string) {
  aspectId.value = id
  resetCrop()
}

function setZoom(next: number) {
  zoom.value = clamp(next, ZOOM_MIN, ZOOM_MAX)
  nextTick(() => {
    clampPan()
    clampCrop()
  })
}

function rotate(direction: -1 | 1) {
  rotation.value = (rotation.value + direction * 90 + 360) % 360
  renderWork()
  resetView()
}

function flip() {
  flipped.value = !flipped.value
  renderWork()
}

function toggleBackground() {
  backgroundRemoved.value = !backgroundRemoved.value
  if (!backgroundRemoved.value) backgroundInverted.value = false
}

/**
 * Redraw the working copy: the source with the current rotation and flip baked
 * in, downscaled to a sane maximum. Everything downstream — the stage preview
 * and the export — reads from this canvas, so the crop math never has to know
 * about orientation.
 */
function renderWork() {
  const image = sourceImage
  if (!image) return
  const source = { width: image.width, height: image.height }
  const fit = scaleToFit(source, WORK_MAX_PX)
  const drawWidth = Math.max(1, Math.round(source.width * fit))
  const drawHeight = Math.max(1, Math.round(source.height * fit))
  const size = rotatedSize({ width: drawWidth, height: drawHeight }, rotation.value)

  baseCanvas ??= document.createElement('canvas')
  baseCanvas.width = size.width
  baseCanvas.height = size.height
  const context = baseCanvas.getContext('2d', { willReadFrequently: true })
  if (!context) {
    editorError.value = t('dashboard.imageEditor.errPrepare')
    return
  }
  context.clearRect(0, 0, baseCanvas.width, baseCanvas.height)
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.save()
  context.translate(baseCanvas.width / 2, baseCanvas.height / 2)
  context.rotate((rotation.value * Math.PI) / 180)
  if (flipped.value) context.scale(-1, 1)
  context.drawImage(image, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight)
  context.restore()

  // The pixels moved, so anything derived from them is stale.
  basePixels = null
  maskCache = null
  workWidth.value = baseCanvas.width
  workHeight.value = baseCanvas.height
  void paintWork()
}

/**
 * Copy the working canvas onto the visible one, dropping the background first
 * when that is switched on. Cached between paints: the mask only has to be
 * recomputed when the pixels or the tolerance change, not on every toggle.
 */
async function paintWork() {
  const base = baseCanvas
  const canvas = canvasEl.value
  if (!base || !canvas) return
  const token = ++paintToken
  canvas.width = base.width
  canvas.height = base.height
  const context = canvas.getContext('2d')
  if (!context) {
    editorError.value = t('dashboard.imageEditor.errPrepare')
    return
  }
  context.clearRect(0, 0, canvas.width, canvas.height)
  if (!backgroundRemoved.value) {
    context.drawImage(base, 0, 0)
    return
  }

  backgroundWorking.value = true
  // Let the disabled state paint before the fill takes over the main thread.
  await nextTick()
  try {
    const baseContext = base.getContext('2d', { willReadFrequently: true })
    if (!baseContext) throw new Error(t('dashboard.imageEditor.errPrepare'))
    basePixels ??= baseContext.getImageData(0, 0, base.width, base.height)
    if (maskCache?.tolerance !== backgroundTolerance.value) {
      maskCache = {
        tolerance: backgroundTolerance.value,
        mask: backgroundAlphaMask(basePixels.data, base.width, base.height, backgroundTolerance.value),
      }
    }
    if (token !== paintToken) return
    const pixels = new ImageData(new Uint8ClampedArray(basePixels.data), base.width, base.height)
    applyAlphaMask(pixels.data, maskCache.mask, backgroundInverted.value)
    context.putImageData(pixels, 0, 0)
  } catch (err: unknown) {
    editorError.value = err instanceof Error ? err.message : t('dashboard.imageEditor.errBackground')
    context.drawImage(base, 0, 0)
  } finally {
    if (token === paintToken) backgroundWorking.value = false
  }
}

function startDrag(event: PointerEvent, mode: 'pan' | 'move' | 'resize', handle: CropHandle = 'se') {
  if (locked.value || !ready.value) return
  drag = {
    pointerId: event.pointerId,
    mode,
    handle,
    x: event.clientX,
    y: event.clientY,
    crop: { ...crop.value },
    offsetX: offsetX.value,
    offsetY: offsetY.value,
  }
  stage.value?.setPointerCapture(event.pointerId)
}

function onPointerMove(event: PointerEvent) {
  if (!drag || drag.pointerId !== event.pointerId) return
  const dx = event.clientX - drag.x
  const dy = event.clientY - drag.y
  if (drag.mode === 'pan') {
    offsetX.value = drag.offsetX + dx
    offsetY.value = drag.offsetY + dy
    clampPan()
    clampCrop()
    return
  }
  cropTouched = true
  crop.value = drag.mode === 'move'
    ? moveCropRect(drag.crop, dx, dy, cropBounds.value)
    : resizeCropRect({ crop: drag.crop, handle: drag.handle, dx, dy, bounds: cropBounds.value, ratio: activeRatio.value, min: MIN_CROP_PX })
}

function onPointerUp(event: PointerEvent) {
  if (drag?.pointerId !== event.pointerId) return
  drag = null
  stage.value?.releasePointerCapture(event.pointerId)
}

/** Arrow keys nudge the crop — with shift, they resize it from the corner. */
function onStageKeydown(event: KeyboardEvent) {
  if (locked.value || !ready.value) return
  const step = event.altKey ? 1 : 10
  const nudge: Record<string, [number, number]> = {
    ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step],
  }
  const move = nudge[event.key]
  if (!move) return
  event.preventDefault()
  cropTouched = true
  crop.value = event.shiftKey
    ? resizeCropRect({ crop: crop.value, handle: 'se', dx: move[0], dy: move[1], bounds: cropBounds.value, ratio: activeRatio.value, min: MIN_CROP_PX })
    : moveCropRect(crop.value, move[0], move[1], cropBounds.value)
}

function canvasBlob(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality))
}

async function applyEdit() {
  const work = canvasEl.value
  if (!props.file || !work || !ready.value || crop.value.width < 1 || crop.value.height < 1) return
  processing.value = true
  editorError.value = ''
  try {
    const region = cropToSourceRect({
      crop: crop.value,
      image: imageRect.value,
      source: { width: workWidth.value, height: workHeight.value },
    })
    if (region.width < 1 || region.height < 1) throw new Error(t('dashboard.imageEditor.errCropSmall'))
    const outputScale = Math.min(1, props.outputMaxPx / Math.max(region.width, region.height))

    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(region.width * outputScale))
    canvas.height = Math.max(1, Math.round(region.height * outputScale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error(t('dashboard.imageEditor.errPrepareEdited'))
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(
      work,
      region.x, region.y, region.width, region.height,
      0, 0, canvas.width, canvas.height,
    )

    let blob: Blob | null = null
    for (const quality of [0.92, 0.82, 0.72]) {
      blob = await canvasBlob(canvas, quality)
      if (blob && blob.size <= props.outputMaxBytes) break
    }
    if (!blob) throw new Error(t('dashboard.imageEditor.errCreate'))
    if (blob.size > props.outputMaxBytes) throw new Error(t('dashboard.imageEditor.errStillTooLarge'))

    const baseName = props.file.name.replace(/\.[^.]+$/, '') || 'image'
    emit('apply', new File([blob], `${baseName}-edited.webp`, { type: 'image/webp' }))
  } catch (err: unknown) {
    editorError.value = err instanceof Error ? err.message : t('dashboard.imageEditor.errCreate')
  } finally {
    processing.value = false
  }
}

function requestClose() {
  if (locked.value) return
  emit('close')
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !props.open) return
  // The editor is often stacked on another modal; make sure only the top one
  // reacts, whichever order the two window listeners happen to run in.
  event.preventDefault()
  event.stopImmediatePropagation()
  requestClose()
}

function releaseSource() {
  sourceImage?.close()
  sourceImage = null
  baseCanvas = null
  basePixels = null
  maskCache = null
  workWidth.value = 0
  workHeight.value = 0
  crop.value = { x: 0, y: 0, width: 0, height: 0 }
  cropTouched = false
}

/**
 * Decode the incoming file, then draw the first working copy. Decoding goes
 * through createImageBitmap rather than an <img> on an object URL: our CSP does
 * not allow blob: in img-src, and this also honours the EXIF orientation of
 * photos straight off a phone.
 */
async function loadFile(file: File) {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    // A newer file may have arrived while this one decoded.
    if (props.file !== file) {
      bitmap.close()
      return
    }
    sourceImage = bitmap
    await nextTick()
    renderWork()
    resetView()
  } catch {
    editorError.value = t('dashboard.imageEditor.errOpen')
  }
}

watch(() => [props.open, props.file] as const, ([open, file]) => {
  if (!import.meta.client) return
  releaseSource()
  editorError.value = ''
  rotation.value = 0
  flipped.value = false
  backgroundRemoved.value = false
  backgroundInverted.value = false
  backgroundTolerance.value = 40
  aspectId.value = props.initialAspectId ?? props.aspects[0]?.id ?? 'original'
  resetView()
  if (open && file) loadFile(file)
})

watch([backgroundRemoved, backgroundInverted, backgroundTolerance], () => {
  if (ready.value) void paintWork()
})
watch(cropBounds, () => clampCrop())
watch(stage, (next, previous) => {
  if (previous) resizeObserver?.unobserve(previous)
  if (next) {
    resizeObserver?.observe(next)
    nextTick(measureStage)
  }
})

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  resizeObserver = new ResizeObserver(measureStage)
  if (stage.value) resizeObserver.observe(stage.value)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  resizeObserver?.disconnect()
  releaseSource()
})

const toolCls = 'inline-flex items-center gap-1.5 rounded-lg border border-surface-200 px-2.5 py-1.5 text-xs font-medium text-surface-600 transition-colors hover:bg-surface-50 disabled:opacity-40 dark:border-surface-700 dark:text-surface-300 dark:hover:bg-surface-800'
const activeToolCls = 'inline-flex items-center gap-1.5 rounded-lg border border-brand-500 bg-brand-50 px-2.5 py-1.5 text-xs font-medium text-brand-700 transition-colors disabled:opacity-40 dark:bg-brand-950/40 dark:text-brand-300'

/** Placement and cursor for each grip; corners are squares, edges are bars. */
const handleCls: Record<CropHandle, string> = {
  nw: 'left-0 top-0 size-3 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize',
  n: 'left-1/2 top-0 h-2 w-7 -translate-x-1/2 -translate-y-1/2 cursor-ns-resize',
  ne: 'right-0 top-0 size-3 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize',
  e: 'right-0 top-1/2 h-7 w-2 translate-x-1/2 -translate-y-1/2 cursor-ew-resize',
  se: 'bottom-0 right-0 size-3 translate-x-1/2 translate-y-1/2 cursor-nwse-resize',
  s: 'bottom-0 left-1/2 h-2 w-7 -translate-x-1/2 translate-y-1/2 cursor-ns-resize',
  sw: 'bottom-0 left-0 size-3 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize',
  w: 'left-0 top-1/2 h-7 w-2 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize',
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open && file"
      class="fixed inset-0 z-[80] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="image-editor-title"
    >
      <div class="absolute inset-0 bg-surface-950/65 backdrop-blur-sm" @click="requestClose" />
      <div class="relative flex max-h-[94vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-2xl dark:border-surface-800 dark:bg-surface-900">
        <div class="flex items-start justify-between border-b border-surface-200 px-5 py-4 dark:border-surface-800">
          <div>
            <h2 id="image-editor-title" class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ title ?? $t('dashboard.imageEditor.title') }}</h2>
            <p class="mt-0.5 text-xs text-surface-500 dark:text-surface-400">{{ description ?? $t('dashboard.imageEditor.body') }}</p>
          </div>
          <button
            type="button"
            class="rounded-lg p-1.5 text-surface-400 hover:bg-surface-100 hover:text-surface-700 disabled:opacity-40 dark:hover:bg-surface-800"
            :aria-label="$t('dashboard.imageEditor.ariaClose')"
            :disabled="locked"
            @click="requestClose"
          >
            <X class="size-4" />
          </button>
        </div>

        <div class="flex-1 overflow-y-auto p-5 sm:p-6">
          <div v-if="aspects.length > 1" class="mb-4 flex flex-wrap justify-center gap-1.5" role="radiogroup" :aria-label="$t('dashboard.imageEditor.ariaCropShape')">
            <button
              v-for="option in aspects"
              :key="option.id"
              type="button"
              role="radio"
              :aria-checked="aspectId === option.id"
              :disabled="locked"
              class="rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50"
              :class="aspectId === option.id
                ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300'
                : 'border-surface-200 text-surface-600 hover:bg-surface-50 dark:border-surface-700 dark:text-surface-300 dark:hover:bg-surface-800'"
              @click="chooseAspect(option.id)"
            >
              {{ option.label }}{{ option.ratio === null ? $t('dashboard.imageEditor.freeSuffix') : '' }}
            </button>
          </div>

          <div
            ref="stage"
            tabindex="0"
            role="application"
            :aria-label="$t('dashboard.imageEditor.ariaCropArea')"
            class="relative mx-auto w-full cursor-grab touch-none select-none rounded-xl bg-surface-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 active:cursor-grabbing dark:bg-surface-950"
            :style="[
              stageStyle,
              { backgroundImage: 'linear-gradient(45deg, rgb(203 213 225 / .28) 25%, transparent 25%), linear-gradient(-45deg, rgb(203 213 225 / .28) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgb(203 213 225 / .28) 75%), linear-gradient(-45deg, transparent 75%, rgb(203 213 225 / .28) 75%)', backgroundSize: '24px 24px', backgroundPosition: '0 0, 0 12px, 12px -12px, -12px 0' },
            ]"
            @pointerdown="startDrag($event, 'pan')"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointercancel="onPointerUp"
            @keydown="onStageKeydown"
            @wheel.prevent="setZoom(zoom + ($event.deltaY < 0 ? 0.1 : -0.1))"
          >
            <!-- The image and the dimming, clipped to the stage. -->
            <div class="pointer-events-none absolute inset-0 overflow-hidden rounded-xl">
              <canvas
                v-show="ready"
                ref="canvasEl"
                class="absolute max-w-none select-none"
                :style="canvasStyle"
              />
              <div v-if="ready && crop.width > 0" class="absolute" :style="dimStyle" />
            </div>

            <!-- The crop itself sits outside the clip, so no grip is cut in half. -->
            <div
              v-if="ready && crop.width > 0"
              class="absolute cursor-move"
              :style="cropStyle"
              @pointerdown.stop="startDrag($event, 'move')"
            >
              <!-- A white hairline over a dark one, so the edge reads on any image. -->
              <div class="pointer-events-none absolute inset-0 ring-1 ring-white/90" style="box-shadow: inset 0 0 0 1px rgb(2 6 23 / 0.35)" />
              <div class="pointer-events-none absolute inset-x-0 top-1/3 border-t border-white/40" />
              <div class="pointer-events-none absolute inset-x-0 top-2/3 border-t border-white/40" />
              <div class="pointer-events-none absolute inset-y-0 left-1/3 border-l border-white/40" />
              <div class="pointer-events-none absolute inset-y-0 left-2/3 border-l border-white/40" />
              <div
                v-for="handle in CROP_HANDLES"
                :key="handle"
                class="absolute rounded-[2px] border border-surface-900/40 bg-white shadow-sm before:absolute before:-inset-2 before:content-['']"
                :class="handleCls[handle]"
                @pointerdown.stop="startDrag($event, 'resize', handle)"
              />
            </div>
          </div>

          <p class="mt-2 text-center text-2xs text-surface-400 dark:text-surface-500">
            <span v-if="ready">Export {{ cropPixels.width }} × {{ cropPixels.height }} px</span>
            <span v-else>{{ $t('dashboard.imageEditor.preparing') }}</span>
          </p>

          <div class="mx-auto mt-3 flex max-w-md items-center gap-3">
            <button type="button" class="rounded-lg p-1.5 text-surface-500 hover:bg-surface-100 disabled:opacity-40 dark:hover:bg-surface-800" :aria-label="$t('dashboard.imageEditor.ariaZoomOut')" :disabled="locked || zoom <= ZOOM_MIN" @click="setZoom(zoom - 0.1)">
              <Minus class="size-4" />
            </button>
            <input
              type="range"
              :min="ZOOM_MIN"
              :max="ZOOM_MAX"
              step="0.01"
              :value="zoom"
              :disabled="locked"
              class="h-1.5 flex-1 appearance-none rounded-full bg-surface-200 accent-brand-600 disabled:opacity-50 dark:bg-surface-700"
              :aria-label="$t('dashboard.imageEditor.ariaZoom')"
              @input="setZoom(Number(($event.target as HTMLInputElement).value))"
            >
            <button type="button" class="rounded-lg p-1.5 text-surface-500 hover:bg-surface-100 disabled:opacity-40 dark:hover:bg-surface-800" :aria-label="$t('dashboard.imageEditor.ariaZoomIn')" :disabled="locked || zoom >= ZOOM_MAX" @click="setZoom(zoom + 0.1)">
              <Plus class="size-4" />
            </button>
          </div>

          <div class="mt-4 flex flex-wrap items-center justify-center gap-1.5">
            <button type="button" :class="toolCls" :disabled="locked || !ready" @click="rotate(-1)">
              <RotateCcw class="size-3.5" /> {{ $t('dashboard.imageEditor.rotateLeft') }}
            </button>
            <button type="button" :class="toolCls" :disabled="locked || !ready" @click="rotate(1)">
              <RotateCw class="size-3.5" /> {{ $t('dashboard.imageEditor.rotateRight') }}
            </button>
            <button type="button" :class="toolCls" :aria-pressed="flipped" :disabled="locked || !ready" @click="flip">
              <FlipHorizontal2 class="size-3.5" /> {{ $t('dashboard.imageEditor.mirror') }}
            </button>
            <button
              type="button"
              :class="backgroundRemoved ? activeToolCls : toolCls"
              :aria-pressed="backgroundRemoved"
              :disabled="locked || !ready"
              @click="toggleBackground"
            >
              <Eraser class="size-3.5" /> {{ backgroundRemoved ? $t('dashboard.imageEditor.backgroundRemoved') : $t('dashboard.imageEditor.removeBackground') }}
            </button>
            <button v-if="adjusted" type="button" class="px-2 py-1.5 text-xs font-medium text-surface-400 hover:text-surface-600 disabled:opacity-40 dark:hover:text-surface-200" :disabled="locked" @click="resetAll">
              {{ $t('dashboard.imageEditor.reset') }}
            </button>
          </div>

          <!-- Background controls, only once there is a background to tune. -->
          <div v-if="backgroundRemoved" class="mx-auto mt-3 flex max-w-md flex-wrap items-center justify-center gap-x-3 gap-y-2 rounded-xl border border-surface-200 px-3 py-2.5 dark:border-surface-700">
            <label class="flex flex-1 items-center gap-2 text-2xs font-medium text-surface-500 dark:text-surface-400">
              {{ $t('dashboard.imageEditor.tolerance') }}
              <input
                type="range"
                min="5"
                max="120"
                step="1"
                :value="backgroundTolerance"
                :disabled="locked"
                class="h-1.5 min-w-24 flex-1 appearance-none rounded-full bg-surface-200 accent-brand-600 disabled:opacity-50 dark:bg-surface-700"
                @change="backgroundTolerance = Number(($event.target as HTMLInputElement).value)"
              >
            </label>
            <button
              type="button"
              :class="backgroundInverted ? activeToolCls : toolCls"
              :aria-pressed="backgroundInverted"
              :disabled="locked"
              @click="backgroundInverted = !backgroundInverted"
            >
              <Contrast class="size-3.5" /> {{ $t('dashboard.imageEditor.reverse') }}
            </button>
          </div>
          <p v-if="backgroundRemoved" class="mx-auto mt-1.5 max-w-md text-center text-2xs text-surface-400 dark:text-surface-500">
            {{ backgroundInverted ? $t('dashboard.imageEditor.reversedNote') : $t('dashboard.imageEditor.toleranceHint') }}
          </p>

          <p v-if="editorError || error" class="mt-4 rounded-lg border border-danger-200 bg-danger-50 px-3 py-2 text-xs text-danger-700 dark:border-danger-900 dark:bg-danger-950/30 dark:text-danger-300">{{ editorError || error }}</p>
        </div>

        <div class="flex items-center justify-end gap-2 border-t border-surface-200 px-5 py-4 dark:border-surface-800">
          <button type="button" class="rounded-lg border border-surface-200 px-3 py-2 text-sm font-medium text-surface-600 hover:bg-surface-50 disabled:opacity-50 dark:border-surface-700 dark:text-surface-300 dark:hover:bg-surface-800" :disabled="locked" @click="requestClose">
            {{ $t('dashboard.imageEditor.cancel') }}
          </button>
          <button type="button" class="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50" :disabled="locked || !ready" @click="applyEdit">
            <span v-if="locked" class="size-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
            <Check v-else class="size-4" />
            {{ busy ? $t('dashboard.actions.saving') : backgroundWorking ? $t('dashboard.actions.removing') : processing ? $t('dashboard.actions.preparing') : (applyLabel ?? $t('dashboard.actions.apply')) }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
