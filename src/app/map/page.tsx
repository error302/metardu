'use client'
import dynamic from 'next/dynamic'
import { LoadingState } from '@/components/shared/LoadingState'
import './map-workspace.css'

const MapClient = dynamic(() => import('./MapClient'), {
  ssr: false,
  loading: () => <LoadingState />,
})

export default function GlobalMapPage() {
  return <MapClient />
}
