import { describe, expect, it } from 'vitest'
import {
  MEMBER_PROFILE_LIMITS,
  SAMPLE_TEAM_MEMBERS,
  isValidMemberProfileHandle,
  memberInitials,
  memberProfileHandleFromName,
  normalizeMemberProfileLink,
  normalizeMemberProfileLinks,
} from '../../shared/member-profile'
import { updateMemberProfileSchema } from '../../server/utils/schemas/memberProfile'
import {
  buildLegacyContent,
  buildTemplate,
  createSection,
  CAREER_SECTION_META,
  sectionTypesForScope,
} from '../../shared/career-site'
import { careerSiteContentSchema, jobPageSectionsSchema } from '../../server/utils/schemas/careerPage'
import { normalizeJobPageSections } from '../../shared/job-page-content'

describe('member profile handles', () => {
  it('derives a URL-safe handle from a name, folding Norwegian letters', () => {
    expect(memberProfileHandleFromName('Ola Nordmann')).toBe('ola-nordmann')
    expect(memberProfileHandleFromName('Bjørn Ødegård')).toBe('bjorn-odegard')
    expect(memberProfileHandleFromName('Åse Sæther')).toBe('ase-saether')
    expect(memberProfileHandleFromName('  José  García-Márquez ')).toBe('jose-garcia-marquez')
  })

  it('falls back to "member" for names that leave nothing usable', () => {
    expect(memberProfileHandleFromName('')).toBe('member')
    expect(memberProfileHandleFromName('!!!')).toBe('member')
    expect(memberProfileHandleFromName('X')).toBe('member')
    // A name that happens to be a reserved word must not shadow a route.
    expect(memberProfileHandleFromName('Team')).toBe('member')
  })

  it('caps the handle at the limit without a trailing hyphen', () => {
    const long = memberProfileHandleFromName('a'.repeat(30) + ' ' + 'b'.repeat(30))
    expect(long.length).toBeLessThanOrEqual(MEMBER_PROFILE_LIMITS.handleMax)
    expect(long.endsWith('-')).toBe(false)
  })

  it('validates handles the way the URL needs them', () => {
    expect(isValidMemberProfileHandle('ola-nordmann')).toBe(true)
    expect(isValidMemberProfileHandle('ola--nordmann')).toBe(false)
    expect(isValidMemberProfileHandle('Ola')).toBe(false)
    expect(isValidMemberProfileHandle('-ola')).toBe(false)
    expect(isValidMemberProfileHandle('a')).toBe(false)
    expect(isValidMemberProfileHandle('avatar')).toBe(false)
  })
})

describe('member profile links', () => {
  it('accepts bare hosts and upgrades social links to https', () => {
    expect(normalizeMemberProfileLink('linkedin', 'linkedin.com/in/ola')).toBe('https://linkedin.com/in/ola')
    expect(normalizeMemberProfileLink('linkedin', 'http://www.linkedin.com/in/ola')).toBe('https://www.linkedin.com/in/ola')
    expect(normalizeMemberProfileLink('github', 'https://github.com/ola')).toBe('https://github.com/ola')
    expect(normalizeMemberProfileLink('x', 'twitter.com/ola')).toBe('https://twitter.com/ola')
  })

  it('pins social links to their network', () => {
    expect(normalizeMemberProfileLink('linkedin', 'https://evil.example/in/ola')).toBeNull()
    expect(normalizeMemberProfileLink('github', 'https://github.com.evil.example/ola')).toBeNull()
    expect(normalizeMemberProfileLink('instagram', 'https://instagram.com/')).toBeNull()
  })

  it('rejects anything that is not an http(s) URL', () => {
    expect(normalizeMemberProfileLink('website', 'javascript:alert(1)')).toBeNull()
    expect(normalizeMemberProfileLink('website', 'ftp://files.example.com')).toBeNull()
    expect(normalizeMemberProfileLink('website', 'https://user:pw@example.com')).toBeNull()
    expect(normalizeMemberProfileLink('website', '')).toBeNull()
    expect(normalizeMemberProfileLink('website', 'not a url at all')).toBeNull()
  })

  it('keeps a free website link on any host and drops the fragment', () => {
    expect(normalizeMemberProfileLink('website', 'example.com/me#top')).toBe('https://example.com/me')
    expect(normalizeMemberProfileLink('website', 'http://example.com')).toBe('http://example.com/')
  })

  it('normalises a link set: one per type, canonical order, invalid ones dropped', () => {
    const links = normalizeMemberProfileLinks([
      { type: 'website', url: 'example.com' },
      { type: 'linkedin', url: 'linkedin.com/in/ola' },
      { type: 'linkedin', url: 'linkedin.com/in/someone-else' },
      { type: 'github', url: 'https://not-github.example/ola' },
    ])
    expect(links).toEqual([
      { type: 'linkedin', url: 'https://linkedin.com/in/ola' },
      { type: 'website', url: 'https://example.com/' },
    ])
  })

  it('renders initials for the tile fallback', () => {
    expect(memberInitials('Ola Nordmann')).toBe('ON')
    expect(memberInitials('Cher')).toBe('C')
    expect(memberInitials('')).toBe('·')
    expect(SAMPLE_TEAM_MEMBERS.every((m) => memberInitials(m.name).length === 2)).toBe(true)
  })
})

