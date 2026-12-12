import type { CareerSection } from '../../../shared/career-site'
import type { JobPageDesign } from '../../../shared/job-page-design'
import type { JobType, JobVisibility } from '../../../shared/job-types'
import {
  NORWEGIAN_DEMO_ACCOUNT_EMAIL,
  NORWEGIAN_DEMO_DISPLAY_MEMBER_EMAILS,
  NORWEGIAN_DEMO_ORG_SLUG,
} from '../../../shared/demo-accounts'

export const NORWEGIAN_DEMO_ORGANIZATION = {
  name: 'Demoorganisasjonen',
  slug: NORWEGIAN_DEMO_ORG_SLUG,
} as const

export const NORWEGIAN_DEMO_MEMBERS = [
  {
    name: 'Demokonto',
    email: NORWEGIAN_DEMO_ACCOUNT_EMAIL,
    role: 'owner',
    credentialAccount: true,
  },
  {
    name: 'Ida Nilsen',
    email: NORWEGIAN_DEMO_DISPLAY_MEMBER_EMAILS[0],
    role: 'admin',
    credentialAccount: false,
  },
  {
    name: 'Emil Berg',
    email: NORWEGIAN_DEMO_DISPLAY_MEMBER_EMAILS[1],
    role: 'member',
    credentialAccount: false,
  },
  {
    name: 'Nora Strand',
    email: NORWEGIAN_DEMO_DISPLAY_MEMBER_EMAILS[2],
    role: 'member',
    credentialAccount: false,
  },
] as const

type JobStatus = 'draft' | 'open'
type ExperienceLevel = 'junior' | 'mid' | 'senior' | 'lead'
type RemoteStatus = 'remote' | 'hybrid' | 'onsite'
type SalaryUnit = 'YEAR' | 'MONTH' | 'HOUR'
type QuestionType =
  | 'short_text'
  | 'long_text'
  | 'single_select'
  | 'multi_select'
  | 'number'
  | 'date'
  | 'url'
  | 'checkbox'
  | 'file_upload'
type CriterionCategory =
  | 'technical'
  | 'experience'
  | 'soft_skills'
  | 'education'
  | 'culture'
  | 'custom'

interface NorwegianDemoQuestion {
  type: QuestionType
  label: string
  description?: string
  required: boolean
  options?: string[]
}

interface NorwegianDemoCriterion {
  key: string
  name: string
  description: string
  category: CriterionCategory
  weight: number
}

interface NorwegianDemoJob {
  title: string
  slug: string
  description: string
  department: string
  location: string
  locationCity: string
  locationRegion: string
  locationCountry: 'NO'
  locationPostalCode: string
  remoteStatus: RemoteStatus
  type: JobType
  status: JobStatus
  /** Hvor den utlyste rollen kan finnes: offentlig, skjult eller kun internt. */
  visibility: JobVisibility
  experienceLevel: ExperienceLevel
  salaryMin: number
  salaryMax: number
  salaryCurrency: 'NOK'
  salaryUnit: SalaryUnit
  validForDays: number | null
  phoneRequirement: 'required'
  resumeRequirement: 'hidden' | 'optional' | 'required'
  requireCoverLetter: boolean
  /** Antall personer som skal ansettes i utlysningen. */
  openings: number
  /** Stillingsprosent, 1–100. Null når den ikke er oppgitt. */
  positionPercentage: number | null
  /** Tidligste oppstart, kun dato (YYYY-MM-DD). Null leses som «snarest». */
  startDate: string | null
  /** Når true kjører stillingen sin egen pipeline (se NORWEGIAN_DEMO_JOB_PIPELINES). */
  hasCustomPipeline: boolean
  /** `premium` gir helsidevisningen med hero og innhold fra sidebyggeren. */
  pageDesign: JobPageDesign
  /** Seksjonene på premium-siden. Null lar den offentlige siden bruke standardrekkefølgen. */
  pageSections: CareerSection[] | null
  questions: NorwegianDemoQuestion[]
  criteria: NorwegianDemoCriterion[]
}

/** 1. juni i inneværende eller neste år, slik at datoen aldri ligger bak oss. */
const SUMMER_START_DATE = (() => {
  const now = new Date()
  const year = now.getMonth() >= 5 ? now.getFullYear() + 1 : now.getFullYear()
  return `${year}-06-01`
})()

/**
 * Innholdet på premium-stillingssiden til sommervikariatet: rollens egen
 * beskrivelse, to innholdsblokker skrevet for akkurat denne utlysningen,
 * firmahistorien fra karrieresiden og søknadsskjemaet til slutt.
 * Ingen blokk peker på et bilde — demoen laster ikke opp filer.
 */
