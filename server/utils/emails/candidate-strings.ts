/**
 * Copy for the emails Reqcore writes to candidates on an organization's behalf.
 *
 * Separate from `i18n/locales/*.json` on purpose. Those are UI strings resolved
 * from a request locale; these are sent from cron jobs and webhooks where there
 * is no request and no browser, and they are addressed to someone who never
 * chose a UI language. The language comes from the organization's content
 * language instead — see shared/content-language.ts.
 *
 * Two of these carry legal mechanisms rather than product copy:
 *
 *  - the referral invite is the GDPR art. 14 notice, delivered at the only
 *    moment it can be delivered usefully;
 *  - the talent-bank reminder carries the art. 7(3) withdrawal link.
 *
 * Art. 12(1) requires both "in a concise, transparent, intelligible and easily
 * accessible form, using clear and plain language", which Datatilsynet reads as
 * the data subject's own language. An English withdrawal mechanism sent to a
 * Norwegian applicant is weaker than the same text in Norwegian, so the copy
 * below is translated rather than templated over an English skeleton — the
 * wording of a consent withdrawal does not survive word-for-word substitution.
 */
import type { ContentLanguage } from '../../../shared/content-language'
import { DEFAULT_CONTENT_LANGUAGE, CONTENT_LANGUAGE_TAGS } from '../../../shared/content-language'

export interface CandidateEmailStrings {
  /** Shared chrome. */
  layoutFooter: string
  /** Signature line at the foot of the plain-text alternative. */
  signOff: string

  referralPortal: {
    subject: (org: string) => string
    heading: string
    greeting: (firstName: string, org: string) => string
    body: string
    cta: string
    note: string
    noteShort: string
  }

  referralInvite: {
    subjectWithRole: (referrer: string, jobTitle: string) => string
    subjectNoRole: (referrer: string, org: string) => string
    title: (referrer: string) => string
    heading: string
    /** "…referred you **for the X role at Y**" / "**to Y**" — the tail of the sentence. */
    forRole: (jobTitle: string, org: string) => string
    forOrg: (org: string) => string
    /** `roleLine` is one of the two above, already escaped/marked up. */
    referredYou: (firstName: string, referrer: string, roleLine: string) => string
    nothingSubmitted: (org: string) => string
    ctaWithRole: string
    ctaNoRole: string
    note: string
  }

  talentBankConfirmation: {
    subject: (org: string) => string
    title: string
    heading: string
    youAsked: (firstName: string, jobTitle: string, org: string) => string
    keptUntil: (until: string) => string
    withdrawAnyTime: string
    cta: string
    note: string
  }

  talentBankReminder: {
    subject: (org: string) => string
    title: string
    heading: (org: string) => string
    periodEnds: (firstName: string, org: string, until: string) => string
    renewOrLapse: (months: number) => string
    cta: (months: number) => string
    note: string
  }

  candidateMessage: {
    replyTo: (senderName: string) => string
    replyGeneric: string
  }

  interviewInvitation: {
    respondPrompt: string
    respondCta: string
    respondTextLabel: string
    sentVia: (org: string) => string
    /** Placeholder for an unfilled `{{interviewLocation}}` / `{{interviewers}}`. */
    toBeConfirmed: string
  }

  applicationReceived: {
    subject: (jobTitle: string, org: string) => string
    title: string
    heading: string
    received: (firstName: string, jobTitle: string, org: string) => string
    canUpdate: string
    /** The same line for a grants workspace: no CV, no position, no recruiter. */
    canUpdateGrants?: string
    cta: string
    note: string
  }

  applicationLinks: {
    subject: string
    title: string
    heading: string
    intro: (firstName: string) => string
    /** One line per application; the link follows it. */
    item: (jobTitle: string, org: string) => string
    cta: string
    note: string
  }
  applicationDraft: {
    subject: (jobTitle: string) => string
    title: string
    heading: string
    saved: (jobTitle: string, org: string) => string
    howToContinue: string
    cta: string
    note: string
    reminderSubject: (jobTitle: string) => string
    reminderHeading: string
    reminderBody: (jobTitle: string, org: string, deadline: string) => string
  }
}

