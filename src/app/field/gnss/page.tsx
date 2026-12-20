import { ArrowLeft } from 'lucide-react'
import Link from 'next/link'
import { GNSSRoverConnection } from '@/components/survey/GNSSRoverConnection'

export default function GNSSPage() {
  return (
    <main className="min-h-screen bg-[var(--bg-secondary)]">
      <header className="flex items-center gap-3 bg-[#1B3A5C] px-4 py-3 text-white">
        <Link href="/field/collect" className="-ml-2 p-2" aria-label="Back to field collection">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="font-semibold">GNSS Receiver</h1>
      </header>
      <div className="mx-auto max-w-3xl p-4">
        <GNSSRoverConnection />
      </div>
    </main>
  )
}
