import { describe, expect, it } from 'vitest'
import { finnAdUrl, isFinnHostname, isFinnImageHostname, parseFinnAdId } from '../../shared/finn-import'
import { decodeHtmlEntities, htmlToMarkdown } from '../../server/utils/htmlToMarkdown'
import {
  extractFinnCompanyLogoUrl,
  extractFinnEmploymentChips,
  extractFinnFact,
  extractJobPostingJsonLd,
  finnImageUrl,
  FinnImportError,
  mapNorwegianJobType,
  mapRemoteOption,
  mapSchemaEmploymentType,
  parseFinnAdPage,
  parseNorwegianDate,
  resolveApplicationDeadline,
} from '../../server/utils/finnImport'

describe('parseFinnAdId', () => {
  it('reads the canonical ad URL', () => {
    expect(parseFinnAdId('https://www.finn.no/job/ad/475531414')).toBe('475531414')
    expect(parseFinnAdId('https://www.finn.no/job/ad/475531414/')).toBe('475531414')
  })

  it('reads the forms FINN itself hands out', () => {
    // Legacy query URL, still sent by FINN's email alerts.
    expect(parseFinnAdId('https://www.finn.no/job/fulltime/ad.html?finnkode=475531414')).toBe('475531414')
    // Short link from the Share button.
    expect(parseFinnAdId('https://www.finn.no/475531414')).toBe('475531414')
    // Mobile host, with the tracking parameter the share menu adds.
    expect(parseFinnAdId('https://m.finn.no/job/ad/475531414?taid=Share_ad_x')).toBe('475531414')
    // The bare finnkode, as printed on the ad itself.
    expect(parseFinnAdId('475531414')).toBe('475531414')
  })

  it('accepts a paste that lost its scheme', () => {
    expect(parseFinnAdId('www.finn.no/job/ad/475531414')).toBe('475531414')
    expect(parseFinnAdId('  finn.no/job/ad/475531414  ')).toBe('475531414')
  })

  it('rejects other sites, including ones that merely contain the name', () => {
    expect(parseFinnAdId('https://finn.no.evil.example/job/ad/475531414')).toBeNull()
    expect(parseFinnAdId('https://notfinn.no/job/ad/475531414')).toBeNull()
    expect(parseFinnAdId('https://www.nav.no/job/ad/475531414')).toBeNull()
  })

  it('rejects FINN pages that are not one job ad', () => {
    expect(parseFinnAdId('https://www.finn.no/job/search?q=utvikler')).toBeNull()
    expect(parseFinnAdId('https://www.finn.no/')).toBeNull()
    // A car ad is a real FINN item, but not a job.
    expect(parseFinnAdId('https://www.finn.no/mobility/item/475531414')).toBeNull()
  })

  it('rejects non-http schemes and unparseable input', () => {
    expect(parseFinnAdId('javascript:alert(1)')).toBeNull()
    expect(parseFinnAdId('file:///etc/passwd')).toBeNull()
    expect(parseFinnAdId('')).toBeNull()
    expect(parseFinnAdId(null)).toBeNull()
  })

  it('rejects numbers too short to be an ad id', () => {
    expect(parseFinnAdId('2026')).toBeNull()
    expect(parseFinnAdId('https://www.finn.no/job/ad/12')).toBeNull()
  })

  it('always rebuilds the canonical URL, dropping tracking parameters', () => {
    const adId = parseFinnAdId('https://m.finn.no/job/ad/475531414?taid=Share_ad_x#apply')!
    expect(finnAdUrl(adId)).toBe('https://www.finn.no/job/ad/475531414')
  })
})

describe('isFinnHostname', () => {
  it('matches FINN and its subdomains only', () => {
    expect(isFinnHostname('finn.no')).toBe(true)
    expect(isFinnHostname('WWW.FINN.NO')).toBe(true)
    expect(isFinnHostname('m.finn.no.')).toBe(true)
    expect(isFinnHostname('finn.no.example.com')).toBe(false)
    expect(isFinnHostname('myfinn.no')).toBe(false)
  })
})

