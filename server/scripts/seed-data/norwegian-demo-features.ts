/**
 * Norske demodata for funksjonene som kom med karrieresidebyggeren:
 * egendefinerte pipelinesteg, talentbank, selvbetjent intervjubooking,
 * ansattreferanser, interne stillinger og en publisert karriereside.
 *
 * Alt her hører til «Demoorganisasjonen» og skal aldri blandes med den
 * engelske demoorganisasjonen «Reqcore Demo» i server/scripts/seed.ts.
 * Kandidat- og kollegaadresser bruker example.com, som ikke kan motta e-post.
 */

import type { CareerSection, CareerTheme } from '../../../shared/career-site'
import type { StageCategory, StageColor } from '../../../shared/pipeline-stages'
import type { ReferralRewardStatus, ReferralStatus } from '../../../shared/referrals'
import { NORWEGIAN_DEMO_DISPLAY_MEMBER_EMAILS } from '../../../shared/demo-accounts'

// ─────────────────────────────────────────────
// Organisasjonsinnstillinger
// ─────────────────────────────────────────────

/**
 * Referanseprogrammet og talentbanken er avslått som standard fordi begge
 * behandler personopplysninger om folk som ikke har søkt ennå. Demokontoen slår
 * dem bevisst på, slik at begge flatene har noe å vise.
 */
export const NORWEGIAN_DEMO_ORG_SETTINGS = {
  companyDescription:
    'Demoorganisasjonen er et fiktivt norsk kundesenter som brukes til å vise hvordan Reqcore ser ut i praksis. Alle kandidater, ansatte og henvendelser i dette arbeidsområdet er oppdiktet.',
  websiteUrl: 'https://example.com',
  referralProgramEnabled: true,
  referralAttributionDays: 180,
  referralRewardDelayDays: 90,
  referralRewardAmount: 15_000,
  referralRewardCurrency: 'NOK',
  referralTerms:
    'Bonusen utbetales med lønn måneden etter at den anbefalte har stått i stillingen i tre måneder. Du kan ikke anbefale deg selv, noen du er nær pårørende til, eller en kandidat som allerede står i vår database. Anbefalinger av interne søkere gir ikke bonus.',
  talentBankEnabled: true,
  talentBankMonths: 12,
} as const

// ─────────────────────────────────────────────
// Pipelinesteg
// ─────────────────────────────────────────────

export interface NorwegianDemoStage {
  key: string
  name: string
  category: StageCategory
  color: StageColor
  displayOrder: number
  isSystem: boolean
}

/**
 * Organisasjonens felles pipeline, på norsk.
 *
 * De tre systemstegene beholder nøklene `new`, `hired` og `rejected` — koden
 * forgrener seg på dem — men får norske navn. `screening`, `interview` og
 * `offer` er også beholdt slik at eksisterende søknadsfixtures fortsatt peker
 * på et gyldig steg. Resten er egendefinerte steg som viser at pipelinen kan
 * settes opp etter organisasjonens egen prosess.
 */
export const NORWEGIAN_DEMO_PIPELINE_STAGES: NorwegianDemoStage[] = [
  { key: 'new', name: 'Nye søknader', category: 'new', color: 'blue', displayOrder: 0, isSystem: true },
  { key: 'screening', name: 'Førstevurdering', category: 'in_progress', color: 'violet', displayOrder: 1, isSystem: false },
  { key: 'telefonscreening', name: 'Telefonscreening', category: 'in_progress', color: 'cyan', displayOrder: 2, isSystem: false },
  { key: 'interview', name: 'Intervju', category: 'in_progress', color: 'amber', displayOrder: 3, isSystem: false },
  { key: 'arbeidsprove', name: 'Arbeidsprøve', category: 'in_progress', color: 'indigo', displayOrder: 4, isSystem: false },
  { key: 'referansesjekk', name: 'Referansesjekk', category: 'in_progress', color: 'teal', displayOrder: 5, isSystem: false },
  { key: 'offer', name: 'Tilbud', category: 'in_progress', color: 'emerald', displayOrder: 6, isSystem: false },
  { key: 'hired', name: 'Ansatt', category: 'hired', color: 'green', displayOrder: 7, isSystem: true },
  { key: 'rejected', name: 'Ikke aktuell', category: 'rejected', color: 'gray', displayOrder: 8, isSystem: true },
]

