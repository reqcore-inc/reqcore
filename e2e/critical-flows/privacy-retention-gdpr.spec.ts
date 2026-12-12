import { readFileSync } from 'node:fs'
import postgres from 'postgres'
import {
  test,
  expect,
  acceptPrivacyNotice,
  declineAnalyticsConsent,
  e2eDatabaseUrl,
  publishableDescription,
  JOB_LOCATION_PARTS,
} from '../fixtures'

type CreatedCandidate = {
  id: string
  firstName: string
  lastName: string
  email: string
}

type CreatedJob = {
  id: string
  slug: string
  title: string
}

async function createCandidate(
  page: Parameters<Parameters<typeof test>[1]>[0]['page'],
  input: { firstName: string, lastName: string, email: string },
): Promise<CreatedCandidate> {
  const response = await page.request.post('/api/candidates', {
    data: {
      ...input,
      phone: '+47 900 00 000',
      quickNotes: 'Created for GDPR critical-flow coverage',
    },
  })
  expect(response.status()).toBe(201)
  return response.json()
}

async function createOpenJob(
  page: Parameters<Parameters<typeof test>[1]>[0]['page'],
  title: string,
): Promise<CreatedJob> {
  const response = await page.request.post('/api/jobs', {
    data: {
      title,
      // Opening a role runs the publish guard, which wants a description of real
      // length and a country the job boards can place it in.
      description: publishableDescription('A published role used to verify the applicant privacy notice.'),
      ...JOB_LOCATION_PARTS,
      type: 'full_time',
      status: 'open',
      phoneRequirement: 'optional',
      resumeRequirement: 'optional',
      requireCoverLetter: false,
      autoScoreOnApply: false,
      questions: [],
      criteria: [],
    },
  })
  expect(response.status()).toBe(201)
  return response.json()
}

/** The privacy-notice record written when an application is submitted. */
async function readPrivacyNoticeRecord(email: string) {
  const sql = postgres(e2eDatabaseUrl(), { max: 1 })
  try {
    const rows = await sql`
      select n.application_id, n.notice_version, n.policy_text, n.policy_url, n.ai_screening_disclosed, n.accepted_at
      from application_privacy_notice n
      join candidate c on c.id = n.candidate_id
      where lower(c.email) = ${email.toLowerCase()}
    `
    return rows[0] ?? null
  }
  finally {
    await sql.end()
  }
}

async function backdateForRetention(candidateIds: string[]) {
  const sql = postgres(e2eDatabaseUrl(), { max: 1 })
  const oldDate = new Date()
  oldDate.setFullYear(oldDate.getFullYear() - 3)

  try {
    await sql`
      update candidate
      set created_at = ${oldDate}, updated_at = ${oldDate}
      where id in ${sql(candidateIds)}
    `
    await sql`
      update org_settings
      set retention_activated_at = ${oldDate}
      where organization_id = (
        select organization_id from candidate where id = ${candidateIds[0]}
      )
    `
  }
  finally {
    await sql.end()
  }
}

/** jobs.form.privacyConsentRequired — what the form says when the box is untouched. */
const CONSENT_REQUIRED = 'Please confirm you have read the privacy information before submitting.'

