/**
 * Glide card: keeps link semantics and children, forwards clicks, lifts on
 * hover/focus in the normal path, drops every motion class under reduced
 * motion without losing interactivity, and renders through an injected link
 * component (e.g. Next's Link) with the same href, classes and handlers.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { GlideCard, type GlideCardLinkProps } from './GlideCard'

function InjectedLink({ href, className, onClick, children, 'aria-label': ariaLabel }: GlideCardLinkProps) {
  return (
    <a href={href} className={className} onClick={onClick} aria-label={ariaLabel} data-testid="injected-link">
      {children}
    </a>
  )
}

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

  it('renders through an injected link component with href, className, click and children', () => {
    const onClick = jest.fn()
    render(
      <GlideCard
        href="/tools/area"
        label="Area tool"
        linkComponent={InjectedLink}
        onClick={onClick}
        className="custom-card"
      >
        <h3>Area calculator</h3>
      </GlideCard>,
    )

    const link = screen.getByTestId('injected-link')
    expect(link).toHaveAttribute('href', '/tools/area')
    expect(link).toHaveAttribute('aria-label', 'Area tool')
    expect(link.className).toContain('hover:-translate-y-1')
    expect(link.className).toContain('custom-card')
    expect(screen.getByText('Area calculator')).toBeInTheDocument()

    fireEvent.click(link)
    expect(onClick).toHaveBeenCalledTimes(1)
  })
})
