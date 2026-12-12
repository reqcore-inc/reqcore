/**
 * Copy for the emails sent to an award's recipient (a grantee, or a new hire
 * in a recruiting workspace). Like candidate-strings.ts, these are written in
 * the organization's content language rather than a UI locale, because they
 * go out from cron jobs and to people who never chose a language.
 *
 * Two vocabularies: a grants workspace says "grant" and "report"; a recruiting
 * one says "offer" and "check-in". English and Norwegian Bokmål are written
 * out; other content languages fall back to English.
 */
import type { ContentLanguage } from '../../../shared/content-language'
import type { WorkspaceMode } from '../../../shared/awards'

export { awardGreetingName } from '../../../shared/awards'

export type AwardPortalReason = 'agreement' | 'portal' | 'changes_requested'
export type AwardReminderState = 'upcoming' | 'due_today' | 'overdue'

export interface AwardEmailStrings {
  /** "Hi Priya," — or a neutral "Hello," when there is no one safe to name. */
  greeting: (name: string | null) => string
  portal: {
    subject: (reason: AwardPortalReason, title: string, org: string) => string
    heading: (reason: AwardPortalReason) => string
    /** Follows the greeting: "Hi Priya, <intro>". */
    intro: (reason: AwardPortalReason, title: string, org: string) => string
    cta: (reason: AwardPortalReason) => string
  }
  reminder: {
    subject: (state: AwardReminderState, report: string, org: string) => string
    heading: (state: AwardReminderState) => string
    /** Follows the greeting: "Hi Priya, <body>". */
    body: (state: AwardReminderState, report: string, due: string, title: string) => string
    cta: string
  }
  note: string
  /** Footer: who sent it and that a reply reaches them. */
  signOff: (org: string) => string
}

/**
 * Where a grantee's reply to an award email goes. The person who set the award
 * up knows it best, so them while they are still a member; otherwise the
 * organization's longest-standing owner. Null when neither has an address,
 * and the email then goes out without a Reply-To.
 */
export function pickAwardReplyTo(
  members: readonly { userId: string, role: string, email: string | null, createdAt?: Date | null }[],
  createdById: string | null | undefined,
): string | null {
  const creator = createdById ? members.find(m => m.userId === createdById && m.email) : undefined
  if (creator?.email) return creator.email
  const owners = members
    .filter(m => m.email && m.role.split(',').map(r => r.trim()).includes('owner'))
    .sort((a, b) => (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0))
  return owners[0]?.email ?? null
}

/** From display name for award mail: the organization, carried by Reqcore. */
export function awardSenderName(organizationName: string): string {
  const org = organizationName.replace(/[\r\n<>"]/g, ' ').replace(/\s+/g, ' ').trim()
  return org ? `${org} via Reqcore` : 'Reqcore'
}

function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1)
}

function en(mode: WorkspaceMode): AwardEmailStrings {
  const thing = mode === 'grants' ? 'grant' : 'offer'
  const report = mode === 'grants' ? 'report' : 'check-in'
  return {
    greeting: name => (name ? `Hi ${name},` : 'Hello,'),
    portal: {
      subject: (reason, title, org) => reason === 'agreement'
        ? `Please review and sign: ${title} — ${org}`
        : reason === 'changes_requested'
          ? `Changes requested on your ${report} — ${org}`
          : `Your ${thing} with ${org}: ${title}`,
      heading: reason => reason === 'agreement'
        ? 'An agreement is ready for you to sign'
        : reason === 'changes_requested' ? `${capitalize(report)} needs a few changes` : `Your ${thing} page`,
      intro: (reason, title, org) => reason === 'agreement'
        ? `${org} has prepared an agreement for “${title}”. Open the page below to read it and sign it electronically.`
        : reason === 'changes_requested'
          ? `${org} has reviewed your ${report} for “${title}” and asked for some changes. The page below shows their note and lets you update it.`
          : `here is your page for “${title}” with ${org}. You can read and sign agreements, see the payment schedule and submit ${report}s there.`,
      cta: reason => reason === 'agreement' ? 'Review and sign' : reason === 'changes_requested' ? `Update the ${report}` : `Open your ${thing} page`,
    },
    reminder: {
      subject: (state, r, org) => state === 'overdue'
        ? `Overdue: ${r} — ${org}`
        : state === 'due_today' ? `Due today: ${r} — ${org}` : `Coming up: ${r} — ${org}`,
      heading: state => state === 'overdue' ? `Your ${report} is overdue` : state === 'due_today' ? `Your ${report} is due today` : `A ${report} is coming up`,
      body: (state, r, due, title) => state === 'overdue'
        ? `“${r}” for “${title}” was due on ${due}. Please submit it as soon as you can, or reply to let us know if you need more time.`
        : state === 'due_today'
          ? `“${r}” for “${title}” is due today (${due}).`
          : `“${r}” for “${title}” is due on ${due}. You can start it now and save as you go.`,
      cta: `Open the ${report}`,
    },
    note: 'This link is personal. Don’t forward it. If it has expired, open it anyway to get a new one by email.',
    signOff: org => `Sent by ${org} through Reqcore. Reply to this email to reach ${org}.`,
  }
}

