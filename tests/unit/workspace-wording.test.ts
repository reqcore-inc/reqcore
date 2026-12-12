import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  GRANTS_STAGE_RELABELS, GRANTS_WORDING_PREFIX, grantsStageLabelKey, workspaceWordingKey,
} from '../../shared/awards'
import en from '../../i18n/locales/en.json'
import nb from '../../i18n/locales/nb.json'

type Tree = { [key: string]: string | Tree }

function get(tree: Tree, key: string): string | Tree | undefined {
  return key.split('.').reduce<string | Tree | undefined>((node, part) => (typeof node === 'object' ? node[part] : undefined), tree)
}

function leaves(tree: Tree, prefix = ''): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => (typeof v === 'string' ? [[`${prefix}${k}`, v] as [string, string]] : leaves(v, `${prefix}${k}.`)))
}

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort()
const pluralForms = (s: string) => s.split('|').length

describe('workspaceWordingKey', () => {
  const has = (key: string) => key === `${GRANTS_WORDING_PREFIX}dashboard.nav.newJob`

  it('never redirects a recruiting workspace', () => {
    expect(workspaceWordingKey('recruiting', 'dashboard.nav.newJob', () => true)).toBe('dashboard.nav.newJob')
  })

  it('uses the grants override when one exists', () => {
    expect(workspaceWordingKey('grants', 'dashboard.nav.newJob', has)).toBe('awards.terms.grants.ui.dashboard.nav.newJob')
  })

  it('falls back to the original key when no override exists', () => {
    expect(workspaceWordingKey('grants', 'dashboard.nav.settings', has)).toBe('dashboard.nav.settings')
  })
})

describe('grantsStageLabelKey', () => {
  it('leaves every stage alone in recruiting mode', () => {
    for (const name of ['Interview', 'Offer', 'Hired']) expect(grantsStageLabelKey('recruiting', name)).toBeNull()
  })

  it('relabels the untouched default stages in grants mode', () => {
    expect(grantsStageLabelKey('grants', 'Interview')).toBe('awards.terms.grants.stages.interview')
    expect(grantsStageLabelKey('grants', 'Offer')).toBe('awards.terms.grants.stages.offer')
    expect(grantsStageLabelKey('grants', 'Hired')).toBe('awards.terms.grants.stages.hired')
  })

  it('keeps a stage someone renamed', () => {
    expect(grantsStageLabelKey('grants', 'Board decision')).toBeNull()
    expect(grantsStageLabelKey('grants', 'New')).toBeNull()
  })

  it('has an en and nb label for every relabelled stage, and Hired matches the decision-stage term', () => {
    for (const slug of Object.values(GRANTS_STAGE_RELABELS)) {
      expect(typeof get(en as Tree, `awards.terms.grants.stages.${slug}`)).toBe('string')
      expect(typeof get(nb as Tree, `awards.terms.grants.stages.${slug}`)).toBe('string')
    }
    expect(get(en as Tree, 'awards.terms.grants.stages.hired')).toBe(en.awards.terms.grants.decisionStage)
    expect(get(nb as Tree, 'awards.terms.grants.stages.hired')).toBe(nb.awards.terms.grants.decisionStage)
  })
})

describe('grants wording overrides in the locales', () => {
  const overrides = leaves(get(en as Tree, 'awards.terms.grants.ui') as Tree)

  it('cover the strings the grantmaker test flagged', () => {
    const keys = overrides.map(([k]) => k)
    for (const key of [
      'dashboard.nav.newJob',
      'dashboard.settingsSidebar.backToJobs',
      'dashboard.jobs.new.back',
      'dashboard.jobs.new.testJobTitle',
      'dashboard.jobs.new.detailsTitle',
      'dashboard.jobs.new.jobTitle',
      'dashboard.jobs.new.testJobBody',
      'dashboard.jobs.new.compensation',
      'dashboard.nav.jobFallback',
      'dashboard.nav.jobTabs.candidates',
      'dashboard.jobSubNav.addCandidate',
      'dashboard.jobs.pipeline.showingRange',
      'dashboard.jobs.pipeline.searchCandidates',
    ]) expect(keys).toContain(key)
  })

  it.each(overrides)('%s mirrors a recruiting string with the same placeholders and plural forms', (key, grants) => {
    const recruiting = get(en as Tree, key)
    expect(typeof recruiting).toBe('string')
    expect(placeholders(grants)).toEqual(placeholders(recruiting as string))
    expect(pluralForms(grants)).toBe(pluralForms(recruiting as string))

    const nbGrants = get(nb as Tree, `awards.terms.grants.ui.${key}`)
    expect(typeof nbGrants).toBe('string')
    expect(placeholders(nbGrants as string)).toEqual(placeholders(recruiting as string))
    expect(pluralForms(nbGrants as string)).toBe(pluralForms(recruiting as string))
  })

  it('contain no recruiting words', () => {
    const recruitingWords = /\b(jobs?|candidates?|hir(e|ed|ing)|recruit\w*|salary|vacanc\w*)\b/i
    for (const [key, value] of overrides) expect(value, key).not.toMatch(recruitingWords)
  })
})

describe('tw() call sites', () => {
  function files(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name)
      return statSync(path).isDirectory() ? files(path) : /\.(vue|ts)$/.test(name) ? [path] : []
    })
  }

  it('only name keys that exist in the recruiting locale, so recruiting mode renders as before', () => {
    const missing: string[] = []
    for (const file of files(join(__dirname, '../../app'))) {
      for (const match of readFileSync(file, 'utf8').matchAll(/\btw\(\s*'([\w.]+)'/g)) {
        if (typeof get(en as Tree, match[1]!) !== 'string') missing.push(`${file}: ${match[1]}`)
      }
    }
    expect(missing).toEqual([])
  })
})
