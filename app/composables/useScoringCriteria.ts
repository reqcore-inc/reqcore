export type ScoringCategory =
  | 'technical'
  | 'experience'
  | 'soft_skills'
  | 'education'
  | 'culture'
  | 'custom'

export type ScoringCriterionDraft = {
  key: string
  name: string
  description: string
  category: ScoringCategory
  maxScore: number
  weight: number
}

export type ScoringTemplateKey = 'standard' | 'technical' | 'non_technical'

/**
 * The pre-made scoring rubrics and their category labels.
 *
 * The job wizard and a job's AI-analysis settings both offer the same three
 * templates; they used to hold two copies of the criteria, which is how they
 * drifted apart. Keeping them here also means the criteria are translated
 * once — recruiters see (and save) them in their own language.
 */
export function useScoringCriteria() {
  const { t } = useI18n()

  const categoryLabels = computed<Record<ScoringCategory, string>>(() => ({
    technical: t('dashboard.scoringCategories.technical'),
    experience: t('dashboard.scoringCategories.experience'),
    soft_skills: t('dashboard.scoringCategories.soft_skills'),
    education: t('dashboard.scoringCategories.education'),
    culture: t('dashboard.scoringCategories.culture'),
    custom: t('dashboard.scoringCategories.custom'),
  }))

  const categoryColorClasses: Record<ScoringCategory, string> = {
    technical: 'bg-blue-50 text-blue-700 ring-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:ring-blue-800',
    experience: 'bg-purple-50 text-purple-700 ring-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:ring-purple-800',
    soft_skills: 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800',
    education: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800',
    culture: 'bg-pink-50 text-pink-700 ring-pink-200 dark:bg-pink-950/50 dark:text-pink-300 dark:ring-pink-800',
    custom: 'bg-surface-50 text-surface-700 ring-surface-200 dark:bg-surface-800/50 dark:text-surface-300 dark:ring-surface-700',
  }

  const templates = computed<Record<ScoringTemplateKey, ScoringCriterionDraft[]>>(() => ({
    standard: [
      { key: 'technical_skills', name: t('dashboard.scoringTemplates.technical_skills.name'), description: t('dashboard.scoringTemplates.technical_skills.desc'), category: 'technical', maxScore: 10, weight: 50 },
      { key: 'relevant_experience', name: t('dashboard.scoringTemplates.relevant_experience.name'), description: t('dashboard.scoringTemplates.relevant_experience.desc'), category: 'experience', maxScore: 10, weight: 50 },
      { key: 'education_fit', name: t('dashboard.scoringTemplates.education_fit.name'), description: t('dashboard.scoringTemplates.education_fit.desc'), category: 'education', maxScore: 10, weight: 30 },
    ],
    technical: [
      { key: 'core_tech_stack', name: t('dashboard.scoringTemplates.core_tech_stack.name'), description: t('dashboard.scoringTemplates.core_tech_stack.desc'), category: 'technical', maxScore: 10, weight: 70 },
      { key: 'system_design', name: t('dashboard.scoringTemplates.system_design.name'), description: t('dashboard.scoringTemplates.system_design.desc'), category: 'technical', maxScore: 10, weight: 50 },
      { key: 'engineering_practices', name: t('dashboard.scoringTemplates.engineering_practices.name'), description: t('dashboard.scoringTemplates.engineering_practices.desc'), category: 'technical', maxScore: 10, weight: 40 },
      { key: 'relevant_experience', name: t('dashboard.scoringTemplates.relevant_experience.name'), description: t('dashboard.scoringTemplates.relevant_experience_tech.desc'), category: 'experience', maxScore: 10, weight: 50 },
      { key: 'leadership_collab', name: t('dashboard.scoringTemplates.leadership_collab.name'), description: t('dashboard.scoringTemplates.leadership_collab.desc'), category: 'soft_skills', maxScore: 10, weight: 30 },
    ],
    non_technical: [
      { key: 'relevant_experience', name: t('dashboard.scoringTemplates.relevant_experience.name'), description: t('dashboard.scoringTemplates.relevant_experience_nontech.desc'), category: 'experience', maxScore: 10, weight: 60 },
      { key: 'communication', name: t('dashboard.scoringTemplates.communication.name'), description: t('dashboard.scoringTemplates.communication.desc'), category: 'soft_skills', maxScore: 10, weight: 50 },
      { key: 'domain_knowledge', name: t('dashboard.scoringTemplates.domain_knowledge.name'), description: t('dashboard.scoringTemplates.domain_knowledge.desc'), category: 'experience', maxScore: 10, weight: 40 },
      { key: 'education_fit', name: t('dashboard.scoringTemplates.education_fit.name'), description: t('dashboard.scoringTemplates.education_fit_nontech.desc'), category: 'education', maxScore: 10, weight: 30 },
      { key: 'culture_fit', name: t('dashboard.scoringTemplates.culture_fit.name'), description: t('dashboard.scoringTemplates.culture_fit.desc'), category: 'culture', maxScore: 10, weight: 30 },
    ],
  }))

  return { categoryLabels, categoryColorClasses, templates }
}
