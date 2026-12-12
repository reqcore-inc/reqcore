export {
  SURVEY_PERSON_PROPS,
  SURVEY_QUESTIONS,
  type SurveyAnswers,
  type SurveyOption,
  type SurveyQuestion,
  type SurveyQuestionId,
} from '~~/shared/onboarding-survey'

import {
  SURVEY_PERSON_PROPS,
  SURVEY_QUESTIONS,
} from '~~/shared/onboarding-survey'

export function useOnboardingSurvey() {
  return { questions: SURVEY_QUESTIONS, personProps: SURVEY_PERSON_PROPS }
}

/**
 * Whether the signed-in user still has to finish onboarding before using the
 * dashboard (see server/api/onboarding-survey/index.get.ts). Fetched once per
 * app load and shared, so route middleware doesn't call the API on every
 * navigation; the welcome page clears it when the survey is finished.
 *
 * Fails open: if the check can't be made, the user is let through rather than
 * locked out of their workspace.
 */
export function useOnboardingGate() {
  const required = useState<boolean | null>('onboarding-required', () => null)

  async function load(force = false): Promise<boolean> {
    if (required.value !== null && !force) return required.value
    try {
      const result = await $fetch('/api/onboarding-survey', { headers: useRequestHeaders(['cookie']) })
      required.value = !!result.required
    }
    catch {
      required.value = false
    }
    return required.value
  }

  function markDone() {
    required.value = false
  }

  return { required, load, markDone }
}
