import { render, screen } from '@testing-library/react'
import { SurveyTypeResolutionGate } from '../SurveyTypeResolution'

describe('SurveyTypeResolutionGate', () => {
  it('renders the shared unresolved-type notice with a settings route back', () => {
    render(<SurveyTypeResolutionGate projectId="project-123" raw="soil_profile" reason="unknown" />)

    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(screen.getByText(/survey type could not be interpreted/i)).toBeInTheDocument()
    expect(screen.getByText(/soil_profile/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /project settings|correct.*type/i })).toHaveAttribute(
      'href',
      '/project/project-123/settings',
    )
  })

  it('explains an empty stored survey type without inventing a default', () => {
    render(<SurveyTypeResolutionGate projectId="project-456" raw={null} reason="empty" />)

    expect(screen.getByText(/no survey type is recorded/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /project settings|correct.*type/i })).toHaveAttribute(
      'href',
      '/project/project-456/settings',
    )
  })
})
