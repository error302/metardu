import { render, screen, fireEvent } from '@testing-library/react'
import FieldCollectPage from '../page'

jest.mock('@/components/field/FieldDataCollector', () => ({
  FieldDataCollector: ({ projectId, surveyType }: { projectId: string; surveyType: string }) =>
    <div data-testid="collector">{`${surveyType}:${projectId}`}</div>,
}))
jest.mock('@/components/fieldbook/MobileObservationEntry', () => (
  (props: { projectId: string }) => <div data-testid="mobile-entry">{props.projectId}</div>
))
jest.mock('@/components/field/ProjectPicker', () => ({
  ProjectPicker: ({ onPick, title, initialProjectId, initialSurveyType }: {
    onPick: (projectId: string, surveyType?: string, projectName?: string) => void
    title: string
    initialProjectId?: string | null
    initialSurveyType?: string
  }) => (
    <>
      <h1>{title}</h1>
      <p data-testid="picker-initial">{`${initialProjectId ?? 'none'}:${initialSurveyType ?? 'none'}`}</p>
      {/* The real picker validates and auto-picks a linked or remembered
          project with its saved workflow. */}
      <button onClick={() => onPick(initialProjectId ?? 'synthetic-project', initialSurveyType, 'Remembered job')}>Pick remembered project</button>
      <button onClick={() => onPick('synthetic-project', 'unclassified job', 'Synthetic job')}>Pick project</button>
    </>
  ),
}))

const openCollector = (query = '') => {
  window.history.replaceState(null, '', `/field/collect${query}`)
  return render(<FieldCollectPage />)
}

afterEach(() => jest.restoreAllMocks())

test('the collector offers the six workflows including the folded leveling and traverse entry', async () => {
  openCollector()
  fireEvent.click(await screen.findByRole('button', { name: 'Pick project' }))
  for (const workflow of ['cadastral', 'engineering', 'topographic', 'control', 'leveling', 'traverse']) {
    expect(screen.getByRole('button', { name: workflow })).toBeInTheDocument()
  }
})

test('choosing leveling opens the retained device reading entry, not the shot collector', async () => {
  openCollector()
  fireEvent.click(await screen.findByRole('button', { name: 'Pick project' }))
  fireEvent.click(screen.getByRole('button', { name: 'leveling' }))
  expect(screen.getByRole('heading', { name: 'leveling reading entry' })).toBeInTheDocument()
  expect(screen.getByTestId('mobile-entry')).toHaveTextContent('synthetic-project')
  expect(screen.queryByTestId('collector')).not.toBeInTheDocument()
})

test('measurement workflows open the standard instrument collector', async () => {
  openCollector()
  fireEvent.click(await screen.findByRole('button', { name: 'Pick project' }))
  fireEvent.click(screen.getByRole('button', { name: 'topographic' }))
  expect(screen.getByTestId('collector')).toHaveTextContent('topographic:synthetic-project')
  expect(screen.queryByTestId('mobile-entry')).not.toBeInTheDocument()
})

test('a saved workflow query opens the matching entry directly without the chooser', async () => {
  const first=openCollector('?projectId=synthetic-project&workflow=traverse')
  fireEvent.click(await screen.findByText('Pick remembered project'))
  expect(await screen.findByTestId('mobile-entry')).toHaveTextContent('synthetic-project')
  expect(screen.queryByRole('button', { name: 'leveling' })).not.toBeInTheDocument()

  first.unmount()
  openCollector('?projectId=synthetic-project&workflow=cadastral')
  fireEvent.click(await screen.findByText('Pick remembered project'))
  expect(await screen.findByTestId('collector')).toHaveTextContent('cadastral:synthetic-project')
})

test('a returning device can explicitly resume its remembered session and can change project', async () => {
  window.localStorage.setItem('metardu-collect-last-session', JSON.stringify({ projectId: 'remembered-project', workflow: 'traverse' }))
  openCollector()
  expect(await screen.findByTestId('picker-initial')).toHaveTextContent('none:none')
  fireEvent.click(screen.getByText('Resume last session'))
  expect(screen.getByTestId('picker-initial')).toHaveTextContent('remembered-project:traverse')

  // The picker validates the remembered project and auto-picks it with its
  // saved workflow.
  fireEvent.click(screen.getByRole('button', { name: 'Pick remembered project' }))
  expect(await screen.findByTestId('mobile-entry')).toHaveTextContent('remembered-project')
  expect(window.localStorage.getItem('metardu-collect-last-session')).toContain('remembered-project')

  fireEvent.click(screen.getByRole('button', { name: 'Change project' }))
  expect(screen.getByRole('heading', { name: 'Field Data Collector' })).toBeInTheDocument()
  expect(screen.getByTestId('picker-initial')).toHaveTextContent('none:none')
  expect(screen.getByText('New project')).toHaveAttribute('href','/project/new')
  expect(screen.getByText('Manage projects')).toHaveAttribute('href','/projects')
  expect(window.localStorage.getItem('metardu-collect-last-session')).toBeNull()
  expect(screen.queryByTestId('mobile-entry')).not.toBeInTheDocument()
  window.localStorage.removeItem('metardu-collect-last-session')
})

test('picking a different project from the list does not inherit the remembered workflow', async () => {
  window.localStorage.setItem('metardu-collect-last-session', JSON.stringify({ projectId: 'remembered-project', workflow: 'traverse' }))
  openCollector()
  expect(await screen.findByTestId('picker-initial')).toHaveTextContent('none:none')
  fireEvent.click(screen.getByText('Resume last session'))
  expect(screen.getByTestId('picker-initial')).toHaveTextContent('remembered-project:traverse')

  fireEvent.click(screen.getByRole('button', { name: 'Pick project' }))
  // The chosen project exposes no recognizable workflow, so the chooser asks
  // instead of silently reusing the remembered one.
  expect(await screen.findByRole('button', { name: 'topographic' })).toBeInTheDocument()
  expect(screen.queryByTestId('mobile-entry')).not.toBeInTheDocument()
  window.localStorage.removeItem('metardu-collect-last-session')
})
