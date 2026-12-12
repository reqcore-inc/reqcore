import { fallbackAccountImage, type MemberProfileLink } from '~~/shared/member-profile'

/**
 * The signed-in user's public profile in the active org — see
 * shared/member-profile.ts. Wraps /api/member-profile: the read, the save and
 * the portrait upload/removal, keeping the cached payload in step so the
 * settings page never has to refetch after a write.
 */
export interface MemberProfileSaveInput {
  handle: string
  title: string | null
  about: string | null
  links: MemberProfileLink[]
  visible: boolean
}

export function useMemberProfile() {
  const asyncData = useFetch('/api/member-profile', {
    key: 'member-profile',
    headers: useRequestHeaders(['cookie']),
  })
  const { data, status, error, refresh } = asyncData

  const profile = computed(() => data.value?.profile ?? null)
  const user = computed(() => data.value?.user ?? null)
  const org = computed(() => data.value?.org ?? null)
  const careerPage = computed(() => data.value?.careerPage ?? null)
  const theme = computed(() => data.value?.theme ?? null)

  /** Where the profile is (or will be) public. */
  const publicPath = computed(() => {
    const page = careerPage.value
    const handle = profile.value?.handle
    return page && handle ? `${page.path}/team/${handle}` : null
  })

  /** The portrait to show in the editor: own upload, else the account image. */
  const avatarPreview = computed(() =>
    profile.value?.avatarUrl ?? fallbackAccountImage(user.value?.image))

  // The top bar and the account page read one shared URL (see useUserAvatar),
  // resolved by the same rule. Pushing every change here keeps the face in the
  // corner in step with the editor — an upload or a removal shows up at once,
  // with no refetch.
  const sharedAvatarUrl = useUserAvatarUrl()
  watch(avatarPreview, (url) => {
    if (data.value) sharedAvatarUrl.value = url
  }, { immediate: true })

  function patchProfile(next: Partial<NonNullable<typeof data.value>['profile']>) {
    if (!data.value) return
    data.value = { ...data.value, profile: { ...data.value.profile, ...next } }
  }

  async function save(input: MemberProfileSaveInput) {
    const saved = await $fetch('/api/member-profile', { method: 'PUT', body: input })
    patchProfile(saved)
    return saved
  }

  async function uploadAvatar(file: File) {
    const body = new FormData()
    body.append('file', file)
    const result = await $fetch('/api/member-profile/avatar', { method: 'POST', body })
    patchProfile({ hasAvatar: true, avatarUrl: result.avatarUrl, exists: true })
    return result
  }

  async function removeAvatar() {
    const result = await $fetch('/api/member-profile/avatar', { method: 'DELETE' })
    patchProfile({ hasAvatar: false, avatarUrl: null })
    return result
  }

  return {
    /** Await this in a page's setup so SSR renders with the profile, not the loading branch. */
    ready: asyncData,
    data,
    status,
    error,
    refresh,
    profile,
    user,
    org,
    careerPage,
    theme,
    publicPath,
    avatarPreview,
    save,
    uploadAvatar,
    removeAvatar,
  }
}
