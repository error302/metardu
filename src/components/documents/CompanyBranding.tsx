'use client'

import { useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import LogoUpload, { type LogoInfo } from '@/components/documents/LogoUpload'
import type { PlanId } from '@/lib/subscription/catalog'
import { useSubscription } from '@/lib/subscription/subscriptionContext'

export function SavedCompanyLogo({ plan }: { plan: PlanId }) {
  const [logo, setLogo] = useState<LogoInfo | null | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    void (async () => {
      try {
        const response = await fetch('/api/documents/logo', { cache: 'no-store', signal: controller.signal })
        if (!response.ok) throw new Error('Company logo unavailable')
        const data = await response.json() as { logo: LogoInfo | null }
        if (!controller.signal.aborted) setLogo(data.logo ?? null)
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      }
    })()
    return () => controller.abort()
  }, [])

  if (failed) return <p role="status" className="text-xs text-[var(--text-secondary)]">Could not load the company logo. Close and reopen this section to retry.</p>
  if (logo === undefined) return <p role="status" className="text-xs text-[var(--text-secondary)]">Loading company logo…</p>
  return <LogoUpload plan={plan} existingLogo={logo} />
}

export function ProjectCapacity() {
  const {loading,plan,canCreateProject,isAdmin}=useSubscription()
  if(loading || isAdmin || canCreateProject || plan!=='free') return null
  return <p className="py-2 text-sm">Free includes three owned projects. You can open any existing project or <a className="underline" href="/pricing">compare plans for more projects</a>. Export your work before deleting a project.</p>
}

export function CompanyBranding() {
  const { plan, loading } = useSubscription()
  const { data: session } = useSession()
  const [open, setOpen] = useState(false)
  return <details id="branding" className="my-4 rounded-lg border border-[var(--border-color)] px-4 text-sm" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer py-3 font-medium">Company logo and export branding</summary>
    {open && <div className="pb-4">{loading ? 'Checking plan…' : plan === 'free' || !session?.user?.id
      ? 'Free exports carry a METARDU watermark. Paid plans can add a company logo to supported sheets.'
      : <SavedCompanyLogo key={session.user.id} plan={plan} />}</div>}
  </details>
}
