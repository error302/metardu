/**
 * Shared overlay primitives: a dialog/sheet on a phone must scroll inside the
 * viewport, expose a large close target, and be dismissible with Escape.
 */
import { useState } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './dialog'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from './sheet'

beforeEach(() => {
  window.matchMedia = jest.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    addListener: jest.fn(),
    removeListener: jest.fn(),
    dispatchEvent: jest.fn(),
  })) as unknown as typeof window.matchMedia
})

function DialogHarness() {
  const [open, setOpen] = useState(true)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogTitle>Project settings</DialogTitle>
        <DialogDescription>Review the reference system.</DialogDescription>
        <div style={{ height: 2000 }}>Long body</div>
      </DialogContent>
    </Dialog>
  )
}

function SheetHarness() {
  const [open, setOpen] = useState(true)
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="bottom">
        <SheetTitle>More</SheetTitle>
        <SheetDescription>Additional destinations.</SheetDescription>
        <div style={{ height: 2000 }}>Long body</div>
      </SheetContent>
    </Sheet>
  )
}

it('keeps a tall dialog inside the viewport and dismissible', async () => {
  render(<DialogHarness />)
  const dialog = screen.getByRole('dialog', { name: 'Project settings' })
  expect(dialog.className).toContain('max-h-[calc(100dvh-2rem)]')
  expect(dialog.className).toContain('overflow-y-auto')
  expect(screen.getByRole('button', { name: 'Close' }).className).toContain('size-11')

  fireEvent.keyDown(dialog, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
})

it('keeps a bottom sheet inside the viewport, safe-area aware and dismissible', async () => {
  render(<SheetHarness />)
  const sheet = screen.getByRole('dialog', { name: 'More' })
  expect(sheet.className).toContain('pb-[env(safe-area-inset-bottom)]')
  expect(sheet.className).toContain('overflow-y-auto')
  expect(screen.getByRole('button', { name: 'Close' }).className).toContain('size-11')

  fireEvent.keyDown(sheet, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
})