/**
 * Stillinger som kjører sin egen pipeline i stedet for organisasjonens.
 * Systemstegene deles fortsatt; bare stegene i midten er stillingens egne.
 * `interview-2` beholder navnekonvensjonen for kopierte steg, slik at
 * intervjuautomatikken (se findInterviewStage) fortsatt finner riktig steg.
 */
export const NORWEGIAN_DEMO_JOB_PIPELINES: Record<string, NorwegianDemoStage[]> = {
  'fagkoordinator-kundeservice-demoorganisasjonen': [
    { key: 'fagkoordinator-motivasjon', name: 'Motivasjonssamtale', category: 'in_progress', color: 'violet', displayOrder: 1, isSystem: false },
    { key: 'fagkoordinator-fagcase', name: 'Fagcase', category: 'in_progress', color: 'indigo', displayOrder: 2, isSystem: false },
    { key: 'interview-2', name: 'Panelintervju', category: 'in_progress', color: 'amber', displayOrder: 3, isSystem: false },
    { key: 'fagkoordinator-tilbud', name: 'Internt tilbud', category: 'in_progress', color: 'emerald', displayOrder: 4, isSystem: false },
  ],
}

// ─────────────────────────────────────────────
// Karriereside
// ─────────────────────────────────────────────

const CAREER_THEME: CareerTheme = {
  preset: 'warm',
  accentColor: '#1d4ed8',
  appearance: 'light',
  font: 'grotesk',
  radius: 'soft',
}

/**
 * Publisert innhold fra karrieresidebyggeren. Ingen seksjon peker på et bilde:
 * demoen seeder ingen filer til objektlagringen, og en `imageAssetId` uten
 * tilhørende fil ville vist et brutt bilde på den offentlige siden.
 */
