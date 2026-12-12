<script setup lang="ts">
import { ArrowLeft, ArrowRight, Check, Loader2, ShieldCheck, Sparkles } from 'lucide-vue-next'
import { countryFromLanguageTag, isKnownCountryCode } from '~~/shared/user-country'

definePageMeta({
  layout: 'auth',
  middleware: ['auth'],
})

useSeoMeta({
  title: 'Welcome',
  description: 'A few quick questions to set up your workspace',
  robots: 'noindex, nofollow',
})

const route = useRoute()
const localePath = useLocalePath()
const { track, captureError, setPersonProperties } = useTrack()
const { questions, personProps } = useOnboardingSurvey()
const { data: session } = await authClient.useSession(useFetch)

// ── Plan context (threaded from pricing → sign-up → create-org → here) ──
// Free is the only plan a visitor can pick; paid plans are set up after a
// booked demo. The value is kept so the survey can tag the PostHog person.
const isFreePlan = computed(() => hasFreePlanIntent(route.query))
const planId = computed(() => (isFreePlan.value ? 'free' : null))
const planLabel = computed(() => (planId.value ? 'Free' : null))

// After the survey we continue where create-org would have sent the user.
const destination = computed(() => localePath('/dashboard'))

// ── Country: step 0, and the only one that cannot be skipped ──
// The country lives on the user row, not in the survey response: it drives the
// country-based feature switches in shared/user-country.ts. It is asked here
// because this page is the one screen a new workspace always passes through,
// and it is required — a survey answer is nice to have, this is not.
//
// Snapshotted once rather than computed: saving the country updates the
// session, and a live computed would drop the step mid-flow and shift the
// index of every question after it.
const needsCountry = ref(!session.value?.user?.country)
const country = ref('')
const countryError = ref('')
const isSavingCountry = ref(false)

// ── AI-Free mode: step after the country, also required ──
// One question decides whether this workspace uses AI at all (see
// shared/ai-features.ts). Asked here because many companies are not allowed
// to use AI in hiring, and they should know before they see an AI button that
// Reqcore works fully without it. Changeable later in Settings → AI.
const { aiFreeMode, setAiFreeMode } = useAiFeatures()
const aiChoice = ref<'ai' | 'ai_free' | null>(null)
const aiChoiceError = ref('')
const isSavingAiChoice = ref(false)
const aiStepIndex = computed(() => (needsCountry.value ? 1 : 0))

const aiOptions = [
  {
    value: 'ai' as const,
    title: 'Yes, use AI to help me',
    body: 'AI can read CVs, suggest questions and score applicants against your criteria. A person always makes the decision.',
  },
  {
    value: 'ai_free' as const,
    title: 'No, keep it AI-Free',
    body: 'No candidate data is ever sent to an AI model. Every AI feature is turned off for your whole team.',
  },
]

// ── Step state ──
// Steps are the country question (when needed), the AI question, then the
// survey questions, so a survey index is the step index minus that offset.
const questionOffset = computed(() => aiStepIndex.value + 1)
const total = computed(() => questions.length + questionOffset.value)
const stepIndex = ref(0)
const answers = reactive<Record<string, string | undefined>>({})
const isFinishing = ref(false)
/** Set when the final save fails: onboarding is required, so we can't move on without it. */
const finishError = ref('')
const { markDone } = useOnboardingGate()
// Locks input during the brief auto-advance animation so a fast double-click
// can't skip the next question.
const isAdvancing = ref(false)

const isCountryStep = computed(() => needsCountry.value && stepIndex.value === 0)
const isAiStep = computed(() => stepIndex.value === aiStepIndex.value)
/** Country and AI are the two required steps: no skip, no auto-advance. */
const isRequiredStep = computed(() => isCountryStep.value || isAiStep.value)
const question = computed(() => questions[stepIndex.value - questionOffset.value])
const stepKey = computed(() => (isCountryStep.value ? 'country' : isAiStep.value ? 'ai' : question.value?.id ?? 'end'))

// A, B, C… key badges give each option a tactile, keyboard-y feel.
const optionKeys = 'ABCDEFGHIJ'

const trackBase = computed(() => ({
  plan: planId.value ?? 'none',
}))

onMounted(() => track('onboarding_survey_started', { ...trackBase.value }))

