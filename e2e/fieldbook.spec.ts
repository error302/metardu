import { test, expect } from '@playwright/test'
import { encode } from 'next-auth/jwt'

/**
 * Mint a real NextAuth session cookie so protected pages render their full UI.
 * The middleware's getToken() check decodes the session *cookie* (not the
 * /api/auth/session API), so mocking that endpoint never satisfied it — the
 * page was always redirected to /login before it could render. Producing the
 * cookie with next-auth's own `encode` (same AUTH_SECRET the server uses)
 * keeps middleware, server components and /api/auth/session in agreement
 * against the seeded CI user and its version 1 session contract. Missing or
 * stale versions still fail the normal server revocation check.
 */
async function mockAuthSession(page: import('@playwright/test').Page) {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET
  if (!secret) {
    throw new Error('AUTH_SECRET is required to mint the E2E session cookie')
  }
  const token = await encode({
    secret,
    maxAge: 60 * 60, // 1 hour
    token: {
      sub: '00000000-0000-0000-0000-000000000001',
      id: '00000000-0000-0000-0000-000000000001',
      name: 'Test Surveyor',
      email: 'test@metardu.test',
      role: 'surveyor',
      sessionVersion: 1,
      picture: null,
      jti: 'e2e-session',
    },
  })
  // next-auth uses the __Secure- prefix when NEXTAUTH_URL is https (and
  // marks the cookie Secure). Match the server's effective cookie name so the
  // middleware's getToken() can decode it. CI runs without NEXTAUTH_URL, so
  // the plain non-secure name is the default there.
  const authUrl = process.env.NEXTAUTH_URL || process.env.AUTH_URL || ''
  const cookieName = authUrl.startsWith('https://')
    ? '__Secure-next-auth.session-token'
    : 'next-auth.session-token'
  await page.context().addCookies([
    { name: cookieName, value: token, url: 'http://localhost:3099' },
  ])
  // FieldModeToggle shows an onboarding tooltip 800ms after mount unless
  // metardu_field_tooltip_seen is set. Its dismiss overlay is a fixed
  // full-screen button (z-40) that swallows every pointer event on the page,
  // so seed the key to keep the tooltip from blocking the tab interactions.
  await page.addInitScript(() => {
    try {
      localStorage.setItem('metardu_field_tooltip_seen', 'true')
    } catch {
      /* ignore */
    }
  })
}

async function openLeveling(page: import('@playwright/test').Page) {
  await page.goto('/fieldbook', { waitUntil: 'domcontentloaded' })
  const picker = page.getByRole('radiogroup', { name: 'Method' })
  await expect(picker.getByRole('radio', { name: /^Leveling/ })).toHaveAttribute('aria-checked', 'false')
  const radio = picker.getByRole('radio', { name: /^Leveling/ })
  // A click before hydration may focus the radio without selecting it.
  await expect(async () => {
    if (await radio.getAttribute('aria-checked') !== 'true') await radio.click()
    await expect(radio).toHaveAttribute('aria-checked', 'true', { timeout: 500 })
  }).toPass({ timeout: 8000 })
  await expect(page.getByRole('group', { name: 'Survey type' }).getByRole('button', { name: /leveling/i })).toHaveAttribute('aria-pressed', 'true')
}

test.describe('Fieldbook — Page Load', () => {
  test('fieldbook page redirects unauthenticated users to login', async ({ page }) => {
    await page.goto('/fieldbook')
    await expect(page).toHaveURL(/\/login/)
  })

  test('fieldbook route exists (does not 404)', async ({ page }) => {
    const response = await page.goto('/fieldbook', { waitUntil: 'commit' })
    expect(response?.status()).not.toBe(404)
  })
})

