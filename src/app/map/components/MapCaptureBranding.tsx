'use client'

import { useState } from 'react'
import { useSession } from 'next-auth/react'
import { SavedCompanyLogo } from '@/components/documents/CompanyBranding'
import { useSubscription } from '@/lib/subscription/subscriptionContext'
import { useMapContext } from '../MapReactContext'

export function MapCaptureBranding() {
  const { plan, loading } = useSubscription()
  const { data: session } = useSession()
  const { preferCompanyLogo, setPreferCompanyLogo } = useMapContext()
  const [open, setOpen] = useState(false)
  if (loading || plan === 'free' || !session?.user?.id) {
    return <p className="px-1 text-xs text-[var(--text-secondary)]">Captures use the METARDU logo.</p>
  }
  return (
    <div className="space-y-2 px-1 text-xs text-[var(--text-secondary)]">
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" checked={preferCompanyLogo} onChange={event => setPreferCompanyLogo(event.currentTarget.checked)} />
        Use my company logo when available
      </label>
      <p>The logo space stays blank if you leave this off or have no company logo.</p>
      <details onToggle={event => setOpen(event.currentTarget.open)}>
        <summary className="cursor-pointer py-2 font-medium">Manage company logo</summary>
        {open && <SavedCompanyLogo key={session.user.id} plan={plan} />}
      </details>
    </div>
  )
}
