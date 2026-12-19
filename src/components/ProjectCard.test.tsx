import React from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import ProjectCard from './ProjectCard'

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, prefetch: _prefetch, ...props }: { href: string; children: React.ReactNode; [key: string]: unknown }) =>
    React.createElement('a', { href, ...props }, children),
}))

jest.mock('@/components/shared/ProjectWorkflowBadge', () => () => null)

interface MediaQueryMock {
  matches: boolean
  media: string
  onchange: null
  addEventListener: jest.Mock
  removeEventListener: jest.Mock
  addListener: jest.Mock
  removeListener: jest.Mock
  dispatchEvent: jest.Mock
}

interface MatchMediaOptions {
  reduced?: boolean
  coarse?: boolean
}

function mockMatchMedia(options: MatchMediaOptions = {}): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: jest.fn((query: string): MediaQueryMock => ({
      matches: query.includes('prefers-reduced-motion')
        ? Boolean(options.reduced)
        : query === '(pointer: coarse)' || query === '(hover: none)'
          ? Boolean(options.coarse)
          : false,
      media: query,
      onchange: null,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      addListener: jest.fn(),
      removeListener: jest.fn(),
      dispatchEvent: jest.fn(),
    })),
  })
}

const originalMatchMedia = window.matchMedia
afterEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: originalMatchMedia,
  })
})

it('keeps project navigation keyboard-accessible and avoids presenting failed counts as zero', () => {
  render(
    <ProjectCard
      openLabel="Open project"
      project={{
        id: 'project-1',
        name: 'North road survey',
        created_at: '2026-10-17T23:00:00.000Z',
        countsAvailable: false,
        utm_zone: null,
        hemisphere: null,
      }}
    />,
  )

  expect(screen.getByRole('link', { name: 'North road survey' })).toHaveAttribute('href', '/project/project-1')
  expect(screen.getAllByText('—')).toHaveLength(2)
  expect(screen.getByText('Not set')).toBeInTheDocument()
  expect(screen.getByText(/Created: 17 Oct 2026/)).toBeInTheDocument()
  expect(screen.queryByText('undefined')).not.toBeInTheDocument()
})

it('links to the project and waits for confirmation before requesting deletion', async()=>{
  const original=global.fetch
  const request=jest.fn().mockResolvedValue({ok:false,json:async()=>({error:'Owner required'})})
  global.fetch=request
  try {
    render(<ProjectCard project={{id:'sample',name:'Job A',created_at:'2026-01-01'}} openLabel="Open" />)
    expect(screen.getByRole('link',{name:'Job A'}).getAttribute('href')).toBe('/project/sample')
    const trigger=screen.getByRole('button',{name:'Delete project'})
    fireEvent.click(trigger)
    fireEvent.click(screen.getByText('Cancel'))
    expect(request).not.toHaveBeenCalled()
    fireEvent.click(trigger)
    fireEvent.click(screen.getByText('Yes, Delete'))
    expect(await screen.findByText('Owner required')).toBeTruthy()
    expect(request).toHaveBeenCalledWith('/api/project/sample',{method:'DELETE'})
  } finally {global.fetch=original}
})

it.each([['active','Archive project','archive'],['archived','Restore project','restore']])('requests reversible transition for %s',async(status,label,action)=>{
  const original=global.fetch
  const request=jest.fn().mockResolvedValue({ok:false,json:async()=>({})})
  global.fetch=request
  try {
    render(<ProjectCard allowArchive project={{id:'sample',name:'Job A',created_at:'2026-01-01',status}} openLabel="Open" />)
    fireEvent.click(screen.getByText(label))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(request).toHaveBeenCalledWith('/api/project/sample',expect.objectContaining({method:'PATCH',body:JSON.stringify({action})}))
  } finally {global.fetch=original}
})

it('does not offer deletion to a shared project member',()=>{
  render(<ProjectCard project={{id:'shared',name:'Job B',created_at:'2026-01-01'}} canDelete={false} openLabel="Open" />)
  expect(screen.queryByRole('button',{name:'Delete project'})).toBeNull()
})

const inertTiltCases: Array<[string, MatchMediaOptions]> = [
  ['reduced motion', { reduced: true }],
  ['a coarse pointer', { coarse: true }],
]

it.each(inertTiltCases)('keeps the card actions intact and the tilt inert under %s',(_label,options)=>{
  mockMatchMedia(options)
  const { container } = render(
    <ProjectCard
      project={{ id: 'project-1', name: 'North road survey', created_at: '2026-10-17T23:00:00.000Z' }}
      openLabel="Open project"
    />,
  )

  expect(screen.getByRole('link', { name: 'North road survey' })).toHaveAttribute('href', '/project/project-1')
  expect(screen.getByRole('link', { name: /Open project/ })).toHaveAttribute('href', '/project/project-1')
  expect(screen.getByRole('button', { name: 'Delete project' })).toBeInTheDocument()

  const tilt = container.firstElementChild
  expect(tilt).toBeInstanceOf(HTMLElement)
  const wrapper = tilt as HTMLElement
  expect(wrapper.querySelector('article')).not.toBeNull()
  expect(wrapper).not.toHaveAttribute('role')
  expect(wrapper.className).not.toContain('transition-transform')

  fireEvent.pointerMove(wrapper, { clientX: 200, clientY: 100 })
  expect(wrapper.style.transform).toBe('')
})

