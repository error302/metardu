import { fireEvent, render, screen } from '@testing-library/react'
import Page from './page'
import { trackComputationCompleted, trackEvent } from '@/lib/analytics/events'

jest.mock('next/navigation', () => ({ useSearchParams: () => ({ get: () => null }) }))
jest.mock('@/lib/i18n/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key }) }))
jest.mock('@/components/traverse/TraverseDiagram', () => ({ TraverseDiagram: () => <div>Synthetic traverse diagram</div> }))
jest.mock('@/components/SolutionStepsRenderer', () => ({ __esModule: true, default: () => <div>Synthetic solution steps</div> }))
jest.mock('@/lib/analytics/events', () => ({ trackEvent: jest.fn(), trackComputationCompleted: jest.fn() }))

beforeEach(() => {
  jest.mocked(trackEvent).mockClear()
  jest.mocked(trackComputationCompleted).mockClear()
})

test('a completed adjustment is measured with its method and station count', () => {
  render(<Page />)
  fireEvent.click(screen.getByRole('button', { name: 'Calculate Adjustment' }))
  expect(screen.getByText('Linear Misclosure Analysis')).toBeInTheDocument()
  expect(trackEvent).toHaveBeenCalledWith('tool_used', { tool: 'traverse', method: 'bowditch' })
  expect(trackComputationCompleted).toHaveBeenCalledTimes(1)
  expect(trackComputationCompleted).toHaveBeenCalledWith({ tool: 'traverse', method: 'bowditch', stations: 4 })
})

test('a blocked calculation is not measured as a completed computation', () => {
  render(<Page />)
  screen.getAllByLabelText('Distance').forEach(input => fireEvent.change(input, { target: { value: '' } }))
  fireEvent.click(screen.getByRole('button', { name: 'Calculate Adjustment' }))
  expect(screen.queryByText('Linear Misclosure Analysis')).not.toBeInTheDocument()
  expect(trackEvent).not.toHaveBeenCalled()
  expect(trackComputationCompleted).not.toHaveBeenCalled()
})