test.describe('Privacy, retention, and GDPR critical flows', () => {
  test('saved policy is persisted and shown on the public application form', async ({ authenticatedPage, browser }) => {
    const page = authenticatedPage
    const jobTitle = `Privacy Notice Role ${Date.now()}`
    const notice = 'We use your application data only to assess your candidacy and meet recruitment obligations.'
    const policyUrl = 'https://example.com/recruitment-privacy'
    const contactEmail = 'privacy@example.com'

    // Deliberately NOT granting a paid plan: retention controls must work on
    // every plan. This assertion is the regression guard for C5.
    await page.goto('/dashboard/settings/retention')
    await page.waitForLoadState('networkidle')

    const policySection = page.locator('section').filter({
      has: page.getByRole('heading', { name: 'Retention policy' }),
    })
    await policySection.getByRole('checkbox', { name: 'Enable automated retention' }).check()
    await policySection.locator('input[type="text"]').nth(0).fill('18')
    await policySection.locator('input[type="text"]').nth(1).fill('45')
    await page.getByPlaceholder('https://example.com/privacy').fill(policyUrl)
    await page.getByPlaceholder('privacy@example.com').fill(contactEmail)
    await page.getByPlaceholder(/We process your application data/).fill(notice)

    const settingsResponse = page.waitForResponse(response =>
      response.request().method() === 'PATCH'
      && new URL(response.url()).pathname === '/api/org-settings',
    )
    await page.getByRole('button', { name: 'Save changes' }).click()
    expect((await settingsResponse).status()).toBe(200)
    await expect(page.getByRole('button', { name: 'Saved!' })).toBeVisible()

    await page.reload()
    await expect(policySection.getByRole('checkbox', { name: 'Enable automated retention' })).toBeChecked()
    await expect(policySection.locator('input[type="text"]').nth(0)).toHaveValue('18')
    await expect(policySection.locator('input[type="text"]').nth(1)).toHaveValue('45')
    await expect(page.getByPlaceholder('https://example.com/privacy')).toHaveValue(policyUrl)
    await expect(page.getByPlaceholder('privacy@example.com')).toHaveValue(contactEmail)
    await expect(page.getByPlaceholder(/We process your application data/)).toHaveValue(notice)

    const job = await createOpenJob(page, jobTitle)
    const applicantContext = await browser.newContext()
    await declineAnalyticsConsent(applicantContext)
    const applicantPage = await applicantContext.newPage()

    // Set inside the try, asserted on the recruiter side once the applicant
    // context is closed.
    let noticeApplicationId = ''

    try {
      // The form carries the summary and the gate; the notice itself lives one
      // click away, so the candidate reads it on a page of its own.
      await applicantPage.goto(`/jobs/${job.slug}/apply`)
      // Pressing Submit is the first thing this flow does, and the button is a
      // real `type="submit"`: hit before hydration lands it is a plain browser
      // form submit, which reloads the page instead of running validation.
      await applicantPage.waitForLoadState('networkidle')
      await expect(applicantPage.getByRole('heading', { name: jobTitle })).toBeVisible()
      const submitButton = applicantPage.getByRole('button', { name: /submit/i })
      await submitButton.waitFor({ state: 'visible', timeout: 15_000 })

      // Fill everything except the acknowledgement, so the box is provably the
      // only thing holding the submission back.
      const applicantEmail = `privacy.applicant.${Date.now()}@example.com`
      await applicantPage.getByLabel('First name').fill('Privacy')
      await applicantPage.getByLabel('Last name').fill('Applicant')
      await applicantPage.getByLabel('Email').fill(applicantEmail)

      // The gate is a validation rule, not a `disabled` attribute: a pale button
      // never said what was missing, and it suppressed implicit submission from
      // the fields. Submitting without the box says so, next to the box, and the
      // application stays on screen.
      const consentError = applicantPage.getByText(CONSENT_REQUIRED)
      await submitButton.click()
      await expect(consentError).toBeVisible()
      expect(applicantPage.url()).toContain(`/jobs/${job.slug}/apply`)

      // Opens in a new tab on purpose: reading the notice must not throw away a
      // half-filled application.
      const [privacyPage] = await Promise.all([
        applicantContext.waitForEvent('page'),
        applicantPage.getByRole('link', { name: /Read the privacy information/i }).first().click(),
      ])
      await privacyPage.waitForLoadState('networkidle')
      expect(privacyPage.url()).toContain(`/jobs/${job.slug}/privacy`)

      // Everything Art. 13 requires and the old grey footnote left out.
      await expect(privacyPage.getByText(notice)).toBeVisible()
      await expect(privacyPage.getByText('18 months', { exact: false })).toBeVisible()
      // Named in the complaints section and again as a link, hence .first().
      await expect(privacyPage.getByText('Datatilsynet', { exact: false }).first()).toBeVisible()
      await expect(privacyPage.getByRole('link', { name: 'Privacy policy', exact: true }))
        .toHaveAttribute('href', policyUrl)
      // CI configures no Stripe, which is self-hosted mode: the organization
      // runs the software, so the notice must not name Reqcore as processor
      // or point at the hosted service's policy.
      await expect(privacyPage.getByText('Reqcore, the software vendor, has no access to it', { exact: false }))
        .toBeVisible()
      await expect(privacyPage.getByRole('link', { name: "Reqcore's privacy policy" }))
        .toHaveCount(0)
      await expect(privacyPage.getByRole('link', { name: contactEmail }))
        .toHaveAttribute('href', `mailto:${contactEmail}`)
      await privacyPage.close()

      // Ticking the box clears the gate, and the acceptance is recorded against
      // the application with the notice version and a snapshot of what this
      // applicant was actually shown. The identity fields survived the trip to
      // the notice and back — reading it must not cost the applicant the form.
      await expect(applicantPage.getByLabel('First name')).toHaveValue('Privacy')
      await expect(applicantPage.getByLabel('Email')).toHaveValue(applicantEmail)
      await acceptPrivacyNotice(applicantPage)
      await expect(consentError).toBeHidden()

      const [applyResponse] = await Promise.all([
        applicantPage.waitForResponse(resp =>
          resp.url().includes(`/api/public/jobs/${job.slug}/apply`)
          && resp.request().method() === 'POST',
        { timeout: 30_000 }),
        submitButton.click(),
      ])
      expect(applyResponse.status()).toBeLessThan(300)

      const record = await readPrivacyNoticeRecord(applicantEmail)
      expect(record, 'an application must leave a privacy-notice record').not.toBeNull()
      expect(record!.notice_version).toContain('candidate-privacy@')
      expect(record!.policy_text).toBe(notice)
      expect(record!.policy_url).toBe(policyUrl)
      expect(record!.ai_screening_disclosed).toBe(false)
      noticeApplicationId = String(record!.application_id)

      // The gate is server-side too: a client that skips the checkbox is refused,
      // because a disabled button proves nothing about a public endpoint.
      const skipped = await applicantPage.request.post(`/api/public/jobs/${job.slug}/apply`, {
        data: {
          firstName: 'Skipped',
          lastName: 'Consent',
          email: `skipped.consent.${Date.now()}@example.com`,
          responses: [],
        },
      })
      expect(skipped.status()).toBe(400)
    }
    finally {
      await applicantContext.close()
    }

    // ── The recruiter side: proof stored is proof they can actually produce ──
    // A record only in the database is no help to whoever has to answer the
    // candidate or Datatilsynet, so it has to be readable in the app.
    await page.goto(`/dashboard/applications/${noticeApplicationId}`)
    await page.waitForLoadState('networkidle')

    await expect(page.getByRole('heading', { name: 'Privacy & data protection' })).toBeVisible({ timeout: 15_000 })
    const privacyEvidence = page.getByText('Candidate confirmed the privacy notice')
    await expect(privacyEvidence).toBeVisible()
    await privacyEvidence.click()
    await expect(page.getByText('candidate-privacy@', { exact: false })).toBeVisible()
    await expect(page.getByText('Art. 6(1)(b)', { exact: false })).toBeVisible()
    // The snapshot of what this applicant was shown, not whatever the settings
    // page happens to say today.
    await expect(page.getByText(notice).first()).toBeVisible()
    await expect(page.getByRole('link', { name: policyUrl })).toHaveAttribute('href', policyUrl)

    // Deep-linked rather than clicked: the tab bar collapses tabs into a "More"
    // menu at narrow widths, and this test is about the entry, not the chrome.
    await page.goto(`/dashboard/applications/${noticeApplicationId}?tab=timeline`)
    await page.waitForLoadState('networkidle')

    // Exact: the header chip also carries the phrase, followed by the date.
    await expect(page.getByText('Privacy notice accepted', { exact: true })).toBeVisible({ timeout: 15_000 })
    // Attributed to the candidate — the acknowledgment is theirs, not the
    // recruiter's and not "System".
    await expect(page.getByText('Privacy Applicant').first()).toBeVisible()

    // ── The same two things on the pipeline, which reimplements the detail view ──
    // Wide enough that the detail tab bar does not collapse into "More".
    await page.setViewportSize({ width: 1600, height: 900 })
    await page.goto(`/dashboard/jobs/${job.id}`)
    await page.waitForLoadState('networkidle')

    await expect(page.getByRole('heading', { name: 'Privacy & data protection' })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText('Candidate confirmed the privacy notice')).toBeVisible()

    await page.getByRole('button', { name: 'Timeline' }).click()
    await expect(page.getByText('Privacy notice accepted', { exact: true })).toBeVisible({ timeout: 15_000 })
  })

  test('expired candidates can be held, quarantined, exported, restored, and erased', async ({ authenticatedPage }, testInfo) => {
    const page = authenticatedPage
    const suffix = `${Date.now()}-${testInfo.retry}`
    // No paid plan: PATCH /api/org-settings with retention fields used to 402
    // for anything below Scale. It must not any more.
    const restoreCandidate = await createCandidate(page, {
      firstName: 'Restore',
      lastName: 'Candidate',
      email: `restore-${suffix}@example.com`,
    })
    const eraseCandidate = await createCandidate(page, {
      firstName: 'Erase',
      lastName: 'Candidate',
      email: `erase-${suffix}@example.com`,
    })

    const settingsResponse = await page.request.patch('/api/org-settings', {
      data: {
        retentionEnabled: true,
        retentionMonths: 2,
        quarantineDays: 30,
      },
    })
    expect(settingsResponse.status()).toBe(200)
    await backdateForRetention([restoreCandidate.id, eraseCandidate.id])

    await page.goto('/dashboard/settings/retention')
    await page.waitForLoadState('networkidle')

    const restoreRow = page.getByRole('listitem').filter({
      hasText: `${restoreCandidate.firstName} ${restoreCandidate.lastName}`,
    })
    const eraseRow = page.getByRole('listitem').filter({
      hasText: `${eraseCandidate.firstName} ${eraseCandidate.lastName}`,
    })
    await expect(restoreRow.getByText('Expired', { exact: true })).toBeVisible()
    await expect(eraseRow.getByText('Expired', { exact: true })).toBeVisible()

    // The reason is asked for in the page, not a browser prompt.
    await restoreRow.getByRole('button', { name: 'Add legal hold' }).click()
    const holdDialog = page.getByRole('dialog')
    await holdDialog.getByLabel(/Reason for the legal hold/).fill('Active legal dispute')
    await holdDialog.getByRole('button', { name: 'Add legal hold' }).click()
    await expect(holdDialog).toHaveCount(0)
    await expect(restoreRow.getByText('Exempt', { exact: true })).toBeVisible()
    await expect(restoreRow.getByText(/Active legal dispute/)).toBeVisible()

    const blockedDeletion = await page.request.delete(`/api/candidates/${restoreCandidate.id}`)
    expect(blockedDeletion.status()).toBe(409)
    expect(await blockedDeletion.text()).toContain('legal hold')

    await restoreRow.getByRole('button', { name: 'Clear legal hold' }).click()
    await expect(restoreRow.getByText('Expired', { exact: true })).toBeVisible()

    const cleanupResponse = await page.request.post('/api/admin/retention-cleanup', {
      data: { dryRun: false, batchSize: 10 },
    })
    expect(cleanupResponse.status()).toBe(200)
    const cleanup = await cleanupResponse.json()
    test.skip(cleanup.enabled !== true, 'Retention cleanup is disabled on this instance')
    expect(cleanup.enabled).toBe(true)
    expect(cleanup.quarantined).toBeGreaterThanOrEqual(2)

    await page.reload()
    await expect(restoreRow.getByText('Quarantined', { exact: true })).toBeVisible()
    await expect(eraseRow.getByText('Quarantined', { exact: true })).toBeVisible()

    const downloadPromise = page.waitForEvent('download')
    await restoreRow.getByRole('button', { name: 'Export data' }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toBe(`candidate-${restoreCandidate.id}-export.json`)
    const exportPath = await download.path()
    expect(exportPath).not.toBeNull()
    const exported = JSON.parse(readFileSync(exportPath!, 'utf8'))
    expect(exported.candidate).toMatchObject({
      id: restoreCandidate.id,
      email: restoreCandidate.email,
      firstName: restoreCandidate.firstName,
      lastName: restoreCandidate.lastName,
    })

    await restoreRow.getByRole('button', { name: 'Restore' }).click()
    await expect(restoreRow).toHaveCount(0)
    expect((await page.request.get(`/api/candidates/${restoreCandidate.id}`)).status()).toBe(200)

    // Erasing asks first, in the page: it says it cannot be undone, and stays
    // disabled until the exact name is typed — a stray click erases nothing.
    await eraseRow.getByRole('button', { name: 'Erase now' }).click()
    const eraseDialog = page.getByRole('dialog')
    await expect(eraseDialog.getByText('This cannot be undone.')).toBeVisible()
    const confirmErase = eraseDialog.getByRole('button', { name: 'Erase permanently' })
    await expect(confirmErase).toBeDisabled()
    await eraseDialog.getByRole('textbox').fill('Someone Else')
    await expect(confirmErase).toBeDisabled()
    await eraseDialog.getByRole('textbox').fill(`${eraseCandidate.firstName} ${eraseCandidate.lastName}`)
    const erasureResponse = page.waitForResponse(response =>
      response.request().method() === 'DELETE'
      && new URL(response.url()).pathname === `/api/candidates/${eraseCandidate.id}`,
    )
    await confirmErase.click()
    expect((await erasureResponse).status()).toBe(204)
    await expect(eraseRow).toHaveCount(0)
    expect((await page.request.get(`/api/candidates/${eraseCandidate.id}`)).status()).toBe(404)
  })
})