watch(stepIndex, (index) => {
  track('onboarding_survey_step_viewed', {
    ...trackBase.value,
    step: index + 1,
    question_id: isCountryStep.value ? 'country' : isAiStep.value ? 'ai_mode' : question.value?.id,
  })
}, { immediate: true })

const isLastStep = computed(() => stepIndex.value === total.value - 1)

function answeredEntries() {
  return Object.fromEntries(
    questions.filter(q => answers[q.id]).map(q => [q.id, answers[q.id]]),
  )
}

// Persist the answers gathered so far. Fired after every choice/skip so an
// abandoned survey leaves partial rows instead of nothing; `completed: true`
// only on the final step. Fire-and-forget — a save must never block advancing.
async function saveProgress(completed = false): Promise<boolean> {
  try {
    await $fetch('/api/onboarding-survey', {
      method: 'POST',
      body: {
        answers: answeredEntries(),
        plan: planId.value ?? undefined,
        completed,
      },
    })
    return true
  }
  catch (error) {
    captureError(error, {
      area: 'onboarding_survey',
      action: completed ? 'save_response' : 'save_progress',
    })
    return false
  }
}

function advance() {
  if (stepIndex.value < total.value - 1) {
    stepIndex.value += 1
    isAdvancing.value = false
  }
  else {
    void finish()
  }
}

// Leaves the country step only once the value is stored on the user. A failed
// save keeps the user here with the reason shown, rather than moving on and
// silently losing the answer.
async function saveCountryAndAdvance() {
  if (isSavingCountry.value || isFinishing.value) return
  if (!isKnownCountryCode(country.value)) {
    countryError.value = 'Please choose your country from the list.'
    return
  }

  isSavingCountry.value = true
  countryError.value = ''
  try {
    const { error } = await authClient.updateUser({ country: country.value })
    if (error) throw new Error(error.message ?? 'Could not save your country.')
  }
  catch (error) {
    captureError(error, { area: 'onboarding_survey', action: 'save_country' })
    countryError.value = error instanceof Error ? error.message : 'Could not save your country.'
    isSavingCountry.value = false
    return
  }

  isSavingCountry.value = false
  track('onboarding_country_saved', { ...trackBase.value, country: country.value })
  advance()
}

async function saveAiChoiceAndAdvance() {
  if (isSavingAiChoice.value || isFinishing.value) return
  if (!aiChoice.value) {
    aiChoiceError.value = 'Please choose one option.'
    return
  }

  isSavingAiChoice.value = true
  aiChoiceError.value = ''
  try {
    await setAiFreeMode(aiChoice.value === 'ai_free')
  }
  catch (error) {
    captureError(error, { area: 'onboarding_survey', action: 'save_ai_mode' })
    aiChoiceError.value = 'Could not save your choice. Please try again.'
    isSavingAiChoice.value = false
    return
  }

  isSavingAiChoice.value = false
  track('onboarding_ai_mode_saved', { ...trackBase.value, ai_free_mode: aiChoice.value === 'ai_free' })
  setPersonProperties({ ai_free_mode: aiChoice.value === 'ai_free' })
  advance()
}

function selectOption(value: string) {
  if (isRequiredStep.value || isAdvancing.value || isFinishing.value) return
  answers[question.value!.id] = value
  // The final answer is persisted by finish() as a completion; every earlier
  // answer is saved here so a mid-survey drop-off is still captured.
  if (!isLastStep.value) void saveProgress()
  isAdvancing.value = true
  // Frictionless, Typeform-style: a choice moves you forward. Back fixes slips.
  setTimeout(advance, 180)
}

// ─────────────────────────────────────────────
// Keyboard navigation
// ─────────────────────────────────────────────
// Roving focus over the option buttons: every question opens with the top
// option highlighted and focused, so Enter alone answers it and ↑/↓ move the
// selection. Plain DOM refs (not a ref()) — we only read them to call focus().
const optionButtons: (HTMLButtonElement | null)[] = []
const highlightedIndex = ref(0)

function focusOption(index: number) {
  const count = question.value?.options.length ?? 0
  if (!count) return
  highlightedIndex.value = ((index % count) + count) % count
  optionButtons[highlightedIndex.value]?.focus()
}

// Moving between questions resets the highlight. Coming back to an answered
// question highlights the answer you already gave rather than the top option.
watch(question, (q) => {
  optionButtons.length = 0
  if (!q) return
  const answered = q.options.findIndex(o => o.value === answers[q.id])
  highlightedIndex.value = answered === -1 ? 0 : answered
})