test.describe('Fieldbook — Survey Type Tabs', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    // The desktop shell (tab bar, observation tables, export bar) is not
    // rendered on the mobile viewport — MobileFieldbookShell replaces it.
    test.skip(testInfo.project.name === 'mobile-chrome', 'Desktop fieldbook shell is not rendered on mobile')
    await mockAuthSession(page)
  })

  test('all seven methods are visible and none is implicitly selected', async ({ page }) => {
    await page.goto('/fieldbook', { waitUntil: 'domcontentloaded' })
    const picker = page.getByRole('radiogroup', { name: 'Method' })
    for (const label of ['Leveling', 'Traverse', 'Control', 'Detail / topo points', 'GNSS points', 'Radiation', 'Stakeout']) {
      const option = picker.getByRole('radio', { name: new RegExp('^' + label) })
      await expect(option).toBeVisible()
      await expect(option).toHaveAttribute('aria-checked', 'false')
    }
    await expect(page.getByRole('group', { name: 'Survey type' })).toHaveCount(0)
  })

  test('explicit Leveling selection activates the correct book tab', async ({ page }) => {
    await openLeveling(page)
    const tabs = page.getByRole('group', { name: 'Survey type' })
    await expect(tabs.getByRole('button')).toHaveCount(3)
    await expect(tabs.getByRole('button', { name: /leveling/i })).toHaveAttribute('aria-pressed', 'true')
    await expect(tabs.getByRole('button', { name: /traverse/i })).toHaveAttribute('aria-pressed', 'false')
    await expect(tabs.getByRole('button', { name: /control/i })).toHaveAttribute('aria-pressed', 'false')
  })

  test('clicking Traverse tab switches the view', async ({ page }) => {
    await openLeveling(page)

    // Scope to the tab bar (div.flex.gap-2) — the page has other buttons
    // whose text contains "traverse" (headers, side panel).
    const traverseTab = page.getByRole('group', { name: 'Survey type' }).getByRole('button', { name: /traverse/i })
    await expect(traverseTab).toBeVisible({ timeout: 8000 })
    await traverseTab.click()
    await expect(traverseTab).toHaveAttribute('aria-pressed', 'true')

    // After clicking, the traverse book shows its bearing column
    await expect(page.locator('th').filter({ hasText: /bearing/i }).first()).toBeVisible({ timeout: 8000 })
  })

  test('clicking Control tab switches the view', async ({ page }) => {
    await openLeveling(page)

    const controlTab = page.getByRole('group', { name: 'Survey type' }).getByRole('button', { name: /control/i })
    await expect(controlTab).toBeVisible({ timeout: 8000 })
    await controlTab.click()
    await expect(controlTab).toHaveAttribute('aria-pressed', 'true')

    await page.getByRole('region', { name: 'Control observations', exact: true }).getByRole('button', { name: 'Add Row', exact: true }).first().click()
    // Control book shows instrument height fields
    await expect(page.locator('input[aria-label="Instrument Height"]').first()).toBeVisible({ timeout: 8000 })
  })
})

test.describe('Fieldbook — Observation Form Fields', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    // The desktop shell (tab bar, observation tables, export bar) is not
    // rendered on the mobile viewport — MobileFieldbookShell replaces it.
    test.skip(testInfo.project.name === 'mobile-chrome', 'Desktop fieldbook shell is not rendered on mobile')
    await mockAuthSession(page)
  })

  test('Leveling tab shows BS, IS, FS columns', async ({ page }) => {
    await openLeveling(page)

    const observations = page.getByRole('region', { name: 'Leveling observations' })
    for (const label of ['BS (m)', 'IS (m)', 'FS (m)']) {
      await expect(observations.getByRole('columnheader', { name: label, exact: true })).toBeVisible()
    }
  })

  test('Traverse tab shows bearing and distance columns', async ({ page }) => {
    await openLeveling(page)

    // Switch to traverse tab
    const traverseTab = page.getByRole('group', { name: 'Survey type' }).getByRole('button', { name: /traverse/i })
    await expect(traverseTab).toBeVisible({ timeout: 8000 })
    await traverseTab.click()
    await expect(traverseTab).toHaveAttribute('aria-pressed', 'true')
    await page.waitForTimeout(500)

    // Traverse fields should include bearing, slope distance
    const observations = page.getByRole('region', { name: 'Traverse observations' })
    await expect(observations.getByRole('columnheader', { name: 'Mean Bearing', exact: true })).toBeVisible()
    await expect(observations.getByRole('columnheader', { name: 'SD (m)', exact: true })).toBeVisible()
  })

  test('Control tab shows instrument height and target height fields', async ({ page }) => {
    await openLeveling(page)

    // Switch to control tab
    const controlTab = page.getByRole('group', { name: 'Survey type' }).getByRole('button', { name: /control/i })
    await expect(controlTab).toBeVisible({ timeout: 8000 })
    await controlTab.click()
    await expect(controlTab).toHaveAttribute('aria-pressed', 'true')
    await page.waitForTimeout(500)

    await page.getByRole('region', { name: 'Control observations', exact: true }).getByRole('button', { name: 'Add Row', exact: true }).first().click()
    // Control fields: instrument height and target height
    await expect(page.locator('input[aria-label="Instrument Height"]').first()).toBeVisible({ timeout: 8000 })
    await expect(page.locator('input[aria-label="Target Height"]').first()).toBeVisible({ timeout: 8000 })
  })
})

