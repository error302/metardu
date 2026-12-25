/** @jest-environment jsdom */
import '@testing-library/jest-dom'
import { render, screen, waitFor } from '@testing-library/react'
import CadastralWorkflowPage from './page'

jest.mock('next/navigation', () => ({
  useSearchParams: () => ({ get: () => null }),
}))

beforeEach(() => {
  localStorage.clear()
})

it('links the cadastral hub to CAD, reconciliation, field-to-finish and the assistant', async () => {
  render(<CadastralWorkflowPage />)
  await waitFor(() => expect(screen.getByRole('heading', { name: /From project records/i })).toBeInTheDocument())
  expect(screen.getByRole('link', { name: 'CAD canvas and map editor' })).toHaveAttribute('href', '/tools/cad-editor')
  expect(screen.getByRole('link', { name: 'Cadastral reconciliation QA/QC' })).toHaveAttribute('href', '/tools/cadastral-reconciliation')
  expect(screen.getByRole('link', { name: 'Field-to-finish import' })).toHaveAttribute('href', '/tools/field-to-finish')
  expect(screen.getByRole('link', { name: 'Survey assistant' })).toHaveAttribute('href', '/assistant')
})
