'use client';

import { useEffect, useRef, useState } from 'react'
import { useSession } from 'next-auth/react'
import { z } from 'zod'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { BoundarySelectorMap } from '@/components/project/BoundarySelectorMap'
import { getUTMZoneFromLatLng } from '@/lib/geodesy/utmZones'
import { useCountry, ALL_COUNTRIES } from '@/lib/country'
import type { SurveyingCountry } from '@/lib/country'
import { SURVEY_TYPE_LABELS, SurveyType } from '@/types/project'
import type { ProjectType } from '@/types/scheme'
import { Landmark, Route, Mountain, MapPinned, ChevronDown } from 'lucide-react'
import { createProjectSchema } from '@/lib/validation/projectCreation'
import { siteReconnaissanceDrawing } from '@/lib/validation/mapDrawing'
import { markOnboardingStepComplete } from '@/components/shared/OnboardingChecklist'
import { trackProjectCreated } from '@/lib/analytics/events'
import { useTr } from '@/lib/i18n/client'

const recentClientsSchema = z.object({ data: z.array(z.object({ client_name: z.string().nullable().optional() })).max(50) })

export default function NewProjectPage() {
  const tr = useTr()
  const { data: session } = useSession()
  const { country: defaultCountry, setCountry: setContextCountry } = useCountry()
  const router = useRouter()

  const [name, setName] = useState('')
  const [location, setLocation] = useState('')
  const [countryOverride, setSelectedCountry] = useState<SurveyingCountry | null>(null)
  const selectedCountry = countryOverride ?? defaultCountry
  const [datum, setDatum] = useState('')
  const [utmZone, setUtmZone] = useState('')
  const [hemisphere, setHemisphere] = useState<'N' | 'S' | ''>('')
  const [zoneSuggestion, setZoneSuggestion] = useState('')
  const [surveyType, setSurveyType] = useState<SurveyType>('topographic')
  const [clientName, setClientName] = useState('')
  const [surveyorName, setSurveyorName] = useState<string | null>(null)
  const effectiveSurveyorName = surveyorName ?? session?.user?.name ?? ''
  const [recentClients, setRecentClients] = useState<string[]>([])
  const [clientsStatus, setClientsStatus] = useState<'idle' | 'loading' | 'loaded' | 'failed'>('idle')
  const clientsRequest = useRef<AbortController | null>(null)
  const [showSketch, setShowSketch] = useState(false)
  const [sketchOpened, setSketchOpened] = useState(false)
  useEffect(() => () => clientsRequest.current?.abort(), [])

  const loadPreviousClients = async () => {
    if (clientsStatus === 'loading' || clientsStatus === 'loaded') return
    clientsRequest.current?.abort()
    const request = new AbortController()
    clientsRequest.current = request
    setClientsStatus('loading')
    try {
      const response = await fetch('/api/projects?limit=50', { cache: 'no-store', credentials: 'same-origin', signal: request.signal })
      if (!response.ok) throw new Error('Previous clients unavailable')
      const parsed = recentClientsSchema.parse(await response.json())
      if (request.signal.aborted) return
      const names = new Map<string, string>()
      for (const project of parsed.data) {
        const client = project.client_name?.trim()
        if (client && !names.has(client.toLocaleLowerCase())) names.set(client.toLocaleLowerCase(), client)
      }
      setRecentClients([...names.values()])
      setClientsStatus('loaded')
    } catch {
      if (!request.signal.aborted) setClientsStatus('failed')
    }
  }
  const [error, setError] = useState('')
  const errorRef = useRef<HTMLDivElement>(null)
  // Mobile: a failed submit must bring its error into view — the banner sits
  // above the long form, off-screen by the time the thumb reaches Create.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [error])
  const [planLimitReached, setPlanLimitReached] = useState(false)
  const [loading, setLoading] = useState(false)
  const [detecting, setDetecting] = useState(false)

  const [polygonCoordinates, setPolygonCoordinates] = useState<number[][]>([])
  const [estimatedArea, setEstimatedArea] = useState<number | null>(null)

  // Phase 25: Project scale selector
  const [projectType, setProjectType] = useState<ProjectType>('small')
  const [schemeNumber, setSchemeNumber] = useState('')
  const [schemeCounty, setSchemeCounty] = useState('')
  const [schemeSubCounty, setSchemeSubCounty] = useState('')
  const [schemeWard, setSchemeWard] = useState('')
  const [plannedParcels, setPlannedParcels] = useState('')
  const [adjudicationSection, setAdjudicationSection] = useState('')

  const handleCountryChange = (newCountry: SurveyingCountry) => { setSelectedCountry(newCountry) }

  const detectZoneFromGPS = () => {
    if (!navigator.geolocation) { setError('GPS not supported'); return }
    setDetecting(true); setError('')
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { zone, hemisphere: hem, description } = getUTMZoneFromLatLng(pos.coords.latitude, pos.coords.longitude)
        setUtmZone(String(zone)); setHemisphere(hem as 'N' | 'S')
        setDetecting(false)
        setError(`Detected: Zone ${zone}${hem} — ${description}`)
        setTimeout(() => setError(''), 5000)
      },
      () => { setDetecting(false); setError('Could not get location. Check GPS permissions.') }
    )
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setPlanLimitReached(false)
    setLoading(true)

    try {
      const payload: Record<string, unknown> = {
        name,
        survey_type: surveyType,
        location,
        utm_zone: datum ? Number(utmZone) : null,
        hemisphere: datum ? hemisphere || null : null,
        project_type: projectType,
        client_name: clientName || undefined,
        surveyor_name: effectiveSurveyorName || undefined,
        country: selectedCountry,
        datum: datum || null,
        boundary_data: siteReconnaissanceDrawing(polygonCoordinates, estimatedArea),
      }

      if (projectType === 'scheme') {
        Object.assign(payload, {
          scheme_number: schemeNumber || undefined,
          county: schemeCounty || undefined,
          sub_county: schemeSubCounty || undefined,
          ward: schemeWard || undefined,
          planned_parcels: plannedParcels ? parseInt(plannedParcels) : undefined,
          adjudication_section: adjudicationSection || undefined,
        })
      }

      const declaration = createProjectSchema.safeParse(payload)
      if (!declaration.success) throw new Error(declaration.error.issues[0]?.message || 'Review the project reference')

      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      const json = (await res.json()) as { error?: string; code?: string; data?: { id: string } }

      if (!res.ok) {
        setPlanLimitReached(res.status === 402 && json.code === 'PLAN_LIMIT_REACHED')
        setError(json.error || 'Failed to create project')
        setLoading(false)
        return
      }

      const project = json.data
      if (!project?.id) {
        setError('Failed to create project — missing response data')
        setLoading(false)
        return
      }
      setContextCountry(selectedCountry)

      // Tick the onboarding checklist — the project now exists.
      markOnboardingStepComplete('create-project')

      // Measure the confirmed activation step — success-only, after a valid
      // project ID exists (workflow measurement 2026-12-18).
      trackProjectCreated(projectType, project.id)

      // Land in the project workspace, not back on the dashboard.
      if (projectType === 'scheme') {
        router.push(`/project/${project.id}/scheme`)
      } else {
        router.push(`/project/${project.id}`)
      }
    } catch (err: unknown) {
      setError((err as Error).message || 'Network error — please try again')
      setLoading(false)
    }
  }

  const inputClass = 'w-full px-4 py-3 bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] focus:outline-none transition-colors text-sm'
  const labelClass = 'block text-sm font-medium text-[var(--text-secondary)] mb-1.5'

  const kenyaCounties = [
    'Mombasa','Kilifi','Kwale','Lamu','Tana River','Taita Taveta',
    'Garissa','Wajir','Mandera','Marsabit','Isiolo','Meru',
    'Tharaka Nithi','Embu','Kitui','Machakos','Makueni','Nyandarua',
    'Nyeri','Kirinyaga','Muranga','Kiambu','Turkana','West Pokot',
    'Samburu','Trans Nzoia','Uasin Gishu','Elgeyo Marakwet','Nandi',
    'Baringo','Laikipia','Nakuru','Narok','Kajiado','Kericho',
    'Bomet','Kakamega','Vihiga','Bungoma','Busia','Siaya',
    'Kisumu','Homa Bay','Migori','Kisii','Nyamira','Nairobi',
  ]

  return (
    <div className="pb-[11rem] md:pb-0 min-h-[calc(100vh-8rem)] bg-[var(--bg-primary)]">
      <main className="max-w-2xl mx-auto px-4 py-10">

        {/* Breadcrumb */}
        <div className="flex items-center gap-2 text-sm text-[var(--text-muted)] mb-6">
          <Link href="/projects" className="hover:text-[var(--accent)] transition-colors">Projects</Link>
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
          <span className="text-[var(--text-primary)]">New Project</span>
        </div>

        <div className="mb-8">
          <h1 className="text-2xl font-bold text-[var(--text-primary)] mb-1">Create New Project</h1>
          <p className="text-sm text-[var(--text-secondary)]">Set up your survey project parameters and coordinate system.</p>

          {/* 1-Click Survey Type Presets */}
          <div className="mt-4 p-4 bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-xl">
            <span className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider block mb-2">Project templates</span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setSurveyType('cadastral')
                  setProjectType('scheme')
                  setName(name || 'Cadastral Parcel Subdivision')
                }}
                className="px-3 py-2 min-h-11 text-xs font-medium bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 rounded-lg hover:bg-cyan-500/20 text-left transition"
              >
                <Landmark className="w-3.5 h-3.5 inline mr-1 -mt-0.5" /> <strong>Cadastral Subdivision</strong>
                <span className="block text-[10px] opacity-70 mt-0.5">Parcel layout, areas and review</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSurveyType('engineering')
                  setProjectType('small')
                  setName(name || 'Road Corridor Alignment')
                }}
                className="px-3 py-2 min-h-11 text-xs font-medium bg-amber-500/10 text-amber-400 border border-amber-500/30 rounded-lg hover:bg-amber-500/20 text-left transition"
              >