const CAREER_SECTIONS: CareerSection[] = [
  {
    id: 'nb-hero',
    type: 'hero',
    visible: true,
    data: {
      headline: 'Jobb med mennesker som trenger svar',
      subheadline:
        'Demoorganisasjonen er et kundesenter på 120 personer i Oslo. Vi svarer på 4 000 henvendelser i uken, og vi mener at hver enkelt fortjener et svar som faktisk løser saken.',
      ctaLabel: 'Se ledige stillinger',
      layout: 'cover',
      overlay: 45,
      showLogo: true,
    },
  },
  {
    id: 'nb-om-oss',
    type: 'about',
    visible: true,
    data: {
      title: 'Om oss',
      body: `Vi startet som en liten supportavdeling i 2014 og er i dag et eget kundesenter med ansvar for hele kundereisen etter salg. Vi jobber i tverrfaglige team, med fagansvarlige som følger opp kvalitet og en teamleder som er tett på hverdagen.

Det viktigste vi har lært er at kort svartid ikke er det samme som god service. En kunde som får raskt svar, men må ta kontakt tre ganger til, har ikke fått hjelp. Derfor måler vi løsningsgrad og kundetilfredshet ved siden av tempo, og vi bruker tid på å rette årsaken når det samme spørsmålet dukker opp igjen og igjen.

Vi ansetter for holdning og lærer opp i fag. Har du jobbet i butikk, resepsjon, helse eller barnehage, har du sannsynligvis mer relevant erfaring enn du tror.`,
      imageAssetId: null,
      imagePosition: 'right',
      align: 'left',
    },
  },
  {
    id: 'nb-verdier',
    type: 'values',
    visible: true,
    data: {
      title: 'Slik jobber vi',
      intro: 'Fire prinsipper vi faktisk måler oss selv på, ikke fire ord på en plakat.',
      items: [
        { id: 'nb-verdi-1', icon: 'target', title: 'Løs saken, ikke samtalen', text: 'Vi er ikke ferdige når telefonen legges på. Vi er ferdige når kunden ikke trenger å ta kontakt igjen.' },
        { id: 'nb-verdi-2', icon: 'handshake', title: 'Si det som det er', text: 'Kan vi ikke hjelpe, sier vi det med en gang, og forklarer hvorfor og hva som skjer videre.' },
        { id: 'nb-verdi-3', icon: 'lightbulb', title: 'Gjenta aldri en feil i stillhet', text: 'Alle kan melde fra om noe som ikke fungerer. Det er en del av jobben, ikke kritikk av en kollega.' },
        { id: 'nb-verdi-4', icon: 'users', title: 'Ingen står alene i en vanskelig sak', text: 'Fagansvarlig og teamleder er tilgjengelige gjennom hele vakten. Å be om hjelp er riktig prioritering.' },
      ],
    },
  },
  {
    id: 'nb-tall',
    type: 'stats',
    visible: true,
    data: {
      title: 'Demoorganisasjonen i tall',
      intro: 'Oppdiktede tall for et oppdiktet kundesenter — men i den størrelsesordenen du kjenner igjen.',
      items: [
        { id: 'nb-tall-1', value: '120', label: 'ansatte i Oslo' },
        { id: 'nb-tall-2', value: '2014', label: 'året vi startet' },
        { id: 'nb-tall-3', value: '4 000', label: 'henvendelser i uken' },
        { id: 'nb-tall-4', value: '87 %', label: 'løst ved første kontakt' },
      ],
    },
  },
  {
    id: 'nb-goder',
    type: 'perks',
    visible: true,
    data: {
      title: 'Hva du får hos oss',
      intro: 'Ordninger som gjelder alle fast ansatte fra første dag.',
      items: [
        { id: 'nb-gode-1', icon: 'graduation-cap', title: 'Betalt opplæring', text: 'Fire ukers strukturert opplæring med fadder, og fagdager gjennom hele året.' },
        { id: 'nb-gode-2', icon: 'clock', title: 'Forutsigbar turnus', text: 'Vaktplanen er klar seks uker frem. Ingen innkalling samme dag.' },
        { id: 'nb-gode-3', icon: 'piggy-bank', title: 'Pensjon og forsikring', text: 'Innskuddspensjon over lovens minstekrav, samt behandlings- og reiseforsikring.' },
        { id: 'nb-gode-4', icon: 'home', title: 'Hjemmekontor to dager', text: 'Etter endt opplæring kan du jobbe hjemmefra inntil to dager i uken.' },
        { id: 'nb-gode-5', icon: 'dumbbell', title: 'Trening i arbeidstiden', text: 'En time i uken til trening, og full dekning av treningskort.' },
        { id: 'nb-gode-6', icon: 'trending-up', title: 'Reell karrierevei', text: 'Fagansvarlig, kvalitet, opplæring eller ledelse — de fleste lederne våre er rekruttert internt.' },
      ],
    },
  },
  {
    id: 'nb-stemmer',
    type: 'testimonials',
    visible: true,
    data: {
      title: 'Stemmer fra teamet',
      intro: 'Tre kolleger om hvordan de kom inn og hva de gjør nå.',
      items: [
        {
          id: 'nb-stemme-1',
          quote: 'Jeg kom fra kassa på en dagligvarebutikk og var sikker på at jeg manglet alt. Etter opplæringen skjønte jeg at det å møte folk som har det travelt er nøyaktig den samme jobben.',
          name: 'Ida Nilsen',
          role: 'HR-ansvarlig',
          imageAssetId: null,
        },
        {
          id: 'nb-stemme-2',
          quote: 'Det jeg setter mest pris på er at man kan si «denne saken forsto jeg ikke» uten at det blir en greie. Da får du hjelp, og så skriver vi om hjelpeteksten etterpå.',
          name: 'Emil Berg',
          role: 'Rekrutterer',
          imageAssetId: null,
        },
        {
          id: 'nb-stemme-3',
          quote: 'Jeg begynte som sommervikar i 2019. Nå er jeg ansettende leder og tar imot sommervikarene selv.',
          name: 'Nora Strand',
          role: 'Ansettende leder',
          imageAssetId: null,
        },
      ],
    },
  },
  {
    id: 'nb-stillinger',
    type: 'jobs',
    visible: true,
    data: {
      title: 'Ledige stillinger',
      intro: 'Finner du ikke en rolle som passer nå? Søk uoppfordret, så tar vi kontakt når noe relevant dukker opp.',
      // Every demo role sits in the same department, so grouping would draw
      // one heading over the whole list.
      groupBy: 'none',
    },
  },
  {
    id: 'nb-cta',
    type: 'cta',
    visible: true,
    data: {
      title: 'Usikker på om du er kvalifisert?',
      text: 'Vi ansetter for holdning og lærer opp i fag. Har du spørsmål om en stilling, ring oss heller enn å la være å søke.',
      buttonLabel: 'Se stillingene',
      buttonHref: '#jobs',
    },
  },
]

