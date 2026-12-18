import { fireEvent, render, screen } from '@testing-library/react'
import ToolsPage from './page'

jest.mock('@/lib/subscription/subscriptionContext', () => ({ useSubscription: () => ({ hasFeature: () => true }) }))
jest.mock('@/lib/analytics/events', () => ({ trackToolUsed: jest.fn() }))

test('baseline search returns one canonical GNSS card', () => {
  render(<ToolsPage />)
  fireEvent.change(screen.getByLabelText('Search tools'), { target: { value: 'GNSS Baseline' } })
  expect(document.querySelectorAll('a[href="/tools/gnss"]')).toHaveLength(1)
  expect(screen.getByText('GNSS observation & baseline processing')).toBeInTheDocument()
})