describe('htmlToMarkdown', () => {
  it('keeps the list structure a job ad is mostly made of', () => {
    // The shape FINN's editor emits: list content wrapped in its own block.
    const html = '<p>Vi søker deg som</p><ul><li><p>Er nøyaktig</p></li><li><p>Har godt håndlag</p></li></ul>'
    expect(htmlToMarkdown(html)).toBe('Vi søker deg som\n\n- Er nøyaktig\n- Har godt håndlag')
  })

  it('numbers ordered lists and indents nested ones', () => {
    const html = '<ol><li>First</li><li>Second<ul><li>Detail</li></ul></li></ol>'
    expect(htmlToMarkdown(html)).toBe('1. First\n2. Second\n  - Detail')
  })

  it('carries emphasis, with the markers hugging the words', () => {
    expect(htmlToMarkdown('<p><strong>Arbeidsoppgaver</strong></p>')).toBe('**Arbeidsoppgaver**')
    expect(htmlToMarkdown('<p>Vi <em>tilbyr</em> mye</p>')).toBe('Vi *tilbyr* mye')
    // A space inside the tag must not end up inside the markers, where
    // CommonMark stops reading it as emphasis at all.
    expect(htmlToMarkdown('<p>Vi <strong>tilbyr </strong>mye</p>')).toBe('Vi **tilbyr** mye')
  })

  it('drops empty paragraphs and bullets rather than emitting blank markers', () => {
    expect(htmlToMarkdown('<p></p><p>Barel utvikler</p><ul><li></li></ul>')).toBe('Barel utvikler')
  })

  it('maps headings under the page H1', () => {
    expect(htmlToMarkdown('<h1>Om oss</h1><h3>Vi tilbyr</h3>')).toBe('## Om oss\n\n### Vi tilbyr')
  })

  it('keeps real links and drops ones that cannot be clicked', () => {
    expect(htmlToMarkdown('<p><a href="https://barel.no">Barel</a></p>')).toBe('[Barel](https://barel.no)')
    expect(htmlToMarkdown('<p><a href="javascript:alert(1)">Klikk</a></p>')).toBe('Klikk')
    expect(htmlToMarkdown('<p><a href="/job/ad/1">Relativ</a></p>')).toBe('Relativ')
  })

  it('never lets source markup reach a field rendered as markdown', () => {
    expect(htmlToMarkdown('<script>alert(1)</script><p>Trygt</p>')).toBe('Trygt')
    expect(htmlToMarkdown('<p>5 * 3 og [ikke en lenke]</p>')).toBe('5 \\* 3 og \\[ikke en lenke\\]')
    // Text that would otherwise be read as a list marker or heading.
    expect(htmlToMarkdown('<p># Ikke en overskrift</p>')).toBe('\\# Ikke en overskrift')
  })

  it('decodes entities, including the emoji job ads are full of', () => {
    expect(decodeHtmlEntities('Heisann! &#x1f44b;')).toBe('Heisann! 👋')
    expect(decodeHtmlEntities('R&amp;D i M&oslash;re')).toBe('R&D i Møre')
    // Not an entity — left exactly as it was rather than mangled.
    expect(decodeHtmlEntities('100 % & mer')).toBe('100 % & mer')
  })

  it('returns nothing for nothing', () => {
    expect(htmlToMarkdown('')).toBe('')
    expect(htmlToMarkdown(null)).toBe('')
  })
})

describe('mapNorwegianJobType', () => {
  it('uses the extent only when the employment form says nothing', () => {
    expect(mapNorwegianJobType('Fast stilling', 'Heltid')).toBe('full_time')
    expect(mapNorwegianJobType('Fast stilling', 'Deltid')).toBe('part_time')
    expect(mapNorwegianJobType(null, 'Deltid')).toBe('part_time')
  })

  it('reads the Norwegian employment forms schema.org flattens away', () => {
    expect(mapNorwegianJobType('Vikariat stilling', 'Deltid')).toBe('temporary')
    expect(mapNorwegianJobType('Sommer/Sesong stilling', 'Deltid')).toBe('seasonal')
    expect(mapNorwegianJobType('Engasjement stilling', 'Heltid')).toBe('contract')
    expect(mapNorwegianJobType('Lærlingplass', 'Heltid')).toBe('apprenticeship')
    expect(mapNorwegianJobType('Trainee', 'Heltid')).toBe('internship')
    expect(mapNorwegianJobType('Selvstendig næringsdrivende', 'Heltid')).toBe('freelance')
    expect(mapNorwegianJobType('Ringevikar', 'Deltid')).toBe('per_diem')
  })

  it('gives up rather than guessing, so the JSON-LD fallback can answer', () => {
    expect(mapNorwegianJobType(null, null)).toBeNull()
    expect(mapNorwegianJobType('Noe helt annet', 'Heltid')).toBeNull()
  })
})

