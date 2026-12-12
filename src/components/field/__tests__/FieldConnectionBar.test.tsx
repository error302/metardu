import { fireEvent, render, screen } from '@testing-library/react'
import { FieldConnectionBar } from '../FieldConnectionBar'
import { useInstrumentStore } from '@/stores/instrumentStore'

beforeEach(() => {
  const store = useInstrumentStore.getState()
  store.clearPoints()
  store.setStatus('disconnected')
})

describe('FieldConnectionBar', () => {
  it('keeps a never-connected instrument neutral and opens the panel only when a handler exists', () => {
    const onConnectClick = jest.fn()
    const { rerender } = render(
      <FieldConnectionBar isOnline isSyncing={false} pendingSyncCount={0} />,
    )
    expect(screen.getByRole('button', { name: /No instrument connected/ })).toBeDisabled()

    rerender(
      <FieldConnectionBar isOnline isSyncing={false} pendingSyncCount={0} onConnectClick={onConnectClick} />,
    )
    fireEvent.click(screen.getByRole('button', { name: /No instrument connected/ }))
    expect(onConnectClick).toHaveBeenCalledTimes(1)
  })

  it('reports a connected stream and keeps sync disabled when nothing is pending', () => {
    useInstrumentStore.getState().setStatus('streaming')
    render(
      <FieldConnectionBar isOnline isSyncing={false} pendingSyncCount={0} onSyncClick={jest.fn()} />,
    )

    expect(screen.getByText(/Streaming/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Online/ })).toBeDisabled()
  })

  it('shows the pending count and syncs on demand', () => {
    const onSyncClick = jest.fn()
    render(
      <FieldConnectionBar isOnline isSyncing={false} pendingSyncCount={3} onSyncClick={onSyncClick} />,
    )

    const sync = screen.getByRole('button', { name: /Online/ })
    expect(sync).toHaveTextContent('3')
    fireEvent.click(sync)
    expect(onSyncClick).toHaveBeenCalledTimes(1)
  })
})