function nb(mode: WorkspaceMode): AwardEmailStrings {
  const thing = mode === 'grants' ? 'tilskudd' : 'tilbud'
  const report = mode === 'grants' ? 'rapport' : 'oppfølging'
  return {
    greeting: name => (name ? `Hei ${name},` : 'Hei,'),
    portal: {
      subject: (reason, title, org) => reason === 'agreement'
        ? `Til gjennomgang og signering: ${title} — ${org}`
        : reason === 'changes_requested'
          ? `Endringer ønsket i ${report}en din — ${org}`
          : `Ditt ${thing} fra ${org}: ${title}`,
      heading: reason => reason === 'agreement'
        ? 'En avtale er klar til signering'
        : reason === 'changes_requested' ? `${capitalize(report)}en trenger noen endringer` : `Din side for ${thing}et`,
      intro: (reason, title, org) => reason === 'agreement'
        ? `${org} har laget en avtale for «${title}». Åpne siden under for å lese den og signere elektronisk.`
        : reason === 'changes_requested'
          ? `${org} har gått gjennom ${report}en din for «${title}» og ønsker noen endringer. Siden under viser kommentaren deres og lar deg oppdatere den.`
          : `her er siden din for «${title}» hos ${org}. Der kan du lese og signere avtaler, se utbetalingsplanen og sende inn ${report}er.`,
      cta: reason => reason === 'agreement' ? 'Les og signer' : reason === 'changes_requested' ? `Oppdater ${report}en` : 'Åpne siden',
    },
    reminder: {
      subject: (state, r, org) => state === 'overdue'
        ? `Forfalt: ${r} — ${org}`
        : state === 'due_today' ? `Frist i dag: ${r} — ${org}` : `Snart frist: ${r} — ${org}`,
      heading: state => state === 'overdue' ? `Fristen for ${report}en har gått ut` : state === 'due_today' ? `${capitalize(report)}en har frist i dag` : `Snart frist for ${report}`,
      body: (state, r, due, title) => state === 'overdue'
        ? `«${r}» for «${title}» hadde frist ${due}. Send den inn så snart du kan, eller svar oss hvis du trenger mer tid.`
        : state === 'due_today'
          ? `«${r}» for «${title}» har frist i dag (${due}).`
          : `«${r}» for «${title}» har frist ${due}. Du kan begynne nå og lagre underveis.`,
      cta: `Åpne ${report}en`,
    },
    note: 'Lenken er personlig. Ikke videresend den. Har den gått ut, kan du åpne den likevel for å få en ny på e-post.',
    signOff: org => `Sendt av ${org} via Reqcore. Svar på denne e-posten for å nå ${org}.`,
  }
}

export function awardEmailStrings(language: ContentLanguage | null | undefined, mode: WorkspaceMode): AwardEmailStrings {
  return language === 'nb' ? nb(mode) : en(mode)
}

/** The language the strings above are actually written in, for `<html lang>`. */
export function awardEmailLocale(language: ContentLanguage | null | undefined): string {
  return language === 'nb' ? 'nb-NO' : 'en'
}
