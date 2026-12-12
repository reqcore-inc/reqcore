/**
 * Read-only demo handling.
 *
 * The server's 403 carries an English message; the demo workspaces are not all
 * English (`demokonto@reqcore.com` is Norwegian), so the copy shown to the user
 * comes from the locale files instead. `message` stays empty unless a caller
 * passes its own, surface-specific copy — the modal falls back to the
 * translated default.
 */

type PreviewReadOnlyErrorData = {
  code?: string
  message?: string
}

type PreviewReadOnlyError = {
  status?: number
  statusCode?: number
  statusMessage?: string
  data?: PreviewReadOnlyErrorData & {
    data?: PreviewReadOnlyErrorData
    statusMessage?: string
  }
}

function isPreviewReadOnlyError(error: unknown): error is PreviewReadOnlyError {
  if (!error || typeof error !== 'object') return false

  const maybeError = error as PreviewReadOnlyError
  const code = maybeError.data?.code ?? maybeError.data?.data?.code
  const message =
    maybeError.data?.message
    ?? maybeError.data?.data?.message
    ?? maybeError.data?.statusMessage
    ?? maybeError.statusMessage

  return code === 'PREVIEW_READ_ONLY' || message?.includes('Preview mode') === true
}

export function usePreviewReadOnly() {
  const isUpsellOpen = useState('preview-read-only-upsell-open', () => false)
  const message = useState('preview-read-only-upsell-message', () => '')

  /** Pass copy only when the surface needs its own; otherwise leave it translated. */
  function openUpsell(nextMessage?: string) {
    message.value = nextMessage || ''
    isUpsellOpen.value = true
  }

  function closeUpsell() {
    isUpsellOpen.value = false
  }

  function handlePreviewReadOnlyError(error: unknown): boolean {
    if (!isPreviewReadOnlyError(error)) return false

    openUpsell()
    return true
  }

  async function withPreviewReadOnly(action: () => Promise<unknown>) {
    try {
      return await action()
    } catch (error) {
      handlePreviewReadOnlyError(error)
      throw error
    }
  }

  return {
    isUpsellOpen,
    message,
    openUpsell,
    closeUpsell,
    handlePreviewReadOnlyError,
    withPreviewReadOnly,
  }
}
