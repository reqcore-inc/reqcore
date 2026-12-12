/**
 * Nøkkelen til pipelinesteget søknaden står i. Stegene er konfigurerbare, så
 * dette er fri tekst — men seedingen avviser en nøkkel som ikke finnes i
 * stillingens effektive pipeline (organisasjonens, eller stillingens egen).
 * Se NORWEGIAN_DEMO_PIPELINE_STAGES og NORWEGIAN_DEMO_JOB_PIPELINES.
 */
type ApplicationStatus = string

type ResponseValue = string | string[] | number | boolean

export interface NorwegianDemoApplicant {
  candidate: {
    firstName: string
    lastName: string
    email: string
    phone: string
    gender: 'male' | 'female' | 'other'
    quickNotes: string
  }
  application: {
    status: ApplicationStatus
    score: number
    notes: string
    coverLetterText: string
    responses: Record<string, ResponseValue>
    criterionScores: number[]
    evidence: string[]
  }
  inbox: {
    unreadCount: number
    messages: Array<{
      direction: 'inbound' | 'outbound'
      subject: string
      bodyText: string
      daysAgo: number
    }>
  }
  interview?: {
    title: string
    type: 'phone' | 'video' | 'in_person' | 'panel' | 'technical' | 'take_home'
    status: 'scheduled' | 'completed' | 'cancelled' | 'no_show'
    daysFromNow: number
    duration: number
    location: string
    notes: string
    candidateResponse: 'pending' | 'accepted' | 'declined' | 'tentative'
    interviewers: string[]
  }
}

/**
 * Realistic Norwegian fixtures for the four jobs in the Norwegian demo.
 * Each job has three applicants so the pipeline, inbox, responses and AI
 * analysis all have something useful to show in the shared demo workspace.
 */
