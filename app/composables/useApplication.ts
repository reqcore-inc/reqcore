import type { MaybeRefOrGetter } from 'vue'
import type { InternalApi } from 'nitropack/types'

/**
 * Pinned to the detail route on purpose. A URL built from a template literal
 * (`/api/applications/${id}`) is matched by Nuxt against every route it *could*
 * be, which includes any static sibling such as `/api/applications/bulk-status`
 * — and a sibling without a GET handler collapses the whole inferred response
 * to `{}`. Named `...Data` so it never shadows the `<ApplicationDetail>`
 * component in files that both import this type and render that component.
 */
export type ApplicationDetailData = InternalApi['/api/applications/:id']['get']

/**
 * Composable for a single application detail with update and delete mutations.
 * Wraps `useFetch('/api/applications/:id')` with a reactive key.
 */
export function useApplication(id: MaybeRefOrGetter<string>) {
  const { handlePreviewReadOnlyError } = usePreviewReadOnly()
  const applicationId = computed(() => toValue(id))

  const { data: application, status, error, refresh } = useFetch<ApplicationDetailData>(
    () => `/api/applications/${applicationId.value}`,
    {
      key: computed(() => `application-${applicationId.value}`),
      headers: useRequestHeaders(['cookie']),
    },
  )

  /** Update application fields (status, notes, score) and refresh caches */
  async function updateApplication(payload: Partial<{
    /** Pipeline stage key — see usePipelineStages(). */
    status: string
    notes: string | null
    score: number | null
  }>) {
    try {
      const updated = await $fetch(`/api/applications/${applicationId.value}`, {
        method: 'PATCH',
        body: payload,
      })
      await refresh()
      await refreshNuxtData('applications')
      return updated
    } catch (error) {
      handlePreviewReadOnlyError(error)
      throw error
    }
  }

  /** Permanently delete the application while leaving its candidate intact. */
  async function deleteApplication() {
    try {
      await $fetch(`/api/applications/${applicationId.value}`, { method: 'DELETE' })
    }
    catch (error) {
      handlePreviewReadOnlyError(error)
      throw error
    }
    clearNuxtData(`application-${applicationId.value}`)
    await refreshNuxtData('applications')
  }

  return { application, status, error, refresh, updateApplication, deleteApplication }
}
