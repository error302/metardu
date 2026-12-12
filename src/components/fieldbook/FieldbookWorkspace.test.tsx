import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { FieldbookWorkspace } from './FieldbookWorkspace'

const baseProps = {
  sidebar: <div>Project settings</div>,
  dataEntry: <div>Entry grid</div>,
  surveyType: 'leveling' as const,
  computed: { ok: true, calc: { readings: [{ station: 'BM', reducedLevel: 100 }], misclosure: 0.002, allowableMisclosure: 0.01, arithmeticCheck: true } },
  rows: [{ id: 'r1', station: 'BM', bs: '1.2' }],
}

beforeEach(() => {
  window.localStorage.clear()
})

test('shows both method families and selects nothing by default', () => {
  render(<FieldbookWorkspace {...baseProps} onMethodChange={jest.fn()} />)

  expect(screen.getByRole('group', { name: 'Book' })).toBeInTheDocument()
  expect(screen.getByRole('group', { name: 'Point capture' })).toBeInTheDocument()
  // Levelling exists but is not implied.
  expect(screen.getByRole('button', { name: 'Level' })).toHaveAttribute('aria-pressed', 'false')
  expect(screen.queryAllByRole('button', { pressed: true })).toHaveLength(0)
  expect(screen.getByText(/Choose a method/)).toBeInTheDocument()
})

test('choosing a method reports it without inventing a default', () => {
  const onMethodChange = jest.fn()
  render(<FieldbookWorkspace {...baseProps} onMethodChange={onMethodChange} />)

  fireEvent.click(screen.getByRole('button', { name: 'Detail' }))
  expect(onMethodChange).toHaveBeenCalledWith('detail')
})

test('a capture method never shows a levelling computation', () => {
  render(<FieldbookWorkspace {...baseProps} method="detail" onMethodChange={jest.fn()} />)

  expect(screen.getByText(/This method has no closure/)).toBeInTheDocument()
  expect(screen.queryByText('Live Computation')).not.toBeInTheDocument()
})

test('empty readings show an empty state instead of a fake result', () => {
  render(<FieldbookWorkspace {...baseProps} rows={[]} />)
  expect(screen.getByText('No readings yet')).toBeInTheDocument()
})

test('computation errors remain visible', () => {
  render(
    <FieldbookWorkspace
      {...baseProps}
      computed={{ ok: false, errors: ['Closing RL is missing'] }}
    />,
  )
  expect(screen.getByText('Closing RL is missing')).toBeInTheDocument()
})

test('panel visibility is remembered across mounts', async () => {
  const first = render(<FieldbookWorkspace {...baseProps} />)
  fireEvent.click(screen.getByRole('button', { name: /Computation/ }))
  expect(window.localStorage.getItem('metardu:fieldbook:computation-panel')).toBe('0')
  first.unmount()

  render(<FieldbookWorkspace {...baseProps} />)
  await waitFor(() =>
    expect(screen.getByRole('button', { name: /Computation/ })).toHaveAttribute('aria-expanded', 'false'),
  )
})

test('settings panel can be collapsed independently', () => {
  render(<FieldbookWorkspace {...baseProps} />)
  const toggle = screen.getByRole('button', { name: /Settings/ })
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  fireEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByText('Project settings')).not.toBeInTheDocument()
  expect(window.localStorage.getItem('metardu:fieldbook:settings-panel')).toBe('0')
})