const en: CandidateEmailStrings = {
  layoutFooter: 'Sent by Reqcore &mdash; Open-source applicant tracking',
  signOff: '— Reqcore',

  referralPortal: {
    subject: (org) => `Refer someone to ${org}`,
    heading: 'Know someone who should work here?',
    greeting: (firstName, org) => `Hi ${firstName} — ${org} is asking the team for referrals.`,
    body: 'Your personal referral page lists the open roles, gives you a link you can share, '
      + 'and shows you where everyone you referred has got to.',
    cta: 'Open my referral page',
    note: 'This link is personal to you — anyone who opens it can refer people in your name, so please don\'t forward it.',
    noteShort: 'This link is personal to you — please don\'t forward it.',
  },

  referralInvite: {
    subjectWithRole: (referrer, jobTitle) => `${referrer} thinks you'd be a good fit for ${jobTitle}`,
    subjectNoRole: (referrer, org) => `${referrer} referred you to ${org}`,
    title: (referrer) => `${referrer} referred you`,
    heading: 'You have been referred',
    forRole: (jobTitle, org) => `for the ${jobTitle} role at ${org}`,
    forOrg: (org) => `to ${org}`,
    referredYou: (firstName, referrer, roleLine) => `Hi ${firstName} — ${referrer} referred you ${roleLine}.`,
    nothingSubmitted: (org) => `Nothing has been submitted on your behalf — ${org} only has your name and `
      + 'this email address. Use the link below if you\'d like to apply.',
    ctaWithRole: 'See the role and apply',
    ctaNoRole: 'See open roles',
    note: 'If this is not for you, ignore this email and nothing further happens.',
  },

  talentBankConfirmation: {
    subject: (org) => `${org} will keep your application on file`,
    title: 'Your application is on file',
    heading: 'Thanks — you are on file',
    youAsked: (firstName, jobTitle, org) => `Hi ${firstName} — when you applied for ${jobTitle} `
      + `you asked ${org} to keep your application for similar roles.`,
    keptUntil: (until) => `They will keep it until ${until}, and may contact you if a role comes up `
      + 'that fits. A reminder goes out before that date so you can choose whether to stay on file.',
    withdrawAnyTime: 'You can withdraw at any time with the link below. Withdrawing removes you from '
      + 'their talent bank; it does not affect the application you already sent.',
    cta: 'Manage or withdraw',
    note: 'This link is personal to you — anyone with it can change your choice, so please do not forward it.',
  },

  talentBankReminder: {
    subject: (org) => `Stay on file with ${org}?`,
    title: 'Your on-file period is ending',
    heading: (org) => `Stay on file with ${org}?`,
    periodEnds: (firstName, org, until) => `Hi ${firstName} — you asked ${org} to keep your application `
      + `on file for future roles. That period ends on ${until}.`,
    renewOrLapse: (months) => `If you would like to stay in their talent bank for another ${months} months, `
      + 'use the link below. If you do nothing, your details are removed from the bank on that date.',
    cta: (months) => `Keep me on file for ${months} more months`,
    note: 'The same link lets you withdraw now instead. It is personal to you — please do not forward it.',
  },

  candidateMessage: {
    replyTo: (senderName) => `Reply directly to this email to respond to ${senderName}.`,
    replyGeneric: 'Reply directly to this email to continue the conversation.',
  },

  interviewInvitation: {
    respondPrompt: 'Please respond to this invitation',
    respondCta: 'Respond to invitation',
    respondTextLabel: 'Respond to invitation',
    sentVia: (org) => `Sent by ${org} via Reqcore`,
    toBeConfirmed: 'To be confirmed',
  },

  applicationReceived: {
    subject: (jobTitle, org) => `We received your application for ${jobTitle} at ${org}`,
    title: 'Application received',
    heading: 'Thanks — your application is in',
    received: (firstName, jobTitle, org) => `Hi ${firstName} — ${org} has received your application for ${jobTitle}.`,
    canUpdate: 'Need to change something? You can update your CV, your answers and your contact details '
      + 'while the position is open. The recruiter sees what you changed.',
    canUpdateGrants: 'Need to change something? You can update your answers, your files and your contact details '
      + 'until the grant call closes. The review team sees what you changed.',
    cta: 'View or update your application',
    note: 'This link is personal to you and works for 30 days — anyone with it can change your application, '
      + 'so please do not forward it. You can always ask for a new one.',
  },

  applicationLinks: {
    subject: 'Your links to update your applications',
    title: 'Your application links',
    heading: 'Here are your application links',
    intro: firstName => `Hi ${firstName} — you asked for links to view or update your applications.`,
    item: (jobTitle, org) => `${jobTitle} at ${org}`,
    cta: 'Open application',
    note: 'These links are personal to you and work for 30 days. If you did not ask for them, you can ignore '
      + 'this email — nothing has changed.',
  },
  applicationDraft: {
    subject: jobTitle => `Continue your application: ${jobTitle}`,
    title: 'Your saved application',
    heading: 'Your application is saved',
    saved: (jobTitle, org) => `Your application for ${jobTitle} at ${org} is saved. Nothing has been sent yet.`,
    howToContinue: 'Use the button below to pick up where you left off, on any device. Everything you type is saved as you go, including files you attach. When it is ready, submit it from the same page.',
    cta: 'Continue my application',
    note: 'This link is personal and works for 30 days. If you did not start this application, you can ignore this email.',
    reminderSubject: jobTitle => `The deadline for ${jobTitle} is coming up`,
    reminderHeading: 'Your application has not been submitted yet',
    reminderBody: (jobTitle, org, deadline) => `You have a saved application for ${jobTitle} at ${org}. Applications close on ${deadline}, and a saved draft is not sent automatically: open it and submit it before then.`,
  },
}

