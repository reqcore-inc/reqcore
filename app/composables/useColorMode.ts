import { isCandidateRoute } from '~/utils/candidateRoutes'

/**
 * SSR-safe composable for managing dark/light mode.
 *
 * - Persists preference to `localStorage` under the key `reqcore-color-mode`.
 * - Defaults to OS preference (`prefers-color-scheme: dark`) on first visit.
 * - Manages the `.dark` class on `<html>` via both Nuxt's useHead (so it
 *   survives Unhead's reactive attribute patching) and direct DOM manipulation
 *   for immediate visual feedback.
 * - Forces light mode on the candidate-facing routes (career site, public job
 *   pages, application form): those are the org's storefront, are authored and
 *   previewed in light, and their branded surfaces don't have a dark
 *   counterpart. The stored preference is left untouched, so the recruiter's
 *   dashboard is dark again as soon as they navigate back.
 *
 * Must be called in `<script setup>` context.
 */
export function useColorMode() {
  const colorMode = useState<'light' | 'dark'>('color-mode', () => 'light')
  const route = useRoute()
  const { isCareerDomain } = useCareerDomain()
  /** True while the current route must render light regardless of preference. */
  const lightOnly = computed(() => isCandidateRoute(route.path) || isCareerDomain.value)
  /** The *effective* mode — what is actually painted. */
  const isDark = computed(() => !lightOnly.value && colorMode.value === 'dark')

  // Route the class through Nuxt's head management (Unhead) so that
  // reactive htmlAttrs updates (e.g. locale switches) do not inadvertently
  // strip the .dark class that was set by direct DOM manipulation.
  // The object syntax { dark: bool } lets Unhead add/remove 'dark' precisely.
  useHead(computed(() => ({
    htmlAttrs: {
      class: { dark: isDark.value },
    },
  })))

  function applyClass() {
    if (import.meta.server) return
    // Direct DOM update for immediate visual feedback without waiting for
    // Unhead's next flush cycle.
    document.documentElement.classList.toggle('dark', isDark.value)
    document.documentElement.style.colorScheme = isDark.value ? 'dark' : 'light'
  }

  // Immediately sync Vue state from the real DOM on the client.
  // The inline script in app.vue applies .dark before Vue loads, so the HTML
  // class is always the source of truth. If useState is still at the server
  // default ('light') but the page is actually dark, we fix that here —
  // before any user interaction is possible — so the icon and toggle are correct.
  // Skipped on light-only routes: there the class says 'light' because the
  // route forces it, not because that is the user's preference — reading it
  // back would overwrite a stored 'dark' with 'light'.
  if (import.meta.client && !lightOnly.value) {
    const htmlIsDark = document.documentElement.classList.contains('dark')
    if (htmlIsDark && colorMode.value !== 'dark') colorMode.value = 'dark'
    else if (!htmlIsDark && colorMode.value !== 'light') colorMode.value = 'light'
  }

  /** Toggle between light and dark mode. */
  function toggle() {
    colorMode.value = colorMode.value === 'dark' ? 'light' : 'dark'
    applyClass()
    if (import.meta.client) {
      localStorage.setItem('reqcore-color-mode', colorMode.value)
    }
  }

  /** Set a specific mode. */
  function set(mode: 'light' | 'dark') {
    colorMode.value = mode
    applyClass()
    if (import.meta.client) {
      localStorage.setItem('reqcore-color-mode', mode)
    }
  }

  // Keep state in sync with localStorage on mount (handles tab switches,
  // storage events from other tabs, etc.)
  if (import.meta.client) {
    onMounted(() => {
      const stored = localStorage.getItem('reqcore-color-mode') as 'light' | 'dark' | null
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
      const resolved: 'light' | 'dark' = stored ? stored : (prefersDark ? 'dark' : 'light')
      if (colorMode.value !== resolved) {
        colorMode.value = resolved
        applyClass()
      }
    })

    // Client-side navigation into or out of a light-only route flips the
    // effective mode without the preference changing; repaint on every change.
    watch(isDark, applyClass)
  }

  return { colorMode, isDark, toggle, set }
}
