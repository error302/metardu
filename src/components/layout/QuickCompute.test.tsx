import { fireEvent, render, screen } from '@testing-library/react'
import { QuickCompute } from './QuickCompute'
import { TOOL_GATES } from '@/lib/subscription/toolGates'

test('Quick Compute exposes each canonical href once and preserves gates', () => {
  render(<QuickCompute />)
  fireEvent.click(screen.getByRole('button', { name: 'Quick Compute tools' }))
  const hrefs = screen.getAllByRole('link').map(link => link.getAttribute('href')).filter((href): href is string => Boolean(href?.startsWith('/tools/')))
  expect(new Set(hrefs).size).toBe(hrefs.length)
  expect(hrefs).not.toContain('/tools/gnss-baseline')
  expect(TOOL_GATES['/tools/civil-export'].feature).toBe('dxf_export')
})

test('the launcher keeps its accessible name and expanded state while opening the panel', () => {
  render(<QuickCompute />)

  const launcher = screen.getByRole('button', { name: 'Quick Compute tools' })
  expect(launcher).toHaveAttribute('aria-haspopup', 'dialog')
  expect(launcher).toHaveAttribute('aria-expanded', 'false')

  fireEvent.click(launcher)

  expect(launcher).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('dialog', { name: 'Quick Compute' })).toBeInTheDocument()

  const close = screen.getByRole('button', { name: 'Close Quick Compute panel' })
  expect(close).toHaveFocus()

  fireEvent.click(close)

  expect(launcher).toHaveAttribute('aria-expanded', 'false')
  expect(launcher).toHaveFocus()
})