const SOMMERVIKAR_PAGE_SECTIONS: CareerSection[] = [
  {
    id: 'nb-sommer-beskrivelse',
    type: 'description',
    visible: true,
    data: { title: 'Om sommerjobben' },
  },
  {
    id: 'nb-sommer-goder',
    type: 'perks',
    visible: true,
    data: {
      title: 'Sånn er sommeren hos oss',
      intro: 'Det du lurer på før du søker, uten at du må ringe og spørre.',
      items: [
        { id: 'nb-sommer-gode-1', icon: 'graduation-cap', title: 'To ukers betalt opplæring', text: 'Opplæringen starter i slutten av mai. Du får fadder og går ikke alene på telefon før du selv er klar.' },
        { id: 'nb-sommer-gode-2', icon: 'calendar', title: 'Turnusen klar i april', text: 'Du får vaktplanen for hele sommeren før du takker ja, så du vet nøyaktig hvilke uker som er dine.' },
        { id: 'nb-sommer-gode-3', icon: 'coffee', title: 'Lunsj på huset', text: 'Kantina er åpen hele sommeren, og lunsjen er dekket på alle vakter over seks timer.' },
        { id: 'nb-sommer-gode-4', icon: 'trending-up', title: 'Mange blir', text: 'Halvparten av de faste hos oss begynte som sommervikar. Vi spør alle om de vil fortsette i deltidsstilling til høsten.' },
      ],
    },
  },
  {
    id: 'nb-sommer-stemmer',
    type: 'testimonials',
    visible: true,
    data: {
      title: 'Fjorårets vikarer',
      intro: 'To som gjorde sommeren hos oss i fjor.',
      items: [
        {
          id: 'nb-sommer-stemme-1',
          quote: 'Jeg var livredd for første vakt på telefon. Så satt fadderen min ved siden av hele dagen, og etter tre dager tok jeg samtalene selv.',
          name: 'Nora Strand',
          role: 'Sommervikar 2019, i dag ansettende leder',
          imageAssetId: null,
        },
        {
          id: 'nb-sommer-stemme-2',
          quote: 'Det beste var at turnusen faktisk holdt. Jeg fikk fri de ukene jeg hadde bedt om i april, uten å måtte mase.',
          name: 'Emil Berg',
          role: 'Sommervikar 2021, i dag rekrutterer',
          imageAssetId: null,
        },
      ],
    },
  },
  {
    id: 'nb-sommer-selskap',
    type: 'company',
    visible: true,
    data: { title: 'Om Demoorganisasjonen' },
  },
  {
    id: 'nb-sommer-skjema',
    type: 'form',
    visible: true,
    data: {
      eyebrow: 'Søk innen 1. april',
      title: 'Søk på sommervikariatet',
      intro: 'Vi leser søknader fortløpende og kaller inn til korte samtaler underveis. Du trenger ikke søknadsbrev — svar heller ordentlig på de fire spørsmålene.',
      buttonLabel: '',
    },
  },
]