const BASE_NORWEGIAN_DEMO_APPLICANTS: NorwegianDemoApplicant[][] = [
  [
    {
      candidate: {
        firstName: 'Ingrid', lastName: 'Haug', email: 'ingrid.haug@example.com', phone: '+47 900 12 341', gender: 'female',
        quickNotes: 'Sterk kandidat med fire års erfaring fra B2B-kundeservice. Svært god skriftlig norsk og tydelig eierskap til saker.',
      },
      application: {
        status: 'screening', score: 91,
        notes: 'Bør inviteres til førstegangsintervju. Har både kanalbredde og konkrete forbedringsresultater fra dagens kundesenter.',
        coverLetterText: 'Jeg søker fordi jeg liker kombinasjonen av problemløsning, tydelig kommunikasjon og ansvar for at kunden faktisk kommer i mål. De siste fire årene har jeg jobbet med kunder på telefon, e-post og chat i en B2B-tjeneste. Jeg har lært at god service handler om å lytte først, forklare enkelt og følge saken hele veien. I tillegg har jeg skrevet hjelpetekster og foreslått endringer som reduserte gjentakende henvendelser. Jeg bidrar gjerne med ro, struktur og godt humør i teamet deres.',
        responses: {
          'Hvilke kanaler har du erfaring med i kundedialog?': ['Telefon', 'E-post', 'Chat'],
          'Fortell om en situasjon der du hjalp en kunde med et krevende problem.': 'En kunde mistet tilgang til en kritisk rapport før en frist. Jeg kartla feilen, koordinerte med teknisk team og holdt kunden oppdatert hver time. Vi fant en midlertidig løsning samme dag og dokumenterte en permanent endring etterpå.',
          'Hvordan vurderer du skriftlig og muntlig norsk?': 'Svært godt',
          'Når kan du tidligst begynne?': 'Innen 1 måned',
        },
        criterionScores: [10, 9, 9, 8, 8],
        evidence: ['Fire år med telefon, e-post og chat i B2B-kundeservice.', 'Beskriver tydelig feilsøking, koordinering og oppfølging til saken var løst.', 'Svarene er presise og viser svært god norsk skriftlig og muntlig.', 'Har brukt CRM, kunnskapsbase og intern saksflyt i daglig arbeid.', 'Har skrevet hjelpetekster og delt forbedringsforslag som reduserte gjentakelser.'],
      },
      inbox: {
        unreadCount: 1,
        messages: [
          { direction: 'outbound', subject: 'Takk for søknaden din', bodyText: 'Hei Ingrid! Takk for en interessant søknad. Vi går gjennom kandidatene denne uken og tar kontakt så snart vi har en oppdatering.', daysAgo: 6 },
          { direction: 'inbound', subject: 'Re: Takk for søknaden din', bodyText: 'Hei! Takk for hyggelig beskjed. Rollen virker veldig relevant for erfaringen min, så jeg svarer gjerne på spørsmål eller utdyper eksempelet fra søknaden.', daysAgo: 4 },
        ],
      },
    },
    {
      candidate: {
        firstName: 'Markus', lastName: 'Løken', email: 'markus.loken@example.com', phone: '+47 901 44 208', gender: 'male',
        quickNotes: 'Tre års erfaring fra support for økonomisystem. God systemforståelse, men noe mindre erfaring med chat.',
      },
      application: {
        status: 'interview', score: 78,
        notes: 'Relevant profil og god energi. Avklar hvordan han prioriterer når telefonkø og skriftlige saker topper seg samtidig.',
        coverLetterText: 'Etter tre år i support for et økonomisystem har jeg blitt trygg på å forklare vanskelige ting på en enkel måte. Jeg liker å finne årsaken bak spørsmålet, ikke bare gi et raskt standardsvar. I forrige rolle tok jeg initiativ til en ny sjekkliste for feilsøking som gjorde opplæringen av nye kolleger enklere. Jeg trives i høyt tempo, er vant til å dokumentere godt og ønsker nå et miljø der kundeservice og forbedring henger tettere sammen.',
        responses: {
          'Hvilke kanaler har du erfaring med i kundedialog?': ['Telefon', 'E-post'],
          'Fortell om en situasjon der du hjalp en kunde med et krevende problem.': 'Jeg hjalp en kunde som fikk feil avstemming mellom to systemer. Ved å gjenskape stegene og hente ut riktige logger kunne jeg isolere feilen, forklare den uten fagspråk og følge opp til korrigeringen var verifisert.',
          'Hvordan vurderer du skriftlig og muntlig norsk?': 'Svært godt',
          'Når kan du tidligst begynne?': 'Innen 2 uker',
        },
        criterionScores: [8, 8, 8, 8, 7],
        evidence: ['Tre år med telefon og e-post i support for et komplekst økonomisystem.', 'Har dokumentert et konkret feilsøkingsløp fra første kontakt til verifisert løsning.', 'Arbeider med sjekklister og dokumentasjon, men må vise mer om høyt volum.', 'God systemforståelse og erfaring med logger, CRM og saksbehandling.', 'Tok initiativ til en sjekkliste som forbedret opplæringen av nye kolleger.'],
      },
      inbox: {
        unreadCount: 0,
        messages: [
          { direction: 'outbound', subject: 'Invitasjon til førstegangsintervju', bodyText: 'Hei Markus! Vi vil gjerne invitere deg til et digitalt førstegangsintervju. Passer tidspunktet som ligger i kalenderinvitasjonen?', daysAgo: 5 },
          { direction: 'inbound', subject: 'Re: Invitasjon til førstegangsintervju', bodyText: 'Hei, det passer fint. Jeg ser frem til å møte dere og fortelle mer om hvordan jeg jobber med krevende supportsaker.', daysAgo: 3 },
        ],
        },
      interview: {
        title: 'Førstegangsintervju – kundeservice', type: 'video', status: 'scheduled', daysFromNow: 3, duration: 45,
        location: 'Google Meet', notes: 'Fokuser på prioritering, dokumentasjon og kundedialog i høyt volum.', candidateResponse: 'accepted', interviewers: ['Ida Nilsen', 'Emil Berg'],
      },
    },
    {
      candidate: {
        firstName: 'Selma', lastName: 'Aas', email: 'selma.aas@example.com', phone: '+47 902 77 615', gender: 'female',
        quickNotes: 'Serviceerfaring fra butikk og resepsjon. Begrenset erfaring med CRM og mangler ønsket tilgjengelighet.',
      },
      application: {
        status: 'rejected', score: 46,
        notes: 'Hyggelig og serviceorientert, men mangler dokumentert digital saksbehandling for denne rollen.',
        coverLetterText: 'Jeg ønsker å jobbe hos dere fordi jeg liker å hjelpe mennesker og finne gode løsninger. Fra butikk og resepsjon er jeg vant til mange ulike spørsmål, også når det er kø og kunden er frustrert. Jeg lærer nye ting raskt og møter mennesker med respekt. Jeg har ikke jobbet mye i et CRM-system ennå, men ønsker å utvikle meg videre innen kundeservice og tror jeg kan bidra med energi og godt humør.',
        responses: {
          'Hvilke kanaler har du erfaring med i kundedialog?': ['Telefon', 'Personlig kundemøte'],
          'Fortell om en situasjon der du hjalp en kunde med et krevende problem.': 'En kunde hadde fått feil vare før en reise. Jeg lyttet, undersøkte lagerstatus og fant en alternativ vare samme dag, slik at kunden rakk avreise.',
          'Hvordan vurderer du skriftlig og muntlig norsk?': 'Godt',
          'Når kan du tidligst begynne?': 'Om mer enn 1 måned',
        },
        criterionScores: [6, 5, 5, 3, 7],
        evidence: ['Relevant ansikt-til-ansikt- og telefonkontakt fra butikk og resepsjon.', 'Har et godt kundeksempel, men lite erfaring med videre oppfølging i saksflyt.', 'Viser serviceinnstilling, men har ikke dokumentert systematisk dokumentasjon.', 'Begrenset CRM-erfaring oppgis eksplisitt i søknaden.', 'Møter kunder respektfullt og tar initiativ til å finne alternativer.'],
      },
      inbox: {
        unreadCount: 0,
        messages: [
          { direction: 'outbound', subject: 'Oppdatering på søknaden din', bodyText: 'Hei Selma. Takk for tiden du har brukt på søknaden. Vi har nå valgt å gå videre med andre kandidater i denne prosessen, men ønsker deg lykke til videre.', daysAgo: 9 },
          { direction: 'inbound', subject: 'Re: Oppdatering på søknaden din', bodyText: 'Takk for at dere ga beskjed. Jeg setter pris på en ryddig prosess og følger gjerne med på nye muligheter hos dere.', daysAgo: 8 },
        ],
      },
    },
  ],
  [
    {
      candidate: {
        firstName: 'Leah', lastName: 'Nymo', email: 'leah.nymo@example.com', phone: '+47 903 18 442', gender: 'female',
        quickNotes: 'Tilgjengelig hele sommeren og har to sesonger fra kundesenter. Svært sterk serviceprofil.',
      },
      application: {
        status: 'hired', score: 94,
        notes: 'Førstekandidat. Full tilgjengelighet, relevant erfaring og svært gode eksempler på presis kundekommunikasjon.',
        coverLetterText: 'Jeg søker sommervikariatet fordi jeg trives med å møte mange ulike mennesker og liker at hver dag byr på nye spørsmål. Jeg har jobbet to sommere på kundesenter og kan arbeide hele perioden juni–august. Der lærte jeg å svare effektivt uten at kunden skulle føle seg avvist, og å skrive ned det som var viktig for neste person i saken. Jeg er fleksibel, lærer raskt og møter på jobb med mål om at kunden skal få en god avslutning på kontakten.',
        responses: {
          'Hvor stor del av perioden juni–august kan du arbeide?': 'Hele perioden',
          'Oppgi eventuelle perioder du allerede vet at du ikke er tilgjengelig.': 'Jeg er tilgjengelig hele juni, juli og august.',
          'Hvorfor ønsker du å jobbe med kundeservice i sommer?': 'Jeg liker kombinasjonen av mennesker, problemløsning og tydelig fremdrift. Etter to sesonger på kundesenter vet jeg at jeg trives med høyt tempo og varierte henvendelser.',
          'Hvordan vurderer du skriftlig og muntlig norsk?': 'Svært godt',
        },
        criterionScores: [10, 10, 9, 9, 9],
        evidence: ['Oppgir full tilgjengelighet gjennom hele juni–august.', 'To tidligere sommere på kundesenter med telefon og skriftlig oppfølging.', 'Beskriver god dokumentasjon og ansvar for neste steg i saken.', 'Har allerede jobbet i høyt tempo med varierte kundehenvendelser.', 'Kommuniserer tydelig og reflektert om kundens opplevelse.'],
      },
      inbox: {
        unreadCount: 0,
        messages: [
          { direction: 'outbound', subject: 'Velkommen til teamet', bodyText: 'Hei Leah! Vi er glade for å kunne tilby deg sommervikariatet. Vedlagt finner du informasjon om oppstart og opplæring.', daysAgo: 12 },
          { direction: 'inbound', subject: 'Re: Velkommen til teamet', bodyText: 'Tusen takk! Jeg gleder meg til å starte og har lest gjennom informasjonen. Bare si fra dersom dere trenger noe mer fra meg før oppstart.', daysAgo: 11 },
        ],
      },
      interview: {
        title: 'Kort telefonintervju – sommervikariat', type: 'phone', status: 'completed', daysFromNow: -7, duration: 30,
        location: 'Telefon', notes: 'Kandidaten bekreftet full tilgjengelighet og referanse fra tidligere sommersesong.', candidateResponse: 'accepted', interviewers: ['Nora Strand'],
      },
    },
    {
      candidate: {
        firstName: 'Omar', lastName: 'Farah', email: 'omar.farah@example.com', phone: '+47 904 52 807', gender: 'male',
        quickNotes: 'Student med erfaring fra hotellresepsjon. Kan arbeide juni og august, men har ferie i juli.',
      },
      application: {
        status: 'telefonscreening', score: 76,
        notes: 'God kandidat hvis skiftplanen kan tilpasses fraværet i juli. Vant til å håndtere gjester og høyt tempo.',
        coverLetterText: 'Jeg ønsker å bruke sommeren på en jobb der jeg får kombinere service og problemløsning. I hotellresepsjon har jeg møtt gjester med svært ulike behov, ofte samtidig som telefonen ringer og kolleger trenger informasjon. Jeg har lært å holde oversikten, kommunisere rolig og be om hjelp når det er nødvendig. Jeg kan jobbe hele juni og august, men har en planlagt reise i juli. Dersom dette lar seg kombinere med turnusen, bidrar jeg gjerne med fleksibilitet og godt humør.',
        responses: {
          'Hvor stor del av perioden juni–august kan du arbeide?': 'To av tre måneder',
          'Oppgi eventuelle perioder du allerede vet at du ikke er tilgjengelig.': 'Jeg er bortreist 8.–28. juli.',
          'Hvorfor ønsker du å jobbe med kundeservice i sommer?': 'Jeg liker å gjøre en travel situasjon oversiktlig for den jeg hjelper, og ønsker erfaring fra et større kundeserviceteam.',
          'Hvordan vurderer du skriftlig og muntlig norsk?': 'Godt',
        },
        criterionScores: [7, 8, 8, 8, 7],
        evidence: ['Kan jobbe juni og august, men har et tydelig planlagt fravær i juli.', 'Hotellresepsjon gir relevant erfaring med service og mange samtidige behov.', 'Beskriver rolig prioritering og når han ber om hjelp.', 'Vant til telefon, bookingsystem og skiftarbeid.', 'Viser god respekt for gjester og kolleger i pressede situasjoner.'],
      },
      inbox: {
        unreadCount: 1,
        messages: [
          { direction: 'outbound', subject: 'Et spørsmål om tilgjengelighet', bodyText: 'Hei Omar! Takk for søknaden. Kan du bekrefte datoene for fraværet ditt i juli, slik at vi kan se på bemanningen?', daysAgo: 5 },
          { direction: 'inbound', subject: 'Re: Et spørsmål om tilgjengelighet', bodyText: 'Hei! Det stemmer at jeg er bortreist 8.–28. juli. Før og etter dette kan jeg jobbe både dag, kveld og helg etter avtale.', daysAgo: 2 },
        ],
      },
    },
    {
      candidate: {
        firstName: 'Thea', lastName: 'Vik', email: 'thea.vik@example.com', phone: '+47 905 63 119', gender: 'female',
        quickNotes: 'Førsteårsstudent med frivillig veiledningserfaring. Lite arbeidserfaring, men god motivasjon og presise svar.',
      },
      application: {
        status: 'new', score: 62,
        notes: 'Interessant juniorprofil. Bør vurderes mot behovet for opplæring og tilgjengelighet i høysesongen.',
        coverLetterText: 'Jeg søker fordi jeg ønsker min første erfaring fra et profesjonelt kundeserviceteam. Som frivillig leksehjelper har jeg fått øve på å forklare ting på flere måter og møte mennesker med ulikt utgangspunkt. Jeg er vant til å forberede meg, følge avtaler og spørre når jeg er usikker. Selv om jeg ikke har jobbet i kundesenter tidligere, lærer jeg nye verktøy raskt og er motivert for å gjøre en god jobb gjennom hele sommeren.',
        responses: {
          'Hvor stor del av perioden juni–august kan du arbeide?': 'Hele perioden',
          'Oppgi eventuelle perioder du allerede vet at du ikke er tilgjengelig.': 'Ingen planlagte fraværsperioder.',
          'Hvorfor ønsker du å jobbe med kundeservice i sommer?': 'Jeg vil utvikle meg innen kommunikasjon og lære hvordan et kundesenter løser mange ulike behov på en strukturert måte.',
          'Hvordan vurderer du skriftlig og muntlig norsk?': 'Svært godt',
        },
        criterionScores: [9, 6, 8, 4, 8],
        evidence: ['Oppgir full tilgjengelighet og ingen planlagte fraværsperioder.', 'Frivillig veiledning er overførbart, men mangler betalt kundeserviceerfaring.', 'Viser gode vaner for forberedelse, oppfølging og å spørre ved usikkerhet.', 'Har begrenset erfaring med kundesystemer, men høy læringsmotivasjon.', 'Reflektert og respektfull kommunikasjon i søknad og svar.'],
      },
      inbox: {
        unreadCount: 0,
        messages: [
          { direction: 'outbound', subject: 'Vi har mottatt søknaden din', bodyText: 'Hei Thea! Takk for søknaden. Vi kommer tilbake når vi har gått gjennom kandidatene.', daysAgo: 3 },
          { direction: 'inbound', subject: 'Re: Vi har mottatt søknaden din', bodyText: 'Takk for bekreftelsen. Jeg er fortsatt svært interessert og kan gjerne delta på et kort intervju.', daysAgo: 2 },
        ],
      },
    },
  ],
  [
    {
      candidate: {
        firstName: 'Henrik', lastName: 'Solberg', email: 'henrik.solberg@example.com', phone: '+47 906 21 770', gender: 'male',
        quickNotes: 'Åtte års erfaring fra kundeservice, de siste tre som teamleder for 14 medarbeidere. Sterk på drift og utvikling.',
      },
      application: {
        status: 'offer', score: 93,
        notes: 'Svært sterk lederprofil. Har tydelige tall på forbedring og gode eksempler på medarbeideroppfølging.',
        coverLetterText: 'Jeg søker teamlederrollen fordi jeg motiveres av å gjøre andre gode samtidig som driften leverer på kundens forventninger. I dag leder jeg et kundeserviceteam på 14 medarbeidere med ansvar for bemanning, oppfølging og ukentlige forbedringsmøter. Ved å kombinere fraværsdata, kontaktårsaker og kvalitetssamtaler har vi redusert svartiden og økt førstegangsløsningen. Jeg er tydelig på forventninger, men like opptatt av å forstå hva medarbeiderne trenger for å lykkes. Hos dere vil jeg bidra med struktur, ro og en praktisk forbedringskultur.',
        responses: {
          'Hvor mange års erfaring har du med ledelse eller operativ teamkoordinering?': 3,
          'Hvor mange medarbeidere har du hatt direkte eller operativt ansvar for?': 14,
          'Hvilke områder har du fulgt opp gjennom nøkkeltall?': ['Svartid', 'Førstegangsløsning', 'Kundetilfredshet', 'Fravær'],
          'Beskriv et forbedringstiltak du har gjennomført sammen med et team.': 'Vi analyserte kontaktårsaker og kvalitetssamtaler, og laget en ny oppstartsrutine for de vanligste sakene. Teamet testet rutinen i to uker, justerte den i workshop og fulgte effekten ukentlig. Førstegangsløsningen økte med 11 prosentpoeng.',
          'Når kan du tidligst begynne?': 'Etter avtale',
        },
        criterionScores: [10, 10, 9, 9, 9],
        evidence: ['Tre år som teamleder med ansvar for medarbeiderutvikling og oppfølging.', 'Har hatt operativt ansvar for 14 medarbeidere.', 'Følger svartid, førstegangsløsning, kundetilfredshet og fravær.', 'Dokumenterer et teamforankret tiltak med målbar effekt på 11 prosentpoeng.', 'Knytter ledelse til både kundeopplevelse, kvalitet og bærekraftig drift.'],
      },
      inbox: {
        unreadCount: 0,
        messages: [
          { direction: 'outbound', subject: 'Takk for et godt intervju', bodyText: 'Hei Henrik! Takk for en god samtale. Vi ønsker å ta neste steg og sender over litt praktisk informasjon om tilbudet.', daysAgo: 7 },
          { direction: 'inbound', subject: 'Re: Takk for et godt intervju', bodyText: 'Hei, takk for en veldig god prosess. Jeg har lest gjennom informasjonen og ser frem til å snakke videre om oppstart og forventninger.', daysAgo: 5 },
        ],
      },
      interview: {
        title: 'Andre intervju – teamleder', type: 'panel', status: 'completed', daysFromNow: -5, duration: 60,
        location: 'Reqcore, møterom Fjord', notes: 'Gå gjennom forbedringseksempelet og forventninger til første 90 dager.', candidateResponse: 'accepted', interviewers: ['Ida Nilsen', 'Nora Strand', 'Emil Berg'],
      },
    },
    {
      candidate: {
        firstName: 'Mina', lastName: 'Dalen', email: 'mina.dalen@example.com', phone: '+47 907 38 154', gender: 'female',
        quickNotes: 'Operativ koordinator med fem års erfaring. Har ledet skift og opplæring, men ikke hatt formelt personalansvar.',
      },
      application: {
        status: 'interview', score: 84,
        notes: 'Sterk operativ kandidat. Avklar motivasjon for personalansvar og erfaring med vanskelige personalsamtaler.',
        coverLetterText: 'Jeg har de siste fem årene jobbet i kundeservice, hvor jeg gradvis har fått mer ansvar for skift, opplæring og koordinering. Selv uten formelt personalansvar har jeg vært den som kolleger går til når det er kø, systemfeil eller behov for en rask prioritering. Jeg følger nøkkeltall tett, men mener tallene først blir nyttige når teamet forstår hva de kan gjøre annerledes. Jeg ønsker nå å ta steget inn i en formell lederrolle og bidra til en trygg, tydelig og kundeorientert hverdag.',
        responses: {
          'Hvor mange års erfaring har du med ledelse eller operativ teamkoordinering?': 5,
          'Hvor mange medarbeidere har du hatt direkte eller operativt ansvar for?': 9,
          'Hvilke områder har du fulgt opp gjennom nøkkeltall?': ['Svartid', 'Kundetilfredshet', 'Kvalitet', 'Bemanning'],
          'Beskriv et forbedringstiltak du har gjennomført sammen med et team.': 'Jeg ledet en arbeidsgruppe som endret fordelingen mellom telefon og chat i de travleste timene. Vi prøvde ut modellen i tre uker, hentet tilbakemeldinger hver dag og justerte bemanningen. Resultatet var jevnere kø og bedre kundeopplevelse.',
          'Når kan du tidligst begynne?': 'Innen 1 måned',
        },
        criterionScores: [8, 8, 9, 8, 9],
        evidence: ['Fem års erfaring med skift, opplæring og operativ koordinering.', 'Har fulgt opp inntil ni medarbeidere i skift og opplæringssituasjoner.', 'Bruker svartid, kundetilfredshet, kvalitet og bemanning i prioriteringer.', 'Har testet og justert en bemanningsmodell sammen med teamet.', 'Tydelig på ønsket om å utvikle seg fra uformell til formell leder.'],
      },
      inbox: {
        unreadCount: 1,
        messages: [
          { direction: 'outbound', subject: 'Invitasjon til intervju', bodyText: 'Hei Mina! Vi vil gjerne bli bedre kjent med deg i et digitalt intervju. Vi ønsker særlig å høre om overgangen fra koordinering til personalledelse.', daysAgo: 4 },
          { direction: 'inbound', subject: 'Re: Invitasjon til intervju', bodyText: 'Hei! Det høres veldig interessant ut. Jeg bekrefter tidspunktet og forbereder gjerne et eksempel på oppfølging av en medarbeider i utvikling.', daysAgo: 1 },
        ],
      },
      interview: {
        title: 'Førstegangsintervju – teamleder', type: 'video', status: 'scheduled', daysFromNow: 5, duration: 50,
        location: 'Microsoft Teams', notes: 'Utforsk personalledelse, coaching og hvordan kandidaten håndterer lav måloppnåelse.', candidateResponse: 'accepted', interviewers: ['Ida Nilsen', 'Nora Strand'],
      },
    },
    {
      candidate: {
        firstName: 'Eirik', lastName: 'Moen', email: 'eirik.moen@example.com', phone: '+47 908 46 902', gender: 'male',
        quickNotes: 'Faglig dyktig kundebehandler med ett års koordinatorerfaring. Har ikke ledet medarbeidere over tid.',
      },
      application: {
        status: 'rejected', score: 51,
        notes: 'God individuell leveranse, men mangler nødvendig lederbredde og erfaring med oppfølging av medarbeidere.',
        coverLetterText: 'Jeg søker fordi jeg ønsker å utvikle meg videre fra kundebehandler til leder. Jeg har vært koordinator på kveldsskift og hjulpet kolleger med systemspørsmål og prioriteringer. Jeg liker å ta ansvar når det er travelt og har fått gode tilbakemeldinger på ro og kundebehandling. Jeg har foreløpig ikke hatt personalansvar, men lærer gjerne og er motivert for å ta mer ansvar over tid.',
        responses: {
          'Hvor mange års erfaring har du med ledelse eller operativ teamkoordinering?': 1,
          'Hvor mange medarbeidere har du hatt direkte eller operativt ansvar for?': 4,
          'Hvilke områder har du fulgt opp gjennom nøkkeltall?': ['Svartid', 'Kundetilfredshet'],
          'Beskriv et forbedringstiltak du har gjennomført sammen med et team.': 'Jeg foreslo en fast sjekk før vaktskifte slik at åpne saker og viktige beskjeder ble overført bedre. Det ga færre misforståelser, men vi målte ikke effekten systematisk.',
          'Når kan du tidligst begynne?': 'Innen 2 uker',
        },
        criterionScores: [4, 5, 5, 6, 6],
        evidence: ['Ett års koordinatorerfaring, men ingen varig personalledelse.', 'Har støttet fire kolleger på kveldsskift, ikke fullt operativt teamansvar.', 'Kjenner til svartid og kundetilfredshet, men bruker få mål aktivt.', 'Har et relevant lite tiltak, men mangler måling og tydelig forankring.', 'Viser ro og ansvar i kundedialog, men ledererfaringen er foreløpig smal.'],
      },
      inbox: {
        unreadCount: 0,
        messages: [
          { direction: 'outbound', subject: 'Oppdatering på søknaden din', bodyText: 'Hei Eirik. Takk for en god søknad. Vi går videre med kandidater som har mer erfaring med personalledelse i denne runden.', daysAgo: 8 },
          { direction: 'inbound', subject: 'Re: Oppdatering på søknaden din', bodyText: 'Takk for tydelig tilbakemelding. Jeg fortsetter å bygge ledererfaring og håper det kan bli en mulighet senere.', daysAgo: 7 },
        ],
      },
    },
  ],
  [
    {
      candidate: {
        firstName: 'Astrid', lastName: 'Rønning', email: 'astrid.ronning@example.com', phone: '+47 909 57 266', gender: 'female',
        quickNotes: 'Kvalitetsleder med sju års erfaring fra kundeservice. Har bygget kalibreringsopplegg og fulgt forbedring til effekt.',
      },
      application: {
        status: 'screening', score: 89,
        notes: 'Svært relevant fagprofil. Bør få oppgave om kalibrering og forankring hos ledere uten kvalitetsbakgrunn.',
        coverLetterText: 'Jeg søker fagansvarligrollen fordi jeg liker å gjøre kvalitet konkret og nyttig for dem som møter kunden hver dag. I sju år har jeg jobbet med kundeservice og kvalitet, de siste tre med å utvikle evalueringsskjema, kalibrere vurderinger og følge opp forbedringstiltak. Jeg er opptatt av at data skal føre til læring, ikke bare rapportering. I et nytt miljø vil jeg først lytte til teamene, etablere et felles språk og prioritere noen få tiltak der vi kan dokumentere effekt sammen.',
        responses: {
          'Hvor mange års erfaring har du med kvalitetsarbeid, fagutvikling eller prosessforbedring?': 7,
          'Hvilke kvalitetsmetoder har du praktisk erfaring med?': ['Kalibrering', 'Stikkprøvekontroll', 'Årsaksanalyse', 'Prosesskartlegging', 'Kvalitetscoaching', 'Effektmåling'],
          'Beskriv hvordan du har brukt kvalitetsinnsikt til å skape en varig forbedring.': 'Vi så et mønster av mangelfull behovsavklaring i stikkprøvene. Jeg samlet ledere og medarbeidere til kalibrering, forenklet kriteriet og laget korte coachingsamtaler. Etter åtte uker var avvikene halvert, og kriteriet ble en del av opplæringen.',
          'Hvordan ville du sikret at flere ledere vurderer samme kundedialog mest mulig likt?': 'Jeg ville startet med felles kriterier og konkrete eksempler, deretter kjørt korte kalibreringer med uenighet som læringsmateriale. Vi må dokumentere beslutningene, følge variasjon over tid og justere kriteriene når praksis eller kundebehov endrer seg.',
        },
        criterionScores: [9, 9, 9, 8, 9],
        evidence: ['Sju års erfaring fra kvalitet, fagutvikling og prosessforbedring.', 'Har praktisk erfaring med alle seks metodene som etterspørres.', 'Dokumenterer halvering av avvik etter kalibrering, coaching og kriterieforenkling.', 'Har en konkret metode for felles vurdering, dokumentasjon og kontinuerlig kalibrering.', 'Knytter kvalitet til opplæring, drift og faktisk kundeopplevelse.'],
      },
      inbox: {
        unreadCount: 1,
        messages: [
          { direction: 'outbound', subject: 'Takk for den grundige søknaden', bodyText: 'Hei Astrid! Vi vil gjerne holde dialogen i gang mens rollen ferdigstilles. Kan vi avtale en kort prat om oppgaven?', daysAgo: 6 },
          { direction: 'inbound', subject: 'Re: Takk for den grundige søknaden', bodyText: 'Hei! Det passer godt. Jeg synes problemstillingen rundt felles vurdering er spennende og utdyper gjerne hvordan jeg har jobbet med kalibrering.', daysAgo: 3 },
        ],
      },
    },
    {
      candidate: {
        firstName: 'Jonas', lastName: 'Helle', email: 'jonas.helle@example.com', phone: '+47 910 63 519', gender: 'male',
        quickNotes: 'Prosessforbedrer fra logistikk med fire års erfaring. Sterk analytisk profil, men lite direkte kundeservice.',
      },
      application: {
        status: 'new', score: 72,
        notes: 'Overførbar forbedringserfaring. Bør vurderes på forståelse for kundeservicekontekst og coaching i praksis.',
        coverLetterText: 'Jeg jobber i dag med prosessforbedring i logistikk og har lyst til å bruke erfaringen min i en mer kundeorientert virksomhet. Jeg har kartlagt arbeidsflyter, analysert avvik og fasilitert forbedringsmøter for både drift og ledelse. Selv om jeg ikke kommer direkte fra kundeservice, er jeg vant til å lete etter mønstre uten å miste menneskene bak tallene. Jeg lærer raskt og motiveres av å gjøre komplekse prosesser enklere å forstå og forbedre.',
        responses: {
          'Hvor mange års erfaring har du med kvalitetsarbeid, fagutvikling eller prosessforbedring?': 4,
          'Hvilke kvalitetsmetoder har du praktisk erfaring med?': ['Stikkprøvekontroll', 'Årsaksanalyse', 'Prosesskartlegging', 'Effektmåling'],
          'Beskriv hvordan du har brukt kvalitetsinnsikt til å skape en varig forbedring.': 'Jeg analyserte avvik i vareflyten og fant at tre ulike arbeidsmåter skapte samme feil. Sammen med teamene standardiserte vi prosessen, testet den i én avdeling og fulgte avviksraten i seks uker før utrulling.',
          'Hvordan ville du sikret at flere ledere vurderer samme kundedialog mest mulig likt?': 'Jeg ville etablert et lite sett med observerbare kriterier, brukt anonymiserte eksempler og målt hvor ofte lederne er uenige. Deretter ville vi diskutert de største forskjellene og oppdatert veiledningen.',
        },
        criterionScores: [7, 8, 7, 8, 6],
        evidence: ['Fire år med prosessforbedring og kvalitetsarbeid i logistikk.', 'Har praktisk erfaring med stikkprøver, årsaksanalyse, kartlegging og effektmåling.', 'Dokumenterer standardisering og seks ukers oppfølging av avviksrate.', 'Har en fornuftig kalibreringstilnærming, men lite erfaring med kundedialog.', 'Fasiliterer forbedringsmøter, men har begrenset coachingserfaring.'],
      },
      inbox: {
        unreadCount: 0,
        messages: [
          { direction: 'outbound', subject: 'Vi har mottatt søknaden din', bodyText: 'Hei Jonas! Takk for en interessant profil. Vi tar kontakt dersom vi har oppfølgingsspørsmål når rollen åpnes.', daysAgo: 4 },
          { direction: 'inbound', subject: 'Re: Vi har mottatt søknaden din', bodyText: 'Takk for tilbakemeldingen. Jeg håper erfaringen fra prosessforbedring kan være relevant, og svarer gjerne på spørsmål.', daysAgo: 2 },
        ],
      },
    },
    {
      candidate: {
        firstName: 'Farah', lastName: 'Abdullahi', email: 'farah.abdullahi@example.com', phone: '+47 911 74 083', gender: 'female',
        quickNotes: 'Kvalitetskoordinator med to års erfaring og gode coachingeksempler. Mangler dybde i analyse og effektmåling.',
      },
      application: {
        status: 'rejected', score: 56,
        notes: 'Relevant motivasjon og god formidling, men foreløpig for lite erfaring med metode, datagrunnlag og varig effekt.',
        coverLetterText: 'Jeg ønsker å jobbe med kvalitet fordi jeg liker å hjelpe kolleger med å forstå hva som skaper en god kundeopplevelse. I min nåværende rolle følger jeg opp stikkprøver, gir tilbakemeldinger og holder korte fagmøter. Jeg har ikke jobbet lenge nok med analyse til å kunne vise store effektmålinger, men jeg er nysgjerrig, strukturert og opptatt av å gi konkrete råd som kan brukes i hverdagen. Jeg ønsker å lære mer om kalibrering og systematisk forbedringsarbeid.',
        responses: {
          'Hvor mange års erfaring har du med kvalitetsarbeid, fagutvikling eller prosessforbedring?': 2,
          'Hvilke kvalitetsmetoder har du praktisk erfaring med?': ['Kalibrering', 'Stikkprøvekontroll', 'Kvalitetscoaching'],
          'Beskriv hvordan du har brukt kvalitetsinnsikt til å skape en varig forbedring.': 'Jeg så at samme feil gikk igjen hos flere nyansatte. Jeg samlet eksempler, laget en kort påminnelse og fulgte opp i de neste fagmøtene. Kollegene opplevde det som nyttig, men vi målte ikke om feilen faktisk ble redusert.',
          'Hvordan ville du sikret at flere ledere vurderer samme kundedialog mest mulig likt?': 'Jeg ville brukt samme eksempler i en felles gjennomgang og skrevet ned hvorfor vi vurderte dem likt eller ulikt. Det ville gjort det lettere å gi konsistente tilbakemeldinger.',
        },
        criterionScores: [5, 4, 7, 6, 7],
        evidence: ['To års erfaring med kvalitet og fagutvikling.', 'Har brukt stikkprøver, enkel kalibrering og kvalitetscoaching.', 'Har identifisert gjentakende feil, men mangler dokumentert effektmåling.', 'Har et godt utgangspunkt for felles vurdering, men begrenset metodebredde.', 'Gode coachingeksempler og tydelig motivasjon for videre læring.'],
      },
      inbox: {
        unreadCount: 0,
        messages: [
          { direction: 'outbound', subject: 'Oppdatering på prosessen', bodyText: 'Hei Farah. Takk for en god søknad. Vi har valgt å gå videre med profiler som har mer erfaring med analyse og effektmåling i denne runden.', daysAgo: 10 },
          { direction: 'inbound', subject: 'Re: Oppdatering på prosessen', bodyText: 'Takk for en ryddig tilbakemelding. Jeg tar med meg rådet og håper å kunne søke igjen når jeg har bygget mer erfaring.', daysAgo: 9 },
        ],
      },
    },
  ],
]

