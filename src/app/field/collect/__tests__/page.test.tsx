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
  ProjectPicker: ({ onPick, title }: { onPick: (projectId: string, surveyType?: string, projectName?: string) => void; title: string }) => (
    <><h1>{title}</h1><button onClick={() => onPick('synthetic-project', 'unclassified job', 'Synthetic job')}>Pick project</button></>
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
  openCollector('?projectId=synthetic-project&workflow=traverse')
  expect(await screen.findByTestId('mobile-entry')).toHaveTextContent('synthetic-project')
  expect(screen.queryByRole('button', { name: 'leveling' })).not.toBeInTheDocument()

  openCollector('?projectId=synthetic-project&workflow=cadastral')
  expect(await screen.findByTestId('collector')).toHaveTextContent('cadastral:synthetic-project')
})