describe('mapSchemaEmploymentType', () => {
  it('reads the array FINN publishes', () => {
    expect(mapSchemaEmploymentType(['FULL_TIME'])).toBe('full_time')
    expect(mapSchemaEmploymentType(['PART_TIME', 'TEMPORARY'])).toBe('temporary')
    expect(mapSchemaEmploymentType(['PART_TIME'])).toBe('part_time')
    expect(mapSchemaEmploymentType('INTERN')).toBe('internship')
  })

  it('falls back to full-time on anything it does not recognise', () => {
    expect(mapSchemaEmploymentType(undefined)).toBe('full_time')
    expect(mapSchemaEmploymentType(['OTHER'])).toBe('full_time')
  })
})

describe('mapRemoteOption', () => {
  it('reads the negative before the positive it contains', () => {
    expect(mapRemoteOption('Ingen hjemmekontor')).toBe('onsite')
    expect(mapRemoteOption('Delvis hjemmekontor')).toBe('hybrid')
    expect(mapRemoteOption('Kun hjemmekontor')).toBe('remote')
    expect(mapRemoteOption(null)).toBeNull()
    expect(mapRemoteOption('Ukjent')).toBeNull()
  })
})

// A cut-down copy of the parts of a FINN ad page this reads. Kept small on
// purpose: a saved 360 KB page would be a fixture nobody could review.
const AD_PAGE = `<!doctype html><html><head>
<script type="application/ld+json">{"script:ld+json":{"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[]}}</script>
<script type="application/ld+json">{"script:ld+json":{
  "@context":"https://schema.org","@type":"JobPosting","datePosted":"2026-09-04",
  "description":"<p></p><p>Barel utvikler elektronikk.</p><p><strong>Arbeidsoppgaver</strong></p><ul><li><p>Montering</p></li><li><p>Kontroll</p></li></ul>",
  "employmentType":["FULL_TIME"],
  "hiringOrganization":{"@type":"Organization","name":"Barel AS"},
  "identifier":"475531414",
  "jobLocation":{"@type":"Place","address":{"@type":"PostalAddress","addressCountry":"NO","addressLocality":"Kirkenes","postalCode":"9900","streetAddress":"Havneveien 8"}},
  "title":"Produksjonsmedarbeider","validThrough":"2026-09-18"}}</script>
</head><body>
<img alt="Barel AS logo" class="h-full w-full object-contain" fetchPriority="high" height="876" loading="eager" sizes="56px" src="https://images.finncdn.no/dynamic/default/2023/3/vertical-5/9d2/d49_1708590936.jpg" srcSet="https://images.finncdn.no/dynamic/80w/2023/3/vertical-5/9d2/d49_1708590936.jpg 80w" width="2947"/>
<section><h2 class="t2 md:t1 mb-6">Produksjonsmedarbeider</h2>
<div class="flex flex-row items-center gap-8"><div class="text-caption flex-1">Fast stilling<!-- --> ∙ <!-- -->Heltid<!-- --> ∙ <!-- -->Kirkenes</div></div>
<ul><li class="flex flex-col"><span class="text-caption md:text-body">Søknadsfrist</span> <strong class="key-info-text">18.9.2026</strong></li>
<li class="flex flex-col"><span class="text-caption md:text-body">Mulighet for hjemmekontor</span> <strong class="key-info-text">Ingen hjemmekontor</strong></li>
<li class="flex flex-col"><span class="text-caption md:text-body">Antall stillinger</span> <strong class="key-info-text">2 stillinger</strong></li></ul></section>
<section><ul><li><span class="font-bold">Sted<!-- -->:</span> <!-- -->Havneveien 8,<!-- --> <!-- -->9900<!-- --> <!-- -->Kirkenes</li>
<li><span class="font-bold">Hjemmekontor<!-- -->:</span> <!-- -->Ingen hjemmekontor</li></ul></section>
<aside><img alt="Securitas Norge logo" class="max-h-full w-full object-contain" loading="lazy" src="https://images.finncdn.no/dynamic/480w/logo/1669560207/20210315/d868.jpg"/></aside>
</body></html>`

