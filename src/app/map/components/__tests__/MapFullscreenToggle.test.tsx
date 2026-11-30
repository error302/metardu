import { fireEvent, render, screen } from '@testing-library/react'
import { MapProvider, type MapContextValue } from '../../MapReactContext'
import { MapOverlayProvider } from '../MapOverlayManager'
import { MapFullscreenToggle } from '../MapFullscreenToggle'

beforeAll(() => {
  global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
})

const renderToggle = (isMobile: boolean) => {
  const value = { mapReady: true, isMobile } as unknown as MapContextValue
  return render(<MapProvider value={value}><MapOverlayProvider><MapFullscreenToggle /></MapOverlayProvider></MapProvider>)
}

it('renders nothing on desktop, where the browser window already fills the screen', () => {
  const { container } = renderToggle(false)
  expect(container).toBeEmptyDOMElement()
})

it('offers a fullscreen action on mobile that degrades silently where fullscreen is unsupported', () => {
  renderToggle(true)
  const button = screen.getByRole('button', { name: 'Fullscreen map' })
  expect(() => fireEvent.click(button)).not.toThrow()
  expect(screen.getByRole('button', { name: 'Fullscreen map' })).toBeInTheDocument()
})
