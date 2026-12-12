/**
 * Whether this build includes the Enterprise Edition layer (`ee/`). The hosted
 * product and licensed self-hosted installs do; the public Community Edition
 * (this repository without `ee/`) does not. Fixed at build time — see
 * `edition` in nuxt.config.ts.
 *
 * Outside the Nitro runtime (unit tests, scripts) there is no runtime config;
 * REQCORE_EDITION=ce|ee decides there, defaulting to `ee`.
 */
export function isEnterpriseEdition(): boolean {
  const fromRuntime = typeof useRuntimeConfig === 'function'
    ? (useRuntimeConfig().public?.edition as string | undefined)
    : undefined
  return (fromRuntime ?? process.env.REQCORE_EDITION ?? 'ee') === 'ee'
}