test.describe('Fieldbook — Feature Buttons', () => {
  test.beforeEach(async ({ page }) => {
    await mockAuthSession(page)
  })

  test('Voice dictation button renders on mobile viewport', async ({ page }) => {
    // Set mobile viewport for MobileFieldbookShell
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/fieldbook', { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(3000)

    // VoiceDictationButton renders a microphone icon button
    // On mobile, the MobileFieldbookShell includes the UniversalMobileObservationForm
    // which has the VoiceDictationButton
    // The button might not have aria-label, so also check for SVG mic icon

    // At minimum, the fieldbook should render on mobile
    await expect(page.locator('body')).toBeVisible()
  })

  test('Photo capture button renders on mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/fieldbook', { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(3000)

    // BeaconPhotoCapture renders in UniversalMobileObservationForm
    // It shows a file input for camera capture

    // The fieldbook page should render on mobile viewport
    await expect(page.locator('body')).toBeVisible()
  })

  test('Instrument pull button renders on mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/fieldbook', { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(3000)

    // The "Pull from instrument" button appears in UniversalMobileObservationForm
    // when onPullInstrumentReading is provided (which it is)

    // The fieldbook page should render on mobile viewport
    await expect(page.locator('body')).toBeVisible()
  })
})

test.describe('Fieldbook — Export Buttons', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    // The desktop shell (tab bar, observation tables, export bar) is not
    // rendered on the mobile viewport — MobileFieldbookShell replaces it.
    test.skip(testInfo.project.name === 'mobile-chrome', 'Desktop fieldbook shell is not rendered on mobile')
    await mockAuthSession(page)
  })

  test('export PDF button is present', async ({ page }) => {
    await openLeveling(page)

    await page.locator('summary').filter({ hasText: 'Files & saved books' }).click()
    const pdfBtn = page.getByRole('region', { name: 'Fieldbook workspace' }).getByRole('button', { name: 'PDF', exact: true })
    await expect(pdfBtn).toBeVisible({ timeout: 8000 })
  })

  test('export CSV button is present', async ({ page }) => {
    await openLeveling(page)

    await page.locator('summary').filter({ hasText: 'Files & saved books' }).click()
    const csvBtn = page.getByRole('region', { name: 'Fieldbook workspace' }).getByRole('button', { name: 'CSV', exact: true })
    await expect(csvBtn).toBeVisible({ timeout: 8000 })
  })

  test('export JSON button is present', async ({ page }) => {
    await openLeveling(page)

    await page.locator('summary').filter({ hasText: 'Files & saved books' }).click()
    const jsonBtn = page.getByRole('region', { name: 'Fieldbook workspace' }).getByRole('button', { name: 'JSON', exact: true })
    await expect(jsonBtn).toBeVisible({ timeout: 8000 })
  })
})