/**
 * Ekstra kandidater gir hver demostilling en bredere og mer realistisk
 * kandidatpool. Alle har komplette søknadsbrev, screeningsvar, AI-evaluering,
 * en toveis samtale og – der det er relevant – et intervju.
 */
const ADDITIONAL_NORWEGIAN_DEMO_APPLICANTS: NorwegianDemoApplicant[][] = [
  [
    {
      candidate: { firstName: 'Karoline', lastName: 'Bjerke', email: 'karoline.bjerke@example.com', phone: '+47 912 08 441', gender: 'female', quickNotes: 'Erfaren SaaS-rådgiver med svært gode resultater på kundetilfredshet. Særlig sterk på kompliserte saker og forbedring av hjelpesenter.' },
      application: {
        status: 'interview', score: 88,
        notes: 'Sterk allround-profil. Bruk intervjuet til å teste prioritering i høyt volum og hvordan hun samarbeider med produktteamet.',
        coverLetterText: 'Jeg søker stillingen fordi dere beskriver kundeservice som et fagområde der både relasjon, struktur og forbedring teller. De siste fem årene har jeg veiledet bedriftskunder i et SaaS-selskap på telefon, e-post og chat. Jeg trives særlig godt når en sak krever at jeg setter meg inn i både kundens mål og det tekniske problemet, og jeg følger alltid opp til kunden vet hva som skjer videre. I min nåværende rolle har jeg også bygget opp artikler for de vanligste kontaktårsakene sammen med produktteamet. Jeg vil bidra med godt humør, presise svar og et blikk for hva vi kan gjøre enklere for kunden neste gang.',
        responses: {
          'Hvilke kanaler har du erfaring med i kundedialog?': ['Telefon', 'E-post', 'Chat', 'Sosiale medier'],
          'Fortell om en situasjon der du hjalp en kunde med et krevende problem.': 'En kunde stod i fare for å miste rapporteringen før styremøtet. Jeg avklarte hvilke data som manglet, replikerte feilen med teknisk team og ga kunden en trygg midlertidig eksport samme ettermiddag. Deretter fulgte jeg saken til feilen var rettet og skrev en hjelpetekst som reduserte lignende henvendelser.',
          'Hvordan vurderer du skriftlig og muntlig norsk?': 'Svært godt',
          'Når kan du tidligst begynne?': 'Innen 1 måned',
        },
        criterionScores: [9, 9, 9, 9, 8],
        evidence: ['Fem år med B2B-kunder på telefon, e-post, chat og sosiale medier.', 'Tok en kritisk sak fra avklaring via teknisk feilsøking til permanent løsning.', 'Dokumenterer løpende og forklarer neste steg presist for kunden.', 'Har jobbet i CRM, Zendesk, produktanalyse og kunnskapsbase.', 'Samarbeidet med produktteamet om artikler som forebygget gjentakende kontakt.'],
      },
      inbox: { unreadCount: 1, messages: [
        { direction: 'outbound', subject: 'Invitasjon til førstegangsintervju', bodyText: 'Hei Karoline! Søknaden din viser svært relevant erfaring. Vi vil gjerne invitere deg til en kort samtale om rollen og hvordan du jobber med komplekse kundesaker.', daysAgo: 4 },
        { direction: 'inbound', subject: 'Re: Invitasjon til førstegangsintervju', bodyText: 'Hei, takk for invitasjonen. Jeg ser frem til å dele mer om hvordan jeg samarbeider med både kunde og produktteam når en sak haster.', daysAgo: 2 },
      ] },
      interview: { title: 'Førstegangsintervju – kundeservice', type: 'video', status: 'scheduled', daysFromNow: 4, duration: 45, location: 'Microsoft Teams', notes: 'Be om et konkret eksempel på prioritering når flere hastesaker kommer samtidig.', candidateResponse: 'accepted', interviewers: ['Ida Nilsen', 'Emil Berg'] },
    },
    {
      candidate: { firstName: 'Daniel', lastName: 'Østby', email: 'daniel.ostby@example.com', phone: '+47 913 76 052', gender: 'male', quickNotes: 'Kundeservicekoordinator med solid CRM-erfaring og god forbedringskraft. Klar for neste steg i en mer kundeorientert organisasjon.' },
      application: {
        status: 'offer', score: 86,
        notes: 'God finalist med tydelig struktur og god kulturmatch. Tilbud er klargjort etter sterk arbeidsprøve.',
        coverLetterText: 'Jeg liker kundeservice fordi en god samtale kan gjøre en komplisert situasjon oversiktlig. I fire år har jeg arbeidet med medlemsservice, først som rådgiver og senere som koordinator for saker som krevde samarbeid med økonomi og drift. Jeg har lært å skille mellom det som må løses nå, og det som må forbedres slik at kunden slipper samme problem senere. Jeg er vant til å bruke CRM aktivt, holde gode notater og dele mønstre i teammøter. Rollen hos dere passer meg fordi dere kombinerer tempo med ambisjonen om å gjøre kundeopplevelsen bedre over tid.',
        responses: {
          'Hvilke kanaler har du erfaring med i kundedialog?': ['Telefon', 'E-post', 'Chat', 'Personlig kundemøte'],
          'Fortell om en situasjon der du hjalp en kunde med et krevende problem.': 'Et medlem hadde blitt fakturert feil to måneder på rad og hadde mistet tillit til oss. Jeg gjennomgikk historikken, samordnet økonomi og drift, rettet begge fakturaene og ringte kunden med en enkel forklaring. Jeg registrerte også årsaken og fikk den inn i ukens forbedringsmøte, der vi endret kontrollen før utsendelse.',
          'Hvordan vurderer du skriftlig og muntlig norsk?': 'Svært godt',
          'Når kan du tidligst begynne?': 'Innen 2 uker',
        },
        criterionScores: [9, 9, 9, 8, 9],
        evidence: ['Bred erfaring på fire kundekanaler i medlemsservice.', 'Løste feilfakturering, gjenopprettet tillit og etablerte en forebyggende kontroll.', 'Sterk dokumentasjonspraksis og bevisst prioritering av akutt versus varig arbeid.', 'Bruker Salesforce og saksflyt aktivt i daglig arbeid.', 'Tar gjentakende problemer inn i forbedringsmøter og følger opp tiltak.'],
      },
      inbox: { unreadCount: 0, messages: [
        { direction: 'outbound', subject: 'Neste steg i prosessen', bodyText: 'Hei Daniel! Takk for en svært god arbeidsprøve. Vi ønsker å ta en kort prat om oppstart og praktiske rammer før vi sender et formelt tilbud.', daysAgo: 3 },
        { direction: 'inbound', subject: 'Re: Neste steg i prosessen', bodyText: 'Hei, det setter jeg stor pris på. Jeg er fortsatt veldig motivert og kan være fleksibel rundt oppstart.', daysAgo: 1 },
      ] },
      interview: { title: 'Sluttsamtale – kundeservice', type: 'in_person', status: 'completed', daysFromNow: -2, duration: 45, location: 'Reqcore, møterom Fjord', notes: 'Arbeidsprøven viste gjennomgående god struktur og varm, tydelig kundetone.', candidateResponse: 'accepted', interviewers: ['Ida Nilsen', 'Nora Strand'] },
    },
  ],
  [
    {
      candidate: { firstName: 'Sofie', lastName: 'Lund', email: 'sofie.lund@example.com', phone: '+47 914 33 806', gender: 'female', quickNotes: 'Andreårsstudent med to somre fra hotell og arrangementsservice. Kan jobbe hele perioden og er vant til skift.' },
      application: {
        status: 'interview', score: 87,
        notes: 'Svært god sommervikarprofil. Bekreft helgekapasitet og test hvordan hun dokumenterer saker ved vaktskifte.',
        coverLetterText: 'Jeg ønsker sommervikariatet fordi jeg trives aller best når jeg får skape en god opplevelse for mange mennesker i løpet av en dag. De to siste somrene har jeg jobbet i hotellresepsjon og på større arrangementer, der jeg har svart på telefon, veiledet gjester og løst endringer raskt når planer har endret seg. Jeg kan jobbe hele juni, juli og august, også kveld og helg. Jeg er nøye med beskjeder til neste vakt og liker å lære systemer ved å prøve, spørre og skrive ned det jeg lærer. Jeg håper å bidra med energi, presisjon og en rolig tone i en travel sommerperiode.',
        responses: {
          'Hvor stor del av perioden juni–august kan du arbeide?': 'Hele perioden',
          'Oppgi eventuelle perioder du allerede vet at du ikke er tilgjengelig.': 'Ingen planlagte fraværsperioder. Jeg kan jobbe dag, kveld og helg etter turnus.',
          'Hvorfor ønsker du å jobbe med kundeservice i sommer?': 'Jeg liker å gjøre det enkelt for en kunde eller gjest som trenger rask hjelp. Kundeservice gir meg mulighet til å kombinere kommunikasjon, problemløsning og samarbeid i et høyt tempo.',
          'Hvordan vurderer du skriftlig og muntlig norsk?': 'Svært godt',
        },
        criterionScores: [10, 9, 9, 9, 8],
        evidence: ['Full tilgjengelighet gjennom hele perioden, inkludert skift og helg.', 'To sommere med telefon, resepsjon og direkte service i travle situasjoner.', 'Viser aktiv læringsstrategi for rutiner og digitale verktøy.', 'Er bevisst på presise beskjeder og overlevering mellom vakter.', 'Har relevant erfaring fra hotell og arrangementer med høyt volum.'],
      },
      inbox: { unreadCount: 0, messages: [
        { direction: 'outbound', subject: 'Invitasjon til kort intervju', bodyText: 'Hei Sofie! Vi er imponert over tilgjengeligheten og serviceerfaringen din. Har du anledning til et kort digitalt intervju denne uken?', daysAgo: 3 },
        { direction: 'inbound', subject: 'Re: Invitasjon til kort intervju', bodyText: 'Hei! Ja, det passer veldig godt. Jeg kan stille både før og etter forelesning og ser frem til å fortelle mer om erfaringen fra resepsjonen.', daysAgo: 1 },
      ] },
      interview: { title: 'Kort telefonintervju – sommervikariat', type: 'phone', status: 'scheduled', daysFromNow: 2, duration: 30, location: 'Telefon', notes: 'Avklar håndtering av vaktskifte og tilgjengelighet i helger.', candidateResponse: 'accepted', interviewers: ['Nora Strand'] },
    },
    {
      candidate: { firstName: 'Amir', lastName: 'Hassan', email: 'amir.hassan@example.com', phone: '+47 915 94 217', gender: 'male', quickNotes: 'Pålitelig butikkmedarbeider med veldig gode referanser. Kan arbeide seks uker; aktuell reserve dersom behovet endrer seg.' },
      application: {
        status: 'screening', score: 68,
        notes: 'God serviceprofil, men begrenset tilgjengelighet i høysesongen. Vurder som reserve ved behov for juni og august.',
        coverLetterText: 'Jeg søker fordi jeg vil bruke sommeren i en rolle der god service og samarbeid betyr noe hver dag. I butikk har jeg lært å møte kunder vennlig også når det er kø, finne informasjon raskt og ta ansvar for at ting blir fulgt opp. Jeg kan arbeide seks uker i juni og august, men har et planlagt kurs i juli. Jeg er vant til digitale kassasystemer, bestillinger og å skrive tydelige beskjeder til kolleger. Selv om jeg ikke har jobbet i kundesenter før, er jeg motivert for å lære rutinene og bidra der det trengs mest.',
        responses: {
          'Hvor stor del av perioden juni–august kan du arbeide?': 'Minst 6 uker',
          'Oppgi eventuelle perioder du allerede vet at du ikke er tilgjengelig.': 'Jeg er opptatt med et planlagt språkkurs 1.–26. juli, men er tilgjengelig fra 1. juni og igjen fra 27. juli.',
          'Hvorfor ønsker du å jobbe med kundeservice i sommer?': 'Jeg ønsker å bygge videre på erfaringen min med kundekontakt og lære hvordan et profesjonelt kundesenter jobber strukturert med mange henvendelser.',
          'Hvordan vurderer du skriftlig og muntlig norsk?': 'Godt',
        },
        criterionScores: [6, 8, 8, 8, 7],
        evidence: ['Tilgjengelig i seks uker, men ikke gjennom hele høysesongen.', 'Dokumentert rolig og løsningsorientert kundekontakt fra butikk.', 'Har lært kassasystemer og bestillingsrutiner raskt.', 'Vant til presise beskjeder mellom skift og til å følge opp bestillinger.', 'Relevant serviceerfaring, men ingen kundesentererfaring ennå.'],
      },
      inbox: { unreadCount: 1, messages: [
        { direction: 'outbound', subject: 'Spørsmål om sommerperioden', bodyText: 'Hei Amir! Takk for en god søknad. Vi ser at du har kurs i juli – kan du bekrefte om datoene er faste?', daysAgo: 4 },
        { direction: 'inbound', subject: 'Re: Spørsmål om sommerperioden', bodyText: 'Hei! Ja, datoene er faste, men jeg kan gjerne være fleksibel med kveld og helg både før og etter kurset.', daysAgo: 2 },
      ] },
    },
  ],
  [
    {
      candidate: { firstName: 'Ragnhild', lastName: 'Eide', email: 'ragnhild.eide@example.com', phone: '+47 916 17 663', gender: 'female', quickNotes: 'Erfaren kundeserviceleder med 18 direkte rapporterende. Dokumenterer sterk forbedring på både kvalitet, bemanning og medarbeiderutvikling.' },
      application: {
        status: 'hired', score: 96,
        notes: 'Eksepsjonelt sterk match. Kombinerer trygg personalledelse med databaserte forbedringer og tydelig kundeorientering.',
        coverLetterText: 'Jeg søker teamlederrollen fordi jeg tror de beste kundeopplevelsene skapes når medarbeiderne har tydelige rammer, god støtte og reell påvirkning på hverdagen. I seks år har jeg ledet kundeserviceteam med ansvar for opptil 18 medarbeidere, inkludert rekruttering, utviklingssamtaler, bemanning og håndtering av krevende avvik. I fjor samlet vi data fra kvalitet, kontaktårsaker og fravær, og involverte teamet i en ny arbeidsflyt for de mest komplekse sakene. Løsningsgraden økte samtidig som sykefraværet gikk ned. Jeg er direkte og varm i kommunikasjonen, og bruker tall til å starte gode samtaler – ikke til å forenkle mennesker.',
        responses: {
          'Hvor mange års erfaring har du med ledelse eller operativ teamkoordinering?': 6,
          'Hvor mange medarbeidere har du hatt direkte eller operativt ansvar for?': '13–25',
          'Hvilke områder har du fulgt opp gjennom nøkkeltall?': ['Kundetilfredshet', 'Kvalitet', 'Svartid', 'Løsningsgrad', 'Produktivitet', 'Fravær og bemanning'],
          'Beskriv et forbedringstiltak du har gjennomført sammen med et team.': 'Vi så at komplekse saker ble sendt mellom team uten tydelig eier. Sammen med medarbeiderrepresentanter kartla vi flyten, laget en roterende spesialistrolle og testet den i fire uker. Vi målte løsningsgrad, kvalitet og belastning ukentlig. Løsningsgraden økte med 14 prosentpoeng, og teamet beholdt ordningen etter justeringer.',
          'Når kan du tidligst begynne?': 'Innen 1 måned',
        },
        criterionScores: [10, 10, 10, 9, 10],
        evidence: ['Seks år med direkte personalansvar, rekruttering og utvikling av opptil 18 medarbeidere.', 'Dokumentert stabil drift og tydelig håndtering av avvik i et team med høy kundekontakt.', 'Bruker hele settet av relevante nøkkeltall for å velge og følge opp tiltak.', 'Forankret endring med medarbeidere og målte effekt før permanent innføring.', 'Kobler kvalitet, kapasitet, trivsel og kundeopplevelse i samme lederpraksis.'],
      },
      inbox: { unreadCount: 0, messages: [
        { direction: 'outbound', subject: 'Bekreftelse på tilbud', bodyText: 'Hei Ragnhild! Takk for en grundig og god prosess. Vi er svært glade for at du har takket ja til rollen som teamleder kundeservice.', daysAgo: 2 },
        { direction: 'inbound', subject: 'Re: Bekreftelse på tilbud', bodyText: 'Hei! Tusen takk. Jeg gleder meg til å bli kjent med teamet og starte arbeidet med en trygg og forbedringsorientert hverdag.', daysAgo: 1 },
      ] },
      interview: { title: 'Sluttintervju – teamleder', type: 'panel', status: 'completed', daysFromNow: -3, duration: 60, location: 'Reqcore, møterom Nord', notes: 'Referanser bekreftet sterk lederadferd og varig forbedringsarbeid.', candidateResponse: 'accepted', interviewers: ['Ida Nilsen', 'Nora Strand', 'Emil Berg'] },
    },
    {
      candidate: { firstName: 'Tobias', lastName: 'Røed', email: 'tobias.roed@example.com', phone: '+47 917 29 504', gender: 'male', quickNotes: 'Driftsleder fra retail med relevant operativ erfaring. God på bemanning og måloppfølging, trenger utdyping på coaching og kundeservicekvalitet.' },
      application: {
        status: 'referansesjekk', score: 79,
        notes: 'Lovende lederprofil med sterk driftserfaring. Avklar erfaring med utviklingssamtaler og kvalitetscoaching i kundeservice.',
        coverLetterText: 'Jeg har ledet travle butikkteam i fem år og søker nå en rolle der jeg kan bruke erfaringen min med drift, mennesker og kundereise i en mer digital kundeservicehverdag. Jeg er vant til å planlegge kapasitet, følge opp mål og være tett på medarbeidere når tempoet øker. I min nåværende rolle har jeg brukt salgstall, kundetilbakemeldinger og bemanningsdata til å endre skiftplaner og opplæring. Jeg har ikke jobbet i et kundesenter tidligere, men vet hvor viktig det er at medarbeiderne forstår både hvorfor og hvordan de skal prioritere. Jeg ser frem til å lære bransjen og bidra med struktur og god energi.',
        responses: {
          'Hvor mange års erfaring har du med ledelse eller operativ teamkoordinering?': 5,
          'Hvor mange medarbeidere har du hatt direkte eller operativt ansvar for?': '13–25',
          'Hvilke områder har du fulgt opp gjennom nøkkeltall?': ['Kundetilfredshet', 'Produktivitet', 'Fravær og bemanning', 'Kvalitet'],
          'Beskriv et forbedringstiltak du har gjennomført sammen med et team.': 'Kundetilbakemeldinger viste at køen ved retur ofte ble lang på ettermiddagen. Jeg involverte medarbeiderne i å teste en ny rollefordeling og kortere opplæring i returrutinen. Vi fulgte ventetid og tilbakemeldinger hver uke, og etter seks uker hadde vi redusert gjennomsnittlig ventetid betydelig.',
          'Når kan du tidligst begynne?': 'Innen 1 måned',
        },
        criterionScores: [8, 9, 8, 8, 7],
        evidence: ['Fem år med direkte teamledelse i et miljø med mange kundemøter.', 'Sterk erfaring med bemanning, skift og operativ prioritering.', 'Følger kundetilfredshet, kvalitet, produktivitet og bemanning systematisk.', 'Testet og evaluerte ny arbeidsflyt sammen med teamet.', 'Overførbar kundeerfaring, men begrenset direkte erfaring fra kundesenter.'],
      },
      inbox: { unreadCount: 0, messages: [
        { direction: 'outbound', subject: 'Oppfølging etter søknaden', bodyText: 'Hei Tobias! Vi vil gjerne høre mer om hvordan du jobber med medarbeiderutvikling og tilbakemeldinger i en travel hverdag.', daysAgo: 3 },
        { direction: 'inbound', subject: 'Re: Oppfølging etter søknaden', bodyText: 'Hei! Det utdyper jeg gjerne. Jeg kan forberede et konkret eksempel på hvordan jeg har fulgt opp en medarbeider som trengte støtte.', daysAgo: 1 },
      ] },
    },
  ],
  [
    {
      candidate: { firstName: 'Camilla', lastName: 'Sæther', email: 'camilla.sather@example.com', phone: '+47 918 41 390', gender: 'female', quickNotes: 'Senior kvalitetsrådgiver med bred metodekompetanse, svært sterke kalibreringsrutiner og konkret erfaring med varig forbedring.' },
      application: {
        status: 'interview', score: 92,
        notes: 'Svært sterk fagprofil. Be om arbeidsprøve på kalibrering og prioritering av forbedringstiltak på tvers av kanaler.',
        coverLetterText: 'Jeg søker rollen som fagansvarlig kvalitet fordi god kvalitetsutvikling må oppleves som hjelp i hverdagen, ikke som kontroll på avstand. De siste åtte årene har jeg jobbet i kundeservice og analyse, med ansvar for kvalitetssystem, kalibrering, coaching og forbedringsportefølje. Jeg har etablert felles vurderingspraksis på tvers av kanaler og ledere ved å bruke konkrete saker, tydelige prinsipper og regelmessig oppfølging av variasjon. I min nåværende rolle reduserte vi gjentatte kvalitetsavvik gjennom kombinasjonen av årsaksanalyse, korte læringsøkter og endringer i kunnskapsbasen. Jeg ønsker å bidra med faglig trygghet, nysgjerrighet og god forankring hos dem som skal bruke innsikten.',
        responses: {
          'Hvor mange års erfaring har du med kvalitetsarbeid, fagutvikling eller prosessforbedring?': 8,
          'Hvilke kvalitetsmetoder har du praktisk erfaring med?': ['Kalibrering', 'Stikkprøvekontroll', 'Årsaksanalyse', 'Prosesskartlegging', 'Kvalitetscoaching', 'Effektmåling'],
          'Beskriv hvordan du har brukt kvalitetsinnsikt til å skape en varig forbedring.': 'Vi fant gjennom analyser at kundene fikk ulike svar på samme spørsmål i tre kanaler. Jeg kartla årsakene sammen med rådgivere og produkteiere, etablerte en felles beslutningslogg og testet nye artikler og coachingsamtaler. Vi fulgte avvik, gjenkontakt og kundetilbakemelding i tre måneder. Avvikene falt med 38 prosent, og praksisen ble innarbeidet i opplæring og månedsrapportering.',
          'Hvordan ville du sikret at flere ledere vurderer samme kundedialog mest mulig likt?': 'Jeg ville definert få og observerbare kriterier, valgt representative kundedialoger og latt lederne vurdere dem hver for seg før felles samtale. Uenighet skal dokumenteres som beslutninger og brukes til å forbedre veiledningen. Deretter ville jeg målt variasjon per kriterium over tid, ikke bare en samlet score.',
        },
        criterionScores: [10, 10, 9, 9, 9],
        evidence: ['Åtte års relevant kvalitets- og forbedringserfaring med hele metodebredden.', 'Fulgte en tverrkanalsak fra analyse til varig innarbeidet praksis og målte 38 prosent færre avvik.', 'Gjør innsikt konkret gjennom coaching, artikler og korte læringsøkter.', 'Har en tydelig, inkluderende metode for forankring og konsistent lederpraksis.', 'Forstår samspillet mellom kanal, kunnskapsbase, rutiner og kundens gjenkontakt.'],
      },
      inbox: { unreadCount: 1, messages: [
        { direction: 'outbound', subject: 'Invitasjon til faglig arbeidsprøve', bodyText: 'Hei Camilla! Profilen din er svært relevant. Vi vil gjerne invitere deg til en kort faglig arbeidsprøve og påfølgende samtale om kalibrering.', daysAgo: 3 },
        { direction: 'inbound', subject: 'Re: Invitasjon til faglig arbeidsprøve', bodyText: 'Hei, takk for invitasjonen. Jeg ser frem til oppgaven og kan gjerne vise hvordan jeg ville gjort vurderingskriterier praktiske for ledere.', daysAgo: 1 },
      ] },
      interview: { title: 'Faglig intervju – kvalitet', type: 'technical', status: 'scheduled', daysFromNow: 6, duration: 60, location: 'Microsoft Teams', notes: 'Arbeidsprøve: kalibrer tre anonymiserte kundedialoger og prioriter et forbedringstiltak.', candidateResponse: 'accepted', interviewers: ['Ida Nilsen', 'Nora Strand'] },
    },
    {
      candidate: { firstName: 'Petter', lastName: 'Dahl', email: 'petter.dahl@example.com', phone: '+47 919 68 125', gender: 'male', quickNotes: 'Fagansvarlig i kundesenter med god coaching- og driftsforståelse. Har relevant erfaring, men trenger å utdype metode og effektmåling.' },
      application: {
        status: 'arbeidsprove', score: 81,
        notes: 'God og relevant kandidat. Be om konkrete eksempler på måleopplegg og påvirkning uten formelt personalansvar.',
        coverLetterText: 'Jeg har jobbet med fagstøtte og kvalitet i kundesenter i fire år, etter flere år som rådgiver. Det jeg liker best er å oversette det vi ser i kundedialoger til små, gjennomførbare grep som hjelper medarbeiderne i neste samtale. Jeg har ledet kalibreringer, bygget opp korte fagøkter og samarbeidet tett med teamledere om kvalitet og opplæring. Jeg ønsker nå en rolle med et bredere ansvar for å analysere mønstre og bygge en forbedringskultur på tvers av team. Jeg er opptatt av å få med meg folk i endring og av å vise hvorfor et nytt tiltak faktisk er nyttig for både kunden og rådgiveren.',
        responses: {
          'Hvor mange års erfaring har du med kvalitetsarbeid, fagutvikling eller prosessforbedring?': 4,
          'Hvilke kvalitetsmetoder har du praktisk erfaring med?': ['Kalibrering', 'Stikkprøvekontroll', 'Årsaksanalyse', 'Kvalitetscoaching', 'Effektmåling'],
          'Beskriv hvordan du har brukt kvalitetsinnsikt til å skape en varig forbedring.': 'Stikkprøver viste at mange rådgivere avsluttet samtaler uten å avtale tydelig neste steg. Jeg gjennomførte kalibrering med teamlederne, laget en enkel samtalesjekk og brukte ti minutter i ukentlige fagmøter på øving. Etter to måneder målte vi færre gjenkontakter i sakstypen og gjorde sjekken til del av opplæringen.',
          'Hvordan ville du sikret at flere ledere vurderer samme kundedialog mest mulig likt?': 'Jeg ville laget et felles utvalg av anonymiserte samtaler, sørget for at kriteriene har konkrete eksempler og samlet lederne til korte, faste kalibreringer. Når vi er uenige, må vi skrive ned hva som veier tyngst slik at læringen er tilgjengelig neste gang.',
        },
        criterionScores: [8, 8, 9, 8, 8],
        evidence: ['Fire år med fagstøtte, kvalitet og coaching direkte i kundesenter.', 'Brukte stikkprøver og kalibrering til et tiltak som ble forankret i opplæringen.', 'Sterke og konkrete eksempler på læring i små, praktiske fagøkter.', 'Erfaring med å påvirke teamledere uten eget personalansvar.', 'God forståelse for neste steg, gjenkontakt og kundeopplevelse i drift.'],
      },
      inbox: { unreadCount: 0, messages: [
        { direction: 'outbound', subject: 'Takk for søknaden din', bodyText: 'Hei Petter! Takk for en svært relevant søknad. Vi går gjennom kandidatene mens vi ferdigstiller stillingen og kommer gjerne tilbake med oppfølgingsspørsmål.', daysAgo: 4 },
        { direction: 'inbound', subject: 'Re: Takk for søknaden din', bodyText: 'Hei! Takk for oppdateringen. Jeg svarer gjerne mer konkret på hvordan jeg har målt effekten av faglige tiltak.', daysAgo: 2 },
      ] },
    },
  ],
]

