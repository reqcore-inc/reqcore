import { beforeEach, describe, expect, it, vi } from 'vitest'

const resendSend = vi.fn()
vi.mock('resend', () => ({
  Resend: class {
    emails = { send: resendSend }
  },
}))

const { buildAwardPortalMessage, buildAwardReminderMessage, sendAwardPortalEmail } = await import('../../server/utils/email')
const { awardGreetingName, awardSenderName, pickAwardReplyTo } = await import('../../server/utils/emails/award-strings')

const party = {
  to: 'finance@westside.example.org',
  organizationName: 'Acme Foundation',
  replyTo: 'grants@acme.example.org',
  workspaceMode: 'grants' as const,
  language: 'en' as const,
}

describe('awardGreetingName', () => {
  const applicant = { recipientName: 'Priya Raman', recipientEmail: 'priya@westside.example.org' }

  it('greets the applicant by first name when the mail goes to them', () => {
    expect(awardGreetingName({ ...applicant })).toBe('Priya')
    expect(awardGreetingName({ ...applicant, contactEmail: 'PRIYA@westside.example.org' })).toBe('Priya')
  })

  it('greets the contact name when one is set, whoever the address belongs to', () => {
    expect(awardGreetingName({ ...applicant, contactEmail: 'finance@westside.example.org', contactName: 'Jordan Lee' })).toBe('Jordan Lee')
    expect(awardGreetingName({ ...applicant, contactName: '  Jordan  ' })).toBe('Jordan')
  })

  it('uses the neutral greeting when the contact email is someone else and has no name', () => {
    expect(awardGreetingName({ ...applicant, contactEmail: 'finance@westside.example.org' })).toBeNull()
    expect(awardGreetingName({ ...applicant, contactEmail: 'finance@westside.example.org', contactName: '   ' })).toBeNull()
  })

  it('uses the neutral greeting when there is no name at all', () => {
    expect(awardGreetingName({ recipientName: '  ', recipientEmail: 'x@example.org' })).toBeNull()
  })
})

describe('award sender', () => {
  it('names the organization in From', () => {
    expect(awardSenderName('Acme Foundation')).toBe('Acme Foundation via Reqcore')
    // Header injection and display-name breakers are flattened.
    expect(awardSenderName('Acme\r\nBcc: x@y.z <"evil">')).toBe('Acme Bcc: x@y.z evil via Reqcore')
    expect(awardSenderName('  ')).toBe('Reqcore')
  })

  it('replies to the person who set the award up, else the longest-standing owner', () => {
    const members = [
      { userId: 'u-owner-new', role: 'owner', email: 'new-owner@acme.org', createdAt: new Date('2026-05-01') },
      { userId: 'u-owner-old', role: 'admin,owner', email: 'old-owner@acme.org', createdAt: new Date('2025-01-01') },
      { userId: 'u-staff', role: 'member', email: 'staff@acme.org', createdAt: new Date('2026-01-01') },
    ]
    expect(pickAwardReplyTo(members, 'u-staff')).toBe('staff@acme.org')
    expect(pickAwardReplyTo(members, 'u-gone')).toBe('old-owner@acme.org')
    expect(pickAwardReplyTo(members, null)).toBe('old-owner@acme.org')
    expect(pickAwardReplyTo([{ userId: 'u', role: 'member', email: 'm@acme.org' }], null)).toBeNull()
  })
})

describe('award email messages', () => {
  const portal = (greetingName: string | null) => buildAwardPortalMessage({
    ...party,
    greetingName,
    awardTitle: 'Community pantry',
    portalUrl: 'https://app.example.com/award/tok_123',
    reason: 'portal',
  })

  it('greets the contact or neutrally — never the applicant by mistake', () => {
    expect(portal('Jordan Lee').text).toContain('Hi Jordan Lee, here is your page')
    const neutral = portal(null)
    expect(neutral.text).toContain('Hello, here is your page')
    expect(neutral.text).not.toContain('Priya')
    expect(neutral.html).toContain('Hello, here is your page')
  })

  it('comes from "<Org> via Reqcore", replies to the org, and names the org in the header', () => {
    const message = portal(null)
    expect(message.fromName).toBe('Acme Foundation via Reqcore')
    expect(message.replyTo).toBe('grants@acme.example.org')
    expect(message.html).toMatch(/<h1[^>]*>Acme Foundation<\/h1>/)
    expect(message.html).not.toMatch(/<h1[^>]*>Reqcore<\/h1>/)
    expect(message.html).toContain('Sent by Acme Foundation through Reqcore. Reply to this email to reach Acme Foundation.')
  })

  it('stays transactional: one link, a full plain-text part, no images or tracking', () => {
    const message = portal('Jordan')
    expect(message.html.match(/<a\s/g)).toHaveLength(1)
    expect(message.html).not.toMatch(/<img\s/i)
    expect(message.text.match(/https?:\/\//g)).toHaveLength(1)
    expect(message.text).toContain('Open your grant page: https://app.example.com/award/tok_123')
    expect(message.text).toContain('Your grant page')
  })

  it('applies the same rules to reminders', () => {
    const reminder = buildAwardReminderMessage({
      ...party,
      greetingName: null,
      awardTitle: 'Community pantry',
      reportTitle: 'Interim report',
      dueDateLabel: '1 June 2026',
      state: 'upcoming',
      portalUrl: 'https://app.example.com/award/tok_123',
    })
    expect(reminder.text).toContain('Hello, “Interim report” for “Community pantry” is due on 1 June 2026.')
    expect(reminder.fromName).toBe('Acme Foundation via Reqcore')
    expect(reminder.replyTo).toBe('grants@acme.example.org')
  })

  it('writes Norwegian with a neutral "Hei,"', () => {
    const nb = buildAwardPortalMessage({ ...party, language: 'nb', greetingName: null, awardTitle: 'Matlager', portalUrl: 'https://x/award/t', reason: 'agreement' })
    expect(nb.text).toContain('Hei, Acme Foundation har laget en avtale')
  })
})

describe('sendAwardPortalEmail transport', () => {
  beforeEach(() => {
    resendSend.mockReset()
    resendSend.mockResolvedValue({ data: { id: 'msg_1' }, error: null })
    vi.stubGlobal('env', { RESEND_API_KEY: 're_test', RESEND_FROM_EMAIL: 'Reqcore <noreply@reqcore.com>' })
  })

  it('sends with the org display name on the configured mailbox and Reply-To set', async () => {
    await sendAwardPortalEmail({
      ...party,
      greetingName: null,
      awardTitle: 'Community pantry',
      portalUrl: 'https://app.example.com/award/tok_123',
      reason: 'portal',
    })
    expect(resendSend).toHaveBeenCalledTimes(1)
    const sent = resendSend.mock.calls[0]![0]
    expect(sent.from).toBe('Acme Foundation via Reqcore <noreply@reqcore.com>')
    expect(sent.replyTo).toBe('grants@acme.example.org')
    expect(sent.to).toEqual(['finance@westside.example.org'])
    expect(sent.text).toContain('Hello,')
    expect(sent.html).toContain('Hello,')
  })

  it('leaves Reply-To off when the org has no address to reply to', async () => {
    await sendAwardPortalEmail({
      ...party,
      replyTo: null,
      greetingName: 'Jordan',
      awardTitle: 'Community pantry',
      portalUrl: 'https://app.example.com/award/tok_123',
      reason: 'portal',
    })
    expect(resendSend.mock.calls[0]![0]).not.toHaveProperty('replyTo')
  })
})