export const NORWEGIAN_DEMO_CAREER_PAGE = {
  enabled: true,
  /** NULL ville falt tilbake på organisasjonsslugen; vi viser at feltet finnes. */
  slug: 'demoorganisasjonen',
  headline: CAREER_SECTIONS[0]!.type === 'hero' ? CAREER_SECTIONS[0]!.data.headline : '',
  description:
    'Demoorganisasjonen er et kundesenter på 120 personer i Oslo. Vi svarer på 4 000 henvendelser i uken, og vi mener at hver enkelt fortjener et svar som faktisk løser saken.',
  accentColor: CAREER_THEME.accentColor,
  theme: CAREER_THEME,
  sections: CAREER_SECTIONS,
} as const

// ─────────────────────────────────────────────
// Talentbank
// ─────────────────────────────────────────────

export interface NorwegianDemoTalentBankEntry {
  /** Kandidaten samtykket er gitt av. Må finnes i søkerfixturene. */
  candidateEmail: string
  source: 'application' | 'renewal'
  months: number
  grantedDaysAgo: number
  /** Dager til samtykket løper ut. Negativt tall = allerede utløpt. */
  expiresInDays: number
  /** Satt når fornyelsespåminnelsen er sendt for inneværende samtykke. */
  reminderSentDaysAgo?: number
  /** Satt når kandidaten har trukket samtykket. Nuller ut lagringsfristen. */
  withdrawnDaysAgo?: number
}

/**
 * Dekker alle fire tilstandene i talentBankStatus(): aktiv, utløper snart,
 * utløpt og trukket — pluss en fornyelse, som er den eneste kilden som ikke
 * kommer fra en søknad.
 */
export const NORWEGIAN_DEMO_TALENT_BANK: NorwegianDemoTalentBankEntry[] = [
  // Aktiv: takket nei til én rolle, men vil høre om neste.
  { candidateEmail: 'selma.aas@example.com', source: 'application', months: 12, grantedDaysAgo: 40, expiresInDays: 325 },
  { candidateEmail: 'thea.vik@example.com', source: 'application', months: 12, grantedDaysAgo: 20, expiresInDays: 345 },
  { candidateEmail: 'amir.hassan@example.com', source: 'application', months: 12, grantedDaysAgo: 34, expiresInDays: 331 },
  // Fornyet: opprinnelig samtykke gikk mot slutten, kandidaten forlenget selv.
  { candidateEmail: 'eirik.moen@example.com', source: 'application', months: 12, grantedDaysAgo: 360, expiresInDays: 5, withdrawnDaysAgo: 300 },
  { candidateEmail: 'eirik.moen@example.com', source: 'renewal', months: 12, grantedDaysAgo: 12, expiresInDays: 353 },
  // Utløper snart: innenfor påminnelsesvinduet på 30 dager.
  { candidateEmail: 'farah.abdullahi@example.com', source: 'application', months: 12, grantedDaysAgo: 348, expiresInDays: 17, reminderSentDaysAgo: 4 },
  // Utløpt: skal ikke lenger telle som «i talentbanken».
  { candidateEmail: 'jonas.helle@example.com', source: 'application', months: 6, grantedDaysAgo: 200, expiresInDays: -18 },
  // Trukket: samtykket er tilbaketrukket, historikken beholdes som dokumentasjon.
  { candidateEmail: 'omar.farah@example.com', source: 'application', months: 12, grantedDaysAgo: 60, expiresInDays: 305, withdrawnDaysAgo: 9 },
]

