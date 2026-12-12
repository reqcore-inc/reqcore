/**
 * The worked example behind "Create a test programme" in a grants workspace.
 *
 * Same shape and same rules as the recruiting sample in sample-job.ts (fixed,
 * pre-written scores; a knockout rule that really runs; @example.com
 * addresses that can never deliver). Only the content changes: a community
 * grant programme, applying organisations, project summaries and budget
 * requests, so a grantmaker trying the product sees their own process rather
 * than a support-desk hire.
 */
import type { WorkspaceMode } from './awards'
import {
  SAMPLE_APPLICANTS, SAMPLE_JOB_FORM, SAMPLE_JOB_QUESTIONS, SAMPLE_JOB_RULE, SAMPLE_SCORING_CRITERIA,
  type SampleApplicant,
} from './sample-job'

export const SAMPLE_GRANT_FORM = {
  title: 'Community Resilience Fund 2027',
  description: `The Community Resilience Fund supports local organisations that help their neighbourhoods prepare for, cope with and recover from hard times — from food insecurity and isolation to extreme weather.

**What we fund**
- Projects run by and for a local community, with a clear group of people who will benefit
- Work that is already under way and needs support to grow, or a new idea with a realistic plan
- Grants of $10,000 to $60,000 over up to 12 months, paid in instalments against short progress reports

**Who can apply**
- Registered charities and non-profits
- Community groups with a constitution and a bank account in the group's name
- Social enterprises that reinvest their surplus in their mission

**What we look for**
- A clear need, described in the community's own words
- A plan and budget that match what the project sets out to do
- Evidence that the people the project serves had a say in shaping it`,
  locationCity: 'Chicago',
  locationRegion: 'Illinois',
  locationCountry: 'US',
  locationPostalCode: null as string | null,
  type: 'full_time' as const,
  experienceLevel: null as 'mid' | null,
  remoteStatus: undefined as 'hybrid' | undefined,
  salaryMin: 10000 as number | null,
  salaryMax: 60000 as number | null,
  salaryCurrency: 'USD' as string | null,
  salaryUnit: 'YEAR' as 'YEAR' | 'MONTH' | 'HOUR' | null,
  salaryNegotiable: false,
}

/** The screening questions a grant application asks: who, how much, and what for. */
export const SAMPLE_GRANT_QUESTIONS = [
  {
    label: 'What kind of organisation is applying?',
    type: 'single_select' as const,
    description: null,
    required: true,
    options: ['Registered charity or non-profit', 'Community group', 'Social enterprise', 'Individual or for-profit business'],
  },
  {
    label: 'Organisation name',
    type: 'short_text' as const,
    description: null,
    required: true,
    options: null,
  },
  {
    label: 'Budget request',
    type: 'short_text' as const,
    description: 'The amount you are asking for, in USD, and the period it covers.',
    required: true,
    options: null,
  },
  {
    label: 'Project summary',
    type: 'long_text' as const,
    description: 'What you will do, who it is for, and what will be different at the end.',
    required: true,
    options: null,
  },
]

/** The eligibility knockout: the fund does not make grants to individuals or for-profit businesses. */
export const SAMPLE_GRANT_RULE = {
  name: 'Knockout: not an eligible organisation',
  matchType: 'all' as const,
  action: 'rejected' as const,
  enabled: true,
  conditions: [
    {
      questionIndex: 0,
      questionType: 'single_select' as const,
      operator: 'is_one_of' as const,
      value: ['Individual or for-profit business'],
    },
  ],
}

export const SAMPLE_GRANT_CRITERIA = [
  {
    key: 'community_need',
    name: 'Community need',
    description: 'How clearly the application shows a real need, described by the people it affects.',
    category: 'experience' as const,
    maxScore: 10,
    weight: 90,
  },
  {
    key: 'project_plan',
    name: 'Project plan',
    description: 'Whether the activities, timeline and team can realistically deliver what is promised.',
    category: 'soft_skills' as const,
    maxScore: 10,
    weight: 80,
  },
  {
    key: 'budget_fit',
    name: 'Budget fit',
    description: 'Whether the budget request is within range and matches the planned work.',
    category: 'technical' as const,
    maxScore: 10,
    weight: 70,
  },
  {
    key: 'community_voice',
    name: 'Community voice',
    description: 'Evidence that the people the project serves helped shape it.',
    category: 'soft_skills' as const,
    maxScore: 10,
    weight: 60,
  },
]

