'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  exportSubdivisionDeliverables,
  importBoundaryCsv,
  runCadastralSubdivisionWorkflow,
  SUBDIVISION_TEMPLATES,
  type CadastralAnnotation,
  type CadastralSubdivisionInput,
  type CadastralSubdivisionResult,
  type SubdivisionAxis,
  type SubdivisionDeliverables,
  type SubdivisionTemplateId,
} from '@/lib/cadastral/subdivisionWorkflow'
import {
  DEFAULT_COMPANY_TEMPLATE,
  buildDeliverableAnnotations,
  normalizeCompanyTemplate,
  type CompanyTemplate,
} from '@/lib/cadastral/professionalDeliverables'
import type {
  IssueReviewDecision,
} from '@/lib/cadastral/reconciliation/issueReview'
import type { ParcelSourceRecord, Ring } from '@/lib/cadastral/reconciliation/types'
import { useTr } from '@/lib/i18n/client'

const DEFAULT_DEMO_CRS = 'EPSG:21037'
const COMPANY_TEMPLATE_STORAGE_KEY = 'metardu_company_deliverable_template'

const DEFAULT_BOUNDARY_CSV = [
  'name,easting,northing',
  'A,500000,9600000',
  'B,500060,9600000',
  'C,500060,9600040',
  'D,500000,9600040',
].join('\n')

const DEFAULT_LOT_REGISTER = [
  'BLK7-01,Mwavumbo Family Trust,BLK-7',
  'BLK7-02,Mwavumbo Family Trust,BLK-7',
  'BLK7-03,Ochieng Holdings,BLK-7',
  'BLK7-04,Ochieng Holdings,BLK-7',
].join('\n')

const DEFAULT_ANNOTATIONS: CadastralAnnotation[] = [
  {
    id: 'note-1',
    target: 'project',
    text: 'Synthetic demonstration only; verify beacons in the field.',
    author: 'Synthetic surveyor',
  },
]

interface DefectFlags {
  duplicate: boolean
  overlap: boolean
  sliverGap: boolean
  missingNumber: boolean
  degenerate: boolean
  nearDuplicate: boolean
}

const NO_DEFECTS: DefectFlags = {
  duplicate: false,
  overlap: false,
  sliverGap: false,
  missingNumber: false,
  degenerate: false,
  nearDuplicate: false,
}

function parseLotRegister(text: string): CadastralSubdivisionInput['lotRegister'] {
  return text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line.length > 0 && !line.startsWith('#'))
    .map(line => {
      const [parcelNumber = '', ownerText = '', blockId = ''] = line
        .split(',')
        .map(part => part.trim())
      return { parcelNumber, ownerText, blockId }
    })
}

function shiftRing(ring: Ring, dx: number, dy: number): Ring {
  return ring.map(([easting, northing]) => [easting + dx, northing + dy] as [number, number])
}

function buildInjectedRecords(
  base: CadastralSubdivisionResult,
  flags: DefectFlags,
): ParcelSourceRecord[] {
  const records = base.constructedRecords
  if (records.length === 0) return []
  const out: ParcelSourceRecord[] = []
  const first = records[0]
  const last = records[records.length - 1]

  if (flags.duplicate) {
    out.push({
      sourceId: 'DEMO-DUP-01',
      parcelId: 'DEMO-PARCEL-DUP-01',
      parcelNumber: first.parcelNumber ?? null,
      rings: [first.rings[0].map(([e, n]) => [e, n] as [number, number])],
      blockId: first.blockId ?? null,
      revision: 'DEMO',
      ownerText: 'Synthetic duplicate comparison record',
    })
  }

  if (flags.overlap && records.length > 1) {
    const second = records[1]
    out.push({
      sourceId: 'DEMO-OVERLAP-02',
      parcelId: 'DEMO-PARCEL-OVERLAP-02',
      parcelNumber: 'DEMO-OVERLAP-02',
      rings: [shiftRing(second.rings[0], -2, 0)],
      blockId: second.blockId ?? null,
      revision: 'DEMO',
      ownerText: 'Synthetic overlap comparison record',
    })
  }

  if (flags.sliverGap) {
    const ring = last.rings[0]
    const eastings = ring.map(([e]) => e)
    const width = Math.max(...eastings) - Math.min(...eastings)
    out.push({
      sourceId: 'DEMO-GAP',
      parcelId: 'DEMO-PARCEL-GAP',
      parcelNumber: 'DEMO-GAP',
      rings: [shiftRing(ring, width + 0.02, 0)],
      blockId: last.blockId ?? null,
      revision: 'DEMO',
      ownerText: 'Synthetic sliver-gap comparison record',
    })
  }

  if (flags.missingNumber) {
    out.push({
      sourceId: 'DEMO-MISSING',
      parcelId: 'DEMO-PARCEL-MISSING',
      parcelNumber: null,
      rings: [shiftRing(last.rings[0], 100, -100)],
      blockId: last.blockId ?? null,
      revision: 'DEMO',
      ownerText: 'Synthetic missing-number comparison record',
    })
  }

  if (flags.degenerate) {
    out.push({
      sourceId: 'DEMO-DEGEN',
      parcelId: 'DEMO-PARCEL-DEGEN',
      parcelNumber: 'DEMO-DEGEN',
      rings: [
        [
          [500300, 9600000],
          [500300, 9600000],
          [500300, 9600000],
          [500300, 9600000],
        ],
      ],
      blockId: last.blockId ?? null,
      revision: 'DEMO',
      ownerText: 'Synthetic degenerate-ring comparison record',
    })
  }

  if (flags.nearDuplicate && records.length > 2) {
    const third = records[2]
    out.push({
      sourceId: 'DEMO-NEAR-03',
      parcelId: 'DEMO-PARCEL-NEAR-03',
      parcelNumber: 'DEMO-NEAR-03',
      rings: [shiftRing(third.rings[0], 0.004, 0.004)],
      blockId: third.blockId ?? null,
      revision: 'DEMO',
      ownerText: 'Synthetic near-duplicate comparison record',
    })
  }

  return out
}

