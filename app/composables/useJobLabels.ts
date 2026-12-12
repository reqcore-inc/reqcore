import {
  EXPERIENCE_LEVELS,
  JOB_TYPES,
  JOB_VISIBILITIES,
  SALARY_UNITS,
  type ExperienceLevel,
  type JobType,
  type JobVisibility,
  type SalaryUnit,
} from '~~/shared/job-types'

/**
 * Translated job-classification labels for the dashboard.
 *
 * The English constants in `shared/job-types.ts` stay the single source of
 * truth for which values exist; this maps each value onto the i18n keys the
 * candidate-facing pages already use (`career.type.*`, `career.experience.*`,
 * `career.remote.*`) so the dashboard and the public pages can't drift apart.
 */
export function useJobLabels() {
  const { t } = useI18n()

  const typeLabels = computed(
    () => Object.fromEntries(JOB_TYPES.map(v => [v, t(`career.type.${v}`)])) as Record<JobType, string>,
  )
  const typeOptions = computed(() => JOB_TYPES.map(value => ({ value, label: typeLabels.value[value] })))

  const experienceLabels = computed(
    () => Object.fromEntries(
      EXPERIENCE_LEVELS.map(v => [v, t(`career.experience.${v}`)]),
    ) as Record<ExperienceLevel, string>,
  )
  const experienceOptions = computed(() =>
    EXPERIENCE_LEVELS.map(value => ({ value, label: experienceLabels.value[value] })),
  )

  const REMOTE_VALUES = ['remote', 'hybrid', 'onsite'] as const
  const remoteLabels = computed(
    () => Object.fromEntries(
      REMOTE_VALUES.map(v => [v, t(`career.remote.${v}`)]),
    ) as Record<typeof REMOTE_VALUES[number], string>,
  )
  const remoteOptions = computed(() =>
    REMOTE_VALUES.map(value => ({ value, label: remoteLabels.value[value] })),
  )

  const salaryUnitLabels = computed(
    () => Object.fromEntries(
      SALARY_UNITS.map(v => [v, t(`dashboard.jobLabels.salaryUnit.${v}`)]),
    ) as Record<SalaryUnit, string>,
  )
  const salaryUnitOptions = computed(() =>
    SALARY_UNITS.map(value => ({ value, label: salaryUnitLabels.value[value] })),
  )

  const visibilityLabels = computed(
    () => Object.fromEntries(
      JOB_VISIBILITIES.map(v => [v, t(`dashboard.jobLabels.visibility.${v}`)]),
    ) as Record<JobVisibility, string>,
  )

  const statusLabels = computed(
    () => Object.fromEntries(
      (['draft', 'open', 'closed', 'archived'] as const).map(v => [v, t(`dashboard.jobLabels.status.${v}`)]),
    ) as Record<'draft' | 'open' | 'closed' | 'archived', string>,
  )

  return {
    typeLabels,
    typeOptions,
    experienceLabels,
    experienceOptions,
    remoteLabels,
    remoteOptions,
    salaryUnitLabels,
    salaryUnitOptions,
    visibilityLabels,
    statusLabels,
  }
}