type Scores = [number, number, number, number]

function scores(values: Scores, evidence: [string, string, string, string]): SampleApplicant['criterionScores'] {
  return SAMPLE_GRANT_CRITERIA.map((c, i) => ({
    criterionKey: c.key,
    applicantScore: values[i]!,
    maxScore: c.maxScore,
    confidence: 80 + values[i]!,
    evidence: evidence[i]!,
    strengths: values[i]! >= 8 ? [`Strong ${c.name.toLowerCase()}`] : [],
    gaps: values[i]! <= 5 ? [`Weak ${c.name.toLowerCase()}`] : [],
  }))
}

/**
 * Seven applying organisations, best first. The two that apply as an
 * individual or a for-profit business are knocked out by the eligibility rule
 * before scoring, leaving five to rank.
 */
export const SAMPLE_GRANT_APPLICANTS: SampleApplicant[] = [
  {
    firstName: 'Priya',
    lastName: 'Raman',
    email: 'priya.raman.grants@example.com',
    phone: '+1 312 555 0142',
    score: 91,
    coverLetterText: 'Westside Community Pantry has run a weekly food pantry from a church basement since 2019. Demand has tripled in two years, and the families we serve asked us for evening hours and fresh produce. This grant would fund a refrigerated van and two part-time coordinators for a year.',
    answers: [
      'Registered charity or non-profit',
      'Westside Community Pantry',
      '$45,000 over 12 months',
      'We will open two evening sessions a week and add fresh produce sourced from three urban farms nearby, reaching about 400 households a month, up from 150. A residents\' panel already sets our opening hours and stock list; it will help choose the coordinators.',
    ],
    criterionScores: scores([9, 9, 9, 10], [
      'Demand tripled in two years; families asked for evening hours and fresh food.',
      'Concrete plan: van, two coordinators, named farm partners, reach from 150 to 400 households.',
      '$45,000 over 12 months is inside the range and maps to the van and two salaries.',
      'A residents\' panel sets hours and stock and will help hire.',
    ]),
  },
  {
    firstName: 'Marcus',
    lastName: 'Bell',
    email: 'marcus.bell.grants@example.com',
    phone: '+1 312 555 0178',
    score: 84,
    coverLetterText: 'Southside Seniors Connect pairs isolated older residents with volunteer callers and monthly visits. We want to add a winter-weather check-in so nobody is left without heat or supplies during a cold snap.',
    answers: [
      'Community group',
      'Southside Seniors Connect',
      '$22,000 over 10 months',
      'Volunteers will phone every member within 24 hours of a severe-weather alert, and deliver a supply kit to anyone who needs one. We have 60 volunteers and 210 members today and aim to reach 300.',
    ],
    criterionScores: scores([9, 8, 8, 8], [
      'Isolation among older residents, with a specific cold-weather risk.',
      'Clear trigger, response time and volunteer base.',
      '$22,000 fits the range for the call system and kits.',
      'Members already shape the visiting rota.',
    ]),
  },
  {
    firstName: 'Elena',
    lastName: 'Duarte',
    email: 'elena.duarte.grants@example.com',
    phone: '+1 312 555 0119',
    score: 76,
    coverLetterText: 'Green Roots Social Enterprise trains young adults to retrofit homes for energy efficiency. A grant would let us take on eight more trainees and weatherise 40 low-income homes before next winter.',
    answers: [
      'Social enterprise',
      'Green Roots Retrofit',
      '$58,000 over 12 months',
      'Eight trainees will complete a 16-week programme and weatherise 40 homes chosen with two tenant associations, lowering heating bills and giving trainees a paid route into the trade.',
    ],
    criterionScores: scores([8, 8, 6, 7], [
      'Energy costs are a stated burden in the target homes.',
      'Training programme and home count are specific.',
      '$58,000 is at the top of the range; materials costs are not broken down.',
      'Homes are chosen with tenant associations.',
    ]),
  },
  {
    firstName: 'Samuel',
    lastName: 'Okafor',
    email: 'samuel.okafor.grants@example.com',
    phone: '+1 312 555 0193',
    score: 63,
    coverLetterText: 'Riverside Youth Arts runs after-school workshops. We would like to start a mural project about the neighbourhood\'s history.',
    answers: [
      'Registered charity or non-profit',
      'Riverside Youth Arts',
      '$30,000 over 9 months',
      'Young people will design and paint a mural with a local artist. We expect around 25 participants.',
    ],
    criterionScores: scores([6, 6, 7, 6], [
      'The link to resilience is not made explicit.',
      'Activities are described but the timeline is thin.',
      '$30,000 is in range but high for 25 participants.',
      'Participants design the mural, but the wider community is not consulted.',
    ]),
  },
  {
    firstName: 'Hannah',
    lastName: 'Lindqvist',
    email: 'hannah.lindqvist.grants@example.com',
    phone: null,
    score: 48,
    coverLetterText: 'Our neighbourhood association wants to buy emergency generators for the block.',
    answers: [
      'Community group',
      'Maple Street Block Association',
      '$75,000',
      'Buy generators for the block in case of outages.',
    ],
    criterionScores: scores([5, 4, 3, 5], [
      'Outages are mentioned but not evidenced.',
      'No plan for storage, maintenance or who can use the generators.',
      '$75,000 is above the fund\'s $60,000 maximum and has no period.',
      'Unclear whether residents beyond the committee were asked.',
    ]),
  },
  {
    firstName: 'Kevin',
    lastName: 'Marsh',
    email: 'kevin.marsh.grants@example.com',
    phone: '+1 312 555 0107',
    score: 40,
    coverLetterText: 'I run a small catering company and would like support to expand into community events.',
    answers: [
      'Individual or for-profit business',
      'Marsh Catering LLC',
      '$40,000',
      'Buy a second food truck to cater neighbourhood events.',
    ],
    criterionScores: scores([4, 5, 4, 3], [
      'No community need described.',
      'Business expansion plan rather than a community project.',
      'Amount in range but funds a commercial asset.',
      'No community involvement described.',
    ]),
  },
  {
    firstName: 'Dana',
    lastName: 'Whitaker',
    email: 'dana.whitaker.grants@example.com',
    phone: null,
    score: 30,
    coverLetterText: 'I would like funding to write a book about resilience.',
    answers: [
      'Individual or for-profit business',
      'Dana Whitaker',
      '$15,000',
      'Write and self-publish a book.',
    ],
    criterionScores: scores([3, 3, 4, 2], [
      'Personal project, no community need.',
      'No plan beyond writing.',
      'Amount in range.',
      'No community voice.',
    ]),
  },
]

/** The sample content for a workspace: the support-desk role, or the community grant programme. */
export function sampleFixtureFor(mode: WorkspaceMode) {
  return mode === 'grants'
    ? { form: SAMPLE_GRANT_FORM, questions: SAMPLE_GRANT_QUESTIONS, rule: SAMPLE_GRANT_RULE, criteria: SAMPLE_GRANT_CRITERIA, applicants: SAMPLE_GRANT_APPLICANTS }
    : { form: SAMPLE_JOB_FORM, questions: SAMPLE_JOB_QUESTIONS, rule: SAMPLE_JOB_RULE, criteria: SAMPLE_SCORING_CRITERIA, applicants: SAMPLE_APPLICANTS }
}

/**
 * Every sample address either walkthrough can create. Deleting a test job
 * cleans up orphans from both sets, since a workspace can switch wording
 * between creating the test job and deleting it.
 */
export const ALL_SAMPLE_APPLICANT_EMAILS: readonly string[] = [
  ...SAMPLE_APPLICANTS.map(a => a.email),
  ...SAMPLE_GRANT_APPLICANTS.map(a => a.email),
]
