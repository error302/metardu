import { render, screen } from '@testing-library/react'
import GeofencePage from './page'

let mockQuery = new URLSearchParams()
jest.mock('next/navigation', () => ({ useSearchParams: () => mockQuery }))
jest.mock('@/components/shared/ToolGate', () => ({
  ToolGate: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))
jest.mock('@/components/shared/PageHeader', () => ({
  PageHeader: () => <h1>Geofencing</h1>,
}))
jest.mock('@/components/survey/GeofenceMonitor', () => ({
  __esModule: true,
  default: ({ projectId }: { projectId?: string }) => <p>Monitor: {projectId ?? 'standalone'}</p>,
}))

test('static client route opens the standalone monitor without a project query', () => {
  mockQuery = new URLSearchParams()
  render(<GeofencePage />)
  expect(screen.getByText('Monitor: standalone')).toBeVisible()
})

test('a declared valid project opens its own monitor', () => {
  mockQuery = new URLSearchParams('projectId=project_123-abc')
  render(<GeofencePage />)
  expect(screen.getByText('Monitor: project_123-abc')).toBeVisible()
})

test.each(['projectId=', 'projectId=a&projectId=b', 'projectId=a&projectId=a', 'projectId=a%2Fb', 'projectId=' + 'a'.repeat(129)])(
  'rejects malformed project query %s rather than opening any monitor',
  query => {
    mockQuery = new URLSearchParams(query)
    render(<GeofencePage />)
    expect(screen.getByRole('alert')).toHaveTextContent('Open the geofence from a valid project workspace.')
    expect(screen.queryByText(/^Monitor:/)).not.toBeInTheDocument()
  },
)