// ─────────────────────────────────────────────
// Selvbetjent intervjubooking
// ─────────────────────────────────────────────

export interface NorwegianDemoBookingRequest {
  /** Søknaden forespørselen hører til, identifisert ved kandidatens e-post. */
  candidateEmail: string
  title: string
  type: 'phone' | 'video' | 'in_person' | 'panel' | 'technical' | 'take_home'
  duration: number
  location: string
  notes: string
  personalNote: string
  interviewers: string[]
  status: 'open' | 'booked' | 'declined' | 'cancelled' | 'expired'
  /** Dager frem i tid de tilbudte tidspunktene ligger, i Europe/Oslo. */
  slotDaysFromNow: number[]
  /** Klokkeslettene som tilbys på hver av dagene over, lokal tid. */
  slotHours: number[]
  expiresInDays: number
  sentDaysAgo: number
  /**
   * Satt for `booked`: indeksen i den flate slotlisten kandidaten valgte, og
   * hvor mange dager siden hen booket. Intervjuet knyttes til kandidatens
   * eksisterende intervjufixture, som da får bookedByCandidateAt satt.
   */
  bookedSlotIndex?: number
  bookedDaysAgo?: number
  declinedDaysAgo?: number
  cancelledDaysAgo?: number
  candidateNote?: string
}

export const NORWEGIAN_DEMO_BOOKING_REQUESTS: NorwegianDemoBookingRequest[] = [
  {
    candidateEmail: 'ingrid.haug@example.com',
    title: 'Førstegangsintervju – kundeservice',
    type: 'video',
    duration: 45,
    location: 'Google Meet',
    notes: 'Gå gjennom kanalbredde, eierskap til sak og eksempelet fra søknaden.',
    personalNote: 'Hei Ingrid! Velg gjerne et tidspunkt som passer deg. Vi er fleksible og kan finne noe annet hvis ingen av forslagene fungerer.',
    interviewers: ['Ida Nilsen', 'Emil Berg'],
    status: 'open',
    slotDaysFromNow: [3, 4, 5],
    slotHours: [9, 11, 14],
    expiresInDays: 7,
    sentDaysAgo: 1,
  },
  {
    candidateEmail: 'markus.loken@example.com',
    title: 'Førstegangsintervju – kundeservice',
    type: 'video',
    duration: 45,
    location: 'Google Meet',
    notes: 'Fokuser på prioritering, dokumentasjon og kundedialog i høyt volum.',
    personalNote: 'Hei Markus! Her er tidspunktene vi har ledig denne uken.',
    interviewers: ['Ida Nilsen', 'Emil Berg'],
    status: 'booked',
    slotDaysFromNow: [3, 4],
    slotHours: [10, 13],
    expiresInDays: 7,
    sentDaysAgo: 5,
    bookedSlotIndex: 0,
    bookedDaysAgo: 4,
  },
  {
    candidateEmail: 'sofie.lund@example.com',
    title: 'Kort samtale – sommervikariat',
    type: 'phone',
    duration: 20,
    location: 'Telefon',
    notes: 'Bekreft helgekapasitet og overlevering mellom vakter.',
    personalNote: 'Hei Sofie! Vi ringer deg — velg det tidspunktet som passer best mellom forelesningene.',
    interviewers: ['Nora Strand'],
    status: 'declined',
    slotDaysFromNow: [2, 3],
    slotHours: [9, 10],
    expiresInDays: 5,
    sentDaysAgo: 6,
    declinedDaysAgo: 4,
    candidateNote: 'Hei! Dessverre har jeg eksamen begge dagene. Jeg er ledig hele uken etter, hvis det er mulig.',
  },
  {
    candidateEmail: 'tobias.roed@example.com',
    title: 'Andregangsintervju – teamleder',
    type: 'in_person',
    duration: 60,
    location: 'Demoorganisasjonen, Storgata 1, Oslo',
    notes: 'Gjennomgang av caseoppgaven og referanser.',
    personalNote: 'Hei Tobias! Velg et tidspunkt som passer, så møtes vi på kontoret.',
    interviewers: ['Nora Strand', 'Ida Nilsen'],
    status: 'expired',
    slotDaysFromNow: [-4, -3],
    slotHours: [11, 14],
    expiresInDays: -2,
    sentDaysAgo: 12,
  },
  {
    candidateEmail: 'astrid.ronning@example.com',
    title: 'Fagsamtale – kvalitet',
    type: 'video',
    duration: 45,
    location: 'Google Meet',
    notes: 'Metode, kalibrering og effektmåling.',
    personalNote: 'Hei Astrid! Her er noen tidspunkter for en fagsamtale.',
    interviewers: ['Emil Berg'],
    status: 'cancelled',
    slotDaysFromNow: [4, 5],
    slotHours: [10, 15],
    expiresInDays: 6,
    sentDaysAgo: 8,
    cancelledDaysAgo: 3,
  },
]