/** 2026-09-04, the day the fixture ad was posted. */
const NOW = new Date('2026-09-04T09:00:00Z')

describe('parseFinnAdPage', () => {
  it('maps a FINN ad onto job fields', () => {
    const draft = parseFinnAdPage(AD_PAGE, NOW)

    expect(draft.title).toBe('Produksjonsmedarbeider')
    expect(draft.description).toBe(
      'Barel utvikler elektronikk.\n\n**Arbeidsoppgaver**\n\n- Montering\n- Kontroll',
    )
    expect(draft.type).toBe('full_time')
    expect(draft.remoteStatus).toBe('onsite')
    expect(draft.validThrough).toBe('2026-09-18')
    expect(draft.openings).toBe(2)
    expect(draft.companyName).toBe('Barel AS')
    expect(draft.companyLogoUrl).toBe(
      'https://images.finncdn.no/dynamic/640w/2023/3/vertical-5/9d2/d49_1708590936.jpg',
    )
    // No pay stated, which is the norm for a Norwegian ad.
    expect(draft.salaryMin).toBeNull()
    expect(draft.salaryCurrency).toBeNull()
  })

  it('keeps a small town the geo dataset does not carry', () => {
    // Kirkenes is under the dataset's population floor. The ad still stated the
    // right city, so it is kept as written — it just arrives with no region.
    const draft = parseFinnAdPage(AD_PAGE, NOW)

    expect(draft.locationCity).toBe('Kirkenes')
    expect(draft.locationRegion).toBeNull()
    expect(draft.locationCountry).toBe('NO')
    expect(draft.locationPostalCode).toBe('9900')
  })

  it('adds the region for a city the dataset knows, so it places like a picked one', () => {
    // The career page groups roles on the derived display string, so an
    // imported "Bergen" has to come back the same shape the picker would give.
    const draft = parseFinnAdPage(AD_PAGE.replace(/Kirkenes/g, 'Bergen'), NOW)

    expect(draft.locationCity).toBe('Bergen')
    expect(draft.locationRegion).toBe('Vestland')
  })

  it('drops an address it cannot place at all', () => {
    // A postal code with no country only mis-pins the listing on a board.
    const draft = parseFinnAdPage(AD_PAGE.replace('"addressCountry":"NO",', ''), NOW)

    expect(draft.locationCountry).toBeNull()
    expect(draft.locationCity).toBeNull()
    expect(draft.locationPostalCode).toBeNull()
  })

  it('drops a deadline that has already passed', () => {
    // Carrying it over would block publishing with an error pointing at a field
    // the recruiter never filled in.
    expect(parseFinnAdPage(AD_PAGE, new Date('2026-10-01T09:00:00Z')).validThrough).toBeNull()
  })

  it('keeps a deadline that falls on today', () => {
    // "Apply by 18 September" is still open all of 18 September.
    expect(parseFinnAdPage(AD_PAGE, new Date('2026-09-18T22:00:00Z')).validThrough).toBe('2026-09-18')
  })

  it('sets no deadline for an ad that says Snarest', () => {
    const page = AD_PAGE
      .replace('>18.9.2026<', '>Snarest<')
      .replace('"validThrough":"2026-09-18"', '"validThrough":null')

    expect(parseFinnAdPage(page, NOW).validThrough).toBeNull()
  })

  it('prefers the page chips over the JSON-LD employment type', () => {
    // FINN publishes a vikariat as FULL_TIME; the page calls it what it is.
    const page = AD_PAGE.replace('Fast stilling', 'Vikariat stilling')
    expect(parseFinnAdPage(page, NOW).type).toBe('temporary')
  })

  it('falls back to the JSON-LD when the chips cannot be read', () => {
    const page = AD_PAGE.replace(/∙/g, '·')
    expect(parseFinnAdPage(page, NOW).type).toBe('full_time')
  })

  it('imports what it can when the optional page furniture is gone', () => {
    const page = AD_PAGE.replace(/<section>[\s\S]*<\/section>/, '')
    const draft = parseFinnAdPage(page, NOW)

    expect(draft.title).toBe('Produksjonsmedarbeider')
    expect(draft.remoteStatus).toBeNull()
    expect(draft.openings).toBeNull()
  })

  it('refuses a FINN page that is not a job ad', () => {
    expect(() => parseFinnAdPage('<html><body>Til salgs</body></html>'))
      .toThrow(FinnImportError)
    expect(() => parseFinnAdPage('<html><body>Til salgs</body></html>'))
      .toThrow(/not a job ad/i)
  })

  it('survives a malformed JSON-LD block sitting before the real one', () => {
    const page = `<script type="application/ld+json">{ broken</script>${AD_PAGE}`
    expect(parseFinnAdPage(page, NOW).title).toBe('Produksjonsmedarbeider')
  })
})