<Route className="w-3.5 h-3.5 inline mr-1 -mt-0.5" /> <strong>Road Engineering</strong>
                <span className="block text-[10px] opacity-70 mt-0.5">Alignment, profiles and sections</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSurveyType('topographic')
                  setProjectType('small')
                  setName(name || 'Topographic Site Survey')
                }}
                className="px-3 py-2 min-h-11 text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 rounded-lg hover:bg-emerald-500/20 text-left transition"
              >
<Mountain className="w-3.5 h-3.5 inline mr-1 -mt-0.5" /> <strong>Topographic Survey</strong>
                <span className="block text-[10px] opacity-70 mt-0.5">TIN Contours, Point cloud, DXF Plot</span>
              </button>
            </div>
          </div>
        </div>

        {/* Error / Info Banner */}
        {error && (
          <div ref={errorRef} role="alert" className={`mb-6 p-3.5 border rounded-lg text-sm flex items-start gap-2 ${
            error.startsWith('Detected')
              ? 'bg-green-900/20 border-green-500/30 text-green-400'
              : 'bg-red-900/20 border-red-500/30 text-red-400'
          }`}>
            <div>
              <p>{error}</p>
              {planLimitReached && <Link href="/projects" className="mr-4 underline">Manage existing projects</Link>}
              {planLimitReached && <Link href="/pricing" className="mt-2 inline-block font-semibold underline underline-offset-2">Compare plans for more projects</Link>}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">

          {/* Project Scale Toggle */}
          <div>
            <div className={labelClass}>Project Scale <span className="text-[var(--accent)]">*</span></div>
            <div className="grid grid-cols-2 gap-0 rounded-lg border border-[var(--border-color)] overflow-hidden">
              <button type="button" onClick={() => setProjectType('small')}
                className={`py-3.5 px-4 text-sm font-medium transition-all flex flex-col items-center gap-1 ${
                  projectType === 'small'
                    ? 'bg-[var(--accent)] text-black'
                    : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]'
                }`}>
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m3.75 9v6m3-3H9m1.5-12H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
                </svg>
                <span>Small Project</span>
                <span className="text-[10px] opacity-70">Individual parcel / site</span>
              </button>
              <button type="button" onClick={() => { setProjectType('scheme'); setSurveyType('cadastral') }}
                className={`py-3.5 px-4 text-sm font-medium transition-all flex flex-col items-center gap-1 ${
                  projectType === 'scheme'
                    ? 'bg-orange-500 text-white'
                    : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]'
                }`}>
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z" />
                </svg>
                <span>Scheme / Large Project</span>
                <span className="text-[10px] opacity-70">Subdivision, adjudication</span>
              </button>
            </div>
            {projectType === 'scheme' && (
              <p className="mt-2 text-xs text-orange-400">
                Scheme mode enables blocks, parcel management, batch deed plans, and Registry Index Maps.
              </p>
            )}
          </div>

          {/* Project Name */}
          <div>
            <label htmlFor="project-name" className={labelClass}>{tr('ui.projectName')} <span className="text-[var(--accent)]">*</span></label>
            <input id="project-name" type="text" value={name} onChange={e => setName(e.target.value)}
              className={inputClass} required
              placeholder={projectType === 'scheme' ? 'e.g., Mwavumbo Ward Cadastral Subdivision' : 'e.g., Karen Estate Boundary Survey'} />
          </div>

          {/* Location */}
          <div>
            <label htmlFor="project-location" className={labelClass}>Location / Description</label>
            <textarea id="project-location" value={location} onChange={e => setLocation(e.target.value)}
              className={`${inputClass} h-20 resize-none`}
              placeholder={projectType === 'scheme' ? 'e.g., Mariakani, Kilifi County' : 'e.g., Mombasa, along Diani Beach Road'} />
          </div>

          {/* Scheme-specific fields */}
          {projectType === 'scheme' && (
            <div className="p-5 bg-orange-500/5 border border-orange-500/20 rounded-xl space-y-4">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">Scheme Details</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="scheme-number" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Scheme Number</label>
                  <input id="scheme-number" type="text" value={schemeNumber} onChange={e => setSchemeNumber(e.target.value)}
                    className={inputClass} placeholder="e.g., CRS/MWK/001/2026" />
                </div>
                <div>
                  <label htmlFor="adjudication-section" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Adjudication Section</label>
                  <input id="adjudication-section" type="text" value={adjudicationSection} onChange={e => setAdjudicationSection(e.target.value)}
                    className={inputClass} placeholder="e.g., Mwavumbo Section" />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="scheme-county" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">County</label>
                  <select id="scheme-county" value={schemeCounty} onChange={e => setSchemeCounty(e.target.value)} className={inputClass}>
                    <option value="">Select county</option>
                    {kenyaCounties.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="scheme-sub-county" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Sub-County</label>
                  <input id="scheme-sub-county" type="text" value={schemeSubCounty} onChange={e => setSchemeSubCounty(e.target.value)}
                    className={inputClass} placeholder="e.g., Mariakani" />
                </div>
                <div>
                  <label htmlFor="scheme-ward" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Ward</label>
                  <input id="scheme-ward" type="text" value={schemeWard} onChange={e => setSchemeWard(e.target.value)}
                    className={inputClass} placeholder="e.g., Mwavumbo" />
                </div>
              </div>
              <div>
                <label htmlFor="planned-parcels" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Planned Parcels</label>
                <input id="planned-parcels" type="number" inputMode="numeric" value={plannedParcels} onChange={e => setPlannedParcels(e.target.value)}
                  className={inputClass} min={1} placeholder="e.g., 250" />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="project-datum" className={labelClass}>Horizontal reference</label>
            <select id="project-datum" value={datum} onChange={event => setDatum(event.target.value)} className={inputClass}>
              <option value="">Not established — prepare project only</option>
              <option value="WGS84">WGS 84 / UTM — choose declared zone and hemisphere</option>
              <option value="ARC1960">Arc 1960 / UTM — choose declared zone and hemisphere</option>
            </select>
            <p className="mt-2 text-xs text-[var(--text-secondary)]">Choose from your source records. Country, satellite imagery and browser GPS do not establish the parcel datum. Other grids can be declared in project settings.</p>
          </div>
          {/* UTM Zone */}
          <div>
            <label htmlFor="utm-zone" className={labelClass}>UTM Zone (1–60)</label>
            <div className="grid grid-cols-2 gap-4">
              <input id="utm-zone" type="number" inputMode="numeric" value={utmZone} onChange={e => setUtmZone(e.target.value)}
                className={inputClass} min={1} max={60} required={Boolean(datum)} placeholder="e.g. 37" />
              <div className="flex rounded-lg border border-[var(--border-color)] overflow-hidden">
                {(['N', 'S'] as const).map(h => (
                  <button key={h} type="button" aria-pressed={hemisphere === h} onClick={() => setHemisphere(h)}
                    className={`flex-1 py-3 min-h-11 text-sm font-medium transition-colors ${
                      hemisphere === h ? 'bg-[var(--accent)] text-black' : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}>
                    {h === 'N' ? <><span className="sm:hidden">N</span><span className="hidden sm:inline">N — Northern</span></> : <><span className="sm:hidden">S</span><span className="hidden sm:inline">S — Southern</span></>}
                  </button>
                ))}
              </div>
            </div>
            <button type="button" onClick={detectZoneFromGPS} disabled={detecting}
              className="mt-2 text-xs text-[var(--text-muted)] hover:text-[var(--accent)] flex items-center gap-1.5 transition-colors disabled:opacity-50">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" />
              </svg>
              {detecting ? 'Detecting...' : 'Detect zone from GPS'}
            </button>
          </div>

          {/* Country */}
          <div>
            <label htmlFor="country" className={labelClass}>Country / Jurisdiction</label>
            <select id="country" value={selectedCountry} onChange={e => handleCountryChange(e.target.value as SurveyingCountry)} className={inputClass}>
              {ALL_COUNTRIES.map((c) => (
                <option key={c.id} value={c.id}>{c.flag} {c.name}</option>
              ))}
            </select>
            {zoneSuggestion && (
              <div className="mt-2 p-3 bg-[var(--bg-tertiary)] rounded-lg border border-[color-mix(in_srgb,var(--border-color)_50%,transparent)] text-xs text-[var(--text-secondary)]">
                {zoneSuggestion}
              </div>
            )}
          </div>

          {/* Survey Type */}
          <div>
            <label htmlFor="survey-type" className={labelClass}>Survey Type</label>
            <select id="survey-type" value={surveyType} onChange={e => setSurveyType(e.target.value as SurveyType)} className={inputClass}>
              {(Object.entries(SURVEY_TYPE_LABELS) as [SurveyType, string][]).map(([val, label]) => (
                <option key={val} value={val}>{label}</option>
              ))}
            </select>
          </div>

          {/* Client + Surveyor */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="client-name" className={labelClass}>Client Name</label>
              <input id="client-name" type="text" value={clientName} onChange={e => setClientName(e.target.value)}
                className={inputClass} placeholder="Choose a previous client or enter a new name" list="recent-project-clients" autoComplete="off" onFocus={() => { void loadPreviousClients() }} />
              <datalist id="recent-project-clients">{recentClients.map(client => <option key={client} value={client}>{client}</option>)}</datalist>
              <p className="mt-1.5 text-xs text-[var(--text-muted)]" role="status">{clientsStatus === 'loading' ? 'Loading previous clients…' : clientsStatus === 'failed' ? 'Previous clients are unavailable. You can still enter a client name.' : 'Suggestions come from your 50 most recent projects.'}</p>
            </div>
            <div>
              <label htmlFor="surveyor-name" className={labelClass}>Surveyor Name</label>
              <input id="surveyor-name" type="text" value={effectiveSurveyorName} onChange={e => setSurveyorName(e.target.value)}
                className={inputClass} placeholder="Your name or company" />
              <p className="mt-1.5 text-xs text-[var(--text-muted)]">Filled from your account. Edit it to assign another surveyor.</p>
            </div>
          </div>

          <section className="rounded-lg border border-[var(--border-color)] p-4">
            <button type="button" aria-expanded={showSketch} aria-controls="site-sketch-panel" onClick={() => { setSketchOpened(true); setShowSketch(value => !value) }} className="flex w-full items-center gap-2 text-left text-sm font-medium text-[var(--text-primary)]">
              <MapPinned className="h-4 w-4" aria-hidden="true" /> Site sketch (optional)
              <ChevronDown className={showSketch ? 'ml-auto h-4 w-4 rotate-180' : 'ml-auto h-4 w-4'} aria-hidden="true" />
            </button>
            <p className="mt-2 text-xs text-[var(--text-muted)]">Add an approximate site outline if useful. You can create the project and import measured points without drawing one. On the map, drag to draw the outline; scroll this page by swiping outside the map.</p>
            <div id="site-sketch-panel" hidden={!showSketch}>
              {sketchOpened && <div className="mt-4">
                <BoundarySelectorMap className="w-full h-64 mb-2" onBoundaryChange={(coords, area, center) => {
                  setPolygonCoordinates(coords)
                  setEstimatedArea(area)
                  const { zone, hemisphere: hem } = getUTMZoneFromLatLng(center[1], center[0])
                  setZoneSuggestion('The location suggests UTM ' + zone + hem + '; this does not establish the survey datum or control.')
                }} />
                {estimatedArea != null && <p className="text-xs text-[var(--text-secondary)]">Site sketch estimate: {(estimatedArea / 10000).toFixed(4)} hectares ({(estimatedArea / 4046.86).toFixed(4)} acres). This is unverified reconnaissance, not a measured parcel boundary.</p>}
              </div>}
            </div>
          </section>

          {/* Actions — fixed above the global bottom nav on mobile so Create
              stays reachable anywhere in the long form (P0 mobile, verified
              on-device; sticky bottom did not engage under app ancestors). */}
          <div className="fixed inset-x-0 bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:static md:inset-x-auto z-10 -mx-4 md:mx-0 flex items-center gap-3 border-t border-[var(--border-color)] bg-[color-mix(in_srgb,var(--bg-primary)_95%,transparent)] px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:pb-3 backdrop-blur-sm">
            <Link href="/projects"
              className="inline-flex min-h-11 items-center px-5 py-2.5 text-sm text-[var(--text-secondary)] border border-[var(--border-color)] rounded-lg hover:border-[var(--border-hover)] transition-colors">
              Cancel
            </Link>
            <button type="submit" disabled={loading || !name.trim()}
              className="flex-1 sm:flex-none sm:px-8 py-2.5 min-h-11 bg-[var(--accent)] hover:bg-[var(--accent-dim)] text-black text-sm font-semibold rounded-lg transition-all disabled:opacity-40 disabled:cursor-not-allowed">
              {loading ? 'Creating...' : projectType === 'scheme' ? 'Create Scheme Project' : 'Create Project'}
            </button>
          </div>
        </form>
      </main>
    </div>
  )
}
