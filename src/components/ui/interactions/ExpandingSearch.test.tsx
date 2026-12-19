/**
 * Expanding search: starts as an icon trigger, expands into a labelled input,
 * focuses it immediately, wires aria-expanded/aria-controls, feeds a controlled
 * value, collapses on Escape returning focus, and snaps under reduced motion.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { ExpandingSearch } from './ExpandingSearch'

function mockMatchMedia(reduced: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: jest.fn((query: string) => ({
      matches: reduced,
      media: query,
      onchange: null,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      addListener: jest.fn(),
      removeListener: jest.fn(),
      dispatchEvent: jest.fn(),
    })),
  })
}

function Harness({ onChange }: { onChange: (value: string) => void }) {
  const [value, setValue] = useState('')
  return (
    <ExpandingSearch
      label="Search tools"
      placeholder="Find a tool"
      value={value}
      onChange={(next) => {
        setValue(next)
        onChange(next)
      }}
    />
  )
}

describe('ExpandingSearch', () => {
  beforeEach(() => mockMatchMedia(false))

  it('starts collapsed and expands into a focused labelled input', () => {
    render(<ExpandingSearch label="Search tools" value="" onChange={jest.fn()} />)
    const trigger = screen.getByRole('button', { name: 'Search' })

    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(trigger).toHaveClass('min-h-11', 'min-w-11')
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()

    fireEvent.click(trigger)

    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    const input = screen.getByRole('searchbox', { name: 'Search tools' })
    expect(input).toHaveFocus()

    const controls = trigger.getAttribute('aria-controls')
    expect(controls).toBeTruthy()
    expect(document.getElementById(controls ?? '')).toContainElement(input)
  })

  it('passes the controlled value through onChange', () => {
    const onChange = jest.fn()
    render(<Harness onChange={onChange} />)

    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    const input = screen.getByRole('searchbox', { name: 'Search tools' })

    fireEvent.change(input, { target: { value: 'cad' } })
    expect(onChange).toHaveBeenLastCalledWith('cad')
    expect(input).toHaveValue('cad')
  })

  it('collapses on Escape and returns focus to the trigger', () => {
    render(<ExpandingSearch label="Search tools" value="" onChange={jest.fn()} />)
    const trigger = screen.getByRole('button', { name: 'Search' })

    fireEvent.click(trigger)
    const input = screen.getByRole('searchbox', { name: 'Search tools' })
    fireEvent.keyDown(input, { key: 'Escape' })

    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it('does not open while disabled', () => {
    render(<ExpandingSearch label="Search tools" value="" onChange={jest.fn()} disabled />)
    const trigger = screen.getByRole('button', { name: 'Search' })
    expect(trigger).toBeDisabled()

    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
  })

  it('snaps the width transition under reduced motion', () => {
    mockMatchMedia(true)
    render(<ExpandingSearch label="Search tools" value="" onChange={jest.fn()} />)
    const trigger = screen.getByRole('button', { name: 'Search' })

    const controls = trigger.getAttribute('aria-controls')
    expect(document.getElementById(controls ?? '')).toHaveClass('transition-none')

    fireEvent.click(trigger)
    expect(screen.getByRole('searchbox', { name: 'Search tools' })).toHaveFocus()
  })
})
