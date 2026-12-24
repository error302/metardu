'use client'

import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import GeofenceMonitor from '@/components/survey/GeofenceMonitor'
import { ToolGate } from '@/components/shared/ToolGate'
import { PageHeader } from '@/components/shared/PageHeader'
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/components/ui/breadcrumb';


export default function GeofencePage() {
  return (
    <ToolGate toolPath="/tools/geofence">
      <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] py-6 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto space-y-6">
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink href="/tools">Tools</BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>Geofencing & Site Boundary Alerts</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>

          <PageHeader
            badge="FIELD MONITORING"
            title="Geofencing & Site Boundary Alerts"
            subtitle="Test how a site perimeter, warning buffer and circular exclusion zones respond to a rover position."
          />

          <main>
            <Suspense fallback={<p role="status">Loading geofence.</p>}>
              <GeofenceQueryMonitor />
            </Suspense>
          </main>
        </div>
      </div>
    </ToolGate>
  )
}

// Read query parameters on the client so the Android static export does not
// depend on a server request. Keep duplicate/empty IDs fail-closed.
function GeofenceQueryMonitor() {
  const params = useSearchParams()
  const values = params.getAll('projectId')
  const project = values.length === 1 && /^[a-zA-Z0-9_-]{1,128}$/.test(values[0]) ? values[0] : null
  if (values.length > 0 && !project) {
    return <p role="alert">Open the geofence from a valid project workspace.</p>
  }
  return <GeofenceMonitor key={project ?? 'standalone'} projectId={project ?? undefined} />
}
