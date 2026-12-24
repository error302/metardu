/** @jest-environment jsdom */
import '@testing-library/jest-dom'
import { render, screen } from '@testing-library/react'
import CadastralReconciliationPage from './page'

it('renders a single reconciliation heading for the QA workspace', () => {
  render(<CadastralReconciliationPage />)
  expect(screen.getByRole('heading', { name: 'Cadastral reconciliation — QA/QC workspace' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Cadastral QA/QC Workspace' })).not.toBeInTheDocument()
  expect(screen.getByText('Total features checked')).toBeInTheDocument()
})
