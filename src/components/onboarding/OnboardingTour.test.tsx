/**
 * Tour card on a phone: clears the dock and home indicator, and its controls
 * are large enough to tap.
 */
import { render, screen } from '@testing-library/react'
import { OnboardingTour } from './OnboardingTour'

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }))

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('metardu_onboarding_dismissed', 'true')
  window.matchMedia = jest.fn().mockImplementation((query: string) => ({
    matches: true,
    media: query,
    onchange: null,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    addListener: jest.fn(),
    removeListener: jest.fn(),
    dispatchEvent: jest.fn(),
  })) as unknown as typeof window.matchMedia
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({}) }) as unknown as typeof fetch
})

it('positions the tour card clear of the dock and home indicator', async () => {
  render(<OnboardingTour />)

  const card = await screen.findByRole('dialog', { name: /Welcome to METARDU/i }, { timeout: 4000 })

  expect(card.className).toContain('safe-area-inset-bottom')
  expect(card.className).toContain('md:bottom-8')
  expect(screen.getByRole('button', { name: 'Skip onboarding tour' }).className).toContain('h-11')
})