describe('extractFinnCompanyLogoUrl', () => {
  it('takes the logo beside the ad, narrowed to a deliverable width', () => {
    // The ad links whatever the advertiser uploaded — 2947px wide here, for a
    // mark drawn at 56. FINN builds the narrow variant from the same path.
    expect(extractFinnCompanyLogoUrl(AD_PAGE, 'Barel AS')).toBe(
      'https://images.finncdn.no/dynamic/640w/2023/3/vertical-5/9d2/d49_1708590936.jpg',
    )
  })

  it('leaves the recommended employers further down the page alone', () => {
    // Securitas has the same markup on this page, and is not who is hiring.
    // An ad whose advertiser uploaded no logo must import none, not theirs.
    const page = AD_PAGE.replace('alt="Barel AS logo"', 'alt="Barel AS bilde"')

    expect(extractFinnCompanyLogoUrl(page, 'Barel AS')).toBeNull()
    expect(parseFinnAdPage(page, NOW).companyLogoUrl).toBeNull()
  })

  it('matches an alt text through entities and stray whitespace', () => {
    const page = AD_PAGE.replace('alt="Barel AS logo"', 'alt="Barel &amp; Co  logo"')

    expect(extractFinnCompanyLogoUrl(page, 'Barel & Co')).toBe(
      'https://images.finncdn.no/dynamic/640w/2023/3/vertical-5/9d2/d49_1708590936.jpg',
    )
  })

  it('has nothing to match against when the ad names no company', () => {
    expect(extractFinnCompanyLogoUrl(AD_PAGE, null)).toBeNull()
  })

  it('refuses an image the ad points at somewhere other than FINN', () => {
    const page = AD_PAGE.replace(
      'https://images.finncdn.no/dynamic/default/2023/3/vertical-5/9d2/d49_1708590936.jpg',
      'http://169.254.169.254/latest/meta-data/',
    )

    expect(extractFinnCompanyLogoUrl(page, 'Barel AS')).toBeNull()
  })
})

describe('finnImageUrl', () => {
  it('narrows the size segment the CDN is asked for, whatever it currently is', () => {
    expect(finnImageUrl('https://images.finncdn.no/dynamic/default/item/1/abc'))
      .toBe('https://images.finncdn.no/dynamic/640w/item/1/abc')
    expect(finnImageUrl('https://images.finncdn.no/dynamic/80w/item/1/abc'))
      .toBe('https://images.finncdn.no/dynamic/640w/item/1/abc')
  })

  it('leaves a path it does not recognise as-is', () => {
    expect(finnImageUrl('https://images.finncdn.no/other/logo.png'))
      .toBe('https://images.finncdn.no/other/logo.png')
  })

  it('resolves a protocol-relative or root-relative src against FINN', () => {
    expect(finnImageUrl('//images.finncdn.no/other/logo.png'))
      .toBe('https://images.finncdn.no/other/logo.png')
    expect(finnImageUrl('/pkg/logo.png')).toBe('https://www.finn.no/pkg/logo.png')
  })

  it('is the allowlist that decides what this server will fetch', () => {
    // The URL comes out of someone else's markup, so nothing but https on
    // FINN's own hosts gets through to a fetch.
    expect(finnImageUrl('http://images.finncdn.no/other/logo.png')).toBeNull()
    expect(finnImageUrl('https://images.finncdn.no.evil.example/logo.png')).toBeNull()
    expect(finnImageUrl('https://evil.example/logo.png')).toBeNull()
    expect(finnImageUrl('http://169.254.169.254/latest/meta-data/')).toBeNull()
    expect(finnImageUrl('file:///etc/passwd')).toBeNull()
    expect(finnImageUrl('javascript:alert(1)')).toBeNull()
    expect(finnImageUrl('')).toBeNull()
    expect(finnImageUrl(null)).toBeNull()
  })
})

