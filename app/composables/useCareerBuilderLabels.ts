import {
  CAREER_LOGO_BACKDROP_PRESET_META,
  CAREER_LOGO_STYLE_META,
  CAREER_SECTION_META,
  CAREER_TEMPLATE_META,
  CAREER_THEME_FONT_META,
  CAREER_THEME_PRESET_META,
  CAREER_THEME_RADIUS_META,
} from '~~/shared/career-site'

/**
 * Translated copy for the career/job page builder.
 *
 * `shared/career-site.ts` stays the single source of truth for which presets,
 * fonts, radii, sections and templates exist — and for everything technical
 * attached to them (font stacks, radius values, a template's section list).
 * Each map below keeps those fields and swaps in the translated `label` and
 * `description`, keyed one-to-one off the same identifiers.
 */
export function useCareerBuilderLabels() {
  const { t } = useI18n()

  function translated<T extends Record<string, { label: string, description?: string }>>(
    meta: T,
    group: string,
  ): T {
    return Object.fromEntries(
      Object.entries(meta).map(([key, entry]) => [
        key,
        {
          ...entry,
          label: t(`dashboard.careerBuilder.${group}.${key}.label`),
          ...(entry.description === undefined
            ? {}
            : { description: t(`dashboard.careerBuilder.${group}.${key}.description`) }),
        },
      ]),
    ) as T
  }

  /** Fonts and radii carry no description — only the label is translated. */
  function translatedLabelOnly<T extends Record<string, { label: string }>>(
    meta: T,
    group: string,
  ): T {
    return Object.fromEntries(
      Object.entries(meta).map(([key, entry]) => [
        key,
        { ...entry, label: t(`dashboard.careerBuilder.${group}.${key}`) },
      ]),
    ) as T
  }

  return {
    themePresetMeta: computed(() => translated(CAREER_THEME_PRESET_META, 'themePresets')),
    fontMeta: computed(() => translatedLabelOnly(CAREER_THEME_FONT_META, 'fonts')),
    radiusMeta: computed(() => translatedLabelOnly(CAREER_THEME_RADIUS_META, 'radii')),
    logoStyleMeta: computed(() => translated(CAREER_LOGO_STYLE_META, 'logoStyles')),
    logoBackdropMeta: computed(() => translated(CAREER_LOGO_BACKDROP_PRESET_META, 'logoBackdrops')),
    sectionMeta: computed(() => translated(CAREER_SECTION_META, 'sections')),
    templateMeta: computed(() => translated(CAREER_TEMPLATE_META, 'templates')),
  }
}
