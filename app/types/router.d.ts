import 'vue-router'

declare module 'vue-router' {
  interface RouteMeta {
    fullbleed?: boolean
    /** Hide the app chrome (top bar + settings nav) so the page owns the whole viewport. */
    focused?: boolean
    /** Widen the public layout's content column for pages that need side-by-side panels. */
    wide?: boolean
  }
}