describe('updateMemberProfileSchema', () => {
  const valid = {
    handle: 'Ola-Nordmann',
    title: '  Head of People ',
    about: 'Hello',
    links: [{ type: 'linkedin', url: 'linkedin.com/in/ola' }],
    visible: true,
  }

  it('lowercases and trims the handle and title', () => {
    const parsed = updateMemberProfileSchema.parse(valid)
    expect(parsed.handle).toBe('ola-nordmann')
    expect(parsed.title).toBe('Head of People')
  })

  it('rejects a reserved or malformed handle', () => {
    expect(updateMemberProfileSchema.safeParse({ ...valid, handle: 'team' }).success).toBe(false)
    expect(updateMemberProfileSchema.safeParse({ ...valid, handle: 'ola nordmann' }).success).toBe(false)
  })

  it('rejects a social link on the wrong host but allows an empty one', () => {
    expect(updateMemberProfileSchema.safeParse({ ...valid, links: [{ type: 'github', url: 'https://example.com/x' }] }).success).toBe(false)
    expect(updateMemberProfileSchema.safeParse({ ...valid, links: [{ type: 'github', url: '' }] }).success).toBe(true)
  })

  it('enforces the about and title limits', () => {
    expect(updateMemberProfileSchema.safeParse({ ...valid, about: 'x'.repeat(MEMBER_PROFILE_LIMITS.about + 1) }).success).toBe(false)
    expect(updateMemberProfileSchema.safeParse({ ...valid, title: 'x'.repeat(MEMBER_PROFILE_LIMITS.title + 1) }).success).toBe(false)
  })
})

describe('team section on the career page', () => {
  it('is a single, career-only section with framing but no member list', () => {
    expect(CAREER_SECTION_META.team.single).toBe(true)
    expect(CAREER_SECTION_META.team.scope).toBe('career')
    expect(sectionTypesForScope('career')).toContain('team')
    expect(sectionTypesForScope('job')).not.toContain('team')
    const section = createSection('team', 'Acme')
    expect(section.data).toEqual({ title: 'Meet the team', intro: 'The people you would be working with.' })
  })

  it('ships in the corporate and startup templates, not the minimal one', () => {
    expect(buildTemplate('corporate', 'Acme').sections.some((s) => s.type === 'team')).toBe(true)
    expect(buildTemplate('startup', 'Acme').sections.some((s) => s.type === 'team')).toBe(true)
    expect(buildTemplate('minimal', 'Acme').sections.some((s) => s.type === 'team')).toBe(false)
  })

  it('joins the legacy-derived page only when someone has a visible profile', () => {
    const base = { headline: null, description: null, accentColor: null, orgName: 'Acme' }
    expect(buildLegacyContent(base).sections.map((s) => s.type)).toEqual(['hero', 'jobs'])
    expect(buildLegacyContent({ ...base, hasTeam: true }).sections.map((s) => s.type)).toEqual(['hero', 'jobs', 'team'])
    expect(buildLegacyContent({ ...base, hasOpenApplication: true, hasTeam: true }).sections.map((s) => s.type))
      .toEqual(['hero', 'jobs', 'open_application', 'team'])
  })

  it('is validated: one at most on a career page, never on a job page', () => {
    const content = buildTemplate('corporate', 'Acme')
    expect(careerSiteContentSchema.safeParse(content).success).toBe(true)
    const twice = { ...content, sections: [...content.sections, createSection('team', 'Acme')] }
    expect(careerSiteContentSchema.safeParse(twice).success).toBe(false)

    const jobSections = [createSection('description'), createSection('team'), createSection('form')]
    expect(jobPageSectionsSchema.safeParse(jobSections).success).toBe(false)
    expect(normalizeJobPageSections(jobSections).map((s) => s.type)).toEqual(['description', 'form'])
  })
})