export const NORWEGIAN_DEMO_JOBS: NorwegianDemoJob[] = [
  {
    title: 'Kundeservicemedarbeider',
    slug: 'kundeservicemedarbeider-demoorganisasjonen',
    description: `## Vil du gjøre det enkelt for kundene å få hjelp?

Vi søker en kundeservicemedarbeider som liker å finne gode løsninger, kommuniserer tydelig og beholder roen når det er mye å gjøre. Du blir en del av kundeserviceavdelingen og følger kundene fra første henvendelse til saken er løst. Henvendelsene kommer hovedsakelig på telefon, e-post og chat.

Hos oss handler god kundeservice om mer enn korte svartider. Kunden skal forstå hva som skjer, oppleve fremdrift og slippe å gjenta informasjon. Derfor ser vi etter deg som kombinerer serviceinnstilling med struktur, nysgjerrighet og godt skjønn.

### Arbeidsoppgaver

- Besvare og følge opp henvendelser på telefon, e-post og chat
- Kartlegge kundens behov og finne en løsning innenfor gjeldende rutiner og fullmakter
- Registrere presise notater og sørge for at saken har riktig status, kategori og neste steg
- Samarbeide med andre fagmiljøer når en sak krever videre undersøkelser
- Informere kunden underveis og ta eierskap til saken frem til den er avklart
- Fange opp gjentakende spørsmål og foreslå forbedringer i rutiner, hjelpetekster og arbeidsflyt
- Bidra i fagmøter, kalibreringer og deling av gode kundeeksempler

### Vi ser etter deg som

- Har erfaring fra kundeservice, veiledning, salg, resepsjon eller annen relevant kundekontakt
- Kommuniserer svært godt på norsk, både muntlig og skriftlig
- Kan forklare komplekse forhold på en enkel og respektfull måte
- Arbeider strukturert og gjør gode prioriteringer når flere kunder trenger hjelp samtidig
- Er trygg på å bruke digitale arbeidsverktøy og lærer nye systemer raskt
- Tar ansvar for egne saker og ber om hjelp når det er riktig for kunden

Erfaring fra kundesenter eller saksbehandling er en fordel, men ikke et krav dersom du kan vise til relevant serviceerfaring og god læringsevne.

### Dette får du hos oss

- Et strukturert opplæringsløp med fadder, praksis og jevnlig tilbakemelding
- Tydelige kvalitetsmål som balanserer kundetilfredshet, presisjon og effektivitet
- Et inkluderende fagmiljø der vanskelige saker løses sammen
- Mulighet til å utvikle deg innen fag, kvalitet, opplæring eller ledelse
- Forutsigbare arbeidstider og mulighet for hybrid arbeid etter fullført opplæring

### Praktisk informasjon

Stillingen er fast og på heltid. Arbeidsstedet er Oslo, med tre faste kontordager per uke etter opplæringsperioden. Første intervju gjennomføres digitalt. Aktuelle kandidater får deretter en kort, jobbrelatert oppgave som brukes som utgangspunkt for samtale. Vi vurderer bare opplysninger som er relevante for arbeidet.`,
    department: 'Kundeservice',
    location: 'Oslo, Norge (hybrid)',
    locationCity: 'Oslo',
    locationRegion: 'Oslo',
    locationCountry: 'NO',
    locationPostalCode: '0150',
    remoteStatus: 'hybrid',
    type: 'full_time',
    status: 'open',
    visibility: 'public',
    experienceLevel: 'mid',
    salaryMin: 470_000,
    salaryMax: 540_000,
    salaryCurrency: 'NOK',
    salaryUnit: 'YEAR',
    validForDays: 45,
    phoneRequirement: 'required',
    resumeRequirement: 'required',
    requireCoverLetter: false,
    openings: 2,
    positionPercentage: 100,
    startDate: null,
    hasCustomPipeline: false,
    pageDesign: 'classic',
    pageSections: null,
    questions: [
      {
        type: 'multi_select',
        label: 'Hvilke kanaler har du erfaring med i kundedialog?',
        description: 'Velg alle kanalene du har brukt i arbeid eller annen relevant erfaring.',
        required: true,
        options: ['Telefon', 'E-post', 'Chat', 'Sosiale medier', 'Personlig kundemøte'],
      },
      {
        type: 'long_text',
        label: 'Fortell om en situasjon der du hjalp en kunde med et krevende problem.',
        description: 'Beskriv situasjonen, hva du gjorde, og hva resultatet ble.',
        required: true,
      },
      {
        type: 'single_select',
        label: 'Hvordan vurderer du skriftlig og muntlig norsk?',
        required: true,
        options: ['Svært godt', 'Godt', 'Grunnleggende', 'Jeg kommuniserer ikke på norsk'],
      },
      {
        type: 'single_select',
        label: 'Når kan du tidligst begynne?',
        required: true,
        options: ['Etter avtale', 'Innen 2 uker', 'Innen 1 måned', 'Om mer enn 1 måned'],
      },
    ],
    criteria: [
      {
        key: 'kundedialog',
        name: 'Kundedialog og formidling',
        description: 'Relevant erfaring med å lytte, avklare behov og forklare løsninger tydelig på norsk i én eller flere kundekanaler.',
        category: 'soft_skills',
        weight: 90,
      },
      {
        key: 'problemlosning',
        name: 'Problemløsning og eierskap',
        description: 'Dokumenterte eksempler på å undersøke en sak, vurdere alternativer og følge kunden frem til en avklaring.',
        category: 'experience',
        weight: 85,
      },
      {
        key: 'struktur',
        name: 'Struktur og presisjon',
        description: 'Evne til å dokumentere korrekt, prioritere flere saker og følge rutiner uten å miste fremdrift eller kundeperspektiv.',
        category: 'custom',
        weight: 80,
      },
      {
        key: 'digital_kompetanse',
        name: 'Digital arbeidskompetanse',
        description: 'Erfaring med CRM, saksbehandling, kunnskapsbase eller tilsvarende verktøy, samt evne til raskt å lære nye systemer.',
        category: 'technical',
        weight: 65,
      },
      {
        key: 'samarbeid_forbedring',
        name: 'Samarbeid og forbedringsvilje',
        description: 'Eksempler på kunnskapsdeling, konstruktive tilbakemeldinger eller forslag som har forbedret kundereisen eller teamets arbeidsmåte.',
        category: 'culture',
        weight: 60,
      },
    ],
  },
  {
    title: 'Sommervikar kundesenter',
    slug: 'sommervikar-kundesenter-demoorganisasjonen',
    description: `## Gjør sommeren enklere for kundene våre

Vi søker flere sommervikarer til kundesenteret i Oslo. Som sommervikar blir du en viktig del av laget i en periode med ferieavvikling og høy aktivitet. Du hjelper kunder på telefon, e-post og chat, finner svar i kunnskapsbasen og sørger for at saker som må følges opp, blir sendt videre med riktig informasjon.

Du trenger ikke å ha jobbet i kundesenter tidligere. Det viktigste er at du kommuniserer tydelig, lærer raskt og møter mennesker på en profesjonell måte. Vi gir deg opplæring i arbeidsverktøy, rutiner og de vanligste kundehenvendelsene før du håndterer saker på egen hånd.

### Arbeidsoppgaver

- Besvare vanlige kundehenvendelser på telefon, e-post og chat
- Finne og formidle korrekt informasjon ved hjelp av rutiner og kunnskapsbase
- Registrere henvendelser og dokumentere hva som er avtalt med kunden
- Løse saker innenfor eget ansvarsområde og eskalere resten på en ryddig måte
- Holde kunden orientert dersom saken krever oppfølging fra andre
- Dele observasjoner om spørsmål som går igjen, slik at informasjon og rutiner kan forbedres

### Vi tror du vil lykkes dersom du

- Kommuniserer svært godt på norsk, både muntlig og skriftlig
- Er serviceinnstilt, tålmodig og komfortabel med å snakke med mange ulike mennesker
- Arbeider nøyaktig og følger avtalte rutiner
- Kan sette deg inn i nye digitale verktøy på kort tid
- Bidrar positivt i teamet og tar imot veiledning
- Kan arbeide gjennom hoveddelen av sommerperioden

Erfaring fra service, butikk, resepsjon, frivillig arbeid eller studentorganisasjon er relevant, men ikke nødvendig. Vi vurderer motivasjon, læringsevne og tilgjengelighet sammen med erfaring.

### Opplæring og oppfølging

Du starter med et obligatorisk opplæringsprogram som kombinerer faglige gjennomganger, trening på realistiske kundesaker og veiledet praksis. De første vaktene arbeider du tett med en fadder. Underveis får du konkrete tilbakemeldinger på kundedialog, dokumentasjon og bruk av rutiner.

### Praktisk informasjon

Arbeidsperioden er primært fra juni til og med august, med mulighet for enkelte vakter før eller etter perioden. Stillingen er heltid i avtalt periode og følger vaktplan på dagtid mandag til fredag. Arbeidsstedet er Oslo. Oppgi tilgjengelighet og eventuelle planlagte fraværsperioder i søknadsskjemaet. Utvelgelsen består av en kort digital samtale og en enkel, jobbrelatert serviceoppgave.`,
    department: 'Kundeservice',
    location: 'Oslo, Norge',
    locationCity: 'Oslo',
    locationRegion: 'Oslo',
    locationCountry: 'NO',
    locationPostalCode: '0150',
    remoteStatus: 'onsite',
    // Sesongarbeid er en egen ansettelsesform hos aggregatorene; «heltid» ville
    // feilmerket rollen på hver kanal den distribueres til.
    type: 'seasonal',
    status: 'open',
    visibility: 'public',
    experienceLevel: 'junior',
    salaryMin: 215,
    salaryMax: 235,
    salaryCurrency: 'NOK',
    salaryUnit: 'HOUR',
    validForDays: 60,
    phoneRequirement: 'required',
    resumeRequirement: 'required',
    requireCoverLetter: false,
    openings: 6,
    positionPercentage: 100,
    startDate: SUMMER_START_DATE,
    hasCustomPipeline: false,
    pageDesign: 'premium',
    pageSections: SOMMERVIKAR_PAGE_SECTIONS,
    questions: [
      {
        type: 'single_select',
        label: 'Hvor stor del av perioden juni–august kan du arbeide?',
        required: true,
        options: ['Hele perioden', 'Minst 8 uker', 'Minst 6 uker', 'Mindre enn 6 uker'],
      },
      {
        type: 'long_text',
        label: 'Oppgi eventuelle perioder du allerede vet at du ikke er tilgjengelig.',
        description: 'Skriv «ingen» dersom du ikke har planlagt fravær.',
        required: true,
      },
      {
        type: 'long_text',
        label: 'Hvorfor ønsker du å jobbe med kundeservice i sommer?',
        required: true,
      },
      {
        type: 'single_select',
        label: 'Hvordan vurderer du skriftlig og muntlig norsk?',
        required: true,
        options: ['Svært godt', 'Godt', 'Grunnleggende', 'Jeg kommuniserer ikke på norsk'],
      },
    ],
    criteria: [
      {
        key: 'tilgjengelighet',
        name: 'Tilgjengelighet i sommerperioden',
        description: 'Dokumentert tilgjengelighet i den oppgitte arbeidsperioden, vurdert opp mot bemanningsbehovet og ikke mot personlige forhold.',
        category: 'custom',
        weight: 95,
      },
      {
        key: 'servicekommunikasjon',
        name: 'Service og kommunikasjon',
        description: 'Evne til å møte kunder vennlig, lytte til behovet og formidle informasjon tydelig og korrekt på norsk.',
        category: 'soft_skills',
        weight: 85,
      },
      {
        key: 'laeringsevne',
        name: 'Læringsevne',
        description: 'Eksempler på å lære nye rutiner, fagområder eller digitale verktøy raskt og anvende kunnskapen i praksis.',
        category: 'culture',
        weight: 80,
      },
      {
        key: 'noyaktighet',
        name: 'Nøyaktighet og ansvarlighet',
        description: 'Indikasjoner på at kandidaten følger avtaler, registrerer informasjon presist og spør når noe er uklart.',
        category: 'experience',
        weight: 75,
      },
      {
        key: 'relevant_erfaring',
        name: 'Relevant erfaring',
        description: 'Erfaring fra kundekontakt, service, samarbeid eller ansvar gjennom arbeid, utdanning, frivillighet eller organisasjonsliv.',
        category: 'experience',
        weight: 50,
      },
    ],
  },
  {
    title: 'Teamleder kundeservice',
    slug: 'teamleder-kundeservice-demoorganisasjonen',
    description: `## Led et kundeserviceteam som skaper gode og målbare kundeopplevelser

Vi søker en teamleder som vil kombinere tydelig personalledelse med tett oppfølging av den daglige kundedriften. Du får ansvar for et team av kundeservicemedarbeidere og skal legge til rette for at medarbeiderne lykkes, kundene får riktig hjelp, og driften leverer stabilt også når volumet endrer seg.

Rollen passer for deg som liker å være nær både mennesker og drift. Du bruker data til å forstå situasjonen, men vet at varig forbedring skapes gjennom tydelige forventninger, relevant trening og god dialog. Du rapporterer til leder for kundeservice og samarbeider tett med fagansvarlig kvalitet, bemanningsplanlegging og tilgrensende avdelinger.

### Ansvarsområder

- Lede, prioritere og følge opp teamets daglige arbeid på tvers av telefon, e-post og chat
- Ha personalansvar, inkludert målsetting, én-til-én-samtaler, utviklingsplaner og oppfølging av arbeidsmiljø
- Følge nøkkeltall som kundetilfredshet, svartid, løsningsgrad, kvalitet og restanser
- Omsette innsikt fra data og kundetilbakemeldinger til konkrete tiltak
- Planlegge kapasitet og håndtere avvik i samarbeid med drifts- og bemanningsansvarlige
- Sikre at rutiner, endringer og prioriteringer blir forstått og fulgt i teamet
- Samarbeide om kalibrering, opplæring og forbedring av kunnskapsbasen
- Håndtere eskalerte kundesaker på en trygg, ryddig og læringsorientert måte

### Kvalifikasjoner

- Erfaring med å lede eller koordinere medarbeidere i kundeservice, service, saksbehandling eller annen operativ drift
- Dokumenterte eksempler på oppfølging og utvikling av medarbeidere
- God forståelse for sammenhengen mellom kvalitet, effektivitet og kundeopplevelse
- Erfaring med å bruke driftsdata til prioritering og forbedring
- Svært god kommunikasjonsevne på norsk, både muntlig og skriftlig
- Trygghet i krevende samtaler og evne til å skape tydelighet i perioder med endring

Det er en fordel om du har erfaring fra et miljø med flere kundekanaler, skiftende volum eller etablerte kvalitetsprosesser. Formell lederutdanning er positivt, men relevant lederpraksis og dokumenterte resultater veier tyngst.

### Slik måler vi at du lykkes

De første månedene handler om å bli kjent med medarbeiderne, kundereisen og driftsbildet. Over tid forventer vi at teamet har tydelige mål, jevn oppfølging og en stabil balanse mellom kundetilfredshet, kvalitet og kapasitet. Medarbeiderne skal vite hva som forventes, få hjelp til å utvikle seg og oppleve at forbedringsarbeid følges helt ut.

### Praktisk informasjon

Stillingen er fast og på heltid med arbeidssted i Oslo. Rollen følger teamets drift og krever derfor jevnlig tilstedeværelse på kontoret, kombinert med mulighet for hybrid arbeid. Prosessen består av et førstegangsintervju, en strukturert ledercase og en avsluttende samtale. Casen tar utgangspunkt i en realistisk driftssituasjon og krever ingen forberedelser utover informasjonen du får fra oss.`,
    department: 'Kundeservice',
    location: 'Oslo, Norge (hybrid)',
    locationCity: 'Oslo',
    locationRegion: 'Oslo',
    locationCountry: 'NO',
    locationPostalCode: '0150',
    remoteStatus: 'hybrid',
    type: 'full_time',
    status: 'open',
    // Konfidensiell lederrekruttering: søknadslenken virker, men rollen holdes
    // utenfor karrieresiden, sitemap og jobbfeeden.
    visibility: 'unlisted',
    experienceLevel: 'lead',
    salaryMin: 650_000,
    salaryMax: 750_000,
    salaryCurrency: 'NOK',
    salaryUnit: 'YEAR',
    validForDays: 45,
    phoneRequirement: 'required',
    resumeRequirement: 'required',
    requireCoverLetter: false,
    openings: 1,
    positionPercentage: 100,
    startDate: null,
    hasCustomPipeline: false,
    pageDesign: 'classic',
    pageSections: null,
    questions: [
      {
        type: 'number',
        label: 'Hvor mange års erfaring har du med ledelse eller operativ teamkoordinering?',
        required: true,
      },
      {
        type: 'single_select',
        label: 'Hvor mange medarbeidere har du hatt direkte eller operativt ansvar for?',
        required: true,
        options: ['Ingen ennå', '1–5', '6–12', '13–25', 'Mer enn 25'],
      },
      {
        type: 'multi_select',
        label: 'Hvilke områder har du fulgt opp gjennom nøkkeltall?',
        required: true,
        options: ['Kundetilfredshet', 'Kvalitet', 'Svartid', 'Løsningsgrad', 'Produktivitet', 'Fravær og bemanning'],
      },
      {
        type: 'long_text',
        label: 'Beskriv et forbedringstiltak du har gjennomført sammen med et team.',
        description: 'Fortell hva utgangspunktet var, hvordan du involverte teamet, og hvilken effekt tiltaket fikk.',
        required: true,
      },
      {
        type: 'single_select',
        label: 'Når kan du tidligst begynne?',
        required: true,
        options: ['Etter avtale', 'Innen 1 måned', 'Innen 2 måneder', 'Om mer enn 2 måneder'],
      },
    ],
    criteria: [
      {
        key: 'personalledelse',
        name: 'Personalledelse og medarbeiderutvikling',
        description: 'Dokumentert erfaring med tydelige forventninger, individuell oppfølging, tilbakemeldinger og utvikling av medarbeidere.',
        category: 'experience',
        weight: 95,
      },
      {
        key: 'operativ_ledelse',
        name: 'Operativ ledelse',
        description: 'Evne til å prioritere kapasitet, håndtere avvik og skape stabil drift i et miljø med varierende kundevolum.',
        category: 'technical',
        weight: 90,
      },
      {
        key: 'datadrevet_forbedring',
        name: 'Datadrevet forbedringsarbeid',
        description: 'Konkrete eksempler på å bruke relevante nøkkeltall og kvalitative tilbakemeldinger til å velge, gjennomføre og evaluere tiltak.',
        category: 'custom',
        weight: 85,
      },
      {
        key: 'kommunikasjon_endring',
        name: 'Kommunikasjon og endringsledelse',
        description: 'Evne til å formidle retning, gjennomføre krevende samtaler og skape forståelse og involvering når arbeidsmåter endres.',
        category: 'soft_skills',
        weight: 85,
      },
      {
        key: 'kunde_kvalitetsforstaelse',
        name: 'Kunde- og kvalitetsforståelse',
        description: 'Forståelse for hvordan kvalitet, løsningsgrad, effektivitet og medarbeiderforutsetninger samlet påvirker kundeopplevelsen.',
        category: 'experience',
        weight: 75,
      },
    ],
  },
  {
    title: 'Fagansvarlig kvalitet',
    slug: 'fagansvarlig-kvalitet-demoorganisasjonen',
    description: `## Bygg kvalitet som merkes av både kunder og medarbeidere

Vi planlegger å styrke kundeserviceavdelingen med en fagansvarlig for kvalitet. Rollen skal utvikle en helhetlig og læringsorientert kvalitetspraksis for kundedialog på telefon, e-post og chat. Målet er ikke bare å kontrollere enkeltsaker, men å gjøre innsikt om til bedre rutiner, tydeligere opplæring og mer konsistente kundeopplevelser.

Du vil arbeide tett med teamledere, opplæringsansvarlige og medarbeidere i førstelinjen. Rollen har ikke personalansvar, men får et tydelig faglig mandat. For å lykkes må du kunne analysere mønstre, beskrive forventet kvalitet konkret og gi tilbakemeldinger som skaper mestring og forbedring.

### Planlagte ansvarsområder

- Videreutvikle kvalitetsrammeverket og tydelige vurderingskriterier for ulike kundekanaler
- Gjennomføre representative kvalitetsmålinger og sikre konsistent vurderingspraksis
- Lede kalibreringer med teamledere og andre som vurderer kundedialog
- Analysere avvik, kundetilbakemeldinger og kontaktårsaker for å finne forbedringsmuligheter
- Presentere innsikt på en måte som gjør det enkelt å prioritere og følge opp tiltak
- Utforme veiledning, læringseksempler og målrettede oppfølgingsopplegg
- Samarbeide om forbedringer i rutiner, kunnskapsbase, opplæring og systemstøtte
- Følge effekten av tiltak og justere metoder når resultatene uteblir

### Kompetanse vi ser etter

- Erfaring med kvalitetsarbeid, fagutvikling, opplæring eller prosessforbedring i kundeservice eller annen operativ tjenesteleveranse
- God metodeforståelse og evne til å skille enkelthendelser fra systematiske mønstre
- Erfaring med å omsette data og observasjoner til tydelige anbefalinger
- Svært god skriftlig og muntlig fremstillingsevne på norsk
- Trygghet i å gi presise, respektfulle og handlingsrettede tilbakemeldinger
- Evne til å bygge tillit og faglig forankring uten formelt personalansvar

Det er en fordel med erfaring fra kalibrering, årsaksanalyse, kunnskapsforvaltning eller utvikling av evalueringsskjemaer. Relevant høyere utdanning er positivt, men solid praksis og dokumenterte forbedringsresultater kan kompensere.

### Mandat og forventet effekt

Rollen skal etablere et felles språk for kvalitet og gjøre det enklere for teamene å forstå både hva som forventes og hvordan de kan forbedre seg. God måloppnåelse vil vises gjennom mer konsistente vurderinger, færre gjentakende feil, bedre læringssløyfer og tiltak som kan knyttes til faktiske endringer i kundeopplevelsen.

### Praktisk informasjon

Stillingen er planlagt som en fast heltidsrolle med arbeidssted i Oslo og mulighet for hybrid arbeid. Rekrutteringsprosessen vil bestå av et strukturert førstegangsintervju, en kort faglig oppgave og en avsluttende samtale. Den faglige oppgaven tar utgangspunkt i anonymiserte kvalitetsdata og vurderer metode, prioritering og formidling – ikke kjennskap til interne systemer.`,
    department: 'Kundeservice',
    location: 'Oslo, Norge (hybrid)',
    locationCity: 'Oslo',
    locationRegion: 'Oslo',
    locationCountry: 'NO',
    locationPostalCode: '0150',
    remoteStatus: 'hybrid',
    type: 'full_time',
    status: 'draft',
    visibility: 'public',
    experienceLevel: 'senior',
    salaryMin: 600_000,
    salaryMax: 700_000,
    salaryCurrency: 'NOK',
    salaryUnit: 'YEAR',
    validForDays: null,
    phoneRequirement: 'required',
    resumeRequirement: 'required',
    requireCoverLetter: false,
    openings: 1,
    positionPercentage: 80,
    startDate: null,
    hasCustomPipeline: false,
    pageDesign: 'classic',
    pageSections: null,
    questions: [
      {
        type: 'number',
        label: 'Hvor mange års erfaring har du med kvalitetsarbeid, fagutvikling eller prosessforbedring?',
        required: true,
      },
      {
        type: 'multi_select',
        label: 'Hvilke kvalitetsmetoder har du praktisk erfaring med?',
        required: true,
        options: ['Kalibrering', 'Stikkprøvekontroll', 'Årsaksanalyse', 'Prosesskartlegging', 'Kvalitetscoaching', 'Effektmåling'],
      },
      {
        type: 'long_text',
        label: 'Beskriv hvordan du har brukt kvalitetsinnsikt til å skape en varig forbedring.',
        description: 'Beskriv datagrunnlaget, tiltaket, involveringen og hvordan effekten ble fulgt opp.',
        required: true,
      },
      {
        type: 'long_text',
        label: 'Hvordan ville du sikret at flere ledere vurderer samme kundedialog mest mulig likt?',
        required: true,
      },
    ],
    criteria: [
      {
        key: 'kvalitetsmetodikk',
        name: 'Kvalitetsmetodikk',
        description: 'Praktisk erfaring med representative målinger, tydelige kriterier, kalibrering og konsistent vurderingspraksis.',
        category: 'technical',
        weight: 95,
      },
      {
        key: 'analyse_forbedring',
        name: 'Analyse og forbedringsarbeid',
        description: 'Dokumenterte eksempler på å identifisere årsaker, prioritere tiltak og følge effekten frem til en varig forbedring.',
        category: 'experience',
        weight: 90,
      },
      {
        key: 'laering_coaching',
        name: 'Læring og kvalitetscoaching',
        description: 'Evne til å gjøre kvalitetsinnsikt forståelig og gi konkrete tilbakemeldinger som styrker mestring og ønsket praksis.',
        category: 'soft_skills',
        weight: 85,
      },
      {
        key: 'faglig_pavirkning',
        name: 'Faglig påvirkning og forankring',
        description: 'Erfaring med å bygge tillit, involvere relevante roller og få gjennomslag for faglige forbedringer uten personalansvar.',
        category: 'culture',
        weight: 80,
      },
      {
        key: 'kundeserviceforstaelse',
        name: 'Forståelse for kundeservicedrift',
        description: 'Forståelse for hvordan kanal, kontaktårsak, rutiner, kompetanse og kapasitetsforhold påvirker kvalitet og kundeopplevelse.',
        category: 'experience',
        weight: 75,
      },
    ],
  },
  {
    title: 'Fagkoordinator kundeservice',
    slug: 'fagkoordinator-kundeservice-demoorganisasjonen',
    description: `## Intern utlysning: bli fagkoordinator i ditt eget team

Denne stillingen lyses ut internt. Den er ikke publisert på karrieresiden, sendes ikke til jobbportaler og kan bare søkes på av deg som allerede er ansatt hos oss.

Vi oppretter to nye fagkoordinatorstillinger i kundesenteret. Som fagkoordinator er du bindeleddet mellom den daglige driften og fagmiljøet: du er den kollegene spør når en sak er uklar, du eier rutinene på ditt område, og du sørger for at det vi lærer av én vanskelig sak faktisk endrer hvordan vi løser den neste.

Rollen har ikke personalansvar. Du beholder egne kundesaker omtrent halve tiden, slik at du kjenner hverdagen du lager rutiner for.

### Arbeidsoppgaver

- Være førstelinje faglig støtte for teamet i løpet av vakten
- Eie og vedlikeholde rutiner, hjelpetekster og maler på ditt fagområde
- Delta i ukentlig kalibrering av kvalitet sammen med fagansvarlig og teamleder
- Følge opp gjentakende kontaktårsaker og foreslå konkrete endringer
- Ta imot og lære opp nye kolleger sammen med fadderordningen
- Bidra i test og innføring av endringer i systemene vi bruker
- Holde egne kundesaker, slik at rutinene forblir forankret i praksis

### Vi ser etter deg som

- Har vært hos oss i minst tolv måneder og kjenner rutinene godt
- Har god kvalitetsscore og stabile resultater over tid
- Blir spurt om råd av kolleger allerede i dag
- Kan skrive tydelig norsk som andre klarer å følge uten oppfølgingsspørsmål
- Tåler å bli avbrutt, og er god til å prioritere mellom egen sak og en kollega som står fast
- Vil forbedre hvordan vi jobber, ikke bare påpeke hva som ikke fungerer

Du trenger ikke tidligere erfaring som fagkoordinator. Vi ser etter faglig tyngde og vilje til å dele.

### Slik er den interne prosessen

Nærmeste leder blir informert om at du har søkt, men vurderer ikke søknaden din. Prosessen består av en motivasjonssamtale, en fagcase hentet fra virkelige saker og et panelintervju med teamleder og fagansvarlig. Alle interne søkere får begrunnet tilbakemelding, uavhengig av utfall.

Stillingen er fast og på heltid, med samme turnus som i dag. Lønn justeres etter intern lønnsstige for fagkoordinator. Søknadsfristen er tre uker fra utlysningsdato.`,
    department: 'Kundeservice',
    location: 'Oslo, Norge (hybrid)',
    locationCity: 'Oslo',
    locationRegion: 'Oslo',
    locationCountry: 'NO',
    locationPostalCode: '0150',
    remoteStatus: 'hybrid',
    type: 'full_time',
    status: 'open',
    // Intern utlysning: rollen er live og søkbar, men usynlig på alle offentlige
    // flater — karrieresiden, sitemap og jobbfeeden.
    visibility: 'internal',
    experienceLevel: 'senior',
    salaryMin: 600_000,
    salaryMax: 680_000,
    salaryCurrency: 'NOK',
    salaryUnit: 'YEAR',
    validForDays: 21,
    phoneRequirement: 'required',
    resumeRequirement: 'optional',
    requireCoverLetter: false,
    openings: 2,
    positionPercentage: 100,
    startDate: null,
    // Interne søkere følger en egen prosess; se NORWEGIAN_DEMO_JOB_PIPELINES.
    hasCustomPipeline: true,
    pageDesign: 'classic',
    pageSections: null,
    questions: [
      {
        type: 'number',
        label: 'Hvor mange måneder har du vært ansatt hos oss?',
        description: 'Regn fra første dag i opplæringen.',
        required: true,
      },
      {
        type: 'single_select',
        label: 'Hvilket team jobber du i i dag?',
        required: true,
        options: ['Team Nord', 'Team Sør', 'Team Vest', 'Kveld og helg', 'Fag og kvalitet'],
      },
      {
        type: 'multi_select',
        label: 'Hvilke fagområder kjenner du best?',
        required: true,
        options: ['Faktura og betaling', 'Leveranse og logistikk', 'Teknisk feilsøking', 'Avtaler og oppsigelse', 'Klage og reklamasjon'],
      },
      {
        type: 'long_text',
        label: 'Beskriv en rutine eller hjelpetekst du har foreslått endret, og hva som skjedde.',
        description: 'Det gjør ingenting om forslaget ikke ble gjennomført. Vi er ute etter hvordan du tenker.',
        required: true,
      },
      {
        type: 'long_text',
        label: 'Hvordan vil du prioritere når en kollega står fast og du selv har en kunde på tråden?',
        required: true,
      },
      {
        type: 'single_select',
        label: 'Har du informert nærmeste leder om at du søker?',
        description: 'Vi informerer uansett, men det er ryddigst at du har sagt det selv.',
        required: true,
        options: ['Ja', 'Ikke ennå, men jeg gjør det denne uken'],
      },
    ],
    criteria: [
      {
        key: 'fagtyngde',
        name: 'Faglig tyngde i egne saker',
        description: 'Dokumentert kvalitet og stabilitet i egne kundesaker over tid, og evne til å begrunne faglige vurderinger med rutine og skjønn.',
        category: 'experience',
        weight: 100,
      },
      {
        key: 'kollegastotte',
        name: 'Støtte til kolleger',
        description: 'Konkrete eksempler på at kolleger allerede søker råd, og at kandidaten hjelper uten å ta over saken fra den som eier den.',
        category: 'soft_skills',
        weight: 95,
      },
      {
        key: 'rutinearbeid',
        name: 'Arbeid med rutiner og hjelpetekster',
        description: 'Erfaring med å skrive, forbedre eller utfordre rutiner og hjelpetekster, og forståelse for hvorfor presist språk reduserer gjentakende henvendelser.',
        category: 'technical',
        weight: 90,
      },
      {
        key: 'prioritering',
        name: 'Prioritering under avbrudd',
        description: 'Evne til å veksle mellom egen kundesak og faglig støtte til kolleger uten at kvaliteten faller i noen av delene.',
        category: 'soft_skills',
        weight: 85,
      },
      {
        key: 'forbedringsvilje',
        name: 'Forbedringsvilje og forankring',
        description: 'Vilje til å foreslå endringer og evne til å forankre dem hos dem endringen faktisk gjelder, i stedet for å bare melde fra om problemet.',
        category: 'culture',
        weight: 80,
      },
    ],
  },
  {
    title: 'Lærling kundeservice',
    slug: 'laerling-kundeservice-demoorganisasjonen',
    description: `## Ta fagbrevet i salg og service hos oss

Vi tar inn to lærlinger i salg og servicefaget hvert år. Læretiden er to år, du får lønn fra første dag, og du går opp til fagprøven hos oss når læretiden er over.

Du trenger ingen erfaring fra kundeservice. Du trenger å ha lyst til å bli god til å snakke med folk, og tålmodighet til å lære et fag som tar tid.

### Slik ser de to årene ut

- **Første halvår:** opplæring sammen med fadder. Du lytter på samtaler, svarer på e-post med kvalitetssikring og lærer systemene våre.
- **Andre halvår:** du tar egne samtaler innenfor ett fagområde, fortsatt med fadder tilgjengelig hele vakten.
- **Andre år:** du jobber som en vanlig kundeservicemedarbeider, med jevnlige fagsamtaler og forberedelse til fagprøven.

Du har fast kontaktperson gjennom hele læretiden, og en halvårlig vurderingssamtale der du får vite konkret hva som må til for å bestå.

### Vi ser etter deg som

- Har fullført Vg1 og Vg2 innen salg, service og reiseliv, eller tilsvarende
- Snakker og skriver godt norsk
- Møter presis og gir beskjed når noe skjer
- Tør å si «dette forsto jeg ikke» høyt i et rom med andre
- Har lyst til å hjelpe folk som ofte er utålmodige eller frustrerte

Karakterer teller mindre enn du tror. Fravær og hvordan du svarer på spørsmålene i søknaden teller mer.

### Dette får du hos oss

- Lærlinglønn etter tariff, med opptrapping gjennom læretiden
- Fast fadder og kontaktperson gjennom hele læretiden
- Samme goder som fast ansatte: kantine, treningskort og forsikring
- Reell mulighet for fast jobb etter fagbrevet — de fleste lærlingene våre blir

### Slik søker du

Vi krever ikke søknadsbrev. Svar heller ordentlig på spørsmålene i skjemaet. Alle søkere blir invitert til en kort telefonsamtale, og de aktuelle får prøve seg på en enkel arbeidsprøve sammen med en fadder. Vi svarer alle, også de vi ikke går videre med.

Søknadsfrist er 1. mars. Vi tar inn lærlinger med oppstart i august.`,
    department: 'Kundeservice',
    location: 'Oslo, Norge',
    locationCity: 'Oslo',
    locationRegion: 'Oslo',
    locationCountry: 'NO',
    locationPostalCode: '0150',
    remoteStatus: 'onsite',
    // Lærlingeplass er en egen ansettelsesform hos aggregatorene.
    type: 'apprenticeship',
    status: 'open',
    visibility: 'public',
    experienceLevel: 'junior',
    salaryMin: 21_500,
    salaryMax: 26_000,
    salaryCurrency: 'NOK',
    salaryUnit: 'MONTH',
    validForDays: 30,
    phoneRequirement: 'required',
    resumeRequirement: 'optional',
    requireCoverLetter: false,
    openings: 2,
    positionPercentage: 100,
    startDate: null,
    hasCustomPipeline: false,
    pageDesign: 'classic',
    pageSections: null,
    questions: [
      {
        type: 'single_select',
        label: 'Hvilket utdanningsløp har du fullført eller fullfører i år?',
        required: true,
        options: [
          'Vg2 salg, service og reiseliv',
          'Vg2 IT og medieproduksjon',
          'Annet yrkesfaglig Vg2',
          'Studiespesialisering',
          'Praksisbrev eller annen ordning',
        ],
      },
      {
        type: 'long_text',
        label: 'Fortell om en gang du hjalp noen som var frustrert eller hadde det travelt.',
        description: 'Det trenger ikke være fra jobb. Skole, idrett, familie eller frivillighet teller like mye.',
        required: true,
      },
      {
        type: 'long_text',
        label: 'Hvorfor har du lyst til å ta fagbrev i salg og service?',
        required: true,
      },
      {
        type: 'single_select',
        label: 'Har du hatt deltidsjobb eller praksis tidligere?',
        required: true,
        options: ['Ja, deltidsjobb', 'Ja, praksis gjennom skolen', 'Ja, både og', 'Nei, ikke ennå'],
      },
      {
        type: 'checkbox',
        label: 'Jeg kan møte til opplæring fra midten av august.',
        required: true,
      },
    ],
    criteria: [
      {
        key: 'motivasjon',
        name: 'Motivasjon for faget',
        description: 'Konkret og egen begrunnelse for å ville ta fagbrev i salg og service, framfor et generelt ønske om «å jobbe med mennesker».',
        category: 'culture',
        weight: 100,
      },
      {
        key: 'kundemote',
        name: 'Møte med andre mennesker',
        description: 'Eksempler fra skole, jobb, idrett eller frivillighet som viser at kandidaten klarer å beholde roen og hjelpe noen som er utålmodig eller opprørt.',
        category: 'soft_skills',
        weight: 95,
      },
      {
        key: 'kommunikasjon',
        name: 'Skriftlig norsk',
        description: 'Svarene er forståelige, relevante og skrevet av kandidaten selv. Vi ser etter tydelighet, ikke perfekt rettskriving.',
        category: 'technical',
        weight: 85,
      },
      {
        key: 'palitelighet',
        name: 'Pålitelighet',
        description: 'Tegn på at kandidaten møter opp, gir beskjed og fullfører det som er avtalt — fra deltidsjobb, praksis, lagidrett eller skolefravær.',
        category: 'experience',
        weight: 80,
      },
      {
        key: 'laringsvilje',
        name: 'Læringsvilje',
        description: 'Vilje til å be om hjelp og si fra når noe er uklart, som er den enkeltfaktoren som avgjør mest for om læretiden går bra.',
        category: 'education',
        weight: 75,
      },
    ],
  },
]
