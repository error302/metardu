/**
 * Progress button: idle and error are clickable, pending and success are not,
 * the accessible name never changes, focus survives the pending state, the
 * status is announced, and the spinner stops under reduced motion.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { ProgressButton } from './ProgressButton'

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

describe('ProgressButton', () => {
  beforeEach(() => mockMatchMedia(false))

  it('fires onClick while idle', () => {
    const onClick = jest.fn()
    render(
      <ProgressButton status="idle" onClick={onClick}>
        Save project
      </ProgressButton>,
    )

    const button = screen.getByRole('button', { name: 'Save project' })
    expect(button).toHaveAttribute('aria-disabled', 'false')
    expect(button).toHaveAttribute('aria-busy', 'false')

    fireEvent.click(button)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('stays non-interactive and keeps focus while pending', () => {
    const onClick = jest.fn()
    const { rerender } = render(
      <ProgressButton status="idle" onClick={onClick}>
        Save project
      </ProgressButton>,
    )
    const button = screen.getByRole('button', { name: 'Save project' })
    button.focus()

    rerender(
      <ProgressButton status="pending" onClick={onClick}>
        Save project
      </ProgressButton>,
    )

    expect(button).toHaveAttribute('aria-busy', 'true')
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).not.toBeDisabled()
    expect(button).toHaveFocus()
    expect(button).toHaveAccessibleName('Save project')

    fireEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('is non-interactive after success and announces it politely', () => {
    const onClick = jest.fn()
    render(
      <ProgressButton
        status="success"
        onClick={onClick}
        successMessage="Project saved"
      >
        Save project
      </ProgressButton>,
    )

    const button = screen.getByRole('button', { name: 'Save project' })
    expect(button).toHaveAttribute('aria-busy', 'false')
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('status')).toHaveTextContent('Project saved')

    fireEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('allows retry from error and announces the failure', () => {
    const onClick = jest.fn()
    render(
      <ProgressButton status="error" onClick={onClick}>
        Save project
      </ProgressButton>,
    )

    const button = screen.getByRole('button', { name: 'Save project' })
    expect(button).toHaveAttribute('aria-disabled', 'false')
    expect(screen.getByRole('status')).toHaveTextContent('Action failed. Try again.')

    fireEvent.click(button)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('does not fire while the native disabled attribute is set', () => {
    const onClick = jest.fn()
    render(
      <ProgressButton status="idle" onClick={onClick} disabled>
        Save project
      </ProgressButton>,
    )
    const button = screen.getByRole('button', { name: 'Save project' })
    expect(button).toBeDisabled()

    fireEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('stops the spinner under reduced motion', () => {
    const { unmount } = render(<ProgressButton status="pending">Save project</ProgressButton>)
    expect(document.querySelector('.animate-spin')).not.toBeNull()
    unmount()

    mockMatchMedia(true)
    render(<ProgressButton status="pending">Save project</ProgressButton>)
    expect(document.querySelector('.animate-spin')).toBeNull()
  })
})