// The question is inside a <Transition mode="out-in">, so the new buttons only
// exist once the enter transition has run — focus from there, and from
// onMounted for the first question (which doesn't animate in).
onMounted(() => {
  // Pre-select the country from the browser's region ("nb-NO" → Norway). A
  // guess only: the field is visible and has to be confirmed to continue.
  if (needsCountry.value) country.value = countryFromLanguageTag(navigator.language) ?? ''
  // Coming back to this page shows the mode the org is already in, but a
  // first visit starts with nothing picked so the choice is a deliberate one.
  if (aiFreeMode.value) aiChoice.value = 'ai_free'
  if (!isRequiredStep.value) focusOption(highlightedIndex.value)
})

function onQuestionEntered() {
  if (isRequiredStep.value) return
  focusOption(highlightedIndex.value)
}

// Listening on the document (not just the card) keeps ↑/↓ working after a
// click lands on non-focusable page chrome.
function onArrowKeys(event: KeyboardEvent) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  if (isRequiredStep.value || isAdvancing.value || isFinishing.value) return
  event.preventDefault()
  focusOption(highlightedIndex.value + (event.key === 'ArrowDown' ? 1 : -1))
}

onMounted(() => document.addEventListener('keydown', onArrowKeys))
onBeforeUnmount(() => document.removeEventListener('keydown', onArrowKeys))

function skip() {
  if (isRequiredStep.value || isAdvancing.value || isFinishing.value) return
  track('onboarding_survey_question_skipped', {
    ...trackBase.value,
    question_id: question.value!.id,
  })
  if (!isLastStep.value) void saveProgress()
  isAdvancing.value = true
  advance()
}

function back() {
  if (isSavingCountry.value || isSavingAiChoice.value || isAdvancing.value || isFinishing.value || stepIndex.value === 0) return
  stepIndex.value -= 1
}

async function finish() {
  if (isFinishing.value) return
  isFinishing.value = true
  finishError.value = ''

  const answered = questions.filter(q => answers[q.id])
  const skipped = questions.filter(q => !answers[q.id])
  const finalAnswers = answeredEntries()

  // Completing onboarding unlocks the dashboard, so the completion has to be
  // stored before we leave; otherwise the dashboard would send the user
  // straight back here. On failure, stay and let them retry.
  if (!(await saveProgress(true))) {
    finishError.value = 'Could not save your answers. Check your connection and try again.'
    isFinishing.value = false
    isAdvancing.value = false
    return
  }
  markDone()

  // Person properties — durable, account-level segmentation on the user's
  // PostHog profile. Only write answers that were actually given.
  const profile: Record<string, unknown> = {
    [personProps.completed]: true,
  }
  if (planId.value) profile[personProps.plan] = planId.value
  for (const q of answered) profile[q.id] = answers[q.id]
  setPersonProperties(profile)

  // Event — one row per finished survey, tagged with the plan they clicked.
  track('onboarding_survey_completed', {
    ...trackBase.value,
    answered_count: answered.length,
    skipped_count: skipped.length,
    ...finalAnswers,
  })

  await navigateTo(destination.value)
}
</script>