describe('isFinnImageHostname', () => {
  it('accepts every host FINN serves from, including the image CDN', () => {
    expect(isFinnImageHostname('images.finncdn.no')).toBe(true)
    expect(isFinnImageHostname('finncdn.no')).toBe(true)
    expect(isFinnImageHostname('www.finn.no')).toBe(true)
  })

  it('rejects hostnames that merely contain one', () => {
    expect(isFinnImageHostname('finncdn.no.evil.example')).toBe(false)
    expect(isFinnImageHostname('notfinncdn.no')).toBe(false)
    expect(isFinnImageHostname('evil.example')).toBe(false)
  })
})

describe('parseNorwegianDate', () => {
  it('reads the day-first format FINN prints, padded or not', () => {
    expect(parseNorwegianDate('20.09.2026')).toBe('2026-09-20')
    expect(parseNorwegianDate('7.9.2026')).toBe('2026-09-07')
  })

  it('does not fall for the American reading of the same string', () => {
    // `new Date('7.9.2026')` is 9 July in an en-US locale. It is 7 September.
    expect(parseNorwegianDate('7.9.2026')).not.toBe('2026-07-09')
  })

  it('rejects dates that do not exist rather than rolling them over', () => {
    expect(parseNorwegianDate('31.02.2026')).toBeNull()
    expect(parseNorwegianDate('20.13.2026')).toBeNull()
  })

  it('returns null for wording that is not a date', () => {
    expect(parseNorwegianDate('Snarest')).toBeNull()
    expect(parseNorwegianDate(null)).toBeNull()
  })
})

describe('resolveApplicationDeadline', () => {
  const deadlineFact = (value: string) =>
    `<li><span class="text-caption md:text-body">Søknadsfrist</span> <strong class="key-info-text">${value}</strong></li>`

  it('takes the structured date when the ad states one', () => {
    expect(resolveApplicationDeadline(deadlineFact('20.09.2026'), '2026-09-20', NOW)).toBe('2026-09-20')
  })

  it('sets nothing when the ad says there is no fixed deadline', () => {
    // The printed wording overrules the structured field: importing anything
    // here would invent a date the advertiser deliberately did not give.
    for (const wording of ['Snarest', 'Snarest mulig', 'Løpende', 'Fortløpende', 'Ingen frist']) {
      expect(resolveApplicationDeadline(deadlineFact(wording), '2026-09-20', NOW)).toBeNull()
    }
  })

  it('falls back to the printed date when the structured one is missing', () => {
    expect(resolveApplicationDeadline(deadlineFact('28.9.2026'), null, NOW)).toBe('2026-09-28')
  })

  it('sets nothing when the ad states no deadline at all', () => {
    expect(resolveApplicationDeadline('<html></html>', null, NOW)).toBeNull()
  })
})

describe('page scraping helpers', () => {
  it('reads a labelled fact from either of the two shapes FINN uses', () => {
    expect(extractFinnFact(AD_PAGE, 'Antall stillinger')).toBe('2 stillinger')
    expect(extractFinnFact(AD_PAGE, 'Hjemmekontor')).toBe('Ingen hjemmekontor')
    expect(extractFinnFact(AD_PAGE, 'Finnes ikke')).toBeNull()
  })

  it('anchors the employment chips to the ad title', () => {
    expect(extractFinnEmploymentChips(AD_PAGE)).toEqual({ form: 'Fast stilling', extent: 'Heltid' })
  })

  it('finds the JobPosting inside FINN\'s extra wrapper layer', () => {
    expect(extractJobPostingJsonLd(AD_PAGE)?.title).toBe('Produksjonsmedarbeider')
    expect(extractJobPostingJsonLd('<html></html>')).toBeNull()
  })
})