const nb: CandidateEmailStrings = {
  layoutFooter: 'Sendt av Reqcore &mdash; åpen kildekode-rekrutteringssystem',
  signOff: '— Reqcore',

  referralPortal: {
    subject: (org) => `Tips ${org} om noen`,
    heading: 'Kjenner du noen som burde jobbe her?',
    greeting: (firstName, org) => `Hei ${firstName} — ${org} ber de ansatte om tips til kandidater.`,
    body: 'På din egen tipsside finner du de ledige stillingene, en lenke du kan dele, '
      + 'og oversikt over hvor langt de du har tipset om har kommet.',
    cta: 'Åpne tipssiden min',
    note: 'Lenken er personlig — alle som åpner den kan tipse om folk i ditt navn, så ikke videresend den.',
    noteShort: 'Lenken er personlig — ikke videresend den.',
  },

  referralInvite: {
    subjectWithRole: (referrer, jobTitle) => `${referrer} mener du passer godt til ${jobTitle}`,
    subjectNoRole: (referrer, org) => `${referrer} har tipset ${org} om deg`,
    title: (referrer) => `${referrer} har tipset om deg`,
    heading: 'Noen har tipset om deg',
    forRole: (jobTitle, org) => `til stillingen ${jobTitle} hos ${org}`,
    forOrg: (org) => `til ${org}`,
    referredYou: (firstName, referrer, roleLine) => `Hei ${firstName} — ${referrer} har tipset om deg ${roleLine}.`,
    nothingSubmitted: (org) => `Det er ikke sendt inn noen søknad på dine vegne — ${org} har bare navnet ditt `
      + 'og denne e-postadressen. Bruk lenken under hvis du vil søke.',
    ctaWithRole: 'Se stillingen og søk',
    ctaNoRole: 'Se ledige stillinger',
    note: 'Hvis dette ikke er aktuelt for deg, kan du se bort fra e-posten — da skjer det ikke noe mer.',
  },

  talentBankConfirmation: {
    subject: (org) => `${org} tar vare på søknaden din`,
    title: 'Søknaden din er lagret',
    heading: 'Takk — du er registrert i kandidatbanken',
    youAsked: (firstName, jobTitle, org) => `Hei ${firstName} — da du søkte på ${jobTitle}, `
      + `ba du ${org} om å ta vare på søknaden din med tanke på lignende stillinger.`,
    keptUntil: (until) => `De oppbevarer den til ${until}, og kan ta kontakt hvis det dukker opp en stilling `
      + 'som passer. Du får en påminnelse før den datoen, så du kan velge om du vil stå registrert videre.',
    withdrawAnyTime: 'Du kan når som helst trekke samtykket tilbake med lenken under. Da fjernes du fra '
      + 'kandidatbanken deres; det påvirker ikke søknaden du allerede har sendt.',
    cta: 'Administrer eller trekk tilbake',
    note: 'Lenken er personlig — alle som har den kan endre valget ditt, så ikke videresend den.',
  },

  talentBankReminder: {
    subject: (org) => `Vil du stå registrert hos ${org} videre?`,
    title: 'Lagringstiden din er i ferd med å løpe ut',
    heading: (org) => `Vil du stå registrert hos ${org} videre?`,
    periodEnds: (firstName, org, until) => `Hei ${firstName} — du ba ${org} om å ta vare på søknaden din `
      + `med tanke på fremtidige stillinger. Denne perioden utløper ${until}.`,
    renewOrLapse: (months) => `Hvis du vil stå i kandidatbanken deres i ${months} måneder til, `
      + 'kan du bruke lenken under. Gjør du ingenting, blir opplysningene dine slettet fra banken den datoen.',
    cta: (months) => `Behold meg i ${months} måneder til`,
    note: 'Med samme lenke kan du i stedet trekke deg med én gang. Lenken er personlig — ikke videresend den.',
  },

  candidateMessage: {
    replyTo: (senderName) => `Svar direkte på denne e-posten for å svare ${senderName}.`,
    replyGeneric: 'Svar direkte på denne e-posten for å fortsette samtalen.',
  },

  interviewInvitation: {
    respondPrompt: 'Gi gjerne et svar på invitasjonen',
    respondCta: 'Svar på invitasjonen',
    respondTextLabel: 'Svar på invitasjonen',
    sentVia: (org) => `Sendt av ${org} via Reqcore`,
    toBeConfirmed: 'Avklares senere',
  },

  applicationReceived: {
    subject: (jobTitle, org) => `Vi har mottatt søknaden din på ${jobTitle} hos ${org}`,
    title: 'Søknad mottatt',
    heading: 'Takk — søknaden din er mottatt',
    received: (firstName, jobTitle, org) => `Hei ${firstName} — ${org} har mottatt søknaden din på ${jobTitle}.`,
    canUpdate: 'Trenger du å endre noe? Du kan oppdatere CV-en, svarene og kontaktinformasjonen din mens '
      + 'stillingen er åpen. Rekruttereren ser hva du har endret.',
    canUpdateGrants: 'Trenger du å endre noe? Du kan oppdatere svarene, filene og kontaktinformasjonen din til '
      + 'utlysningen stenger. Saksbehandlerne ser hva du har endret.',
    cta: 'Se eller oppdater søknaden',
    note: 'Lenken er personlig og virker i 30 dager — alle som har den kan endre søknaden din, så ikke '
      + 'videresend den. Du kan alltid be om en ny.',
  },

  applicationLinks: {
    subject: 'Lenkene dine for å oppdatere søknadene',
    title: 'Lenker til søknadene dine',
    heading: 'Her er lenkene til søknadene dine',
    intro: firstName => `Hei ${firstName} — du ba om lenker for å se eller oppdatere søknadene dine.`,
    item: (jobTitle, org) => `${jobTitle} hos ${org}`,
    cta: 'Åpne søknaden',
    note: 'Lenkene er personlige og virker i 30 dager. Ba du ikke om dem, kan du se bort fra denne '
      + 'e-posten — ingenting er endret.',
  },
  applicationDraft: {
    subject: jobTitle => `Fortsett søknaden din: ${jobTitle}`,
    title: 'Den lagrede søknaden din',
    heading: 'Søknaden din er lagret',
    saved: (jobTitle, org) => `Søknaden din til ${jobTitle} hos ${org} er lagret. Ingenting er sendt ennå.`,
    howToContinue: 'Bruk knappen under for å fortsette der du slapp, på hvilken som helst enhet. Alt du skriver lagres fortløpende, også filer du legger ved. Når den er klar, sender du den fra samme side.',
    cta: 'Fortsett søknaden',
    note: 'Lenken er personlig og virker i 30 dager. Har du ikke startet denne søknaden, kan du se bort fra e-posten.',
    reminderSubject: jobTitle => `Fristen for ${jobTitle} nærmer seg`,
    reminderHeading: 'Søknaden din er ikke sendt ennå',
    reminderBody: (jobTitle, org, deadline) => `Du har en lagret søknad til ${jobTitle} hos ${org}. Fristen er ${deadline}, og et lagret utkast sendes ikke automatisk: åpne det og send det inn før fristen.`,
  },
}