<template>
  <div class="flex flex-col gap-7">
    <!-- Header: plan-aware, but one shared flow for every plan -->
    <div class="flex flex-col gap-3">
      <div
        v-if="planLabel"
        class="inline-flex w-fit items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700 dark:border-brand-800 dark:bg-brand-950/40 dark:text-brand-300"
      >
        <Sparkles class="size-3.5" />
        {{ planLabel }} plan selected
      </div>
      <div>
        <h2 class="text-2xl font-semibold tracking-tight text-surface-900 dark:text-surface-100">
          Let's tailor Reqcore to you
        </h2>
        <p class="mt-1.5 text-sm text-surface-500 dark:text-surface-400">
          {{ isCountryStep
            ? 'First, where you are based — then a few quick questions you can skip.'
            : isAiStep
              ? 'One choice about AI — then a few quick questions you can skip.'
              : "Five quick questions — skip any you'd rather not answer." }}
        </p>
      </div>
    </div>

    <!-- Progress: segmented steps + count -->
    <div class="flex items-center gap-4">
      <div class="flex flex-1 gap-1.5">
        <span
          v-for="n in total"
          :key="n"
          class="h-1.5 flex-1 rounded-full transition-colors duration-300"
          :class="n <= stepIndex + 1
            ? 'bg-brand-600 dark:bg-brand-500'
            : 'bg-surface-200 dark:bg-surface-800'"
        />
      </div>
      <span class="shrink-0 text-xs font-medium tabular-nums text-surface-400">
        {{ stepIndex + 1 }} / {{ total }}
      </span>
    </div>

    <!-- Question -->
    <Transition name="survey-fade" mode="out-in" @after-enter="onQuestionEntered">
      <!-- Country: required, so no skip control and no auto-advance on pick. -->
      <div v-if="isCountryStep" key="country" class="flex flex-col gap-5">
        <div>
          <h3 class="text-lg font-semibold text-surface-900 dark:text-surface-100">
            Where are you based?
          </h3>
          <p class="mt-1 text-sm text-surface-500 dark:text-surface-400">
            Some features and integrations differ by country. You can change this later in Account settings.
          </p>
        </div>

        <div class="flex flex-col gap-1.5">
          <label
            for="onboarding-country"
            class="text-sm font-medium text-surface-700 dark:text-surface-300"
          >Country</label>
          <CountryCombobox
            id="onboarding-country"
            v-model="country"
            :invalid="!!countryError"
            :disabled="isSavingCountry"
            @update:model-value="countryError = ''"
          />
          <p v-if="countryError" class="text-sm text-danger-600 dark:text-danger-400">
            {{ countryError }}
          </p>
        </div>
      </div>

      <!-- AI-Free mode: required, two cards, saved on Continue. -->
      <div v-else-if="isAiStep" key="ai" class="flex flex-col gap-5">
        <div>
          <h3 class="text-lg font-semibold text-surface-900 dark:text-surface-100">
            Do you want to use AI in Reqcore?
          </h3>
          <p class="mt-1 text-sm text-surface-500 dark:text-surface-400">
            Reqcore works fully without AI. You can change this any time in Settings → AI.
          </p>
        </div>

        <div class="flex flex-col gap-2.5" role="radiogroup" aria-label="Use AI in Reqcore">
          <button
            v-for="option in aiOptions"
            :key="option.value"
            type="button"
            role="radio"
            :aria-checked="aiChoice === option.value"
            :disabled="isSavingAiChoice"
            class="flex items-start gap-3 rounded-xl border px-4 py-3.5 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
            :class="aiChoice === option.value
              ? 'border-brand-500 bg-brand-50 shadow-sm ring-1 ring-brand-500/20 dark:border-brand-500 dark:bg-brand-950/40'
              : 'border-surface-200 bg-white hover:border-brand-400 hover:shadow-sm dark:border-surface-800 dark:bg-surface-900 dark:hover:border-brand-700'"
            @click="aiChoice = option.value; aiChoiceError = ''"
          >
            <span
              class="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md border"
              :class="aiChoice === option.value
                ? 'border-brand-500 bg-brand-600 text-white'
                : 'border-surface-200 bg-surface-50 text-surface-500 dark:border-surface-700 dark:bg-surface-800 dark:text-surface-400'"
            >
              <Sparkles v-if="option.value === 'ai'" class="size-4" />
              <ShieldCheck v-else class="size-4" />
            </span>
            <span class="flex-1">
              <span class="block text-sm font-medium text-surface-900 dark:text-surface-100">{{ option.title }}</span>
              <span class="mt-0.5 block text-xs text-surface-500 dark:text-surface-400">{{ option.body }}</span>
            </span>
            <Check
              v-if="aiChoice === option.value"
              class="mt-1 size-4 shrink-0 text-brand-600 dark:text-brand-400"
              :stroke-width="3"
            />
          </button>
        </div>

        <p v-if="aiChoiceError" class="text-sm text-danger-600 dark:text-danger-400">
          {{ aiChoiceError }}
        </p>
      </div>

      <div v-else :key="stepKey" class="flex flex-col gap-5">
        <div>
          <h3 class="text-lg font-semibold text-surface-900 dark:text-surface-100">
            {{ question!.title }}
          </h3>
          <p v-if="question!.subtitle" class="mt-1 text-sm text-surface-500 dark:text-surface-400">
            {{ question!.subtitle }}
          </p>
        </div>

        <div class="flex flex-col gap-2.5">
          <button
            v-for="(option, i) in question!.options"
            :key="option.value"
            :ref="el => { optionButtons[i] = el as HTMLButtonElement | null }"
            type="button"
            :disabled="isFinishing"
            :tabindex="highlightedIndex === i ? 0 : -1"
            class="group flex items-center gap-3 rounded-xl border px-4 py-3.5 text-left text-sm font-medium transition-all outline-none"
            :class="[
              answers[question!.id] === option.value
                ? 'border-brand-500 bg-brand-50 text-brand-900 shadow-sm ring-1 ring-brand-500/20 dark:border-brand-500 dark:bg-brand-950/40 dark:text-brand-100'
                : 'border-surface-200 bg-white text-surface-800 hover:border-brand-400 hover:shadow-sm dark:border-surface-800 dark:bg-surface-900 dark:text-surface-200 dark:hover:border-brand-700',
              highlightedIndex === i && answers[question!.id] !== option.value
                ? 'border-brand-400 ring-2 ring-brand-500/25 dark:border-brand-600'
                : '',
            ]"
            @click="selectOption(option.value)"
            @focus="highlightedIndex = i"
          >
            <span
              class="flex size-7 shrink-0 items-center justify-center rounded-md border text-xs font-semibold transition-colors"
              :class="answers[question!.id] === option.value
                ? 'border-brand-500 bg-brand-600 text-white dark:border-brand-500 dark:bg-brand-600'
                : 'border-surface-200 bg-surface-50 text-surface-500 group-hover:border-brand-300 group-hover:text-brand-600 dark:border-surface-700 dark:bg-surface-800 dark:text-surface-400'"
            >
              {{ optionKeys[i] }}
            </span>
            <span class="flex-1">{{ option.label }}</span>
            <Check
              v-if="answers[question!.id] === option.value"
              class="size-4 shrink-0 text-brand-600 dark:text-brand-400"
              :stroke-width="3"
            />
          </button>
        </div>
      </div>
    </Transition>

    <div v-if="finishError" class="flex items-center justify-between gap-3 rounded-lg border border-danger-200 bg-danger-50 px-3 py-2 text-sm text-danger-700 dark:border-danger-900 dark:bg-danger-950/40 dark:text-danger-300" role="alert">
      <span>{{ finishError }}</span>
      <button type="button" class="btn btn-secondary btn-sm" @click="finish">Try again</button>
    </div>

    <!-- Controls -->
    <div class="flex items-center justify-between pt-1">
      <button
        type="button"
        :disabled="stepIndex === 0 || isFinishing"
        class="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium text-surface-500 transition-colors hover:text-surface-800 disabled:opacity-0 dark:text-surface-400 dark:hover:text-surface-100"
        @click="back"
      >
        <ArrowLeft class="size-4" />
        Back
      </button>

      <button
        v-if="isCountryStep"
        type="button"
        :disabled="!country || isSavingCountry"
        class="inline-flex items-center gap-1.5 rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-700 disabled:opacity-60"
        @click="saveCountryAndAdvance"
      >
        {{ isSavingCountry ? 'Saving…' : 'Continue' }}
        <Loader2 v-if="isSavingCountry" class="size-4 animate-spin" />
        <ArrowRight v-else class="size-4" />
      </button>

      <button
        v-else-if="isAiStep"
        type="button"
        :disabled="!aiChoice || isSavingAiChoice"
        class="btn btn-primary"
        @click="saveAiChoiceAndAdvance"
      >
        {{ isSavingAiChoice ? 'Saving…' : 'Continue' }}
        <Loader2 v-if="isSavingAiChoice" class="size-4 animate-spin" />
        <ArrowRight v-else class="size-4" />
      </button>

      <button
        v-else
        type="button"
        :disabled="isFinishing"
        class="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium text-surface-500 transition-colors hover:text-surface-800 dark:text-surface-400 dark:hover:text-surface-100"
        @click="skip"
      >
        {{ isLastStep ? 'Skip & finish' : 'Skip' }}
        <ArrowRight class="size-4" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.survey-fade-enter-active,
.survey-fade-leave-active {
  transition: opacity 150ms ease, transform 150ms ease;
}

.survey-fade-enter-from {
  opacity: 0;
  transform: translateX(8px);
}

.survey-fade-leave-to {
  opacity: 0;
  transform: translateX(-8px);
}
</style>
