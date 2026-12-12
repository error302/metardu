import { fireEvent, render, screen } from '@testing-library/react'
import { SubdivisionPlanModal } from './SubdivisionPlanModal'

jest.mock('@/lib/reports/subdivisionPlan/subdivisionPlanRenderer', () => ({
  renderSubdivisionPlan: () => '<svg xmlns="http://www.w3.org/2000/svg"><text>preview</text></svg>',
}))

test('scheme plan dialog is labelled and can always be dismissed from the header', () => {
  const onClose = jest.fn()
  render(<SubdivisionPlanModal isOpen onClose={onClose} />)

  expect(screen.getByRole('dialog', { name: /scheme plan/i })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /close scheme plan/i }))
  expect(onClose).toHaveBeenCalledTimes(1)
})