/**
 * Only the locales whose copy has actually been written.
 *
 * `Partial` rather than a full `Record`, and deliberately so: `de`, `es`, `fr`
 * and `vi` are marked `partial: true` in nuxt.config for the UI too. Seeding
 * them with machine-translated legal copy would look complete while shipping an
 * art. 14 notice nobody has read — the English fallback is the honest state
 * until a translation is reviewed. Adding a locale here is all that is needed
 * to switch it on.
 */
const CANDIDATE_EMAIL_STRINGS: Partial<Record<ContentLanguage, CandidateEmailStrings>>
  & { [DEFAULT_CONTENT_LANGUAGE]: CandidateEmailStrings } = { en, nb }

/** Copy for a language, falling back to English where none has been written. */
export function candidateEmailStrings(language: ContentLanguage | null | undefined): CandidateEmailStrings {
  return (language && CANDIDATE_EMAIL_STRINGS[language]) || CANDIDATE_EMAIL_STRINGS[DEFAULT_CONTENT_LANGUAGE]
}

/** True when copy exists for this language rather than falling back to English. */
export function hasCandidateEmailStrings(language: ContentLanguage): boolean {
  return CANDIDATE_EMAIL_STRINGS[language] !== undefined
}

/**
 * `lang` for the email's `<html>` element, and the locale dates are formatted
 * in. Follows the copy that will actually be sent, not the requested language:
 * marking a fallback-English email `lang="nb"` would tell a screen reader to
 * read English aloud with a Norwegian voice.
 */
export function candidateEmailLocale(language: ContentLanguage | null | undefined): string {
  const resolved = language && hasCandidateEmailStrings(language) ? language : DEFAULT_CONTENT_LANGUAGE
  return CONTENT_LANGUAGE_TAGS[resolved]
}

/** Long-form date for email bodies, in the language the email is written in. */
export function formatEmailDate(date: Date, language: ContentLanguage | null | undefined): string {
  return date.toLocaleDateString(candidateEmailLocale(language), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}
