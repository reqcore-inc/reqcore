/**
 * Controller for <ImageEditor>. Turns the modal into a promise:
 *
 *   const editor = useImageEditor()
 *   const cropped = await editor.edit(file, { aspects: [IMAGE_ASPECTS.square] })
 *   if (cropped) await upload(cropped)
 *
 * and, in the template:
 *
 *   <ImageEditor v-bind="editor.bindings" @apply="editor.apply" @close="editor.cancel" />
 *
 * State is per-caller (no global singleton), so several components can each own
 * an editor without stepping on one another.
 */

export interface ImageEditorAspect {
  /** Stable id — also what `initialAspectId` refers to. */
  id: string
  label: string
  /** Width ÷ height, or null to keep the image's own ratio. */
  ratio: number | null
}

export interface ImageEditorOptions {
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
  /**
   * Optional save step. While it runs the editor stays open and disabled, and
   * anything it throws is shown inside — so a failed upload never costs the
   * user their crop. Omit it to just get the edited file back.
   */
  submit?: (file: File) => Promise<unknown> | unknown
}

/** Ready-made crop shapes, so call sites stay one-liners. */
export const IMAGE_ASPECTS = {
  original: { id: 'original', label: 'Original', ratio: null },
  square: { id: 'square', label: 'Square', ratio: 1 },
  wordmark: { id: 'wordmark', label: 'Wide', ratio: 3 },
  banner: { id: 'banner', label: 'Banner', ratio: 16 / 7 },
  ultrawide: { id: 'ultrawide', label: 'Ultra-wide', ratio: 21 / 9 },
  widescreen: { id: 'widescreen', label: '16:9', ratio: 16 / 9 },
  landscape: { id: 'landscape', label: '4:3', ratio: 4 / 3 },
  portrait: { id: 'portrait', label: '3:4', ratio: 3 / 4 },
} satisfies Record<string, ImageEditorAspect>

export const EDITABLE_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp']

export function useImageEditor() {
  const { t } = useI18n()
  const open = ref(false)
  const file = ref<File | null>(null)
  const options = ref<ImageEditorOptions>({})
  const busy = ref(false)
  const error = ref('')
  /** True only while editUrl() is fetching, so callers can show a spinner. */
  const loadingSource = ref(false)

  /** Resolver of the promise handed to the caller of edit()/editUrl(). */
  let settle: ((result: File | null) => void) | null = null

  /** Props for <ImageEditor>; option keys left undefined fall back to its defaults. */
  const bindings = computed(() => ({
    open: open.value,
    file: file.value,
    busy: busy.value,
    error: error.value,
    title: options.value.title,
    description: options.value.description,
    aspects: options.value.aspects,
    initialAspectId: options.value.initialAspectId,
    outputMaxPx: options.value.outputMaxPx,
    outputMaxBytes: options.value.outputMaxBytes,
    applyLabel: options.value.applyLabel,
  }))

  function close() {
    open.value = false
    file.value = null
    busy.value = false
    error.value = ''
    settle = null
  }

  /** Open the editor on a picked file. Resolves with the edit, or null if cancelled. */
  function edit(source: File, opts: ImageEditorOptions = {}) {
    settle?.(null) // one image at a time
    options.value = opts
    file.value = source
    error.value = ''
    busy.value = false
    open.value = true
    return new Promise<File | null>((resolve) => { settle = resolve })
  }

  /** Same, for an image that is already stored: loads it from a same-origin URL. */
  async function editUrl(url: string, opts: ImageEditorOptions & { fileName?: string } = {}) {
    loadingSource.value = true
    let source: File
    try {
      const response = await fetch(url)
      if (!response.ok) throw new Error(t('dashboard.imageEditor.errLoad'))
      const blob = await response.blob()
      if (!EDITABLE_IMAGE_TYPES.includes(blob.type)) throw new Error(t('dashboard.imageEditor.errFormat'))
      const extension = blob.type === 'image/jpeg' ? 'jpg' : blob.type.split('/')[1]
      source = new File([blob], opts.fileName ?? `image.${extension}`, { type: blob.type })
    } finally {
      loadingSource.value = false
    }
    return edit(source, opts)
  }

  async function apply(edited: File) {
    const submit = options.value.submit
    if (submit) {
      busy.value = true
      error.value = ''
      try {
        await submit(edited)
      } catch (err: unknown) {
        const fetchErr = err as { data?: { statusMessage?: string }; message?: string }
        error.value = fetchErr.data?.statusMessage ?? fetchErr.message ?? 'Something went wrong.'
        busy.value = false
        return
      }
    }
    const resolve = settle
    close()
    resolve?.(edited)
  }

  function cancel() {
    if (busy.value) return
    const resolve = settle
    close()
    resolve?.(null)
  }

  // Never leave an awaiting call site hanging if its component goes away.
  onScopeDispose(() => {
    settle?.(null)
    settle = null
  })

  return { open, file, busy, error, loadingSource, bindings, edit, editUrl, apply, cancel }
}
