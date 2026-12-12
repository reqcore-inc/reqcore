/**
 * How far, in px, the cookie banner reaches up from the bottom of the viewport
 * — 0 while it is not showing.
 *
 * The banner is fixed above everything, as it must be to stay answerable. On a
 * job page that puts a sticky apply bar and, further down, the submit button at
 * the same edge, so the banner covered both until the visitor answered it.
 * `ConsentBanner` measures itself into this; the public layouts pad the page
 * by it and the sticky bar sits on top of it, so nothing ends up underneath.
 */
export function useConsentBannerInset() {
  return useState<number>('consent-banner-inset', () => 0)
}