// ─────────────────────────────────────────────
// Ansattreferanser
// ─────────────────────────────────────────────

export interface NorwegianDemoReferrer {
  name: string
  email: string
  department: string
  isActive: boolean
  invitedDaysAgo: number
  lastActiveDaysAgo: number | null
  /** Satt når kollegaen også er bruker i arbeidsområdet. */
  memberEmail?: string
}

export const NORWEGIAN_DEMO_REFERRERS: NorwegianDemoReferrer[] = [
  {
    name: 'Ida Nilsen',
    email: NORWEGIAN_DEMO_DISPLAY_MEMBER_EMAILS[0],
    department: 'HR',
    isActive: true,
    invitedDaysAgo: 45,
    lastActiveDaysAgo: 2,
    memberEmail: NORWEGIAN_DEMO_DISPLAY_MEMBER_EMAILS[0],
  },
  {
    name: 'Nora Strand',
    email: NORWEGIAN_DEMO_DISPLAY_MEMBER_EMAILS[2],
    department: 'Kundeservice',
    isActive: true,
    invitedDaysAgo: 45,
    lastActiveDaysAgo: 6,
    memberEmail: NORWEGIAN_DEMO_DISPLAY_MEMBER_EMAILS[2],
  },
  // Kolleger uten ATS-tilgang: de bruker bare portallenken de får på e-post.
  { name: 'Sindre Bakke', email: 'sindre.bakke@example.com', department: 'Kundeservice', isActive: true, invitedDaysAgo: 40, lastActiveDaysAgo: 11 },
  { name: 'Hedda Aune', email: 'hedda.aune@example.com', department: 'Kundeservice', isActive: true, invitedDaysAgo: 40, lastActiveDaysAgo: 28 },
  // Sluttet: historikken beholdes, men portallenken virker ikke lenger.
  { name: 'Trygve Lien', email: 'trygve.lien@example.com', department: 'Fag og kvalitet', isActive: false, invitedDaysAgo: 120, lastActiveDaysAgo: 74 },
]

export interface NorwegianDemoReferral {
  referrerEmail: string
  /** Slug på stillingen. Null = generell anbefaling uten en konkret rolle. */
  jobSlug: string | null
  candidateFirstName: string
  candidateLastName: string
  candidateEmail: string
  candidatePhone: string | null
  relationship: string
  note: string
  status: ReferralStatus
  rewardStatus: ReferralRewardStatus
  rewardAmount?: number
  rewardNote?: string
  createdDaysAgo: number
  appliedDaysAgo?: number
  hiredDaysAgo?: number
  rewardDueInDays?: number
  rewardPaidDaysAgo?: number
  expiresInDays?: number
}

