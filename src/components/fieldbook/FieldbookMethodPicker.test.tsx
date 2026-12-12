import { fireEvent, render, screen, within } from '@testing-library/react'
import { FieldbookMethodPicker } from './FieldbookMethodPicker'
import { MethodCaptureRoute, methodPrimaryActionLabel } from './MethodCaptureRoute'
import { FIELDBOOK_METHODS } from '@/lib/fieldbook/bookMethods'

describe('FieldbookMethodPicker', () => {
  it('groups the registry into Books and Point capture in registry order', () => {
    render(<FieldbookMethodPicker value={null} onChange={jest.fn()} />)

    expect(screen.getByRole('heading', { name: /^Books/ })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Point capture' })).toBeInTheDocument()

    const group = screen.getByRole('radiogroup', { name: /Method/ })
    const ids = within(group).getAllByRole('radio').map(radio => radio.getAttribute('data-method-id'))
    expect(ids).toEqual(['leveling', 'traverse', 'control', 'detail', 'gnss', 'radiation', 'stakeout'])
  })

  it('starts with no default selection, only a roving tab stop', () => {
    render(<FieldbookMethodPicker value={null} onChange={jest.fn()} />)

    const radios = screen.getAllByRole('radio')
    for (const radio of radios) {
      expect(radio).toHaveAttribute('aria-checked', 'false')
    }
    const tabbable = radios.filter(radio => radio.getAttribute('tabindex') === '0')
    expect(tabbable).toHaveLength(1)
    expect(tabbable[0]).toHaveAttribute('data-method-id', 'leveling')
  })

  it('reports the chosen method and reflects a controlled value', () => {
    const onChange = jest.fn()
    const { rerender } = render(<FieldbookMethodPicker value={null} onChange={onChange} />)

    fireEvent.click(screen.getByRole('radio', { name: /Traverse/ }))
    expect(onChange).toHaveBeenCalledWith('traverse')

    rerender(<FieldbookMethodPicker value="traverse" onChange={onChange} />)
    expect(screen.getByRole('radio', { name: /Traverse/ })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radio', { name: /Leveling/ })).toHaveAttribute('aria-checked', 'false')
  })

  it('supports arrow, Home/End and Enter/Space selection', () => {
    const onChange = jest.fn()
    render(<FieldbookMethodPicker value={null} onChange={onChange} />)
    const radios = screen.getAllByRole('radio')

    radios[0].focus()
    fireEvent.keyDown(radios[0], { key: 'ArrowDown' })
    expect(onChange).toHaveBeenLastCalledWith('traverse')
    expect(document.activeElement).toBe(radios[1])

    fireEvent.keyDown(radios[1], { key: 'End' })
    expect(onChange).toHaveBeenLastCalledWith('stakeout')
    expect(document.activeElement).toBe(radios[6])

    fireEvent.keyDown(radios[6], { key: 'Home' })
    expect(onChange).toHaveBeenLastCalledWith('leveling')
    expect(document.activeElement).toBe(radios[0])

    fireEvent.keyDown(radios[0], { key: 'Enter' })
    expect(onChange).toHaveBeenLastCalledWith('leveling')

    fireEvent.keyDown(radios[0], { key: ' ' })
    expect(onChange).toHaveBeenLastCalledWith('leveling')
  })

  it('exposes role, accessible names, compute status and purpose to assistive technology', () => {
    render(<FieldbookMethodPicker value={null} onChange={jest.fn()} />)

    const level = screen.getByRole('radio', { name: /Leveling/ })
    expect(level).toHaveAccessibleName(/Leveling Computes a closure/)
    expect(level).toHaveAccessibleDescription(/Differential levels/)

    const detail = screen.getByRole('radio', { name: /Detail . topo points/ })
    expect(detail).toHaveAccessibleName(/Detail . topo points Captures only/)
    expect(detail).toHaveAccessibleDescription(/Detail and topographic points/)
  })

  it('lays out full-width options that fit a 360 px viewport', () => {
    render(<FieldbookMethodPicker value={null} onChange={jest.fn()} className="max-w-sm" />)

    const group = screen.getByRole('radiogroup', { name: /Method/ })
    expect(group).toHaveClass('w-full', 'min-w-0')

    for (const radio of within(group).getAllByRole('radio')) {
      expect(radio).toHaveClass('w-full', 'min-w-0', 'min-h-11')
      expect(radio).not.toHaveAttribute('style')
    }

    expect(screen.getByText(/Differential levels/)).toHaveClass('break-words')
  })
})

describe('MethodCaptureRoute', () => {
  it('shows a book method instruction and derived action without a capture limitation', () => {
    render(<MethodCaptureRoute method="leveling" />)

    expect(screen.getByRole('heading', { name: 'Leveling' })).toBeInTheDocument()
    expect(screen.getByText(/Enter backsight/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open Leveling book' })).toBeInTheDocument()
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it('states the limitation for a capture-only method and opens its capture', () => {
    const onPrimaryAction = jest.fn()
    render(<MethodCaptureRoute method="detail" onPrimaryAction={onPrimaryAction} />)

    expect(screen.getByRole('note')).toHaveTextContent(/captures observations only; no closure is computed/i)
    fireEvent.click(screen.getByRole('button', { name: 'Open detail capture' }))
    expect(onPrimaryAction).toHaveBeenCalledWith(expect.objectContaining({ id: 'detail', family: 'capture' }))
  })

  it('derives an action label for every registry method', () => {
    for (const method of FIELDBOOK_METHODS) {
      expect(methodPrimaryActionLabel(method)).toMatch(/^Open /)
      if (method.id === 'gnss') expect(methodPrimaryActionLabel(method)).toBe('Open GNSS capture')
    }
  })
})