/**
 * Søkere til de to nye stillingene: interne søkere på fagkoordinatorrollen,
 * som følger stillingens egen pipeline, og lærlingsøkere som viser at de
 * egendefinerte stegene «Telefonscreening» og «Arbeidsprøve» er i bruk.
 */
const NEW_FEATURE_NORWEGIAN_DEMO_APPLICANTS: NorwegianDemoApplicant[][] = [
  // ── Fagkoordinator kundeservice (intern utlysning, egen pipeline) ──
  [
    {
      candidate: {
        firstName: 'Vilde', lastName: 'Kirkeby', email: 'vilde.kirkeby@example.com', phone: '+47 930 11 274', gender: 'female',
        quickNotes: 'Intern søker, 26 måneder i Team Sør. Den kollegene allerede går til når en faktureringssak låser seg.',
      },
      application: {
        status: 'interview-2', score: 92,
        notes: 'Klart sterkest på fagcasen. Panelintervju satt opp med teamleder og fagansvarlig. Avklar hvordan hun vil holde av tid til egne saker.',
        coverLetterText: 'Jeg søker fordi jeg allerede bruker en god del av vakten på å hjelpe kolleger, og jeg vil gjerne gjøre det ordentlig i stedet for på si. De to årene her har jeg lært faktureringsområdet godt, og jeg har skrevet om fire hjelpetekster som ga tydelig færre oppfølgingsspørsmål. Jeg har lyst til å ta mer ansvar for at det vi lærer av én sak faktisk endrer hvordan vi løser den neste, uten å miste kontakten med kundesamtalene selv.',
        responses: {
          'Hvor mange måneder har du vært ansatt hos oss?': 26,
          'Hvilket team jobber du i i dag?': 'Team Sør',
          'Hvilke fagområder kjenner du best?': ['Faktura og betaling', 'Avtaler og oppsigelse'],
          'Beskriv en rutine eller hjelpetekst du har foreslått endret, og hva som skjedde.': 'Hjelpeteksten om delbetaling forutsatte at kunden allerede hadde logget inn. Jeg foreslo å skrive den om med innloggingssteget først og eksempel på hva skjermen faktisk viser. Etter endringen falt oppfølgingsspørsmålene på det temaet merkbart, og teksten brukes nå som mal for tre andre artikler.',
          'Hvordan vil du prioritere når en kollega står fast og du selv har en kunde på tråden?': 'Kunden på tråden går først, men kollegaen skal vite at jeg har sett henvendelsen. Jeg svarer med en gang at jeg er opptatt og omtrent hvor lenge, slik at hun kan velge å spørre noen andre. Er saken hastende for en kunde hos kollegaen, ber jeg om at den løftes til fagansvarlig framfor å vente på meg.',
          'Har du informert nærmeste leder om at du søker?': 'Ja',
        },
        criterionScores: [10, 10, 9, 9, 9],
        evidence: [
          'To år med stabil kvalitetsscore innenfor faktura og avtaler, uten svake perioder.',
          'Beskriver konkret hvordan hun hjelper uten å overta saken fra kollegaen som eier den.',
          'Har skrevet om fire hjelpetekster, med målbar effekt på oppfølgingsspørsmål.',
          'Har en gjennomtenkt regel for avbrudd som ivaretar både kunden og kollegaen.',
          'Forankrer forslag i det kollegene faktisk møter, ikke i egne preferanser.',
        ],
      },
      inbox: {
        unreadCount: 0,
        messages: [
          { direction: 'outbound', subject: 'Intern søknad – neste steg', bodyText: 'Hei Vilde! Takk for en veldig god fagcase. Vi vil gjerne ta deg videre til panelintervju med teamleder og fagansvarlig.', daysAgo: 5 },
          { direction: 'inbound', subject: 'Re: Intern søknad – neste steg', bodyText: 'Hei! Så hyggelig. Jeg stiller gjerne. Skal jeg forberede noe spesielt fra casen, eller tar vi den derfra?', daysAgo: 4 },
          { direction: 'outbound', subject: 'Re: Intern søknad – neste steg', bodyText: 'Vi tar utgangspunkt i casen, så du trenger ikke forberede noe utover å tenke gjennom hvordan du ville forankret forslaget i teamet.', daysAgo: 4 },
        ],
      },
      interview: {
        title: 'Panelintervju – fagkoordinator', type: 'panel', status: 'scheduled', daysFromNow: 4, duration: 60,
        location: 'Møterom Fjorden, Storgata 1', notes: 'Gå gjennom fagcasen og hvordan hun vil balansere egne saker mot faglig støtte.',
        candidateResponse: 'accepted', interviewers: ['Nora Strand', 'Ida Nilsen'],
      },
    },
    {
      candidate: {
        firstName: 'Kristoffer', lastName: 'Bråten', email: 'kristoffer.braten@example.com', phone: '+47 931 26 508', gender: 'male',
        quickNotes: 'Intern søker fra kveld og helg, 19 måneder. Solid på teknisk feilsøking, mindre erfaring med å skrive rutiner.',
      },
      application: {
        status: 'fagkoordinator-fagcase', score: 78,
        notes: 'God fagforståelse og tydelig motivasjon. Fagcasen sendt ut; se særlig på hvordan han begrunner en endring skriftlig.',
        coverLetterText: 'På kveld og helg er vi færre, og man må ofte ta avgjørelser uten å kunne spørre noen. Det har gjort meg trygg på teknisk feilsøking og på å si tydelig fra når noe ikke lar seg løse i kveld. Jeg har lyst til å bruke den erfaringen til å hjelpe flere enn dem som tilfeldigvis sitter på samme vakt som meg. Jeg har mindre erfaring med å skrive rutiner enn med å bruke dem, men det er nettopp det jeg ønsker å lære i denne rollen.',
        responses: {
          'Hvor mange måneder har du vært ansatt hos oss?': 19,
          'Hvilket team jobber du i i dag?': 'Kveld og helg',
          'Hvilke fagområder kjenner du best?': ['Teknisk feilsøking', 'Leveranse og logistikk'],
          'Beskriv en rutine eller hjelpetekst du har foreslått endret, og hva som skjedde.': 'Jeg meldte fra om at feilsøkingsrutinen for app-innlogging manglet steget der man sjekker om kunden har to kontoer. Forslaget ble ikke gjennomført, men vi la det inn som et punkt i vaktoverleveringen i stedet, og det fanget opp flere saker.',
          'Hvordan vil du prioritere når en kollega står fast og du selv har en kunde på tråden?': 'Jeg fullfører samtalen først. På kveldsvakt er vi vant til at man må vente litt på hverandre, så vi har en egen kanal der man skriver hva man står fast på, slik at den som blir ledig først kan ta det.',
          'Har du informert nærmeste leder om at du søker?': 'Ja',
        },
        criterionScores: [8, 8, 6, 8, 7],
        evidence: [
          'Trygg på teknisk feilsøking og vant til å avgjøre saker uten støtte tilgjengelig.',
          'Blir brukt som ressurs på kveldsvaktene, men i et lite miljø med færre kolleger.',
          'Har meldt fra om en mangel i en rutine, men ikke selv skrevet om teksten.',
          'Har en fungerende praksis for avbrudd, tilpasset et team med lav bemanning.',
          'Motivert for å lære rutinearbeid; forbedringsforslaget ble løst på annet vis.',
        ],
      },
      inbox: {
        unreadCount: 1,
        messages: [
          { direction: 'outbound', subject: 'Fagcase – fagkoordinator', bodyText: 'Hei Kristoffer! Her er fagcasen. Den bygger på tre reelle saker fra i høst. Du får en uke på deg, og den skal ikke ta mer enn et par timer.', daysAgo: 4 },
          { direction: 'inbound', subject: 'Re: Fagcase – fagkoordinator', bodyText: 'Hei! Mottatt. Jeg leverer i løpet av helgen. Er det greit at jeg svarer i punktform, eller vil dere ha sammenhengende tekst?', daysAgo: 2 },
        ],
      },
    },
    {
      candidate: {
        firstName: 'Marte', lastName: 'Gulbrandsen', email: 'marte.gulbrandsen@example.com', phone: '+47 932 47 819', gender: 'female',
        quickNotes: 'Intern søker med 8 måneder ansiennitet. Under kravet på tolv måneder; oppfordret til å søke ved neste utlysning.',
      },
      application: {
        status: 'rejected', score: 54,
        notes: 'Motivert og faglig nysgjerrig, men har vært hos oss i åtte måneder og oppfyller ikke ansiennitetskravet. Avtalt fagsamtale med fagansvarlig som alternativ.',
        coverLetterText: 'Jeg vet at jeg har vært her kortere enn dere ber om, men jeg søker likevel fordi jeg vil vise at jeg mener alvor med å utvikle meg her. Jeg har lest meg opp på rutinene utover det som kreves, og jeg har begynt å notere ned spørsmål som går igjen på vaktene mine. Om det ikke blir denne gangen, tar jeg gjerne imot tilbakemelding på hva jeg bør ha gjort før neste utlysning.',
        responses: {
          'Hvor mange måneder har du vært ansatt hos oss?': 8,
          'Hvilket team jobber du i i dag?': 'Team Vest',
          'Hvilke fagområder kjenner du best?': ['Klage og reklamasjon'],
          'Beskriv en rutine eller hjelpetekst du har foreslått endret, og hva som skjedde.': 'Jeg har ikke foreslått en endring formelt ennå, men jeg har samlet en liste over formuleringer i reklamasjonsmalen som ofte gir oppfølgingsspørsmål, og planlegger å ta den med fagansvarlig.',
          'Hvordan vil du prioritere når en kollega står fast og du selv har en kunde på tråden?': 'Kunden først. Jeg ville skrevet til kollegaen etterpå og spurt om saken fortsatt sto fast.',
          'Har du informert nærmeste leder om at du søker?': 'Ja',
        },
        criterionScores: [6, 5, 4, 6, 8],
        evidence: [
          'Åtte måneder i rollen; for kort til å vise stabile resultater over tid.',
          'Ikke etablert som rådgiver for kolleger ennå, men er tydelig faglig interessert.',
          'Har samlet observasjoner om reklamasjonsmalen, men ikke foreslått en endring.',
          'Fornuftig prioriteringsregel, uten erfaring fra mange samtidige avbrudd.',
          'Sterk læringsvilje og eksplisitt ønske om tilbakemelding til neste gang.',
        ],
      },
      inbox: {
        unreadCount: 0,
        messages: [
          { direction: 'outbound', subject: 'Svar på intern søknad', bodyText: 'Hei Marte! Takk for at du søkte. Denne gangen går vi videre med kandidater som har vært hos oss over tolv måneder, som var et krav i utlysningen. Vi vil veldig gjerne at du søker neste gang.', daysAgo: 6 },
          { direction: 'inbound', subject: 'Re: Svar på intern søknad', bodyText: 'Hei! Takk for raskt og tydelig svar. Jeg tar gjerne den fagsamtalen dere nevnte, så vet jeg hva jeg skal jobbe med frem til neste utlysning.', daysAgo: 5 },
          { direction: 'outbound', subject: 'Re: Svar på intern søknad', bodyText: 'Så bra. Fagansvarlig tar kontakt for å avtale tid i løpet av neste uke.', daysAgo: 5 },
        ],
      },
    },
  ],
  // ── Lærling kundeservice ──
  [
    {
      candidate: {
        firstName: 'Sander', lastName: 'Lie', email: 'sander.lie@example.com', phone: '+47 933 58 120', gender: 'male',
        quickNotes: 'Vg2 salg og service, jobbet halvannet år på kino ved siden av skolen. Svært god på å møte utålmodige folk.',
      },
      application: {
        status: 'arbeidsprove', score: 88,
        notes: 'Beste søkeren så langt. Arbeidsprøve satt opp sammen med fadder i Team Nord. Nesten null fravær siste år.',
        coverLetterText: 'Jeg har jobbet på kino ved siden av skolen i halvannet år, og det er der jeg har lært mest om folk. Når en film er utsolgt og køen er lang, hjelper det ikke å beklage, du må finne noe å tilby. Jeg vil ta fagbrev fordi jeg har lyst til å bli ordentlig god til dette, ikke bare ha en jobb ved siden av skolen. Jeg er ikke redd for å si at jeg ikke vet, og jeg spør heller en gang for mye enn å gjette.',
        responses: {
          'Hvilket utdanningsløp har du fullført eller fullfører i år?': 'Vg2 salg, service og reiseliv',
          'Fortell om en gang du hjalp noen som var frustrert eller hadde det travelt.': 'En familie kom for sent til en film de hadde kjøpt billetter til, og faren var ganske irritert. Jeg kunne ikke gi pengene tilbake, men jeg sjekket at samme film gikk to timer senere og flyttet billettene dit. Han ble rolig med en gang han skjønte at jeg faktisk prøvde å finne en løsning.',
          'Hvorfor har du lyst til å ta fagbrev i salg og service?': 'Fordi jeg trives best når dagen er uforutsigbar og jeg får snakke med mange forskjellige. Jeg vil ha et fagbrev som viser at jeg kan det ordentlig, og som jeg kan bygge videre på hvis jeg vil ta mer utdanning senere.',
          'Har du hatt deltidsjobb eller praksis tidligere?': 'Ja, både og',
          'Jeg kan møte til opplæring fra midten av august.': true,
        },
        criterionScores: [9, 10, 8, 9, 9],
        evidence: [
          'Egen og konkret begrunnelse for fagbrevet, ikke en generell formulering.',
          'Beskriver et reelt kundemøte der han fant en løsning i stedet for å beklage.',
          'Svarene er godt skrevet, sammenhengende og tydelig hans egne.',
          'Halvannet år i fast deltidsjobb ved siden av skolen, med lavt fravær.',
          'Sier eksplisitt at han heller spør en gang for mye enn å gjette.',
        ],
      },
      inbox: {
        unreadCount: 0,
        messages: [
          { direction: 'outbound', subject: 'Invitasjon til arbeidsprøve', bodyText: 'Hei Sander! Takk for en veldig god søknad. Vi vil gjerne invitere deg til en arbeidsprøve, der du sitter sammen med en fadder en formiddag og prøver deg på ekte henvendelser.', daysAgo: 4 },
          { direction: 'inbound', subject: 'Re: Invitasjon til arbeidsprøve', bodyText: 'Hei! Ja, det vil jeg veldig gjerne. Er det noe jeg burde lese på forhånd, eller skal jeg bare komme?', daysAgo: 3 },
          { direction: 'outbound', subject: 'Re: Invitasjon til arbeidsprøve', bodyText: 'Bare kom. Poenget er å se hvordan du lærer underveis, ikke hva du kan fra før.', daysAgo: 3 },
        ],
      },
    },
    {
      candidate: {
        firstName: 'Amina', lastName: 'Osman', email: 'amina.osman@example.com', phone: '+47 934 69 431', gender: 'female',
        quickNotes: 'Vg2 salg og service med praksis fra apotek. Ingen deltidsjobb ennå, men svært gode tilbakemeldinger fra praksisplassen.',
      },
      application: {
        status: 'telefonscreening', score: 81,
        notes: 'Sterk på skriftlig norsk og tydelig motivert. Telefonsamtale satt opp for å høre hvordan hun snakker med kunder, siden hun ikke har hatt kundejobb.',
        coverLetterText: 'I praksisperioden på apoteket lærte jeg at folk som spør om noe helserelatert ofte er redde, ikke sinte, selv om det kan høres sånn ut. Jeg lærte å svare rolig og å hente en av de ansatte når spørsmålet var utenfor det jeg kunne. Jeg har ikke hatt deltidsjobb, fordi jeg har hjulpet mye hjemme, men jeg har veldig lyst til å komme i gang i en jobb der jeg får lære et fag ordentlig. Jeg snakker norsk, somali og engelsk.',
        responses: {
          'Hvilket utdanningsløp har du fullført eller fullfører i år?': 'Vg2 salg, service og reiseliv',
          'Fortell om en gang du hjalp noen som var frustrert eller hadde det travelt.': 'En eldre kunde på apoteket forsto ikke hvorfor resepten ikke lå inne. Han hevet stemmen, men jeg tror han mest var redd for å bli stående uten medisinen. Jeg forklarte rolig hva jeg kunne sjekke, hentet farmasøyten, og ble stående hos ham til det var løst.',
          'Hvorfor har du lyst til å ta fagbrev i salg og service?': 'Jeg vil ha en utdanning som gir meg jobb med en gang, og som handler om å snakke med folk. Jeg vil også ha et fagbrev fordi det er noe som teller, uansett hvor jeg søker senere.',
          'Har du hatt deltidsjobb eller praksis tidligere?': 'Ja, praksis gjennom skolen',
          'Jeg kan møte til opplæring fra midten av august.': true,
        },
        criterionScores: [9, 9, 9, 6, 8],
        evidence: [
          'Tydelig begrunnelse for fagbrevet, både som yrkesvei og som formell kompetanse.',
          'Forstår at en hevet stemme ofte er uro, og beskriver hvordan hun møtte det.',
          'Skriver klart og presist, med god setningsbygging og relevant innhold.',
          'Kun praksis gjennom skolen; ingen dokumentert arbeidserfaring ennå.',
          'Hentet farmasøyt da spørsmålet gikk utover eget ansvar, uten å nøle.',
        ],
      },
      inbox: {
        unreadCount: 1,
        messages: [
          { direction: 'outbound', subject: 'Kort telefonsamtale om lærlingplassen', bodyText: 'Hei Amina! Takk for søknaden. Vi ringer alle søkere for en kort prat. Passer det at vi ringer deg i løpet av de neste dagene?', daysAgo: 3 },
          { direction: 'inbound', subject: 'Re: Kort telefonsamtale om lærlingplassen', bodyText: 'Hei! Ja, det passer fint. Jeg er ledig etter klokka 15 alle hverdager. Takk for at dere tar kontakt.', daysAgo: 2 },
        ],
      },
    },
    {
      candidate: {
        firstName: 'Jakob', lastName: 'Fredriksen', email: 'jakob.fredriksen@example.com', phone: '+47 935 70 246', gender: 'male',
        quickNotes: 'Nylig innsendt søknad fra studiespesialisering. Ikke vurdert ennå; skal gjennom første gjennomgang på fredag.',
      },
      application: {
        status: 'new', score: 64,
        notes: 'Ikke gjennomgått manuelt ennå. Kommer fra studiespesialisering, som betyr at kryssløpet må avklares med opplæringskontoret før vi går videre.',
        coverLetterText: 'Jeg går studiespesialisering, men har funnet ut at jeg ikke vil rett videre på universitetet. Jeg har spilt håndball på samme lag i syv år og hatt ansvar for å ringe rundt til foreldre når kamper flyttes, noe som har lært meg mer om å ta telefonen enn skolen har. Jeg vet at jeg må avklare kryssløp for å kunne ta fagbrev, og jeg har allerede snakket med rådgiveren min om det. Jeg håper dere vurderer søknaden min likevel.',
        responses: {
          'Hvilket utdanningsløp har du fullført eller fullfører i år?': 'Studiespesialisering',
          'Fortell om en gang du hjalp noen som var frustrert eller hadde det travelt.': 'En far ble ganske sur da jeg ringte om at kampen var flyttet for tredje gang. Jeg beklaget ikke bare, men fortalte hvorfor hallen var opptatt og hva vi gjorde for å slippe flere endringer. Han roet seg da han skjønte at det ikke var tilfeldig rot.',
          'Hvorfor har du lyst til å ta fagbrev i salg og service?': 'Jeg vil jobbe med mennesker og komme i gang med noe ordentlig. Jeg tror jeg lærer bedre ved å gjøre enn ved å lese.',
          'Har du hatt deltidsjobb eller praksis tidligere?': 'Nei, ikke ennå',
          'Jeg kan møte til opplæring fra midten av august.': true,
        },
        criterionScores: [7, 7, 7, 5, 6],
        evidence: [
          'Reell begrunnelse for å bytte retning, men lite konkret om selve faget.',
          'Eksempelet fra håndballen viser at han tåler å ta en ubehagelig telefon.',
          'Skriver greit og forståelig, uten at svarene går særlig i dybden.',
          'Ingen arbeidserfaring eller praksis; sju år i samme lag teller som stabilitet.',
          'Har selv tatt initiativ til å avklare kryssløp med rådgiver før han søkte.',
        ],
      },
      inbox: {
        unreadCount: 1,
        messages: [
          { direction: 'outbound', subject: 'Vi har mottatt søknaden din', bodyText: 'Hei Jakob! Takk for søknaden til lærlingplassen. Vi går gjennom alle søknader etter fristen og gir deg beskjed uansett utfall.', daysAgo: 2 },
          { direction: 'inbound', subject: 'Re: Vi har mottatt søknaden din', bodyText: 'Hei! Takk. Jeg vil bare nevne at rådgiveren min sier kryssløp går fint, hvis det er noe dere lurer på.', daysAgo: 1 },
        ],
      },
    },
  ],
]

export const NORWEGIAN_DEMO_APPLICANTS: NorwegianDemoApplicant[][] = [
  ...BASE_NORWEGIAN_DEMO_APPLICANTS.map((applicants, jobIndex) => [
    ...applicants,
    ...(ADDITIONAL_NORWEGIAN_DEMO_APPLICANTS[jobIndex] ?? []),
  ]),
  // Rekkefølgen må følge NORWEGIAN_DEMO_JOBS: én liste per stilling.
  ...NEW_FEATURE_NORWEGIAN_DEMO_APPLICANTS,
]
