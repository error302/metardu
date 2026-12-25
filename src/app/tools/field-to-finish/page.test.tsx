/** @jest-environment jsdom */
import '@testing-library/jest-dom'
import { render, screen, waitFor } from '@testing-library/react'
import FieldToFinishPage from '@/app/tools/field-to-finish/page'

beforeEach(() => {
  localStorage.clear()
  window.matchMedia = jest.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: jest.fn(),
    removeListener: jest.fn(),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn(),
  }))
})

it('renders the field-to-finish workspace with the code library and import steps', async () => {
  render(<FieldToFinishPage />)
  expect(screen.getByText('Field-to-Finish Import')).toBeInTheDocument()
  expect(screen.getByText('Field-Code Library Manager')).toBeInTheDocument()
  expect(screen.getByText('1. Select File')).toBeInTheDocument()
  expect(screen.getByLabelText('Working grid for geographic imports')).toBeInTheDocument()
  await waitFor(() => expect(screen.getByText('MB')).toBeInTheDocument())
})
