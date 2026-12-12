import { test, expect } from '../fixtures'
import type { Page } from '@playwright/test'

/**
 * Critical flow: billing is sales-led.
 *
 * There is no in-app checkout. Every upgrade surface ends in a "Book a demo"
 * link, and the server refuses Stripe Checkout even to an owner who posts to
 * the Better Auth endpoint by hand. So we test the seams we own:
 *  1. The free-tier billing page offers a demo, not a plan list or a price.
 *  2. [needs Stripe config] POST /api/auth/subscription/upgrade is refused.
 *  3. [needs Stripe config] The webhook endpoint rejects forged/unsigned events,
 *     so nobody can grant themselves a paid plan by POSTing a fake event.
 *
 * (2) and (3) self-skip when the instance has no Stripe keys, detected via
 * /api/billing/status.
 */

const BILLING_URL = '/dashboard/settings/billing'

async function billingEnabled(page: Page): Promise<boolean> {
  const res = await page.request.get('/api/billing/status')
  if (!res.ok()) return false
  const body = await res.json()
  return body?.enabled === true
}

test.describe('Sales-led billing', () => {
  test('renders the billing page state for the org', async ({ authenticatedPage }) => {
    const page = authenticatedPage
    await page.goto(BILLING_URL)
    await page.waitForLoadState('networkidle')

    if (await billingEnabled(page)) {
      // A fresh org is on the free plan and is offered a demo — no plan cards,
      // no dollar amounts anywhere on the page.
      await expect(page.getByRole('heading', { name: 'Current plan: Free' })).toBeVisible()
      await expect(page.getByRole('link', { name: /Book a demo/ }).first()).toBeVisible()
      await expect(page.getByRole('button', { name: /^(Upgrade to|Switch to|Choose) / })).toHaveCount(0)
      await expect(page.locator('main, body')).not.toContainText(/\$\d/)
    }
    else {
      await expect(page.getByText("Billing isn't enabled on this instance")).toBeVisible()
    }
  })

  test('refuses self-serve checkout at the API', async ({ authenticatedPage }) => {
    const page = authenticatedPage
    test.skip(!(await billingEnabled(page)), 'Stripe billing not configured on this instance')

    const status = await (await page.request.get('/api/billing/status')).json()
    // Any org id will do: the refusal is independent of membership.
    const res = await page.request.post('/api/auth/subscription/upgrade', {
      data: {
        plan: 'team',
        referenceId: status?.usage?.orgId ?? 'org_any',
        customerType: 'organization',
        successUrl: '/dashboard',
        cancelUrl: '/dashboard',
      },
    })
    expect(res.ok(), 'self-serve upgrade must be refused').toBe(false)
    expect(res.status()).toBeGreaterThanOrEqual(400)
  })

  test('rejects forged / unsigned webhook events', async ({ authenticatedPage }) => {
    const page = authenticatedPage
    test.skip(!(await billingEnabled(page)), 'Stripe billing not configured on this instance')

    // A fake "subscription activated" event with a bogus signature must not be
    // accepted — otherwise anyone could grant their org a paid plan for free.
    const forged = await page.request.post('/api/auth/stripe/webhook', {
      headers: { 'stripe-signature': 't=1,v1=deadbeef', 'content-type': 'application/json' },
      data: JSON.stringify({ id: 'evt_forged', type: 'customer.subscription.created' }),
    })
    expect(forged.ok(), 'forged webhook must be rejected').toBe(false)
    expect(forged.status()).toBeGreaterThanOrEqual(400)
  })
})
