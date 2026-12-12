/**
 * Whose name the `public` layout shows in its header.
 *
 * Most public pages are Reqcore's, so the header says Reqcore. A page that is
 * an organization's own (the award portal a grantee opens from an email) sets
 * this so the header carries that organization's name and logo instead: the
 * grantee is dealing with the funder, not with us. The page clears it when it
 * unmounts, so the next page never inherits someone else's name.
 */
export interface PublicBrand {
  name: string
  logoUrl: string | null
}

export function usePublicBrand() {
  return useState<PublicBrand | null>('public-brand', () => null)
}
