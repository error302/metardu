/**
 * Feedback panel on a phone: bounded to the viewport (dvh + safe area), its
 * body scrolls, and it can be dismissed with a 44px control or Escape.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { useSession } from 'next-auth/react'
import FeedbackWidget from '../FeedbackWidget'

jest.mock('next-auth/react', () => ({ useSession: jest.fn() }))
jest.mock('@/components/feedback/ChangelogPanel', () => ({
  ChangelogPanel: () => <div>changelog</div>,
}))

const mockUseSession = jest.mocked(useSession)

beforeEach(() => {
  mockUseSession.mockReturnValue({
    data: { user: { id: 'u1', email: 'surveyor@example.com' } },
    status: 'authenticated',
    update: jest.fn(),
  } as never)
})

it('opens a bounded, dismissible panel with a 44px close control', () => {
  render(<FeedbackWidget />)

  fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }))

  const panel = screen.getByRole('dialog', { name: 'Feedback' })
  expect(panel.className).toContain('100dvh')
  expect(panel.className).toContain('safe-area-inset-bottom')
  expect(screen.getByText(/2000/)).toBeInTheDocument()

  const close = screen.getByRole('button', { name: 'Close feedback' })
  expect(close.className).toContain('h-11')
  expect(close.className).toContain('w-11')

  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByRole('dialog', { name: 'Feedback' })).not.toBeInTheDocument()
})
