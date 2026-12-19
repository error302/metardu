/**
 * Glide card: keeps link semantics and children, forwards clicks, lifts on
 * hover/focus in the normal path, and drops every motion class under
 * reduced motion without losing interactivity.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { GlideCard } from './GlideCard'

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

describe('GlideCard', () => {
  beforeEach(() => mockMatchMedia(false))

  it('renders a real link with its children and forwards clicks', () => {
    const onClick = jest.fn()
    render(
      <GlideCard href="/tools/area" onClick={onClick}>
        <h3>Area calculator</h3>
        <p>Compute polygon area</p>
      </GlideCard>,
    )

    const link = screen.getByRole('link', { name: /Area calculator/ })
    expect(link).toHaveAttribute('href', '/tools/area')
    expect(screen.getByText('Compute polygon area')).toBeInTheDocument()

    fireEvent.click(link)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('glides on hover and keyboard focus, then settles on press', () => {
    render(<GlideCard href="/projects/1">Project one</GlideCard>)
    const link = screen.getByRole('link', { name: 'Project one' })
    expect(link.className).toContain('hover:-translate-y-1')
    expect(link.className).toContain('focus-visible:-translate-y-1')
    expect(link.className).toContain('active:translate-y-0')

    link.focus()
    expect(link).toHaveFocus()
  })

  it('keeps the link usable but motionless under reduced motion', () => {
    mockMatchMedia(true)
    const onClick = jest.fn()
    render(
      <GlideCard href="/projects/1" onClick={onClick}>
        Project one
      </GlideCard>,
    )
    const link = screen.getByRole('link', { name: 'Project one' })
    expect(link.className).not.toContain('hover:-translate-y-1')
    expect(link.className).not.toContain('active:scale-[0.99]')

    fireEvent.click(link)
    expect(onClick).toHaveBeenCalledTimes(1)
  })
})
