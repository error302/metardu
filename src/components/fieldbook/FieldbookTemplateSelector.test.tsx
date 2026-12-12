import { fireEvent, render, screen } from '@testing-library/react'
import { FieldbookTemplateSelector } from './FieldbookTemplateSelector'

test('groups templates by method family with no Leveling default', () => {
  render(<FieldbookTemplateSelector onSelectTemplate={jest.fn()} />)

  expect(screen.getByRole('region', { name: 'Book methods' })).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'Point capture' })).toBeInTheDocument()
  // Every book template is listed, not just Leveling.
  expect(screen.getByText('SoK Leveling')).toBeInTheDocument()
  expect(screen.getByText('SoK Standard Traverse')).toBeInTheDocument()
  expect(screen.getByText('Boundary Survey')).toBeInTheDocument()
})

test('each card states what it contains', () => {
  render(<FieldbookTemplateSelector onSelectTemplate={jest.fn()} />)

  const summaries = screen.getAllByText(/columns · \d+ required · \d+ defaults/)
  expect(summaries.length).toBeGreaterThanOrEqual(5)
  expect(screen.getAllByText(/^Leveling ·/).length).toBeGreaterThan(0)
})

test('selecting a template reports its full configuration', () => {
  const onSelectTemplate = jest.fn()
  render(<FieldbookTemplateSelector onSelectTemplate={onSelectTemplate} />)

  fireEvent.click(screen.getByText('Control Radiation'))
  expect(onSelectTemplate).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'control-radiation', surveyType: 'control' }),
  )
})

test('search narrows the list without changing the family grouping', () => {
  render(<FieldbookTemplateSelector onSelectTemplate={jest.fn()} />)

  fireEvent.change(screen.getByLabelText('Search templates'), { target: { value: 'beacon' } })
  expect(screen.getByText('Boundary Survey')).toBeInTheDocument()
  expect(screen.queryByText('SoK Leveling')).not.toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'Book methods' })).toBeInTheDocument()
  // Capture methods have no book template; the section says so rather than hiding.
  expect(screen.getByText(/No point-capture template yet/)).toBeInTheDocument()
})

test('a survey-type filter is explicit and can be widened to all methods', () => {
  render(<FieldbookTemplateSelector currentType="leveling" onSelectTemplate={jest.fn()} />)

  expect(screen.getByText('SoK Leveling')).toBeInTheDocument()
  expect(screen.queryByText('Boundary Survey')).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'All' }))
  expect(screen.getByText('Boundary Survey')).toBeInTheDocument()
})

test('compact mode drops the search and filter chrome', () => {
  render(<FieldbookTemplateSelector compact onSelectTemplate={jest.fn()} />)
  expect(screen.queryByLabelText('Search templates')).not.toBeInTheDocument()
})
