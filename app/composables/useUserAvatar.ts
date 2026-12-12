/**
 * The signed-in user's avatar, resolved once for the whole dashboard.
 *
 * Two pictures used to compete: the portrait uploaded on the profile settings
 * page (org-scoped, stored in S3) and the account image the auth provider
 * hands over. `/api/member-profile/portrait` picks between them — portrait
 * first — so the top bar, the account page and the profile editor can never
 * show a different face.
 *
 * The URL lives in `useState`, which means an upload or a removal in
 * `useMemberProfile` updates every avatar on screen without a round trip.
 */
export function useUserAvatarUrl() {
  return useState<string | null>('user-avatar-url', () => null)
}

export async function useUserAvatar() {
  const avatarUrl = useUserAvatarUrl()

  // Once per app load: the layout mounts the top bar before any page that
  // shows the avatar, and org switches do a hard navigation.
  await callOnce('user-avatar', async () => {
    try {
      const { avatarUrl: url } = await $fetch('/api/member-profile/portrait', {
        headers: useRequestHeaders(['cookie']),
      })
      avatarUrl.value = url
    }
    catch {
      // Signed out or between orgs — initials are a fine stand-in.
      avatarUrl.value = null
    }
  })

  return { avatarUrl }
}
