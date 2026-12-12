import { fireEvent, render, screen, within } from '@testing-library/react'
import { FieldbookQuickActions, type FieldbookQuickAction } from './FieldbookQuickActions'

const baseProps = {
  surveyType: 'leveling' as const,
  rows: [{ id: 'r1', station: 'A1' }],
  currentEntry: {},
  computed: { ok: true, calc: { readings: [{ station: 'TP1', reducedLevel: 101.234 }] } },
}

test('actions are ordered by frequency and never duplicated', () => {
  const actions: FieldbookQuickAction[] = [
    { id: 'deliver', onAction: jest.fn() },
    { id: 'new-entry', onAction: jest.fn() },
    { id: 'deliver', onAction: jest.fn() },
    { id: 'compute', onAction: jest.fn() },
  ]
  render(<FieldbookQuickActions {...baseProps} actions={actions} />)

  const toolbar = screen.getByRole('toolbar', { name: 'Field book actions' })
  const labels = within(toolbar).getAllByRole('button').map((button) => button.textContent)
  expect(labels).toEqual(['New entry', 'Compute / check', 'Deliver'])
})

test('only supplied actions render, so no disconnected buttons appear', () => {
  render(<FieldbookQuickActions {...baseProps} actions={[{ id: 'import', onAction: jest.fn() }]} />)
  expect(screen.getByRole('button', { name: 'Import' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Deliver' })).not.toBeInTheDocument()
})

test('setup actions are disclosed only on request', () => {
  render(<FieldbookQuickActions {...baseProps} />)

  expect(screen.queryByText('Weather')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Setup & conditions/ }))
  expect(screen.getByText('Weather')).toBeInTheDocument()
})

test('duplicate entry warning leads the panel', () => {
  render(
    <FieldbookQuickActions
      {...baseProps}
      currentEntry={{ station: 'A1' }}
    />,
  )
  expect(screen.getByText('Possible duplicate entry')).toBeInTheDocument()
})

test('computation preview reflects the latest computed value', () => {
  render(<FieldbookQuickActions {...baseProps} />)
  expect(screen.getByText('Running RL')).toBeInTheDocument()
  expect(screen.getByText('101.2340 m')).toBeInTheDocument()
})