/**
 * Dekker hele referansefløyten: invitert, søkt, under vurdering, til intervju,
 * ansatt med bonus i karenstid, ansatt med utbetalt bonus, ikke aktuell og
 * utløpt. Der kandidat-e-posten finnes blant søkerfixturene knyttes
 * anbefalingen til den faktiske kandidaten og søknaden.
 */
export const NORWEGIAN_DEMO_REFERRALS: NorwegianDemoReferral[] = [
  {
    referrerEmail: NORWEGIAN_DEMO_DISPLAY_MEMBER_EMAILS[2],
    jobSlug: 'kundeservicemedarbeider-demoorganisasjonen',
    candidateFirstName: 'Ingrid',
    candidateLastName: 'Haug',
    candidateEmail: 'ingrid.haug@example.com',
    candidatePhone: '+47 900 12 341',
    relationship: 'Tidligere kollega i kundesenteret hos forrige arbeidsgiver',
    note: 'Ingrid var den jeg selv gikk til når en sak sto fast. Hun er rolig med sinte kunder og skriver de klareste sakssammendragene jeg har sett. Hun har akkurat begynt å se seg om.',
    status: 'in_review',
    rewardStatus: 'none',
    createdDaysAgo: 14,
    appliedDaysAgo: 11,
    expiresInDays: 166,
  },
  {
    referrerEmail: 'sindre.bakke@example.com',
    jobSlug: 'kundeservicemedarbeider-demoorganisasjonen',
    candidateFirstName: 'Daniel',
    candidateLastName: 'Østby',
    candidateEmail: 'daniel.ostby@example.com',
    candidatePhone: '+47 913 76 052',
    relationship: 'Studiekamerat, jobber nå som kundeservicekoordinator',
    note: 'Daniel har bygget opp CRM-rutinene der han er nå, nesten alene. Han vil videre til et sted der forbedringsarbeid faktisk blir prioritert.',
    status: 'interviewing',
    rewardStatus: 'none',
    createdDaysAgo: 20,
    appliedDaysAgo: 16,
    expiresInDays: 160,
  },
  {
    referrerEmail: NORWEGIAN_DEMO_DISPLAY_MEMBER_EMAILS[0],
    jobSlug: 'teamleder-kundeservice-demoorganisasjonen',
    candidateFirstName: 'Ragnhild',
    candidateLastName: 'Eide',
    candidateEmail: 'ragnhild.eide@example.com',
    candidatePhone: '+47 916 17 663',
    relationship: 'Tidligere leder for meg i et annet kundesenter',
    note: 'Ragnhild bygget opp et team på 18 og fikk både kvaliteten og turnoveren dit de skulle. Hun er den beste lederen jeg har hatt.',
    status: 'hired',
    rewardStatus: 'pending',
    rewardAmount: 15_000,
    rewardNote: 'Bonus utbetales når karenstiden på 90 dager er ute.',
    createdDaysAgo: 70,
    appliedDaysAgo: 64,
    hiredDaysAgo: 22,
    rewardDueInDays: 68,
    expiresInDays: 110,
  },
  {
    referrerEmail: 'hedda.aune@example.com',
    jobSlug: 'sommervikar-kundesenter-demoorganisasjonen',
    candidateFirstName: 'Leah',
    candidateLastName: 'Nymo',
    candidateEmail: 'leah.nymo@example.com',
    candidatePhone: '+47 903 18 442',
    relationship: 'Nabo, jobbet sammen på en festival i fjor sommer',
    note: 'Leah tok imot 300 gjester i timen uten å miste humøret. Hun er nøyaktig den typen vi trenger i juli.',
    status: 'hired',
    rewardStatus: 'paid',
    rewardAmount: 15_000,
    rewardNote: 'Utbetalt med lønn i forrige måned.',
    createdDaysAgo: 190,
    appliedDaysAgo: 184,
    hiredDaysAgo: 160,
    rewardDueInDays: -70,
    rewardPaidDaysAgo: 62,
    expiresInDays: -10,
  },
  {
    referrerEmail: 'sindre.bakke@example.com',
    jobSlug: 'kundeservicemedarbeider-demoorganisasjonen',
    candidateFirstName: 'Vetle',
    candidateLastName: 'Aarseth',
    candidateEmail: 'vetle.aarseth@example.com',
    candidatePhone: '+47 920 41 118',
    relationship: 'Tidligere kollega fra butikk',
    note: 'Vetle vurderer å bytte bransje og har veldig god kundehåndtering. Han vil gjerne høre mer om opplæringsløpet før han søker.',
    status: 'invited',
    rewardStatus: 'none',
    createdDaysAgo: 4,
    expiresInDays: 176,
  },
  {
    referrerEmail: NORWEGIAN_DEMO_DISPLAY_MEMBER_EMAILS[2],
    jobSlug: null,
    candidateFirstName: 'Malin',
    candidateLastName: 'Fjeld',
    candidateEmail: 'malin.fjeld@example.com',
    candidatePhone: '+47 921 55 730',
    relationship: 'Tidligere kollega, nå i foreldrepermisjon',
    note: 'Ingen av rollene passer akkurat nå, men Malin er tilbake i august og bør stå først på listen når vi lyser ut igjen.',
    status: 'invited',
    rewardStatus: 'none',
    createdDaysAgo: 9,
    expiresInDays: 171,
  },
  {
    referrerEmail: 'hedda.aune@example.com',
    jobSlug: 'teamleder-kundeservice-demoorganisasjonen',
    candidateFirstName: 'Eirik',
    candidateLastName: 'Moen',
    candidateEmail: 'eirik.moen@example.com',
    candidatePhone: '+47 908 46 902',
    relationship: 'Tidligere sjef i varehandel',
    note: 'Erfaren leder fra butikkdrift. Vi endte med å ikke gå videre — han vil helst ha en rolle uten personalansvar — men han er informert, og han står i talentbanken.',
    status: 'not_proceeding',
    rewardStatus: 'void',
    rewardNote: 'Kandidaten trakk seg selv før førstegangsintervju.',
    createdDaysAgo: 55,
    appliedDaysAgo: 50,
    expiresInDays: 125,
  },
  {
    referrerEmail: 'hedda.aune@example.com',
    jobSlug: 'sommervikar-kundesenter-demoorganisasjonen',
    candidateFirstName: 'Thea',
    candidateLastName: 'Vik',
    candidateEmail: 'thea.vik@example.com',
    candidatePhone: '+47 905 63 119',
    relationship: 'Lillesøster til en kollega i Team Nord',
    note: 'Thea har jobbet to somre i kiosk og vil gjerne prøve noe med mer ansvar. Hun søkte selv i går.',
    status: 'applied',
    rewardStatus: 'none',
    createdDaysAgo: 7,
    appliedDaysAgo: 3,
    expiresInDays: 173,
  },
  {
    referrerEmail: 'sindre.bakke@example.com',
    jobSlug: 'kundeservicemedarbeider-demoorganisasjonen',
    candidateFirstName: 'Selma',
    candidateLastName: 'Aas',
    candidateEmail: 'selma.aas@example.com',
    candidatePhone: '+47 902 77 615',
    relationship: 'Tidligere kollega fra butikk',
    note: 'Selma hadde allerede søkt selv da anbefalingen kom inn, så den gir ikke bonus. Registrert for ordens skyld.',
    status: 'duplicate',
    rewardStatus: 'none',
    createdDaysAgo: 26,
    expiresInDays: 154,
  },
  {
    referrerEmail: 'trygve.lien@example.com',
    jobSlug: 'fagansvarlig-kvalitet-demoorganisasjonen',
    candidateFirstName: 'Bendik',
    candidateLastName: 'Vold',
    candidateEmail: 'bendik.vold@example.com',
    candidatePhone: null,
    relationship: 'Tidligere kollega i kvalitetsteamet',
    note: 'Sterk på kalibrering. Anbefalingen ble aldri fulgt opp før Trygve sluttet, og attribusjonsvinduet er nå ute.',
    status: 'expired',
    rewardStatus: 'none',
    createdDaysAgo: 220,
    expiresInDays: -40,
  },
]
