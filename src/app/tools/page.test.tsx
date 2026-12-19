import { fireEvent, render, screen } from '@testing-library/react'
import ToolsPage from './page'
import { trackToolUsed } from '@/lib/analytics/events'

jest.mock('@/lib/subscription/subscriptionContext', () => ({
  useSubscription: () => ({ hasFeature: (feature: string) => feature !== 'process_notes' }),
}))
jest.mock('@/lib/analytics/events', () => ({ trackToolUsed: jest.fn() }))

const trackToolUsedMock = trackToolUsed as jest.Mock

beforeEach(() => {
  localStorage.clear()
  trackToolUsedMock.mockClear()
})

test('baseline search returns one canonical GNSS card', () => {
  render(<ToolsPage />)
  fireEvent.change(screen.getByLabelText('Search tools'), { target: { value: 'GNSS Baseline' } })
  expect(document.querySelectorAll('a[href="/tools/gnss"]')).toHaveLength(1)
  expect(screen.getByText('GNSS observation & baseline processing')).toBeInTheDocument()
})

test('a gated tool still links to pricing', () => {
  render(<ToolsPage />)
  fireEvent.change(screen.getByLabelText('Search tools'), { target: { value: 'Drone/UAV' } })

  const lockedLinks = document.querySelectorAll('a[href="/pricing"]')
  expect(lockedLinks).toHaveLength(1)
  expect(lockedLinks[0]).toHaveTextContent('Drone/UAV')
  expect(lockedLinks[0]).toHaveTextContent('Requires Pro plan')
})

test('the favorite heart toggles favorites without navigating', () => {
  render(<ToolsPage />)
  fireEvent.change(screen.getByLabelText('Search tools'), { target: { value: 'GNSS Baseline' } })

  const link = document.querySelector<HTMLAnchorElement>('a[href="/tools/gnss"]')
  expect(link).not.toBeNull()
  const heart = screen.getByRole('button', { name: 'Add GNSS to favorites' })
  expect(link).not.toContainElement(heart)

  fireEvent.click(heart)

  expect(JSON.parse(localStorage.getItem('metardu-fav-tools') ?? '[]')).toEqual(['/tools/gnss'])
  expect(screen.getByRole('button', { name: 'Remove GNSS from favorites' })).toHaveAttribute('aria-pressed', 'true')
  expect(trackToolUsedMock).not.toHaveBeenCalled()
  expect(localStorage.getItem('metardu-recent-tools')).toBeNull()
})

test('a category chip filters the catalog and exposes aria-pressed', () => {
  render(<ToolsPage />)

  const allChip = screen.getByRole('button', { name: 'All Tools' })
  const levelingChip = screen.getByRole('button', { name: 'Leveling' })
  expect(allChip).toHaveAttribute('aria-pressed', 'true')
  expect(levelingChip).toHaveAttribute('aria-pressed', 'false')

  fireEvent.click(levelingChip)

  expect(levelingChip).toHaveAttribute('aria-pressed', 'true')
  expect(allChip).toHaveAttribute('aria-pressed', 'false')
  expect(screen.getByText('Level Book')).toBeInTheDocument()
  expect(document.querySelector('a[href="/tools/gnss"]')).toBeNull()
})

test('every filter chip keeps its label width instead of shrinking in the row', () => {
  render(<ToolsPage />)
  for (const chip of screen.getAllByRole('button').filter(button => button.hasAttribute('aria-pressed') && button.textContent !== '')) {
    expect(chip.className).toContain('shrink-0')
  }
})