function downloadBytes(filename: string, bytes: Uint8Array, type: string): void {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const url = URL.createObjectURL(new Blob([copy.buffer], { type }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.rel = 'noopener'
  anchor.click()
  URL.revokeObjectURL(url)
}

function downloadText(filename: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.rel = 'noopener'
  anchor.click()
  URL.revokeObjectURL(url)
}

const DELIVERABLE_ACTIONS: Array<{
  key: keyof SubdivisionDeliverables['filenames']
}> = [
  { key: 'planPdf' },
  { key: 'planSetPdf' },
  { key: 'boundaryScheduleCsv' },
  { key: 'lotRegisterCsv' },
  { key: 'dxf' },
  { key: 'landXml' },
  { key: 'geojson' },
  { key: 'annotationsCsv' },
  { key: 'qaQcReportJson' },
  { key: 'manifestJson' },
]

function statusColor(status: string): string {
  if (status === 'pass') return 'var(--success)'
  if (status === 'fail') return 'var(--error)'
  if (status === 'warning') return 'var(--warning)'
  return 'var(--text-muted)'
}

function GeometryPreview({ result }: { result: CadastralSubdivisionResult }) {
  const tr = useTr()
  const rings: Array<{ ring: Ring; kind: 'lot' | 'reserve'; label: string }> = []
  result.lots.forEach((lot, index) => {
    rings.push({ ring: lot.ring, kind: 'lot', label: String(index + 1) })
  })
  if (result.reserve) {
    rings.push({ ring: result.reserve.ring, kind: 'reserve', label: tr('subdivisionDemo.road') })
  }
  const all = rings.flatMap(item => item.ring)
  if (all.length === 0) return null
  const eastings = all.map(([e]) => e)
  const northings = all.map(([, n]) => n)
  const minE = Math.min(...eastings)
  const maxE = Math.max(...eastings)
  const minN = Math.min(...northings)
  const maxN = Math.max(...northings)
  const spanE = Math.max(maxE - minE, 1e-6)
  const spanN = Math.max(maxN - minN, 1e-6)
  const boxW = 280
  const boxH = 200
  const scale = Math.min(boxW / spanE, boxH / spanN)
  const offsetX = 10 + (boxW - spanE * scale) / 2
  const offsetY = 10 + (boxH - spanN * scale) / 2
  const project = ([e, n]: [number, number]): [number, number] => [
    offsetX + (e - minE) * scale,
    offsetY + (maxN - n) * scale,
  ]

  return (
    <svg
      viewBox="0 0 300 220"
      role="img"
      aria-label={tr('subdivisionDemo.previewAria')}
      className="w-full max-w-[320px] border border-[var(--border-color)] bg-[var(--bg-primary)]"
    >
      {rings.map((item, index) => {
        const points = item.ring.map(project).map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ')
        const centerE = item.ring.slice(0, -1).reduce((sum, [e]) => sum + e, 0) / Math.max(item.ring.length - 1, 1)
        const centerN = item.ring.slice(0, -1).reduce((sum, [, n]) => sum + n, 0) / Math.max(item.ring.length - 1, 1)
        const [cx, cy] = project([centerE, centerN])
        return (
          <g key={`${item.kind}-${item.label}-${index}`}>
            <polygon
              points={points}
              fill={item.kind === 'reserve' ? 'var(--bg-tertiary)' : 'var(--accent-subtle)'}
              stroke={item.kind === 'reserve' ? 'var(--warning)' : 'var(--accent)'}
              strokeWidth={item.kind === 'reserve' ? 0.8 : 1}
            />
            <text
              x={cx}
              y={cy}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize={item.kind === 'reserve' ? 5 : 7}
              fill="var(--text-primary)"
              style={{ fontFamily: 'monospace' }}
            >
              {item.label}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

export function SubdivisionReviewDemo() {
  const tr = useTr()
  const [boundaryCsv, setBoundaryCsv] = useState(DEFAULT_BOUNDARY_CSV)
  const [crs, setCrs] = useState(DEFAULT_DEMO_CRS)
  const [jobNumber, setJobNumber] = useState('JOB-DEMO-01')
  const [revision, setRevision] = useState('A')
  const [plotCount, setPlotCount] = useState('4')
  const [axis, setAxis] = useState<SubdivisionAxis>('easting')
  const [reserveWidth, setReserveWidth] = useState('10')
  const [minFrontage, setMinFrontage] = useState('15')
  const [lotRegisterCsv, setLotRegisterCsv] = useState(DEFAULT_LOT_REGISTER)
  const [template, setTemplate] = useState<SubdivisionTemplateId>('cadastral-review-draft')
  const [companyTemplate, setCompanyTemplate] = useState<CompanyTemplate>(() => ({
    ...DEFAULT_COMPANY_TEMPLATE,
  }))
  const [companyTemplateLoaded, setCompanyTemplateLoaded] = useState(false)
  const [flags, setFlags] = useState<DefectFlags>(NO_DEFECTS)
  const [annotations, setAnnotations] = useState<CadastralAnnotation[]>(DEFAULT_ANNOTATIONS)
  const [newAnnotation, setNewAnnotation] = useState<{
    target: CadastralAnnotation['target']
    targetId: string
    text: string
    author: string
  }>({ target: 'project', targetId: '', text: '', author: 'Synthetic surveyor' })
  const [decisions, setDecisions] = useState<IssueReviewDecision[]>([])
  const [reviewer, setReviewer] = useState('')
  const [reason, setReason] = useState('')
  const [exporting, setExporting] = useState<keyof SubdivisionDeliverables['filenames'] | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const [exportedFilename, setExportedFilename] = useState<string | null>(null)

  const computed = useMemo(() => {
    try {
      const parsedPlots = Number(plotCount)
      const roadReserveWidthM = reserveWidth.trim() === '' ? 0 : Number(reserveWidth)
      const minFrontageM = minFrontage.trim() === '' ? 0 : Number(minFrontage)
      const input: CadastralSubdivisionInput = {
        project: {
          id: 'synthetic-subdivision-demo',
          name: 'Synthetic subdivision review demonstration',
          jobNumber,
          revision,
          crs,
          surveyDate: '2026-12-20',
          preparedBy: 'Synthetic demonstration dataset',
        },
        boundary: importBoundaryCsv(boundaryCsv),
        subdivision: {
          plotCount: Number.isInteger(parsedPlots) ? parsedPlots : 0,
          axis,
          roadReserveWidthM,
          minFrontageM,
        },
        lotRegister: parseLotRegister(lotRegisterCsv),
        annotations,
        template,
        reviewDecisions: [],
      }
      const base = runCadastralSubdivisionWorkflow(input)
      const injected = buildInjectedRecords(base, flags)
      const result =
        injected.length === 0
          ? base
          : runCadastralSubdivisionWorkflow({
              ...input,
              importedParcels: injected,
              reviewDecisions: decisions,
            })
      return { result }
    } catch (error) {
      return { error: error instanceof Error ? error.message : tr('subdivisionDemo.workflowFailed') }
    }
  }, [
    boundaryCsv,
    crs,
    jobNumber,
    revision,
    plotCount,
    axis,
    reserveWidth,
    minFrontage,
    lotRegisterCsv,
    template,
    flags,
    annotations,
    decisions,
    tr,
  ])

  const result = computed.result
  const error = computed.error
  const deliverableAnnotations = useMemo(
    () => (result ? buildDeliverableAnnotations(result) : null),
    [result],
  )

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(COMPANY_TEMPLATE_STORAGE_KEY)
      if (raw) {
        const parsed: unknown = JSON.parse(raw)
        if (parsed && typeof parsed === 'object') {
          setCompanyTemplate(
            normalizeCompanyTemplate(parsed as Partial<CompanyTemplate>),
          )
        }
      }
    } catch {
      // Ignore unavailable storage or invalid saved presentation settings.
    }
    setCompanyTemplateLoaded(true)
  }, [])

  useEffect(() => {
    if (!companyTemplateLoaded) return
    try {
      window.localStorage.setItem(
        COMPANY_TEMPLATE_STORAGE_KEY,
        JSON.stringify(companyTemplate),
      )
    } catch {
      // Storage may be unavailable in private or restricted browser contexts.
    }
  }, [companyTemplate, companyTemplateLoaded])

  const updateCompanyTemplate = (patch: Partial<CompanyTemplate>) => {
    setCompanyTemplate(previous => ({ ...previous, ...patch }))
    setExportError(null)
    setExportedFilename(null)
  }

  const clearDecisions = () => {
    if (decisions.length > 0) setDecisions([])
    setExportError(null)
    setExportedFilename(null)
  }

  const toggleFlag = (key: keyof DefectFlags) => {
    clearDecisions()
    setFlags(previous => ({ ...previous, [key]: !previous[key] }))
  }

  const appendDecision = (issueId: string, action: 'waive' | 'reopen') => {
    setDecisions(previous => [
      ...previous,
      {
        issueId,
        action,
        reviewer: reviewer.trim(),
        ...(reason.trim() ? { reason: reason.trim() } : {}),
        decidedAt: new Date().toISOString(),
      },
    ])
  }

  const addAnnotation = () => {
    const text = newAnnotation.text.trim()
    const author = newAnnotation.author.trim()
    if (!text || !author) return
    const nextNumber = annotations.length + 1
    let id = `note-${nextNumber}`
    let suffix = nextNumber
    while (annotations.some(annotation => annotation.id === id)) {
      suffix += 1
      id = `note-${suffix}`
    }
    setAnnotations(previous => [
      ...previous,
      {
        id,
        target: newAnnotation.target,
        ...(newAnnotation.target === 'plot' || newAnnotation.target === 'vertex'
          ? { targetId: newAnnotation.targetId.trim() }
          : {}),
        text,
        author,
      },
    ])
    setNewAnnotation(previous => ({ ...previous, text: '', targetId: '' }))
    clearDecisions()
  }

  const handleExport = async (key: keyof SubdivisionDeliverables['filenames']) => {
    if (!result) return
    setExporting(key)
    setExportError(null)
    setExportedFilename(null)
    try {
      const files = await exportSubdivisionDeliverables(result, { companyTemplate })
      const filename = files.filenames[key]
      if (key === 'planPdf') {
        downloadBytes(filename, files.planPdf, 'application/pdf')
      } else if (key === 'planSetPdf') {
        downloadBytes(filename, files.planSetPdf, 'application/pdf')
      } else if (key === 'dxf') {
        downloadText(filename, files.dxf, 'application/dxf')
      } else if (key === 'landXml') {
        downloadText(filename, files.landXml, 'application/xml')
      } else if (key === 'geojson') {
        downloadText(filename, files.geojson, 'application/geo+json')
      } else if (key === 'annotationsCsv') {
        downloadText(filename, files.annotationsCsv, 'text/csv;charset=utf-8')
      } else if (key === 'boundaryScheduleCsv') {
        downloadText(filename, files.boundaryScheduleCsv, 'text/csv;charset=utf-8')
      } else if (key === 'lotRegisterCsv') {
        downloadText(filename, files.lotRegisterCsv, 'text/csv;charset=utf-8')
      } else if (key === 'qaQcReportJson') {
        downloadText(filename, files.qaQcReportJson, 'application/json')
      } else {
        downloadText(filename, files.manifestJson, 'application/json')
      }
      setExportedFilename(filename)
    } catch (exportFailure) {
      setExportError(
        exportFailure instanceof Error ? exportFailure.message : tr('subdivisionDemo.exportFailed'),
      )
    } finally {
      setExporting(null)
    }
  }

  const inputClass =
    'w-full border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]'
  const labelClass =
    'block font-mono text-[10px] text-[var(--text-muted)] tracking-[0.06em] uppercase mb-1'
  const sectionClass = 'border border-[var(--border-color)] bg-[var(--bg-card)] p-5'

  return (
    <section className="mt-12" aria-labelledby="subdivision-demo-heading">
      <div className="mb-5 pb-4 border-b border-[var(--border-color)]">
        <div className="font-mono text-[11px] text-[var(--accent)] tracking-[0.12em] uppercase mb-2">
          {tr('subdivisionDemo.eyebrow')}
        </div>
        <h2
          id="subdivision-demo-heading"
          className="font-display text-3xl text-[var(--text-primary)] tracking-[-0.02em]"
        >
          {tr('subdivisionDemo.heading')}
        </h2>
        <p className="text-sm text-[var(--text-secondary)] mt-2 max-w-[72ch] leading-relaxed">
          {tr('subdivisionDemo.intro')}
        </p>
        <p className="text-xs text-[var(--text-muted)] mt-2 max-w-[72ch] leading-relaxed">
          {tr('subdivisionDemo.limits')}
        </p>
      </div>

      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] gap-5 items-start">
        <div className="space-y-4">
          <div className={sectionClass}>
            <h3 className="font-display text-lg text-[var(--text-primary)] mb-3">
              {tr('subdivisionDemo.section1')}
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="subdiv-job" className={labelClass}>{tr('subdivisionDemo.jobNumber')}</label>
                <input
                  id="subdiv-job"
                  className={inputClass}
                  value={jobNumber}
                  onChange={event => { clearDecisions(); setJobNumber(event.target.value) }}
                />
              </div>
              <div>
                <label htmlFor="subdiv-revision" className={labelClass}>{tr('subdivisionDemo.revision')}</label>
                <input
                  id="subdiv-revision"
                  className={inputClass}
                  value={revision}
                  onChange={event => { clearDecisions(); setRevision(event.target.value) }}
                />
              </div>
              <div>
                <label htmlFor="subdiv-crs" className={labelClass}>{tr('subdivisionDemo.projectedCrs')}</label>
                <input
                  id="subdiv-crs"
                  className={inputClass}
                  value={crs}
                  onChange={event => { clearDecisions(); setCrs(event.target.value) }}
                />
              </div>
              <div>
                <label htmlFor="subdiv-template" className={labelClass}>{tr('subdivisionDemo.outputTemplate')}</label>
                <select
                  id="subdiv-template"
                  className={inputClass}
                  value={template}
                  onChange={event => setTemplate(event.target.value as SubdivisionTemplateId)}
                >
                  {Object.values(SUBDIVISION_TEMPLATES).map(item => (
                    <option key={item.id} value={item.id}>{item.title}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="mt-3">
              <label htmlFor="subdiv-boundary" className={labelClass}>
                {tr('subdivisionDemo.boundaryCsvLabel')}
              </label>
              <textarea
                id="subdiv-boundary"
                className={`${inputClass} font-mono text-xs h-28`}
                value={boundaryCsv}
                onChange={event => { clearDecisions(); setBoundaryCsv(event.target.value) }}
              />
            </div>
          </div>

          <div className={sectionClass}>
            <h3 className="font-display text-lg text-[var(--text-primary)] mb-3">
              {tr('subdivisionDemo.section2')}
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label htmlFor="subdiv-plots" className={labelClass}>{tr('subdivisionDemo.plots')}</label>
                <input
                  id="subdiv-plots"
                  type="number"
                  min={1}
                  max={50}
                  className={inputClass}
                  value={plotCount}
                  onChange={event => { clearDecisions(); setPlotCount(event.target.value) }}
                />
              </div>
              <div>
                <label htmlFor="subdiv-axis" className={labelClass}>{tr('subdivisionDemo.cutDirection')}</label>
                <select
                  id="subdiv-axis"
                  className={inputClass}
                  value={axis}
                  onChange={event => { clearDecisions(); setAxis(event.target.value as SubdivisionAxis) }}
                >
                  <option value="easting">{tr('subdivisionDemo.easting')}</option>
                  <option value="northing">{tr('subdivisionDemo.northing')}</option>
                </select>
              </div>
              <div>
                <label htmlFor="subdiv-reserve" className={labelClass}>{tr('subdivisionDemo.roadReserveM')}</label>
                <input
                  id="subdiv-reserve"
                  type="number"
                  min={0}
                  step={0.1}
                  className={inputClass}
                  value={reserveWidth}
                  onChange={event => { clearDecisions(); setReserveWidth(event.target.value) }}
                />
              </div>
              <div>
                <label htmlFor="subdiv-frontage" className={labelClass}>{tr('subdivisionDemo.minFrontageM')}</label>
                <input
                  id="subdiv-frontage"
                  type="number"
                  min={0}
                  step={0.1}
                  className={inputClass}
                  value={minFrontage}
                  onChange={event => { clearDecisions(); setMinFrontage(event.target.value) }}
                />
              </div>
            </div>
            <p className="text-[10px] text-[var(--text-muted)] mt-2 leading-relaxed">
              {tr('subdivisionDemo.roadReserveNote')}
            </p>
            <div className="mt-3">
              <label htmlFor="subdiv-lots" className={labelClass}>
                {tr('subdivisionDemo.lotRegisterLabel')}
              </label>
              <textarea
                id="subdiv-lots"
                className={`${inputClass} font-mono text-xs h-28`}
                value={lotRegisterCsv}
                onChange={event => { clearDecisions(); setLotRegisterCsv(event.target.value) }}
              />
            </div>
          </div>

          <div className={sectionClass}>
            <h3 className="font-display text-lg text-[var(--text-primary)] mb-2">
              {tr('subdivisionDemo.section3')}
            </h3>
            <p className="text-xs text-[var(--text-muted)] mb-3 leading-relaxed">
              {tr('subdivisionDemo.defectsNote')}
            </p>
            <div className="space-y-2">
              {(
                [
                  ['duplicate', 'duplicate'],
                  ['overlap', 'overlap'],
                  ['sliverGap', 'sliverGap'],
                  ['missingNumber', 'missingNumber'],
                  ['degenerate', 'degenerate'],
                  ['nearDuplicate', 'nearDuplicate'],
                ] as Array<[keyof DefectFlags, string]>
              ).map(([key, label]) => (
                <label key={key} className="flex items-start gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={flags[key]}
                    onChange={() => toggleFlag(key)}
                  />
                  <span>{tr(`subdivisionDemo.defects.${label}`)}</span>
                </label>
              ))}
            </div>
          </div>

          <div className={sectionClass}>
            <h3 className="font-display text-lg text-[var(--text-primary)] mb-3">
              {tr('subdivisionDemo.section4')}
            </h3>
            <ul className="space-y-2 mb-3">
              {annotations.map(annotation => (
                <li key={annotation.id} className="text-xs text-[var(--text-secondary)] border-b border-[var(--border-color)] pb-2 last:border-b-0">
                  <span className="font-mono text-[var(--text-muted)]">
                    {annotation.target}
                    {annotation.targetId ? `:${annotation.targetId}` : ''} — {annotation.author}
                  </span>
                  <div>{annotation.text}</div>
                </li>
              ))}
            </ul>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="subdiv-note-target" className={labelClass}>{tr('subdivisionDemo.target')}</label>
                <select
                  id="subdiv-note-target"
                  className={inputClass}
                  value={newAnnotation.target}
                  onChange={event =>
                    setNewAnnotation(previous => ({
                      ...previous,
                      target: event.target.value as CadastralAnnotation['target'],
                    }))
                  }
                >
                  <option value="project">{tr('subdivisionDemo.targetProject')}</option>
                  <option value="boundary">{tr('subdivisionDemo.targetBoundary')}</option>
                  <option value="plot">{tr('subdivisionDemo.targetPlot')}</option>
                  <option value="vertex">{tr('subdivisionDemo.targetVertex')}</option>
                </select>
              </div>
              <div>
                <label htmlFor="subdiv-note-target-id" className={labelClass}>
                  {tr('subdivisionDemo.targetId')}
                </label>
                <input
                  id="subdiv-note-target-id"
                  className={inputClass}
                  value={newAnnotation.targetId}
                  disabled={newAnnotation.target === 'project' || newAnnotation.target === 'boundary'}
                  onChange={event =>
                    setNewAnnotation(previous => ({ ...previous, targetId: event.target.value }))
                  }
                />
              </div>
              <div className="col-span-2">
                <label htmlFor="subdiv-note-text" className={labelClass}>{tr('subdivisionDemo.note')}</label>
                <input
                  id="subdiv-note-text"
                  className={inputClass}
                  value={newAnnotation.text}
                  onChange={event =>
                    setNewAnnotation(previous => ({ ...previous, text: event.target.value }))
                  }
                />
              </div>
              <div className="col-span-2">
                <label htmlFor="subdiv-note-author" className={labelClass}>{tr('subdivisionDemo.author')}</label>
                <input
                  id="subdiv-note-author"
                  className={inputClass}
                  value={newAnnotation.author}
                  onChange={event =>
                    setNewAnnotation(previous => ({ ...previous, author: event.target.value }))
                  }
                />
              </div>
              <button
                type="button"
                onClick={addAnnotation}
                disabled={!newAnnotation.text.trim() || !newAnnotation.author.trim()}
                className="col-span-2 justify-self-start font-mono text-[11px] uppercase tracking-[0.06em] px-3 py-2 border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--bg-primary)] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {tr('subdivisionDemo.addAnnotation')}
              </button>
            </div>
            {deliverableAnnotations && (
              <div className="mt-4 pt-3 border-t border-[var(--border-color)]">
                <div className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--text-muted)] mb-1">
                  {tr('subdivisionDemo.automaticAnnotations', { count: deliverableAnnotations.automatic.length })}
                </div>
                <ul className="space-y-1">
                  {deliverableAnnotations.automatic.map(annotation => (
                    <li key={annotation.id} className="text-[11px] text-[var(--text-secondary)]">
                      <span className="font-mono text-[var(--text-muted)]">{annotation.category}</span>{' '}
                      {annotation.drawText}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className={sectionClass}>
            <div className="flex items-start justify-between gap-3 mb-2">
              <h3 className="font-display text-lg text-[var(--text-primary)]">
                {tr('subdivisionDemo.section5')}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setCompanyTemplate({ ...DEFAULT_COMPANY_TEMPLATE })
                  setExportError(null)
                  setExportedFilename(null)
                }}
                className="font-mono text-[10px] uppercase tracking-[0.06em] px-2 py-1 border border-[var(--border-color)] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                {tr('subdivisionDemo.resetTemplate')}
              </button>
            </div>
            <p className="text-xs text-[var(--text-muted)] mb-3 leading-relaxed">
              {tr('subdivisionDemo.templateNote')}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="company-template-name" className={labelClass}>{tr('subdivisionDemo.templateName')}</label>
                <input
                  id="company-template-name"
                  className={inputClass}
                  value={companyTemplate.name}
                  onChange={event => updateCompanyTemplate({ name: event.target.value })}
                />
              </div>
              <div>
                <label htmlFor="company-name" className={labelClass}>{tr('subdivisionDemo.companyName')}</label>
                <input
                  id="company-name"
                  className={inputClass}
                  value={companyTemplate.companyName}
                  onChange={event => updateCompanyTemplate({ companyName: event.target.value })}
                />
              </div>
              <div className="col-span-2">
                <label htmlFor="company-address" className={labelClass}>{tr('subdivisionDemo.companyAddress')}</label>
                <input
                  id="company-address"
                  className={inputClass}
                  value={companyTemplate.companyAddress}
                  onChange={event => updateCompanyTemplate({ companyAddress: event.target.value })}
                />
              </div>
              <div>
                <label htmlFor="company-contact" className={labelClass}>{tr('subdivisionDemo.contact')}</label>
                <input
                  id="company-contact"
                  className={inputClass}
                  value={companyTemplate.companyContact}
                  onChange={event => updateCompanyTemplate({ companyContact: event.target.value })}
                />
              </div>
              <div>
                <label htmlFor="company-surveyor" className={labelClass}>{tr('subdivisionDemo.surveyor')}</label>
                <input
                  id="company-surveyor"
                  className={inputClass}
                  value={companyTemplate.surveyorName}
                  onChange={event => updateCompanyTemplate({ surveyorName: event.target.value })}
                />
              </div>
              <div>
                <label htmlFor="company-registration" className={labelClass}>{tr('subdivisionDemo.registrationNo')}</label>
                <input
                  id="company-registration"
                  className={inputClass}
                  value={companyTemplate.registrationNo}
                  onChange={event => updateCompanyTemplate({ registrationNo: event.target.value })}
                />
              </div>
              <div>
                <label htmlFor="company-accent" className={labelClass}>{tr('subdivisionDemo.accentColour')}</label>
                <input
                  id="company-accent"
                  type="color"
                  className={`${inputClass} h-10 p-1`}
                  value={companyTemplate.accentColor}
                  onChange={event => updateCompanyTemplate({ accentColor: event.target.value })}
                />
              </div>
              <div className="col-span-2">
                <label htmlFor="company-footer" className={labelClass}>{tr('subdivisionDemo.footerNote')}</label>
                <input
                  id="company-footer"
                  className={inputClass}
                  value={companyTemplate.footerNote}
                  onChange={event => updateCompanyTemplate({ footerNote: event.target.value })}
                />
              </div>
            </div>
            <div className="mt-3 space-y-1.5">
              {([
                ['includeSchedules', 'includeSchedules'],
                ['includeAnnotations', 'includeAnnotations'],
                ['includeAuditTrail', 'includeAuditTrail'],
              ] as Array<[keyof Pick<CompanyTemplate, 'includeSchedules' | 'includeAnnotations' | 'includeAuditTrail'>, string]>).map(([key, label]) => (
                <label key={key} className="flex items-start gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={companyTemplate[key]}
                    onChange={() => updateCompanyTemplate({ [key]: !companyTemplate[key] })}
                  />
                  <span>{tr(`subdivisionDemo.${label}`)}</span>
                </label>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-4">
          {error && (
            <div
              role="alert"
              className="border border-[var(--error)] bg-[var(--bg-card)] p-5 text-sm text-[var(--error)]"
            >
              <div className="font-mono text-[10px] uppercase tracking-[0.08em] mb-2">
                {tr('subdivisionDemo.validationFailed')}
              </div>
              {error}
            </div>
          )}

          {result && (
            <>
              <div className={sectionClass}>
                <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                  <div>
                    <h3 className="font-display text-lg text-[var(--text-primary)]">
                      {tr('subdivisionDemo.qaSummaryTitle')}
                    </h3>
                    <p className="font-mono text-[10px] text-[var(--text-muted)] mt-1">
                      {tr('subdivisionDemo.jobRevLine', { job: result.project.jobNumber, revision: result.project.revision, crs: result.crs.code })}
                    </p>
                  </div>
                  <span
                    className="font-mono text-[10px] uppercase tracking-[0.06em] px-2 py-1 border"
                    style={{
                      color: result.qa.draftReadyForReview ? 'var(--success)' : 'var(--error)',
                      borderColor: result.qa.draftReadyForReview ? 'var(--success)' : 'var(--error)',
                    }}
                  >
                    {result.qa.draftReadyForReview
                      ? tr('subdivisionDemo.draftReady')
                      : tr('subdivisionDemo.draftNotReady')}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
                  {[
                    [tr('subdivisionDemo.statPlots'), `${result.qa.totals.plotCount}`],
                    [tr('subdivisionDemo.statNetArea'), tr('subdivisionDemo.m2', { value: result.qa.totals.netAreaM2.toFixed(4) })],
                    [tr('subdivisionDemo.statReserveArea'), tr('subdivisionDemo.m2', { value: result.qa.totals.reserveAreaM2.toFixed(4) })],
                    [tr('subdivisionDemo.statGrossArea'), tr('subdivisionDemo.m2', { value: result.qa.totals.grossAreaM2.toFixed(4) })],
                    [tr('subdivisionDemo.statMaxDeviation'), tr('subdivisionDemo.m2', { value: result.qa.totals.maxAreaDeviationM2.toFixed(6) })],
                    [tr('subdivisionDemo.statSourceRecords'), `${result.qa.totals.sourceRecordCount}`],
                    [tr('subdivisionDemo.statOpenBlocking'), `${result.qa.totals.openBlockingIssues}`],
                    [tr('subdivisionDemo.statOpenAdvisory'), `${result.qa.totals.openAdvisoryIssues}`],
                  ].map(([label, value]) => (
                    <div key={label} className="border border-[var(--border-color)] p-2">
                      <div className="font-mono text-[9px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
                        {label}
                      </div>
                      <div className="font-mono text-sm text-[var(--text-primary)] mt-0.5">{value}</div>
                    </div>
                  ))}
                </div>

                <div className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--text-muted)] mb-2">
                  {result.template.title} — {result.template.statusLabel}
                </div>
                <ul className="space-y-2">
                  {result.qa.checks.map(check => (
                    <li key={check.id} className="text-xs border-b border-[var(--border-color)] pb-2 last:border-b-0 last:pb-0">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[var(--text-primary)]">{check.label}</span>
                        <span
                          className="font-mono text-[10px] uppercase shrink-0"
                          style={{ color: statusColor(check.status) }}
                        >
                          {check.status.replace('_', ' ')}
                        </span>
                      </div>
                      <div className="text-[var(--text-muted)] mt-0.5 leading-relaxed">{check.detail}</div>
                    </li>
                  ))}
                </ul>
              </div>

              <div className={sectionClass}>
                <h3 className="font-display text-lg text-[var(--text-primary)] mb-3">
                  {tr('subdivisionDemo.lotsTitle')}
                </h3>
                <div className="grid md:grid-cols-[auto_minmax(0,1fr)] gap-4 items-start">
                  <GeometryPreview result={result} />
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <caption className="sr-only">{tr('subdivisionDemo.lotsCaption')}</caption>
                      <thead>
                        <tr className="text-left font-mono text-[10px] uppercase text-[var(--text-muted)]">
                          <th scope="col" className="py-1 pe-2">{tr('subdivisionDemo.colPlot')}</th>
                          <th scope="col" className="py-1 pe-2">{tr('subdivisionDemo.colParcelNumber')}</th>
                          <th scope="col" className="py-1 pe-2">{tr('subdivisionDemo.colOwner')}</th>
                          <th scope="col" className="py-1 pe-2 text-end">{tr('subdivisionDemo.colAreaM2')}</th>
                          <th scope="col" className="py-1 pe-2 text-end">{tr('subdivisionDemo.colHa')}</th>
                          <th scope="col" className="py-1 pe-2">{tr('subdivisionDemo.colDirectAccess')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.lots.map(lot => (
                          <tr key={lot.sourceId} className="border-t border-[var(--border-color)]">
                            <td className="py-1 pr-2 font-mono">{lot.plotIndex + 1}</td>
                            <td className="py-1 pr-2 font-mono">{lot.parcelNumber}</td>
                            <td className="py-1 pr-2">{lot.ownerText ?? tr('subdivisionDemo.notSupplied')}</td>
                            <td className="py-1 pr-2 text-right font-mono">{lot.areaM2.toFixed(4)}</td>
                            <td className="py-1 pr-2 text-right font-mono">{lot.hectares.toFixed(6)}</td>
                            <td className="py-1 pr-2 font-mono">
                              {lot.directAccessRegionIds.length > 0
                                ? lot.directAccessRegionIds.join(', ')
                                : tr('subdivisionDemo.noneDetected')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="text-[10px] text-[var(--text-muted)] mt-2 leading-relaxed">
                      {tr('subdivisionDemo.geometricContactNote', { block: result.lots[0]?.blockId ?? tr('subdivisionDemo.notSupplied') })}
                    </p>
                  </div>
                </div>
              </div>

              <div className={sectionClass}>
                <h3 className="font-display text-lg text-[var(--text-primary)] mb-2">
                  {tr('subdivisionDemo.scheduleTitle')}
                </h3>
                <p className="text-xs text-[var(--text-muted)] mb-3 leading-relaxed">
                  {tr('subdivisionDemo.scheduleSummary', {
                    rows: result.boundarySchedule.rows.length,
                    plots: result.qa.totals.plotCount,
                    reserve: result.reserve ? tr('subdivisionDemo.plusRoadReserve') : '',
                  })}
                </p>
                <div className="overflow-auto max-h-72 border border-[var(--border-color)]">
                  <table className="w-full text-xs border-collapse">
                    <caption className="sr-only">{tr('subdivisionDemo.scheduleCaption')}</caption>
                    <thead className="sticky top-0 bg-[var(--bg-card)]">
                      <tr className="text-left font-mono text-[10px] uppercase text-[var(--text-muted)]">
                        {result.boundarySchedule.headers.map(header => (
                          <th key={header} scope="col" className="py-1.5 px-2 border-b border-[var(--border-color)] whitespace-nowrap">
                            {header}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {result.boundarySchedule.rows.map((row, index) => (
                        <tr key={`${row[0]}-${index}`} className="border-b border-[var(--border-color)] last:border-b-0">
                          {row.map((cell, cellIndex) => (
                            <td key={cellIndex} className="py-1 px-2 font-mono whitespace-nowrap">
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className={sectionClass}>
                <h3 className="font-display text-lg text-[var(--text-primary)] mb-2">
                  {tr('subdivisionDemo.issuesTitle')}
                </h3>
                <p className="text-xs text-[var(--text-muted)] mb-3 leading-relaxed">
                  {tr('subdivisionDemo.issuesNote')}
                </p>
                <div className="grid sm:grid-cols-2 gap-3 mb-3">
                  <div>
                    <label htmlFor="subdiv-reviewer" className={labelClass}>{tr('subdivisionDemo.reviewer')}</label>
                    <input
                      id="subdiv-reviewer"
                      className={inputClass}
                      value={reviewer}
                      onChange={event => setReviewer(event.target.value)}
                      placeholder={tr('subdivisionDemo.reviewerPlaceholder')}
                    />
                  </div>
                  <div>
                    <label htmlFor="subdiv-reason" className={labelClass}>{tr('subdivisionDemo.reason')}</label>
                    <input
                      id="subdiv-reason"
                      className={inputClass}
                      value={reason}
                      onChange={event => setReason(event.target.value)}
                      placeholder={tr('subdivisionDemo.reasonPlaceholder')}
                    />
                  </div>
                </div>

                {result.issueReview.issues.length === 0 ? (
                  <p className="text-xs text-[var(--success)]">
                    {tr('subdivisionDemo.noExceptions')}
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {result.issueReview.issues.map(issue => (
                      <li key={issue.issueId} className="border border-[var(--border-color)] p-3 text-xs">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <span
                            className="font-mono text-[10px] uppercase"
                            style={{
                              color:
                                issue.status === 'open'
                                  ? issue.severity === 'blocking'
                                    ? 'var(--error)'
                                    : 'var(--warning)'
                                  : 'var(--success)',
                            }}
                          >
                            {tr('subdivisionDemo.issueState', {
                              severity: tr(`subdivisionDemo.issueSeverities.${issue.severity}`),
                              status: tr(`subdivisionDemo.issueStatuses.${issue.status}`),
                            })}
                          </span>
                          <span className="font-mono text-[10px] text-[var(--text-muted)]">
                            {issue.ruleCode} (v{issue.ruleVersion})
                          </span>
                        </div>
                        <div className="text-[var(--text-primary)]">{issue.message}</div>
                        <div className="text-[var(--text-muted)] mt-1">
                          {tr('subdivisionDemo.sourcesNext', { sources: issue.sourceIds.join(', '), next: issue.nextAction })}
                        </div>
                        {issue.decision && (
                          <div className="text-[var(--text-muted)] mt-1 font-mono text-[10px]">
                            {tr('subdivisionDemo.decisionLine', {
                              action: tr(`subdivisionDemo.decisionActions.${issue.decision.action}`),
                              reviewer: issue.decision.reviewer,
                              reason: issue.decision.reason,
                              decidedAt: issue.decision.decidedAt,
                            })}
                          </div>
                        )}
                        <div className="mt-2 flex gap-2">
                          {issue.status === 'open' && issue.severity === 'advisory' && (
                            <button
                              type="button"
                              onClick={() => appendDecision(issue.issueId, 'waive')}
                              disabled={!reviewer.trim() || !reason.trim()}
                              className="font-mono text-[10px] uppercase tracking-[0.04em] px-2 py-1 border border-[var(--accent)] text-[var(--accent)] disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              {tr('subdivisionDemo.recordWaiver')}
                            </button>
                          )}
                          {issue.status !== 'open' && (
                            <button
                              type="button"
                              onClick={() => appendDecision(issue.issueId, 'reopen')}
                              disabled={!reviewer.trim()}
                              className="font-mono text-[10px] uppercase tracking-[0.04em] px-2 py-1 border border-[var(--border-color)] text-[var(--text-secondary)] disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              {tr('subdivisionDemo.reopen')}
                            </button>
                          )}
                          {issue.status === 'open' && issue.severity === 'blocking' && (
                            <span className="font-mono text-[10px] text-[var(--error)]">
                              {tr('subdivisionDemo.blockingRequired')}
                            </span>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                {result.issueReview.rejectedDecisions.length > 0 && (
                  <div className="mt-3">
                    <div className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--warning)] mb-1">
                      {tr('subdivisionDemo.rejectedTitle')}
                    </div>
                    <ul className="space-y-1">
                      {result.issueReview.rejectedDecisions.map((rejected, index) => (
                        <li key={`${rejected.decision.issueId}-${index}`} className="text-xs text-[var(--text-muted)]">
                          {tr('subdivisionDemo.rejectedLine', {
                            action: rejected.decision.action,
                            issueId: rejected.decision.issueId,
                            reason: rejected.rejectionReason,
                          })}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className={sectionClass}>
                <h3 className="font-display text-lg text-[var(--text-primary)] mb-2">
                  {tr('subdivisionDemo.deliverablesTitle')}
                </h3>
                <p className="text-xs text-[var(--text-muted)] mb-3 leading-relaxed">
                  {tr('subdivisionDemo.deliverablesNote', { name: companyTemplate.name || tr('subdivisionDemo.unnamed') })}
                </p>
                {!result.qa.draftReadyForReview && (
                  <p role="status" className="text-xs text-[var(--warning)] mb-3 leading-relaxed">
                    {tr('subdivisionDemo.exportWhileNotReady')}
                  </p>
                )}
                <div className="flex flex-wrap gap-2" aria-busy={exporting !== null}>
                  {DELIVERABLE_ACTIONS.map(action => (
                    <button
                      key={action.key}
                      type="button"
                      onClick={() => void handleExport(action.key)}
                      disabled={exporting !== null}
                      className="font-mono text-[10px] uppercase tracking-[0.04em] px-2.5 py-2 border border-[var(--border-color)] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {exporting === action.key ? tr('subdivisionDemo.preparing') : tr(`subdivisionDemo.deliverableLabels.${action.key}`)}
                    </button>
                  ))}
                </div>
                {exportError && (
                  <p role="alert" className="text-xs text-[var(--error)] mt-3">
                    {tr('subdivisionDemo.exportFailedPrefix', { error: exportError })}
                  </p>
                )}
                {exportedFilename && (
                  <p role="status" className="text-xs text-[var(--success)] mt-3">
                    {tr('subdivisionDemo.preparedDraftFile', { filename: exportedFilename })}
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  )
}
