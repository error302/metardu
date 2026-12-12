/**
 * Mobile sidebar sheet must keep a visible, 44px dismiss affordance while
 * overlay-tap and Escape remain available.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { Sidebar, SidebarContent, SidebarProvider, SidebarTrigger } from './sidebar'

beforeEach(() => {
  window.innerWidth = 500
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: jest.fn().mockImplementation((query: string) => ({
      matches: query.includes('max-width'),
      media: query,
      onchange: null,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      addListener: jest.fn(),
      removeListener: jest.fn(),
      dispatchEvent: jest.fn(),
    })),
  })
})

it('shows a visible 44px close control in the mobile sidebar sheet', () => {
  render(
    <SidebarProvider>
      <Sidebar>
        <SidebarContent>menu</SidebarContent>
      </Sidebar>
      <SidebarTrigger />
    </SidebarProvider>,
  )

  fireEvent.click(screen.getByRole('button', { name: 'Toggle Sidebar' }))

  const close = screen.getByRole('button', { name: 'Close' })
  expect(close).toBeVisible()
  expect(close.className).toContain('size-11')

  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument()
})
